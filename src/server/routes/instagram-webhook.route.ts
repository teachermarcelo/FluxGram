import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import {
  computeMetaSignature,
  instagramWebhookService,
  verifyMetaChallenge,
  verifyMetaSignature,
} from '../services/instagram-webhook.service.ts';
import type { MetaInstagramWebhookPayload, WebhookLogStatus } from '../types/meta-webhook.ts';

export interface RawBodyRequest extends Request {
  rawBody?: Buffer;
}

// Fallback efêmero apenas em memória para testes locais no Webhook Lab caso as variáveis .env não estejam preenchidas.
// Nunca exposto ao cliente e nunca gravado em disco.
const EPHEMERAL_LAB_VERIFY_TOKEN = crypto.randomBytes(24).toString('hex');
const EPHEMERAL_LAB_APP_SECRET = crypto.randomBytes(32).toString('hex');

function getRuntimeVerifyToken(): string {
  return process.env.META_WEBHOOK_VERIFY_TOKEN?.trim() || EPHEMERAL_LAB_VERIFY_TOKEN;
}

function getRuntimeAppSecret(): string {
  return process.env.META_APP_SECRET?.trim() || EPHEMERAL_LAB_APP_SECRET;
}

/**
 * Dispatcher assíncrono chamado após responder 200 OK à Meta.
 * Na Etapa 2/3, este gancho consultará os workflows ativos no PostgreSQL e acionará a OpenAI.
 */
async function dispatchIncomingDirectMessages(
  payload: MetaInstagramWebhookPayload,
  source: 'live_meta' | 'webhook_lab',
) {
  const extraction = instagramWebhookService.extractDirectMessages(payload, source);

  let status: WebhookLogStatus = 'ignored_non_text';
  let summary = 'Evento recebido sem mensagens de texto processáveis.';

  if (extraction.messages.length > 0) {
    status = 'processed';
    const preview = extraction.messages[0].text.slice(0, 72);
    summary = `${extraction.messages.length} DM(s) extraída(s) de ${extraction.messages[0].senderIgsid}: "${preview}"`;
  } else if (extraction.ignoredEchoCount > 0) {
    status = 'ignored_echo';
    summary = 'Mensagem ignorada (is_echo: true) para evitar loop infinito de resposta.';
  } else if (extraction.ignoredDuplicateCount > 0) {
    status = 'ignored_duplicate';
    summary = 'Evento duplicado ignorado via controle de idempotência (mid já processado).';
  }

  const auditEntry = instagramWebhookService.recordAuditEvent({
    method: 'POST',
    path: '/api/webhooks/instagram',
    httpStatus: 200,
    status,
    summary,
    signatureValid: true,
    normalizedMessages: extraction.messages,
    rawPayload: payload,
  });

  return { extraction, auditEntry };
}

