import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export interface PersistedMetaTokenEntry {
  token: string;
  expiresAt: number;
}

export interface PersistedAutomationSnapshot {
  workflows: unknown[];
  agents: unknown[];
  lastSyncedAt: string;
}

export interface PersistedRuntimeEvents {
  capturedLeads: unknown[];
  executions: unknown[];
  updatedAt: string;
}

export interface CloudStoreStatus {
  configured: boolean;
  provider: 'upstash_redis' | 'local_cache';
  lastPersistedAt: string | null;
}

const REDIS_KEY_AUTOMATION = 'fluxgram:v1:automation_state';
const REDIS_KEY_META_TOKENS = 'fluxgram:v1:meta_tokens';
const REDIS_KEY_RUNTIME_EVENTS = 'fluxgram:v1:runtime_events';
const LOCAL_CACHE_PATH = path.join(os.tmpdir(), 'fluxgram-24h-runtime-cache.enc');
const REDIS_TIMEOUT_MS = 2500;

const EPHEMERAL_FALLBACK_KEY = crypto.randomBytes(32);

function getStoreEncryptionKey(): Buffer {
  const configured = process.env.TOKEN_ENCRYPTION_KEY?.trim();
  if (configured && /^[a-fA-F0-9]{64}$/.test(configured)) {
    return Buffer.from(configured, 'hex');
  }
  const appSecret = process.env.META_APP_SECRET?.trim();
  if (appSecret && appSecret.length >= 16) {
    return crypto.createHmac('sha256', 'fluxgram-24h-cloud-store-v1').update(appSecret).digest();
  }
  return EPHEMERAL_FALLBACK_KEY;
}

