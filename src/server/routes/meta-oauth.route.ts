import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import {
  cloudStateStore,
  type PersistedMetaTokenEntry,
} from '../services/cloud-state-store.service.ts';

interface PendingOAuthState {
  createdAt: number;
  redirectUri: string;
}

export interface DiscoveredInstagramAccount {
  igBusinessAccountId: string;
  username: string;
  displayName: string;
  metaPageId: string;
  loginConfigId: string;
}

interface EncryptedTokenRecord {
  iv: string;
  authTag: string;
  ciphertext: string;
  storedAt: string;
}

const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 200;
const META_VAULT_COOKIE_NAME = 'fg_meta_vault';
const LONG_LIVED_TOKEN_MAX_AGE_SECONDS = 60 * 24 * 60 * 60; // 60 dias
const MAX_VAULT_COOKIE_BYTES = 8192;

const pendingStates = new Map<string, PendingOAuthState>();
const encryptedTokensByIgId = new Map<string, EncryptedTokenRecord>();
const tokenExpiryByIgId = new Map<string, number>();

// Chave efêmera em memória caso nem TOKEN_ENCRYPTION_KEY nem META_APP_SECRET existam no ambiente
const EPHEMERAL_ENCRYPTION_KEY = crypto.randomBytes(32);

function getEncryptionKey(): Buffer {
  const configured = process.env.TOKEN_ENCRYPTION_KEY?.trim();
  if (configured && /^[a-fA-F0-9]{64}$/.test(configured)) {
    return Buffer.from(configured, 'hex');
  }
  // Deriva chave determinística de 32 bytes a partir do META_APP_SECRET do servidor
  // para que qualquer instância serverless (Vercel) consiga descriptografar o cofre do cookie
  const appSecret = process.env.META_APP_SECRET?.trim();
  if (appSecret && appSecret.length >= 16) {
    return crypto.createHmac('sha256', 'fluxgram-meta-vault-key-v1').update(appSecret).digest();
  }
  return EPHEMERAL_ENCRYPTION_KEY;
}

function encryptAccessToken(plainToken: string): EncryptedTokenRecord {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plainToken, 'utf8'), cipher.final()]);
  return {
    iv: iv.toString('hex'),
    authTag: cipher.getAuthTag().toString('hex'),
    ciphertext: encrypted.toString('hex'),
    storedAt: new Date().toISOString(),
  };
}

function decryptAccessToken(record: EncryptedTokenRecord): string {
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    getEncryptionKey(),
    Buffer.from(record.iv, 'hex'),
  );
  decipher.setAuthTag(Buffer.from(record.authTag, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(record.ciphertext, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

interface EncryptedVaultPayload {
  v: 1;
  expiresAt: number;
  tokens: Record<string, string>;
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = val;
  }
  return out;
}

function encodeVaultCookie(payload: EncryptedVaultPayload): string {
  const record = encryptAccessToken(JSON.stringify(payload));
  return `${record.iv}.${record.authTag}.${record.ciphertext}`;
}

function decodeVaultCookie(rawValue: string): EncryptedVaultPayload | null {
  if (!rawValue || rawValue.length > MAX_VAULT_COOKIE_BYTES) return null;
  const parts = rawValue.split('.');
  if (parts.length !== 3) return null;
  const [iv, authTag, ciphertext] = parts;
  if (!/^[a-f0-9]{24}$/i.test(iv) || !/^[a-f0-9]{32}$/i.test(authTag) || !/^[a-f0-9]+$/i.test(ciphertext)) {
    return null;
  }
  try {
    const json = decryptAccessToken({ iv, authTag, ciphertext, storedAt: '' });
    const parsed = JSON.parse(json) as Partial<EncryptedVaultPayload>;
    if (
      parsed.v !== 1 ||
      typeof parsed.expiresAt !== 'number' ||
      parsed.expiresAt < Date.now() ||
      !parsed.tokens ||
      typeof parsed.tokens !== 'object'
    ) {
      return null;
    }
    const cleanTokens: Record<string, string> = {};
    let count = 0;
    for (const [igId, tok] of Object.entries(parsed.tokens)) {
      if (count >= 20) break;
      if (/^[a-zA-Z0-9_-]{1,64}$/.test(igId) && typeof tok === 'string' && tok.length >= 20) {
        cleanTokens[igId] = tok;
        count += 1;
      }
    }
    return { v: 1, expiresAt: parsed.expiresAt, tokens: cleanTokens };
  } catch {
    return null;
  }
}

function buildVaultSetCookieHeader(encodedValue: string, maxAgeSeconds: number): string {
  return `${META_VAULT_COOKIE_NAME}=${encodedValue}; Path=/api; Max-Age=${maxAgeSeconds}; HttpOnly; Secure; SameSite=None; Partitioned`;
}

function isSameOriginMutation(req: Request): boolean {
  const origin = req.header('origin')?.trim();
  if (!origin) return true; // Chamadas server-to-server ou same-origin sem header Origin
  const forwardedHost = req.header('x-forwarded-host')?.split(',')[0]?.trim();
  const host = (forwardedHost || req.header('host') || '').trim().toLowerCase();
  if (!host) return false;
  try {
    const parsed = new URL(origin);
    return parsed.host.toLowerCase() === host;
  } catch {
    return false;
  }
}

/**
 * Middleware leve que restaura automaticamente o token Meta de 60 dias do cookie HttpOnly criptografado
 * para a memória do servidor em qualquer instância serverless (resolve cold starts na Vercel).
 */
export function hydrateMetaTokensMiddleware(
  req: Request,
  _res: Response,
  next: () => void,
): void {
  const cookies = parseCookies(req.header('cookie'));
  const rawVault = cookies[META_VAULT_COOKIE_NAME];
  if (rawVault) {
    const vault = decodeVaultCookie(rawVault);
    if (vault) {
      for (const [igId, token] of Object.entries(vault.tokens)) {
        if (!encryptedTokensByIgId.has(igId)) {
          encryptedTokensByIgId.set(igId, encryptAccessToken(token));
        }
        tokenExpiryByIgId.set(igId, vault.expiresAt);
      }
    }
  }
  next();
}

let cloudTokensHydratedAt = 0;

/**
 * Restaura os tokens Meta de 60 dias do cofre em nuvem (Upstash Redis / cache criptografado)
 * em cold starts de webhooks sem navegador aberto.
 */
let envTokenOwnerIgIds: Set<string> | null = null;
let envTokenOwnerResolvedAt = 0;

async function resolveEnvTokenOwners(): Promise<void> {
  const envToken = readEnvInstagramToken();
  if (!envToken) {
    envTokenOwnerIgIds = null;
    return;
  }
  if (envTokenOwnerIgIds && Date.now() - envTokenOwnerResolvedAt < 30 * 60 * 1000) {
    return;
  }
  envTokenOwnerResolvedAt = Date.now();
  const discovered = new Set<string>();
  const version = getMetaGraphVersion();

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2500);
    try {
      if (envToken.startsWith('IG')) {
        const url = new URL(`https://graph.instagram.com/${version}/me`);
        url.searchParams.set('fields', 'id,user_id');
        url.searchParams.set('access_token', envToken);
        const resp = await fetch(url.toString(), { signal: controller.signal });
        if (resp.ok) {
          const data = (await resp.json()) as { id?: string; user_id?: string };
          if (data.id) discovered.add(String(data.id));
          if (data.user_id) discovered.add(String(data.user_id));
        }
      } else {
        const url = new URL(`https://graph.facebook.com/${version}/me/assigned_instagram_accounts`);
        url.searchParams.set('fields', 'id');
        url.searchParams.set('access_token', envToken);
        const resp = await fetch(url.toString(), { signal: controller.signal });
        if (resp.ok) {
          const data = (await resp.json()) as { data?: Array<{ id?: string }> };
          for (const item of data.data ?? []) {
            if (item.id) discovered.add(String(item.id));
          }
        }
      }
    } finally {
      clearTimeout(timeout);
    }
  } catch {
    // Mantém fallback legado se não conseguir resolver agora
  }

  if (discovered.size > 0) {
    envTokenOwnerIgIds = discovered;
  }
}