export function createInstagramWebhookRouter(): Router {
  const router = Router();

  /**
   * 1. GET /api/webhooks/instagram
   * Handshake oficial de verificação da Meta (hub.mode, hub.verify_token, hub.challenge).
   */
  router.get('/webhooks/instagram', (req: Request, res: Response) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];

    const result = verifyMetaChallenge(mode, token, challenge, getRuntimeVerifyToken());

    if (!result.valid || !result.challenge) {
      instagramWebhookService.recordAuditEvent({
        method: 'GET',
        path: '/api/webhooks/instagram',
        httpStatus: 403,
        status: 'challenge_rejected',
        summary: result.reason ?? 'Falha na validação do hub.verify_token.',
        normalizedMessages: [],
        rawPayload: {
          'hub.mode': typeof mode === 'string' ? mode : null,
          'hub.challenge': typeof challenge === 'string' ? challenge : null,
          tokenProvided: typeof token === 'string' && token.length > 0,
        },
      });
      res.status(403).type('text/plain').send('Forbidden');
      return;
    }

    instagramWebhookService.recordAuditEvent({
      method: 'GET',
      path: '/api/webhooks/instagram',
      httpStatus: 200,
      status: 'challenge_verified',
      summary: `Handshake Meta validado com sucesso (hub.challenge retornado em text/plain).`,
      normalizedMessages: [],
      rawPayload: {
        'hub.mode': mode,
        'hub.challenge': result.challenge,
      },
    });

    // A Meta exige exatamente o valor de hub.challenge em texto puro com HTTP 200
    res.status(200).type('text/plain; charset=utf-8').send(result.challenge);
  });

  /**
   * 2. POST /api/webhooks/instagram
   * Recebe eventos de mensagens Direct da Meta Graph API com validação HMAC-SHA256 obrigatória.
   */
  router.post('/webhooks/instagram', (req: RawBodyRequest, res: Response) => {
    const signatureHeader = req.header('X-Hub-Signature-256');
    const signatureValid = verifyMetaSignature(req.rawBody, signatureHeader, getRuntimeAppSecret());

    if (!signatureValid) {
      instagramWebhookService.recordAuditEvent({
        method: 'POST',
        path: '/api/webhooks/instagram',
        httpStatus: 401,
        status: 'rejected_signature',
        summary: 'Assinatura HMAC-SHA256 (X-Hub-Signature-256) ausente ou inválida.',
        signatureValid: false,
        normalizedMessages: [],
        rawPayload: req.body ?? {},
      });
      res.status(401).json({ error: 'Invalid X-Hub-Signature-256 signature' });
      return;
    }

    const payload = req.body as MetaInstagramWebhookPayload;

    // Resposta imediata (< 20s SLA da Meta) antes do processamento assíncrono de fluxos/IA
    res.status(200).type('text/plain').send('EVENT_RECEIVED');

    void dispatchIncomingDirectMessages(payload, 'live_meta').catch((error) => {
      console.error('Erro ao processar evento do Webhook do Instagram:', error);
    });
  });

  /**
   * 3. Rotas auxiliares do Webhook Lab (Etapa 1) para testar o pipeline sem expor segredos no browser.
   */
  router.get('/webhook-lab/status', (_req: Request, res: Response) => {
    res.json({
      endpointPath: '/api/webhooks/instagram',
      metaAppSecretConfigured: Boolean(process.env.META_APP_SECRET?.trim()),
      verifyTokenConfigured: Boolean(process.env.META_WEBHOOK_VERIFY_TOKEN?.trim()),
      openAiConfigured: Boolean(process.env.OPENAI_API_KEY?.trim()),
    });
  });

  router.get('/webhook-lab/events', (_req: Request, res: Response) => {
    res.json({ events: instagramWebhookService.getAuditEvents() });
  });

  router.delete('/webhook-lab/events', (_req: Request, res: Response) => {
    instagramWebhookService.clearAuditEvents();
    res.json({ cleared: true });
  });

  router.post('/webhook-lab/simulate-challenge', (req: Request, res: Response) => {
    const body = req.body as {
      challenge?: unknown;
      useValidToken?: unknown;
    };

    const challenge =
      typeof body?.challenge === 'string' && body.challenge.trim().length > 0
        ? body.challenge.trim().slice(0, 64)
        : String(Math.floor(1000000000 + Math.random() * 9000000000));

    const useValidToken = body?.useValidToken !== false;
    const candidateToken = useValidToken ? getRuntimeVerifyToken() : 'token-invalido-teste';

    const result = verifyMetaChallenge('subscribe', candidateToken, challenge, getRuntimeVerifyToken());

    const auditEntry = instagramWebhookService.recordAuditEvent({
      method: 'GET',
      path: '/api/webhooks/instagram',
      httpStatus: result.valid ? 200 : 403,
      status: result.valid ? 'challenge_verified' : 'challenge_rejected',
      summary: result.valid
        ? `Handshake aprovado: HTTP 200 devolveu challenge "${result.challenge}".`
        : result.reason ?? 'Token rejeitado com HTTP 403.',
      normalizedMessages: [],
      rawPayload: {
        'hub.mode': 'subscribe',
        'hub.verify_token': useValidToken ? '*** (token válido do servidor)' : 'token-invalido-teste',
        'hub.challenge': challenge,
      },
    });

    res.status(200).json({
      simulatedHttpStatus: result.valid ? 200 : 403,
      responseBody: result.valid ? result.challenge : 'Forbidden',
      event: auditEntry,
    });
  });

  router.post('/webhook-lab/simulate-dm', async (req: Request, res: Response) => {
    const body = req.body as {
      senderIgsid?: unknown;
      instagramAccountId?: unknown;
      text?: unknown;
      messageId?: unknown;
      isEcho?: unknown;
      invalidSignature?: unknown;
    };

    const senderIgsid =
      typeof body?.senderIgsid === 'string' && body.senderIgsid.trim()
        ? body.senderIgsid.trim().slice(0, 64)
        : '17841405793187218';

    const instagramAccountId =
      typeof body?.instagramAccountId === 'string' && body.instagramAccountId.trim()
        ? body.instagramAccountId.trim().slice(0, 64)
        : '17841400008460056';

    const text =
      typeof body?.text === 'string' && body.text.trim()
        ? body.text.trim().slice(0, 1000)
        : 'Oi! Quero saber mais sobre o plano pro.';

    const messageId =
      typeof body?.messageId === 'string' && body.messageId.trim()
        ? body.messageId.trim().slice(0, 128)
        : `m_${crypto.randomBytes(10).toString('hex')}`;

    const isEcho = body?.isEcho === true;
    const invalidSignature = body?.invalidSignature === true;

    const payload: MetaInstagramWebhookPayload = {
      object: 'instagram',
      entry: [
        {
          id: instagramAccountId,
          time: Date.now(),
          messaging: [
            {
              sender: { id: senderIgsid },
              recipient: { id: instagramAccountId },
              timestamp: Date.now(),
              message: {
                mid: messageId,
                text,
                ...(isEcho ? { is_echo: true } : {}),
              },
            },
          ],
        },
      ],
    };

    const rawBody = Buffer.from(JSON.stringify(payload), 'utf8');
    const signatureHeader = invalidSignature
      ? 'sha256=0000000000000000000000000000000000000000000000000000000000000000'
      : computeMetaSignature(rawBody, getRuntimeAppSecret());

    const signatureValid = verifyMetaSignature(rawBody, signatureHeader, getRuntimeAppSecret());

    if (!signatureValid) {
      const auditEntry = instagramWebhookService.recordAuditEvent({
        method: 'POST',
        path: '/api/webhooks/instagram',
        httpStatus: 401,
        status: 'rejected_signature',
        summary: 'Requisição bloqueada: assinatura HMAC-SHA256 divergente (HTTP 401).',
        signatureValid: false,
        normalizedMessages: [],
        rawPayload: payload,
      });

      res.status(200).json({
        simulatedHttpStatus: 401,
        responseBody: 'Invalid X-Hub-Signature-256 signature',
        event: auditEntry,
      });
      return;
    }

    const { auditEntry } = await dispatchIncomingDirectMessages(payload, 'webhook_lab');

    res.status(200).json({
      simulatedHttpStatus: 200,
      responseBody: 'EVENT_RECEIVED',
      event: auditEntry,
    });
  });

  return router;
}