function encryptPayload(data: unknown): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getStoreEncryptionKey(), iv);
  const json = JSON.stringify(data);
  const ciphertext = Buffer.concat([cipher.update(json, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1.${iv.toString('hex')}.${authTag.toString('hex')}.${ciphertext.toString('base64')}`;
}

function decryptPayload<T>(encoded: string): T | null {
  if (!encoded || typeof encoded !== 'string') return null;
  const parts = encoded.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') return null;
  const [, ivHex, tagHex, bodyB64] = parts;
  if (!/^[a-f0-9]{24}$/i.test(ivHex) || !/^[a-f0-9]{32}$/i.test(tagHex)) return null;
  try {
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      getStoreEncryptionKey(),
      Buffer.from(ivHex, 'hex'),
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(bodyB64, 'base64')),
      decipher.final(),
    ]).toString('utf8');
    return JSON.parse(plain) as T;
  } catch {
    return null;
  }
}

interface RedisRestConfig {
  url: string;
  token: string;
}

function getRedisRestConfig(): RedisRestConfig | null {
  const rawUrl = (
    process.env.KV_REST_API_URL?.trim() ||
    process.env.UPSTASH_REDIS_REST_URL?.trim() ||
    ''
  ).replace(/^["']+|["']+$/g, '');
  const rawToken = (
    process.env.KV_REST_API_TOKEN?.trim() ||
    process.env.UPSTASH_REDIS_REST_TOKEN?.trim() ||
    ''
  ).replace(/^["']+|["']+$/g, '');

  if (!rawUrl || !rawToken) return null;

  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    const isBlocked =
      parsed.protocol !== 'https:' ||
      host === 'localhost' ||
      host.endsWith('.local') ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host === '::1' ||
      host === '0.0.0.0';
    if (isBlocked) return null;
    return { url: parsed.toString().replace(/\/+$/, ''), token: rawToken };
  } catch {
    return null;
  }
}

async function redisCommand(command: string[]): Promise<unknown> {
  const cfg = getRedisRestConfig();
  if (!cfg) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REDIS_TIMEOUT_MS);
  try {
    const resp = await fetch(cfg.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(command),
      signal: controller.signal,
    });
    if (!resp.ok) return null;
    const json = (await resp.json()) as { result?: unknown };
    return json.result ?? null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

interface LocalCacheBundle {
  automation?: PersistedAutomationSnapshot;
  metaTokens?: Record<string, PersistedMetaTokenEntry>;
  runtimeEvents?: PersistedRuntimeEvents;
}

async function readLocalBundle(): Promise<LocalCacheBundle> {
  try {
    const raw = await fs.readFile(LOCAL_CACHE_PATH, 'utf8');
    return decryptPayload<LocalCacheBundle>(raw.trim()) ?? {};
  } catch {
    return {};
  }
}

async function writeLocalBundle(patch: Partial<LocalCacheBundle>): Promise<void> {
  try {
    const current = await readLocalBundle();
    const next: LocalCacheBundle = { ...current, ...patch };
    await fs.writeFile(LOCAL_CACHE_PATH, encryptPayload(next), { mode: 0o600 });
  } catch {
    // Em ambientes read-only ignora escrita em disco
  }
}

class CloudStateStoreService {
  private lastPersistedAt: string | null = null;

  isCloudConfigured(): boolean {
    return getRedisRestConfig() !== null;
  }

  getStatus(): CloudStoreStatus {
    const configured = this.isCloudConfigured();
    return {
      configured,
      provider: configured ? 'upstash_redis' : 'local_cache',
      lastPersistedAt: this.lastPersistedAt,
    };
  }

  async saveAutomationSnapshot(snapshot: PersistedAutomationSnapshot): Promise<boolean> {
    this.lastPersistedAt = new Date().toISOString();
    if (this.isCloudConfigured()) {
      const encoded = encryptPayload(snapshot);
      const res = await redisCommand(['SET', REDIS_KEY_AUTOMATION, encoded]);
      if (res !== null) return true;
    }
    await writeLocalBundle({ automation: snapshot });
    return false;
  }

  async loadAutomationSnapshot(): Promise<PersistedAutomationSnapshot | null> {
    if (this.isCloudConfigured()) {
      const raw = await redisCommand(['GET', REDIS_KEY_AUTOMATION]);
      if (typeof raw === 'string') {
        return decryptPayload<PersistedAutomationSnapshot>(raw);
      }
    }
    const local = await readLocalBundle();
    return local.automation ?? null;
  }

  async saveMetaTokens(tokens: Record<string, PersistedMetaTokenEntry>): Promise<boolean> {
    this.lastPersistedAt = new Date().toISOString();
    if (this.isCloudConfigured()) {
      const encoded = encryptPayload(tokens);
      const res = await redisCommand(['SET', REDIS_KEY_META_TOKENS, encoded]);
      if (res !== null) return true;
    }
    await writeLocalBundle({ metaTokens: tokens });
    return false;
  }

  async loadMetaTokens(): Promise<Record<string, PersistedMetaTokenEntry> | null> {
    if (this.isCloudConfigured()) {
      const raw = await redisCommand(['GET', REDIS_KEY_META_TOKENS]);
      if (typeof raw === 'string') {
        return decryptPayload<Record<string, PersistedMetaTokenEntry>>(raw);
      }
    }
    const local = await readLocalBundle();
    return local.metaTokens ?? null;
  }

  async saveRuntimeEvents(events: PersistedRuntimeEvents): Promise<boolean> {
    this.lastPersistedAt = new Date().toISOString();
    if (this.isCloudConfigured()) {
      const encoded = encryptPayload(events);
      const res = await redisCommand(['SET', REDIS_KEY_RUNTIME_EVENTS, encoded]);
      if (res !== null) return true;
    }
    await writeLocalBundle({ runtimeEvents: events });
    return false;
  }

  async loadRuntimeEvents(): Promise<PersistedRuntimeEvents | null> {
    if (this.isCloudConfigured()) {
      const raw = await redisCommand(['GET', REDIS_KEY_RUNTIME_EVENTS]);
      if (typeof raw === 'string') {
        return decryptPayload<PersistedRuntimeEvents>(raw);
      }
    }
    const local = await readLocalBundle();
    return local.runtimeEvents ?? null;
  }
}

export const cloudStateStore = new CloudStateStoreService();