export async function ensureCloudMetaTokensHydrated(): Promise<void> {
  await resolveEnvTokenOwners();

  if (encryptedTokensByIgId.size > 0 && Date.now() - cloudTokensHydratedAt < 60_000) {
    return;
  }
  if (Date.now() - cloudTokensHydratedAt < 15_000) {
    return;
  }
  cloudTokensHydratedAt = Date.now();
  const persisted = await cloudStateStore.loadMetaTokens();
  if (!persisted) return;

  const now = Date.now();
  for (const [igId, entry] of Object.entries(persisted)) {
    if (
      /^[a-zA-Z0-9_-]{1,64}$/.test(igId) &&
      entry &&
      typeof entry.token === 'string' &&
      entry.token.length >= 20 &&
      typeof entry.expiresAt === 'number' &&
      entry.expiresAt > now
    ) {
      if (!encryptedTokensByIgId.has(igId)) {
        encryptedTokensByIgId.set(igId, encryptAccessToken(entry.token));
      }
      tokenExpiryByIgId.set(igId, entry.expiresAt);
    }
  }
}

export function getMetaGraphVersion(): string {
  const version = process.env.META_GRAPH_API_VERSION?.trim() || 'v21.0';
  return /^v\d+\.\d+$/.test(version) ? version : 'v21.0';
}

function isPlausibleMetaAccessToken(value: string): boolean {
  return value.length >= 40 && !/\s/.test(value) && /^(IG|EA)[A-Za-z0-9|._-]+$/.test(value);
}

