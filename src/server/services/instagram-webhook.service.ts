import crypto from 'node:crypto';
import type {
  MetaInstagramWebhookPayload,
  NormalizedIncomingComment,
  NormalizedIncomingDM,
  WebhookAuditEvent,
} from '../types/meta-webhook.ts';

const MAX_AUDIT_EVENTS = 50;
const MAX_PROCESSED_MIDS = 500;

export interface ChallengeValidationResult {
  valid: boolean;
  challenge?: string;
  reason?: string;
}

export interface ExtractionResult {
  messages: NormalizedIncomingDM[];
  comments: NormalizedIncomingComment[];
  ignoredEchoCount: number;
  ignoredDuplicateCount: number;
  ignoredNonTextCount: number;
}

/**
 * Compara duas strings em tempo constante para mitigar ataques de temporização.
 */
export function safeStringEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Valida o handshake inicial (GET) enviado pela Meta ao cadastrar a URL do Webhook.
 */
export function verifyMetaChallenge(
  mode: unknown,
  token: unknown,
  challenge: unknown,
  expectedVerifyToken: string,
): ChallengeValidationResult {
  if (typeof mode !== 'string' || typeof token !== 'string' || typeof challenge !== 'string') {
    return {
      valid: false,
      reason: 'Parâmetros obrigatórios hub.mode, hub.verify_token ou hub.challenge ausentes.',
    };
  }

  if (mode !== 'subscribe') {
    return {
      valid: false,
      reason: `hub.mode inválido ("${mode}"). Esperado "subscribe".`,
    };
  }

  if (!expectedVerifyToken || !safeStringEquals(token, expectedVerifyToken)) {
    return {
      valid: false,
      reason: 'hub.verify_token não corresponde ao token configurado no servidor.',
    };
  }

  return {
    valid: true,
    challenge,
  };
}

/**
 * Calcula a assinatura HMAC-SHA256 no formato esperado pela Meta ("sha256=<hex>").
 */
export function computeMetaSignature(rawBody: Buffer, appSecret: string): string {
  const digest = crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  return `sha256=${digest}`;
}

/**
 * Valida o cabeçalho X-Hub-Signature-256 usando o rawBody exato da requisição HTTP.
 */
export function verifyMetaSignature(
  rawBody: Buffer | undefined,
  signatureHeader: string | undefined,
  appSecret: string,
): boolean {
  if (!rawBody || !signatureHeader || !appSecret) {
    return false;
  }

  if (!signatureHeader.startsWith('sha256=')) {
    return false;
  }

  const expectedSignature = computeMetaSignature(rawBody, appSecret);
  return safeStringEquals(signatureHeader, expectedSignature);
}

export class InstagramWebhookService {
  private readonly auditLog: WebhookAuditEvent[] = [];
  private readonly processedMessageIds = new Set<string>();
  private readonly processedOrder: string[] = [];

