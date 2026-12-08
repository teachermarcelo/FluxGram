import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';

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

const pendingStates = new Map<string, PendingOAuthState>();
const encryptedTokensByIgId = new Map<string, EncryptedTokenRecord>();

// Chave efêmera em memória caso TOKEN_ENCRYPTION_KEY ainda não esteja configurada no ambiente
const EPHEMERAL_ENCRYPTION_KEY = crypto.randomBytes(32);

function getEncryptionKey(): Buffer {
  const configured = process.env.TOKEN_ENCRYPTION_KEY?.trim();
  if (configured && /^[a-fA-F0-9]{64}$/.test(configured)) {
    return Buffer.from(configured, 'hex');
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

function getGraphApiVersion(): string {
  const version = process.env.META_GRAPH_API_VERSION?.trim() || 'v21.0';
  return /^v\d+\.\d+$/.test(version) ? version : 'v21.0';
}

function getBaseAppUrl(): string {
  const raw = process.env.APP_URL?.trim();
  if (raw && /^https?:\/\//i.test(raw)) {
    return raw.replace(/\/+$/, '');
  }
  return 'http://localhost:3000';
}

function getMetaRedirectUri(): string {
  return `${getBaseAppUrl()}/api/auth/meta/callback`;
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

  router.get('/auth/meta/status', (_req: Request, res: Response) => {
    res.json({
      metaAppIdConfigured: Boolean(process.env.META_APP_ID?.trim()),
      metaAppSecretConfigured: Boolean(process.env.META_APP_SECRET?.trim()),
      metaLoginConfigIdConfigured: Boolean(process.env.META_LOGIN_CONFIG_ID?.trim()),
      graphApiVersion: getGraphApiVersion(),
      redirectUri: getMetaRedirectUri(),
      storedServerTokensCount: encryptedTokensByIgId.size,
    });
  });

  router.get('/auth/meta/url', (_req: Request, res: Response) => {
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
    const state = crypto.randomBytes(24).toString('hex');
    const redirectUri = getMetaRedirectUri();
    pendingStates.set(state, { createdAt: Date.now(), redirectUri });

    const params = new URLSearchParams({
      client_id: appId,
      redirect_uri: redirectUri,
      response_type: 'code',
      state,
    });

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

    const storedState = pendingStates.get(state);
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
        error?: { message?: string };
      };

      if (!tokenResp.ok || !tokenData.access_token) {
        throw new Error(tokenData.error?.message || 'Não foi possível trocar o código pelo token.');
      }

      const accessToken = tokenData.access_token;
      const discoveredMap = new Map<string, DiscoveredInstagramAccount>();

      const registerDiscovered = (
        igId: string,
        username?: string,
        displayName?: string,
        metaPageId = '',
      ) => {
        if (!igId || discoveredMap.has(igId)) return;
        encryptedTokensByIgId.set(igId, encryptAccessToken(accessToken));
        const cleanUsername = (username || `ig_${igId.slice(-6)}`).replace(/^@/, '');
        discoveredMap.set(igId, {
          igBusinessAccountId: igId,
          username: cleanUsername,
          displayName: displayName || cleanUsername,
          metaPageId,
          loginConfigId,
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

      res
        .status(200)
        .type('text/html; charset=utf-8')
        .send(
          renderPopupCallbackHtml(
            {
              type: 'META_OAUTH_SUCCESS',
              accounts: discovered,
            },
            discovered.length > 0
              ? 'Conta do Instagram conectada com sucesso! Esta janela será fechada.'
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

  return router;
}