function readEnvInstagramToken(): string | null {
  const raw = process.env.META_INSTAGRAM_ACCESS_TOKEN?.trim();
  if (!raw) return null;
  const cleaned = raw.replace(/^["']+|["']+$/g, '').trim();
  if (!cleaned || !isPlausibleMetaAccessToken(cleaned)) {
    return null;
  }
  return cleaned;
}

export function hasMalformedEnvInstagramToken(): boolean {
  const raw = process.env.META_INSTAGRAM_ACCESS_TOKEN?.trim();
  if (!raw) return false;
  return !readEnvInstagramToken();
}

export function getServerAccessTokenForIg(igBusinessAccountId: string): string | null {
  const record = encryptedTokensByIgId.get(igBusinessAccountId);
  if (record) {
    try {
      return decryptAccessToken(record);
    } catch {
      // continua para o fallback do servidor
    }
  }
  const envToken = readEnvInstagramToken();
  if (!envToken) return null;
  // Em modo multi-conta, evita que o token fixo de uma conta seja usado por engano em outra conta
  if (envTokenOwnerIgIds && envTokenOwnerIgIds.size > 0) {
    return envTokenOwnerIgIds.has(igBusinessAccountId) ? envToken : null;
  }
  return envToken;
}

export function getActiveTokenIgAccountIds(): string[] {
  const unique = new Set<string>(encryptedTokensByIgId.keys());
  if (readEnvInstagramToken()) {
    if (envTokenOwnerIgIds && envTokenOwnerIgIds.size > 0) {
      for (const ownerId of envTokenOwnerIgIds) {
        unique.add(ownerId);
      }
    } else {
      unique.add('env_instagram_token');
    }
  }
  return Array.from(unique);
}

function getGraphApiVersion(): string {
  return getMetaGraphVersion();
}

function getBaseAppUrl(req?: Request): string {
  const raw = process.env.APP_URL?.trim();
  if (raw && /^https?:\/\//i.test(raw)) {
    return raw.replace(/\/+$/, '');
  }
  const vercelProd = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (vercelProd && /^[a-zA-Z0-9.-]+$/.test(vercelProd)) {
    return `https://${vercelProd}`;
  }
  const vercelUrl = process.env.VERCEL_URL?.trim();
  if (vercelUrl && /^[a-zA-Z0-9.-]+$/.test(vercelUrl)) {
    return `https://${vercelUrl}`;
  }
  const forwardedHost = req?.header('x-forwarded-host')?.split(',')[0]?.trim();
  const host = forwardedHost || req?.header('host')?.trim();
  if (host && /^[a-zA-Z0-9.-]+(:\d+)?$/.test(host)) {
    const proto = req?.header('x-forwarded-proto')?.split(',')[0]?.trim() === 'http' ? 'http' : 'https';
    return `${proto}://${host}`;
  }
  return 'http://localhost:3000';
}

function getMetaRedirectUri(req?: Request): string {
  return `${getBaseAppUrl(req)}/api/auth/meta/callback`;
}

function createSignedOAuthState(redirectUri: string, secret: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      ts: Date.now(),
      redirectUri,
      nonce: crypto.randomBytes(12).toString('hex'),
    }),
    'utf8',
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySignedOAuthState(state: string, secret: string): PendingOAuthState | null {
  const dotIdx = state.indexOf('.');
  if (dotIdx <= 0) return null;
  const payload = state.slice(0, dotIdx);
  const providedSig = state.slice(dotIdx + 1);
  const expectedSig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      ts?: unknown;
      redirectUri?: unknown;
    };
    if (
      typeof parsed.ts === 'number' &&
      typeof parsed.redirectUri === 'string' &&
      /^https?:\/\//i.test(parsed.redirectUri)
    ) {
      return { createdAt: parsed.ts, redirectUri: parsed.redirectUri };
    }
    return null;
  } catch {
    return null;
  }
}

function pruneExpiredStates(): void {
  const now = Date.now();
  for (const [key, value] of pendingStates.entries()) {
    if (now - value.createdAt > STATE_TTL_MS) {
      pendingStates.delete(key);
    }
  }
  while (pendingStates.size > MAX_PENDING_STATES) {
    const oldest = pendingStates.keys().next().value;
    if (oldest) pendingStates.delete(oldest);
  }
}