  extractDirectMessages(
    payload: MetaInstagramWebhookPayload,
    source: 'live_meta' | 'webhook_lab' = 'live_meta',
  ): ExtractionResult {
    const messages: NormalizedIncomingDM[] = [];
    const comments: NormalizedIncomingComment[] = [];
    let ignoredEchoCount = 0;
    let ignoredDuplicateCount = 0;
    let ignoredNonTextCount = 0;

    if (payload.object !== 'instagram' || !Array.isArray(payload.entry)) {
      return { messages, comments, ignoredEchoCount, ignoredDuplicateCount, ignoredNonTextCount };
    }

    for (const entry of payload.entry) {
      // 1. Direct Messages, Respostas de Stories e Menções em Stories (entry[].messaging[])
      if (Array.isArray(entry.messaging)) {
        for (const event of entry.messaging) {
          const msg = event.message;
          if (!msg) {
            ignoredNonTextCount += 1;
            continue;
          }

          if (msg.is_echo) {
            ignoredEchoCount += 1;
            continue;
          }

          if (msg.is_deleted) {
            ignoredNonTextCount += 1;
            continue;
          }

          const storyReplyMeta = msg.reply_to?.story;
          const storyMentionAttachment = Array.isArray(msg.attachments)
            ? msg.attachments.find((att) => att.type === 'story_mention')
            : undefined;
          const isStoryReply = Boolean(storyReplyMeta);
          const isStoryMention = Boolean(storyMentionAttachment);

          const rawText = typeof msg.text === 'string' ? msg.text.trim() : '';
          const effectiveText =
            rawText || (isStoryMention ? '[menção no story]' : isStoryReply ? '[reação no story]' : '');

          if (!effectiveText) {
            ignoredNonTextCount += 1;
            continue;
          }

          if (this.processedMessageIds.has(msg.mid)) {
            ignoredDuplicateCount += 1;
            continue;
          }

          this.markMessageProcessed(msg.mid);

          messages.push({
            messageId: msg.mid,
            instagramAccountId: entry.id,
            senderIgsid: event.sender?.id ?? 'unknown',
            recipientIgsid: event.recipient?.id ?? entry.id,
            text: effectiveText,
            isStoryReply,
            isStoryMention,
            storyId: storyReplyMeta?.id?.trim() || undefined,
            storyUrl:
              storyReplyMeta?.url?.trim() || storyMentionAttachment?.payload?.url?.trim() || undefined,
            receivedAt: new Date(
              typeof event.timestamp === 'number' ? event.timestamp : Date.now(),
            ).toISOString(),
            source,
          });
        }
      }

      // 2. Comentários em Posts e Reels (entry[].changes[] com field === 'comments')
      if (Array.isArray(entry.changes)) {
        for (const change of entry.changes) {
          if (change.field !== 'comments' || !change.value) {
            continue;
          }
          const val = change.value;
          const commentId = val.id?.trim();
          const text = typeof val.text === 'string' ? val.text.trim() : '';

          if (!commentId || !text) {
            ignoredNonTextCount += 1;
            continue;
          }

          // Evita responder ao próprio comentário da conta dona do perfil
          if (val.from?.id && val.from.id === entry.id) {
            ignoredEchoCount += 1;
            continue;
          }

          const dedupeKey = `comment:${commentId}`;
          if (this.processedMessageIds.has(dedupeKey)) {
            ignoredDuplicateCount += 1;
            continue;
          }

          this.markMessageProcessed(dedupeKey);

          comments.push({
            commentId,
            instagramAccountId: entry.id,
            mediaId: val.media?.id ?? '',
            senderId: val.from?.id ?? 'unknown',
            senderUsername: val.from?.username ?? 'usuario_instagram',
            text,
            receivedAt: new Date(
              typeof entry.time === 'number'
                ? entry.time < 1e12
                  ? entry.time * 1000
                  : entry.time
                : Date.now(),
            ).toISOString(),
            source,
          });
        }
      }
    }

    return { messages, comments, ignoredEchoCount, ignoredDuplicateCount, ignoredNonTextCount };
  }

  recordAuditEvent(event: Omit<WebhookAuditEvent, 'id' | 'receivedAt'>): WebhookAuditEvent {
    const fullEvent: WebhookAuditEvent = {
      ...event,
      id: crypto.randomUUID(),
      receivedAt: new Date().toISOString(),
    };

    this.auditLog.unshift(fullEvent);
    if (this.auditLog.length > MAX_AUDIT_EVENTS) {
      this.auditLog.length = MAX_AUDIT_EVENTS;
    }
    return fullEvent;
  }

  getAuditEvents(): WebhookAuditEvent[] {
    return [...this.auditLog];
  }

  clearAuditEvents(): void {
    this.auditLog.length = 0;
    this.processedMessageIds.clear();
    this.processedOrder.length = 0;
  }

  private markMessageProcessed(mid: string): void {
    this.processedMessageIds.add(mid);
    this.processedOrder.push(mid);

    if (this.processedOrder.length > MAX_PROCESSED_MIDS) {
      const oldest = this.processedOrder.shift();
      if (oldest) {
        this.processedMessageIds.delete(oldest);
      }
    }
  }
}

export const instagramWebhookService = new InstagramWebhookService();