function serializeForInlineScript(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function renderPopupCallbackHtml(payload: Record<string, unknown>, messageText: string): string {
  const safeJson = serializeForInlineScript(payload);
  const escapedText = messageText
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  return `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8" />
    <title>FluxGram — Conexão Meta</title>
    <style>
      body { font-family: system-ui, -apple-system, sans-serif; padding: 32px; color: #0f172a; background: #f8fafc; }
      .box { max-width: 440px; margin: 40px auto; padding: 24px; background: #fff; border: 1px solid #e2e8f0; border-radius: 8px; }
      p { font-size: 14px; line-height: 1.5; color: #475569; margin: 8px 0 0; }
      h1 { font-size: 16px; margin: 0; }
    </style>
  </head>
  <body>
    <div class="box">
      <h1>FluxGram</h1>
      <p>${escapedText}</p>
    </div>
    <script>
      (function () {
        var data = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(data, '*');
          setTimeout(function () { window.close(); }, 350);
        }
      })();
    </script>
  </body>
</html>`;
}

export function createMetaOAuthRouter(): Router {
  const router = Router();

  router.get('/auth/meta/status', async (req: Request, res: Response) => {
    await ensureCloudMetaTokensHydrated();
    const cookies = parseCookies(req.header('cookie'));
    const vault = cookies[META_VAULT_COOKIE_NAME]
      ? decodeVaultCookie(cookies[META_VAULT_COOKIE_NAME])
      : null;

    let latestExpiryMs = vault?.expiresAt ?? 0;
    for (const exp of tokenExpiryByIgId.values()) {
      if (exp > latestExpiryMs) latestExpiryMs = exp;
    }

    res.json({
      metaAppIdConfigured: Boolean(process.env.META_APP_ID?.trim()),
      metaAppSecretConfigured: Boolean(process.env.META_APP_SECRET?.trim()),
      metaLoginConfigIdConfigured: Boolean(process.env.META_LOGIN_CONFIG_ID?.trim()),
      graphApiVersion: getGraphApiVersion(),
      redirectUri: getMetaRedirectUri(req),
      storedServerTokensCount: encryptedTokensByIgId.size,
      activeTokenIgAccountIds: getActiveTokenIgAccountIds(),
      sessionPersisted: Boolean(vault && Object.keys(vault.tokens).length > 0),
      sessionExpiresAt: latestExpiryMs > 0 ? new Date(latestExpiryMs).toISOString() : null,
      envTokenConfigured: Boolean(readEnvInstagramToken()),
      envTokenMalformed: hasMalformedEnvInstagramToken(),
    });
  });

  router.post('/auth/meta/disconnect', async (req: Request, res: Response) => {
    if (!isSameOriginMutation(req)) {
      res.status(403).json({ error: 'Origem não autorizada.' });
      return;
    }
    encryptedTokensByIgId.clear();
    tokenExpiryByIgId.clear();
    await cloudStateStore.saveMetaTokens({});
    res.setHeader('Set-Cookie', buildVaultSetCookieHeader('', 0));
    res.json({ disconnected: true });
  });

  router.get('/auth/meta/url', (req: Request, res: Response) => {
    const appId = process.env.META_APP_ID?.trim();
    const appSecret = process.env.META_APP_SECRET?.trim();
    const loginConfigId = process.env.META_LOGIN_CONFIG_ID?.trim();

    if (!appId || !appSecret) {
      res.status(400).json({
        error:
          'Configure META_APP_ID e META_APP_SECRET nas variáveis de ambiente (Secrets) do servidor para iniciar o OAuth oficial da Meta.',
      });
      return;
    }

    pruneExpiredStates();
    const redirectUri = getMetaRedirectUri(req);
    const state = createSignedOAuthState(redirectUri, appSecret);
    pendingStates.set(state, { createdAt: Date.now(), redirectUri });

    const params = new URLSearchParams({
      client_id: appId,
      redirect_uri: redirectUri,
      response_type: 'code',
      state,
    });

    if (req.query.reselect === '1' || req.query.reselect === 'true') {
      params.set('auth_type', 'rerequest');
    }

    if (loginConfigId) {
      // Fluxo oficial de Login Unificado da Meta
      params.set('config_id', loginConfigId);
      params.set('override_default_response_type', 'true');
    } else {
      params.set(
        'scope',
        'instagram_basic,instagram_manage_messages,instagram_manage_comments,pages_show_list,pages_read_engagement',
      );
    }

    const version = getGraphApiVersion();
    const url = `https://www.facebook.com/${version}/dialog/oauth?${params.toString()}`;

    res.json({ url, redirectUri });
  });

  const handleMetaCallback = async (req: Request, res: Response) => {
    const errorParam = typeof req.query.error === 'string' ? req.query.error : null;
    const errorDesc =
      typeof req.query.error_description === 'string' ? req.query.error_description : null;

    if (errorParam) {
      res
        .status(200)
        .type('text/html; charset=utf-8')
        .send(
          renderPopupCallbackHtml(
            {
              type: 'META_OAUTH_ERROR',
              message: errorDesc || 'Autorização cancelada na Meta.',
            },
            'Autorização cancelada. Você já pode fechar esta janela.',
          ),
        );
      return;
    }

    const code = typeof req.query.code === 'string' ? req.query.code : null;
    const state = typeof req.query.state === 'string' ? req.query.state : null;

    if (!code || !state) {
      res
        .status(400)
        .type('text/html; charset=utf-8')
        .send(
          renderPopupCallbackHtml(
            { type: 'META_OAUTH_ERROR', message: 'Parâmetros OAuth ausentes no retorno.' },
            'Retorno OAuth inválido. Feche esta janela e tente novamente.',
          ),
        );
      return;
    }

    const appSecretForState = process.env.META_APP_SECRET?.trim() || '';
    const storedState =
      pendingStates.get(state) ||
      (appSecretForState ? verifySignedOAuthState(state, appSecretForState) : null);
    pendingStates.delete(state);

    if (!storedState || Date.now() - storedState.createdAt > STATE_TTL_MS) {
      res
        .status(400)
        .type('text/html; charset=utf-8')
        .send(
          renderPopupCallbackHtml(
            { type: 'META_OAUTH_ERROR', message: 'Sessão OAuth expirada ou inválida.' },
            'Sessão OAuth expirada. Feche esta janela e tente conectar novamente.',
          ),
        );
      return;
    }

    const appId = process.env.META_APP_ID?.trim();
    const appSecret = process.env.META_APP_SECRET?.trim();
    const loginConfigId = process.env.META_LOGIN_CONFIG_ID?.trim() || '';

    if (!appId || !appSecret) {
      res
        .status(500)
        .type('text/html; charset=utf-8')
        .send(
          renderPopupCallbackHtml(
            { type: 'META_OAUTH_ERROR', message: 'Credenciais Meta ausentes no servidor.' },
            'Credenciais da Meta não configuradas no servidor.',
          ),
        );
      return;
    }

    try {
      const version = getGraphApiVersion();
      const tokenParams = new URLSearchParams({
        client_id: appId,
        client_secret: appSecret,
        redirect_uri: storedState.redirectUri,
        code,
      });

      const tokenResp = await fetch(
        `https://graph.facebook.com/${version}/oauth/access_token?${tokenParams.toString()}`,
      );
      const tokenData = (await tokenResp.json()) as {
        access_token?: string;
        expires_in?: number;
        error?: { message?: string };
      };

      if (!tokenResp.ok || !tokenData.access_token) {
        throw new Error(tokenData.error?.message || 'Não foi possível trocar o código pelo token.');
      }

      // Troca automaticamente o token de curta duração (~1h) por um Token de Longa Duração (60 dias)
      let accessToken = tokenData.access_token;
      let expiresInSeconds =
        typeof tokenData.expires_in === 'number' && tokenData.expires_in > 0
          ? tokenData.expires_in
          : LONG_LIVED_TOKEN_MAX_AGE_SECONDS;

      try {
        const exchangeParams = new URLSearchParams({
          grant_type: 'fb_exchange_token',
          client_id: appId,
          client_secret: appSecret,
          fb_exchange_token: accessToken,
        });
        const longResp = await fetch(
          `https://graph.facebook.com/${version}/oauth/access_token?${exchangeParams.toString()}`,
        );
        if (longResp.ok) {
          const longData = (await longResp.json()) as {
            access_token?: string;
            expires_in?: number;
          };
          if (longData.access_token) {
            accessToken = longData.access_token;
            expiresInSeconds =
              typeof longData.expires_in === 'number' && longData.expires_in > 0
                ? longData.expires_in
                : LONG_LIVED_TOKEN_MAX_AGE_SECONDS;
          }
        }
      } catch {
        // Mantém o token original caso a Meta já tenha emitido token de longa duração
      }

      const tokenExpiresAt = Date.now() + Math.max(expiresInSeconds, 3600) * 1000;
      const discoveredMap = new Map<string, DiscoveredInstagramAccount>();
      const newlyAuthorizedTokens: Record<string, string> = {};

      const registerDiscovered = (
        igId: string,
        username?: string,
        displayName?: string,
        metaPageId = '',
      ) => {
        if (!igId || discoveredMap.has(igId)) return;
        encryptedTokensByIgId.set(igId, encryptAccessToken(accessToken));
        tokenExpiryByIgId.set(igId, tokenExpiresAt);
        newlyAuthorizedTokens[igId] = accessToken;
        const cleanUsername = (username || `ig_${igId.slice(-6)}`).replace(/^@/, '');
        discoveredMap.set(igId, {
          igBusinessAccountId: igId,
          username: cleanUsername,
          displayName: displayName || cleanUsername,
          metaPageId,
          loginConfigId,
        });

        // Assina automaticamente webhooks de comentários e mensagens (best-effort)
        const targetId = metaPageId || igId;
        const subParams = new URLSearchParams({
          subscribed_fields: 'comments,messages',
          access_token: accessToken,
        });
        void fetch(`https://graph.facebook.com/${version}/${targetId}/subscribed_apps`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: subParams.toString(),
        }).catch(() => {
          // Alguns perfis exigem assinatura manual no painel Meta Developers
        });
      };

      // 1. Login Unificado da Meta (sem precisar de Página do Facebook): /me/assigned_instagram_accounts
      try {
        const assignedUrl = new URL(
          `https://graph.facebook.com/${version}/me/assigned_instagram_accounts`,
        );
        assignedUrl.searchParams.set('fields', 'id,username,name');
        assignedUrl.searchParams.set('access_token', accessToken);

        const assignedResp = await fetch(assignedUrl.toString());
        if (assignedResp.ok) {
          const assignedData = (await assignedResp.json()) as {
            data?: Array<{ id?: string; username?: string; name?: string }>;
          };
          for (const ig of assignedData.data ?? []) {
            if (ig.id) {
              registerDiscovered(ig.id, ig.username, ig.name);
            }
          }
        }
      } catch {
        // Segue para os demais métodos de descoberta
      }

      // 2. Contas vinculadas via Página do Facebook: /me/accounts
      try {
        const accountsUrl = new URL(`https://graph.facebook.com/${version}/me/accounts`);
        accountsUrl.searchParams.set(
          'fields',
          'id,name,instagram_business_account{id,username,name}',
        );
        accountsUrl.searchParams.set('access_token', accessToken);

        const accountsResp = await fetch(accountsUrl.toString());
        if (accountsResp.ok) {
          const accountsData = (await accountsResp.json()) as {
            data?: Array<{
              id: string;
              name?: string;
              instagram_business_account?: {
                id: string;
                username?: string;
                name?: string;
              };
            }>;
          };
          for (const page of accountsData.data ?? []) {
            const ig = page.instagram_business_account;
            if (ig?.id) {
              registerDiscovered(ig.id, ig.username, ig.name || page.name, page.id);
            }
          }
        }
      } catch {
        // Segue para fallback
      }

      // 3. Fallback via debug_token granular_scopes (contas selecionadas no fluxo de Login Unificado)
      if (discoveredMap.size === 0) {
        try {
          const debugUrl = new URL(`https://graph.facebook.com/${version}/debug_token`);
          debugUrl.searchParams.set('input_token', accessToken);
          debugUrl.searchParams.set('access_token', `${appId}|${appSecret}`);

          const debugResp = await fetch(debugUrl.toString());
          if (debugResp.ok) {
            const debugData = (await debugResp.json()) as {
              data?: {
                granular_scopes?: Array<{ scope?: string; target_ids?: string[] }>;
              };
            };
            const igTargetIds = new Set<string>();
            for (const item of debugData.data?.granular_scopes ?? []) {
              if (item.scope?.startsWith('instagram_') && Array.isArray(item.target_ids)) {
                for (const id of item.target_ids) {
                  if (id) igTargetIds.add(id);
                }
              }
            }

            for (const targetId of igTargetIds) {
              const igUrl = new URL(`https://graph.facebook.com/${version}/${targetId}`);
              igUrl.searchParams.set('fields', 'id,username,name');
              igUrl.searchParams.set('access_token', accessToken);
              const igResp = await fetch(igUrl.toString());
              if (igResp.ok) {
                const igData = (await igResp.json()) as {
                  id?: string;
                  username?: string;
                  name?: string;
                };
                if (igData.id) {
                  registerDiscovered(igData.id, igData.username, igData.name);
                }
              }
            }
          }
        } catch {
          // Segue para fallback Instagram Graph
        }
      }

      // 4. Fallback direto graph.instagram.com/me (caso o token seja de Instagram Login direto)
      if (discoveredMap.size === 0) {
        try {
          const igMeUrl = new URL(`https://graph.instagram.com/${version}/me`);
          igMeUrl.searchParams.set('fields', 'id,user_id,username,name');
          igMeUrl.searchParams.set('access_token', accessToken);
          const igMeResp = await fetch(igMeUrl.toString());
          if (igMeResp.ok) {
            const igMe = (await igMeResp.json()) as {
              id?: string;
              user_id?: string;
              username?: string;
              name?: string;
            };
            const resolvedId = igMe.user_id || igMe.id;
            if (resolvedId) {
              registerDiscovered(resolvedId, igMe.username, igMe.name);
            }
          }
        } catch {
          // Sem contas retornadas
        }
      }

      const discovered = Array.from(discoveredMap.values());

      // Persiste o token de 60 dias em cookie HttpOnly criptografado (AES-256-GCM)
      // E também no cofre em nuvem (Upstash Redis) para webhooks 24h sem navegador aberto
      if (Object.keys(newlyAuthorizedTokens).length > 0) {
        const existingCookies = parseCookies(req.header('cookie'));
        const existingVault = existingCookies[META_VAULT_COOKIE_NAME]
          ? decodeVaultCookie(existingCookies[META_VAULT_COOKIE_NAME])
          : null;
        const mergedTokens: Record<string, string> = {
          ...(existingVault?.tokens ?? {}),
          ...newlyAuthorizedTokens,
        };
        const vaultPayload: EncryptedVaultPayload = {
          v: 1,
          expiresAt: tokenExpiresAt,
          tokens: mergedTokens,
        };
        const encodedVault = encodeVaultCookie(vaultPayload);
        if (encodedVault.length <= MAX_VAULT_COOKIE_BYTES) {
          const maxAgeSec = Math.min(
            Math.max(Math.floor((tokenExpiresAt - Date.now()) / 1000), 3600),
            LONG_LIVED_TOKEN_MAX_AGE_SECONDS,
          );
          res.setHeader('Set-Cookie', buildVaultSetCookieHeader(encodedVault, maxAgeSec));
        }

        const existingCloudTokens = (await cloudStateStore.loadMetaTokens()) ?? {};
        const nextCloudTokens: Record<string, PersistedMetaTokenEntry> = {
          ...existingCloudTokens,
        };
        for (const [igId, tok] of Object.entries(newlyAuthorizedTokens)) {
          nextCloudTokens[igId] = { token: tok, expiresAt: tokenExpiresAt };
        }
        await cloudStateStore.saveMetaTokens(nextCloudTokens);
      }

      res
        .status(200)
        .type('text/html; charset=utf-8')
        .send(
          renderPopupCallbackHtml(
            {
              type: 'META_OAUTH_SUCCESS',
              accounts: discovered,
              sessionExpiresAt: new Date(tokenExpiresAt).toISOString(),
            },
            discovered.length > 0
              ? 'Conta do Instagram conectada com sucesso (sessão de longa duração de 60 dias ativada)! Esta janela será fechada.'
              : 'Autenticação concluída, mas nenhuma conta Instagram Profissional foi selecionada ou autorizada no popup da Meta.',
          ),
        );
    } catch (error) {
      console.error('Meta OAuth callback error:', error);
      const message =
        error instanceof Error ? error.message : 'Erro ao concluir autenticação com a Meta.';
      res
        .status(200)
        .type('text/html; charset=utf-8')
        .send(
          renderPopupCallbackHtml(
            { type: 'META_OAUTH_ERROR', message },
            `Falha na autenticação: ${message}`,
          ),
        );
    }
  };

  router.get(['/auth/meta/callback', '/auth/meta/callback/'], (req, res) => {
    void handleMetaCallback(req, res);
  });

  // Lista postagens e Reels reais da conta conectada via OAuth (token permanece apenas no servidor)
  router.get('/instagram/media', async (req: Request, res: Response) => {
    const rawIgId =
      typeof req.query.igBusinessAccountId === 'string'
        ? req.query.igBusinessAccountId.trim()
        : '';

    if (!rawIgId || !/^[a-zA-Z0-9_-]{1,64}$/.test(rawIgId)) {
      res.status(400).json({ error: 'igBusinessAccountId inválido.' });
      return;
    }

    await ensureCloudMetaTokensHydrated();
    const accessToken = getServerAccessTokenForIg(rawIgId);
    if (!accessToken) {
      const malformedEnv = hasMalformedEnvInstagramToken();
      res.json({
        source: malformedEnv ? 'error' : 'no_token',
        posts: [],
        error: malformedEnv
          ? 'O valor salvo em META_INSTAGRAM_ACCESS_TOKEN no servidor não é um token válido da Meta (precisa ser o código longo começando com IG... ou EAA..., sem espaços). Atualize ou remova essa variável na Vercel e reconecte via OAuth.'
          : undefined,
        message: malformedEnv
          ? 'O valor salvo em META_INSTAGRAM_ACCESS_TOKEN no servidor não é um token válido da Meta (precisa ser o código longo começando com IG... ou EAA..., sem espaços). Atualize ou remova essa variável na Vercel e reconecte via OAuth.'
          : 'Token OAuth ao vivo não está em sessão neste servidor. Reconecte via OAuth da Meta ou configure META_INSTAGRAM_ACCESS_TOKEN no servidor para listar seus posts automaticamente.',
      });
      return;
    }

    try {
      const version = getGraphApiVersion();
      const fullFields = 'id,caption,media_type,media_url,thumbnail_url,permalink,timestamp';
      const basicFields = 'id,caption,media_type,permalink,timestamp';
      const isIgToken = accessToken.startsWith('IG');
      let lastMetaError = '';

      type RawMetaPost = {
        id?: string;
        caption?: string;
        media_type?: string;
        media_url?: string;
        thumbnail_url?: string;
        permalink?: string;
        timestamp?: string;
      };

      const fetchMediaFrom = async (
        baseUrl: string,
        fields: string,
      ): Promise<RawMetaPost[] | null> => {
        try {
          const url = new URL(baseUrl);
          url.searchParams.set('fields', fields);
          url.searchParams.set('limit', '24');
          url.searchParams.set('access_token', accessToken);
          const resp = await fetch(url.toString());
          const json = (await resp.json().catch(() => ({}))) as {
            data?: RawMetaPost[];
            error?: { message?: string; code?: number };
          };
          if (resp.ok && Array.isArray(json.data)) {
            return json.data;
          }
          if (json.error?.message) {
            lastMetaError = json.error.message;
          }
          return null;
        } catch {
          return null;
        }
      };

      const candidateUrls = isIgToken
        ? [
            `https://graph.instagram.com/${version}/me/media`,
            `https://graph.instagram.com/me/media`,
            `https://graph.instagram.com/${version}/${rawIgId}/media`,
            `https://graph.facebook.com/${version}/${rawIgId}/media`,
          ]
        : [
            `https://graph.facebook.com/${version}/${rawIgId}/media`,
            `https://graph.instagram.com/${version}/me/media`,
            `https://graph.instagram.com/me/media`,
          ];

      let rawPosts: RawMetaPost[] | null = null;
      for (const endpoint of candidateUrls) {
        rawPosts = await fetchMediaFrom(endpoint, fullFields);
        if (rawPosts) break;
      }

      if (!rawPosts) {
        for (const endpoint of candidateUrls.slice(0, 2)) {
          rawPosts = await fetchMediaFrom(endpoint, basicFields);
          if (rawPosts) break;
        }
      }

      if (!rawPosts) {
        const detail = lastMetaError ? ` Detalhe da Meta: ${lastMetaError}` : '';
        res.status(502).json({
          source: 'error',
          posts: [],
          error: `A Meta não retornou as publicações desta conta.${detail} Tente reconectar via OAuth ou atualizar o token META_INSTAGRAM_ACCESS_TOKEN.`,
        });
        return;
      }

      const posts = rawPosts
        .filter((p) => Boolean(p.id))
        .map((p) => ({
          id: p.id as string,
          caption: (p.caption || 'Publicação sem legenda').slice(0, 220),
          mediaType: p.media_type || 'IMAGE',
          thumbnailUrl: p.thumbnail_url || p.media_url || '',
          permalink: p.permalink || '',
          timestamp: p.timestamp || '',
        }));

      res.json({ source: 'meta_live', posts });
    } catch (error) {
      console.error('Instagram media fetch error:', error);
      res.status(500).json({
        source: 'error',
        posts: [],
        error: 'Erro ao consultar as postagens da conta na API da Meta.',
      });
    }
  });

  // Lista Stories ativos (últimas 24h) da conta conectada para vincular automações de Stories
  router.get('/instagram/stories', async (req: Request, res: Response) => {
    const rawIgId =
      typeof req.query.igBusinessAccountId === 'string'
        ? req.query.igBusinessAccountId.trim()
        : '';

    if (!rawIgId || !/^[a-zA-Z0-9_-]{1,64}$/.test(rawIgId)) {
      res.status(400).json({ error: 'igBusinessAccountId inválido.' });
      return;
    }

    await ensureCloudMetaTokensHydrated();
    const accessToken = getServerAccessTokenForIg(rawIgId);
    if (!accessToken) {
      const malformedEnv = hasMalformedEnvInstagramToken();
      res.json({
        source: malformedEnv ? 'error' : 'no_token',
        stories: [],
        message: malformedEnv
          ? 'O valor salvo em META_INSTAGRAM_ACCESS_TOKEN no servidor está em formato inválido. Atualize com o token longo (IG... / EAA...) da Meta ou remova a variável na Vercel.'
          : 'Token OAuth/Meta não configurado neste servidor. Use "Todos os Stories" para responder automaticamente a qualquer Story publicado!',
      });
      return;
    }

    try {
      const version = getGraphApiVersion();
      const fields = 'id,caption,media_type,media_url,thumbnail_url,permalink,timestamp';

      const fetchStoriesFrom = async (baseUrl: string) => {
        const url = new URL(baseUrl);
        url.searchParams.set('fields', fields);
        url.searchParams.set('limit', '20');
        url.searchParams.set('access_token', accessToken);
        const resp = await fetch(url.toString());
        if (!resp.ok) return null;
        const json = (await resp.json()) as {
          data?: Array<{
            id?: string;
            caption?: string;
            media_type?: string;
            media_url?: string;
            thumbnail_url?: string;
            permalink?: string;
            timestamp?: string;
          }>;
        };
        return json.data ?? [];
      };

      const isIgToken = accessToken.startsWith('IG');
      let rawStories = isIgToken
        ? await fetchStoriesFrom(`https://graph.instagram.com/${version}/me/stories`)
        : await fetchStoriesFrom(`https://graph.facebook.com/${version}/${rawIgId}/stories`);

      if (!rawStories) {
        rawStories = isIgToken
          ? await fetchStoriesFrom(`https://graph.facebook.com/${version}/${rawIgId}/stories`)
          : await fetchStoriesFrom(`https://graph.instagram.com/${version}/me/stories`);
      }

      if (!rawStories) {
        res.json({ source: 'meta_live', stories: [] });
        return;
      }

      const stories = rawStories
        .filter((s) => Boolean(s.id))
        .map((s) => ({
          id: s.id as string,
          caption: (s.caption || 'Story ativo (24h)').slice(0, 220),
          mediaType: s.media_type || 'IMAGE',
          thumbnailUrl: s.thumbnail_url || s.media_url || '',
          permalink: s.permalink || '',
          timestamp: s.timestamp || '',
        }));

      res.json({ source: 'meta_live', stories });
    } catch (error) {
      console.error('Instagram stories fetch error:', error);
      res.status(500).json({ source: 'error', stories: [] });
    }
  });

  // Publica uma foto ou Reel diretamente na conta conectada via Meta Graph API (2 etapas: container + publish)
  router.post('/instagram/publish', async (req: Request, res: Response) => {
    if (!isSameOriginMutation(req)) {
      res.status(403).json({ error: 'Origem não autorizada para publicação.' });
      return;
    }

    const body = (req.body ?? {}) as {
      igBusinessAccountId?: unknown;
      mediaType?: unknown;
      mediaUrl?: unknown;
      caption?: unknown;
    };

    const rawIgId =
      typeof body.igBusinessAccountId === 'string' ? body.igBusinessAccountId.trim() : '';
    const mediaType = body.mediaType === 'REELS' ? 'REELS' : 'IMAGE';
    const rawMediaUrl = typeof body.mediaUrl === 'string' ? body.mediaUrl.trim() : '';
    const caption = typeof body.caption === 'string' ? body.caption.trim().slice(0, 2200) : '';

    if (!rawIgId || !/^[a-zA-Z0-9_-]{1,64}$/.test(rawIgId)) {
      res.status(400).json({ error: 'Conta do Instagram inválida.' });
      return;
    }

    if (!rawMediaUrl) {
      res.status(400).json({ error: 'Informe a URL pública (https://) da imagem ou vídeo.' });
      return;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawMediaUrl);
    } catch {
      res.status(400).json({ error: 'URL de mídia inválida. Use um link completo começando com https://.' });
      return;
    }

    const host = parsedUrl.hostname.toLowerCase();
    const isBlockedHost =
      parsedUrl.protocol !== 'https:' ||
      host === 'localhost' ||
      host.endsWith('.local') ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host === '::1' ||
      host === '0.0.0.0';

    if (isBlockedHost) {
      res.status(400).json({
        error: 'Use uma URL pública HTTPS acessível pela Meta para publicar no Instagram.',
      });
      return;
    }

    const accessToken = getServerAccessTokenForIg(rawIgId);
    if (!accessToken) {
      res.json({
        mode: 'sandbox_draft',
        post: {
          id: `draft_${Date.now()}`,
          caption: caption || 'Nova publicação criada no FluxGram',
          mediaType,
          thumbnailUrl: mediaType === 'IMAGE' ? parsedUrl.toString() : '',
          permalink: parsedUrl.toString(),
          timestamp: new Date().toISOString(),
        },
        message:
          'Post salvo como rascunho vinculado à automação (modo Sandbox). Para publicar no feed real do Instagram, conecte sua conta via OAuth da Meta ou configure META_INSTAGRAM_ACCESS_TOKEN no servidor.',
      });
      return;
    }

    try {
      const version = getGraphApiVersion();
      const isIgToken = accessToken.startsWith('IG');
      const graphHost = isIgToken ? 'https://graph.instagram.com' : 'https://graph.facebook.com';
      const targetNode = isIgToken ? 'me' : rawIgId;

      const createPayload = new URLSearchParams({
        caption,
        access_token: accessToken,
      });

      if (mediaType === 'REELS') {
        createPayload.set('media_type', 'REELS');
        createPayload.set('video_url', parsedUrl.toString());
      } else {
        createPayload.set('image_url', parsedUrl.toString());
      }

      const containerResp = await fetch(`${graphHost}/${version}/${targetNode}/media`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: createPayload.toString(),
      });
      const containerData = (await containerResp.json()) as {
        id?: string;
        error?: { message?: string };
      };

      if (!containerResp.ok || !containerData.id) {
        res.status(502).json({
          error:
            containerData.error?.message ||
            'A Meta recusou a criação da mídia. Verifique se a permissão instagram_content_publish está ativa e se o link é direto para imagem JPG/PNG ou vídeo MP4.',
        });
        return;
      }

      const publishPayload = new URLSearchParams({
        creation_id: containerData.id,
        access_token: accessToken,
      });

      const publishResp = await fetch(`${graphHost}/${version}/${targetNode}/media_publish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: publishPayload.toString(),
      });
      const publishData = (await publishResp.json()) as {
        id?: string;
        error?: { message?: string };
      };

      if (!publishResp.ok || !publishData.id) {
        res.status(502).json({
          error:
            publishData.error?.message ||
            'Mídia enviada para a Meta, mas falhou ao publicar no feed (para Reels, aguarde alguns segundos se o vídeo for grande).',
        });
        return;
      }

      res.json({
        mode: 'meta_live',
        post: {
          id: publishData.id,
          caption: caption || 'Publicação criada via FluxGram',
          mediaType,
          thumbnailUrl: mediaType === 'IMAGE' ? parsedUrl.toString() : '',
          permalink: '',
          timestamp: new Date().toISOString(),
        },
        message: 'Post publicado no Instagram e vinculado automaticamente ao fluxo!',
      });
    } catch (error) {
      console.error('Instagram publish error:', error);
      res.status(500).json({
        error: 'Erro ao tentar publicar a postagem na API da Meta.',
      });
    }
  });

  return router;
}
