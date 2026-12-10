import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import {
  computeMetaSignature,
  instagramWebhookService,
  verifyMetaChallenge,
  verifyMetaSignature,
} from '../services/instagram-webhook.service.ts';
import {
  automationEngine,
  type CapturedLeadEvent,
  type SyncedAiAgent,
  type SyncedWorkflow,
} from '../services/automation-engine.service.ts';
import {
  ensureCloudMetaTokensHydrated,
  getMetaGraphVersion,
  getServerAccessTokenForIg,
} from './meta-oauth.route.ts';
import { verifyFirebaseBearerToken } from '../services/firebase-token-verify.service.ts';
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
 * Processa comentários em posts/Reels (Private Reply + resposta pública) e DMs usando fluxos ativos.
 */
async function dispatchIncomingDirectMessages(
  payload: MetaInstagramWebhookPayload,
  source: 'live_meta' | 'webhook_lab',
) {
  const extraction = instagramWebhookService.extractDirectMessages(payload, source);
  const outcomes: string[] = [];

  for (const comment of extraction.comments) {
    const result = await automationEngine.processIncomingComment(comment);
    outcomes.push(result);
  }

  for (const dm of extraction.messages) {
    const result = await automationEngine.processIncomingDM(dm);
    outcomes.push(result);
  }

  let status: WebhookLogStatus = 'ignored_non_text';
  let summary = 'Evento recebido sem mensagens ou comentários processáveis.';

  if (extraction.comments.length > 0) {
    status = 'processed';
    const preview = extraction.comments[0].text.slice(0, 72);
    summary = `${extraction.comments.length} comentário(s) de @${extraction.comments[0].senderUsername}: "${preview}"`;
  } else if (extraction.messages.length > 0) {
    status = 'processed';
    const preview = extraction.messages[0].text.slice(0, 72);
    summary = `${extraction.messages.length} DM(s) extraída(s) de ${extraction.messages[0].senderIgsid}: "${preview}"`;
  } else if (extraction.ignoredEchoCount > 0) {
    status = 'ignored_echo';
    summary = 'Evento ignorado (eco ou comentário próprio) para evitar loop infinito.';
  } else if (extraction.ignoredDuplicateCount > 0) {
    status = 'ignored_duplicate';
    summary = 'Evento duplicado ignorado via controle de idempotência.';
  }

  const auditEntry = instagramWebhookService.recordAuditEvent({
    method: 'POST',
    path: '/api/webhooks/instagram',
    httpStatus: 200,
    status,
    summary,
    signatureValid: true,
    normalizedMessages: extraction.messages,
    normalizedComments: extraction.comments,
    automationOutcome: outcomes.join(' | ') || undefined,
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
  router.post('/webhooks/instagram', async (req: RawBodyRequest, res: Response) => {
    const signatureHeader = req.header('X-Hub-Signature-256');
    const rawBodyBuffer =
      req.rawBody ??
      (req.body !== undefined ? Buffer.from(JSON.stringify(req.body), 'utf8') : undefined);
    const signatureValid = verifyMetaSignature(
      rawBodyBuffer,
      signatureHeader,
      getRuntimeAppSecret(),
    );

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

    // Aguarda restauração 24h da nuvem + envio da DM/resposta + salvamento do lead (teto 8s, abaixo do SLA de 20s da Meta)
    try {
      await Promise.race([
        (async () => {
          await Promise.all([
            automationEngine.ensureHydratedFromCloud(),
            ensureCloudMetaTokensHydrated(),
          ]);
          await dispatchIncomingDirectMessages(payload, 'live_meta');
          await automationEngine.persistRuntimeEventsToCloud();
        })(),
        new Promise<void>((resolve) => setTimeout(resolve, 8000)),
      ]);
    } catch (error) {
      console.error('Erro ao processar evento do Webhook do Instagram:', error);
    }

    res.status(200).type('text/plain').send('EVENT_RECEIVED');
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

  /**
   * 4. Sincronização de fluxos ativos e diagnóstico ao vivo do motor de automação (protegido por Firebase ID Token)
   */
  router.post('/automation/sync', async (req: Request, res: Response) => {
    const verifiedUser = await verifyFirebaseBearerToken(req);
    if (!verifiedUser) {
      res.status(401).json({ error: 'Autenticação necessária para sincronizar fluxos.' });
      return;
    }

    const body = (req.body ?? {}) as {
      workflows?: unknown;
      agents?: unknown;
    };

    const rawWorkflows = Array.isArray(body.workflows) ? body.workflows : [];
    const rawAgents = Array.isArray(body.agents) ? body.agents : [];

    const validStepTypes = new Set([
      'reply_comment',
      'send_text',
      'send_button_link',
      'save_crm',
      'ai_agent',
    ]);
    const validTriggers = new Set([
      'dm_keyword',
      'comment_keyword',
      'first_message',
      'story_reply',
    ]);

    const syncedWorkflows: SyncedWorkflow[] = rawWorkflows
      .slice(0, 500)
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((wf) => ({
        id: String(wf.id || '').slice(0, 128),
        instagramAccountId: String(wf.instagramAccountId || '').slice(0, 128),
        igBusinessAccountId: String(wf.igBusinessAccountId || '').slice(0, 64),
        name: String(wf.name || 'Fluxo').slice(0, 120),
        triggerType: validTriggers.has(String(wf.triggerType))
          ? (wf.triggerType as SyncedWorkflow['triggerType'])
          : 'comment_keyword',
        triggerKeywords: Array.isArray(wf.triggerKeywords)
          ? wf.triggerKeywords
              .map((k) => String(k || '').trim().slice(0, 60))
              .filter(Boolean)
              .slice(0, 10)
          : [],
        targetPostScope: wf.targetPostScope === 'specific' ? 'specific' : 'any',
        targetPostId: String(wf.targetPostId || '').slice(0, 128),
        isActive: wf.isActive === true,
        steps: Array.isArray(wf.steps)
          ? wf.steps
              .slice(0, 8)
              .filter(
                (s): s is Record<string, unknown> =>
                  Boolean(s && typeof s === 'object' && validStepTypes.has(String((s as Record<string, unknown>).type))),
              )
              .map((s) => ({
                id: String(s.id || '').slice(0, 64),
                type: s.type as SyncedWorkflow['steps'][number]['type'],
                label: String(s.label || '').slice(0, 120),
                content: String(s.content || '').slice(0, 2000),
                buttonLabel: String(s.buttonLabel || '').slice(0, 80),
                buttonUrl: String(s.buttonUrl || '').slice(0, 500),
                crmTag: String(s.crmTag || '').slice(0, 40),
                aiAgentId: String(s.aiAgentId || '').slice(0, 128),
              }))
          : [],
      }));

    const syncedAgents: SyncedAiAgent[] = rawAgents
      .slice(0, 25)
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((ag) => ({
        id: String(ag.id || '').slice(0, 128),
        name: String(ag.name || 'Agente de IA').slice(0, 120),
        persona: String(ag.persona || '').slice(0, 4000),
        responseStyle:
          ag.responseStyle === 'precise' || ag.responseStyle === 'creative'
            ? ag.responseStyle
            : 'balanced',
        maxReplyLength:
          ag.maxReplyLength === 'medium' || ag.maxReplyLength === 'detailed'
            ? ag.maxReplyLength
            : 'short',
      }));

    const resolveRequestBaseUrl = (r: Request): string | undefined => {
      const host = (r.header('x-forwarded-host')?.split(',')[0] || r.header('host') || '').trim();
      if (host && /^[a-zA-Z0-9.-]+(:\d+)?$/.test(host)) {
        const proto = r.header('x-forwarded-proto')?.split(',')[0]?.trim() === 'http' ? 'http' : 'https';
        return `${proto}://${host}`;
      }
      return undefined;
    };

    automationEngine.syncState(syncedWorkflows, syncedAgents);
    await automationEngine.persistStateToCloud();
    res.json({ ok: true, diagnostics: automationEngine.getDiagnostics(resolveRequestBaseUrl(req)) });
  });

  router.get('/automation/diagnostics', async (req: Request, res: Response) => {
    await Promise.all([
      automationEngine.ensureHydratedFromCloud(),
      ensureCloudMetaTokensHydrated(),
    ]);
    const host = (req.header('x-forwarded-host')?.split(',')[0] || req.header('host') || '').trim();
    const proto = req.header('x-forwarded-proto')?.split(',')[0]?.trim() === 'http' ? 'http' : 'https';
    const baseUrl = host && /^[a-zA-Z0-9.-]+(:\d+)?$/.test(host) ? `${proto}://${host}` : undefined;
    res.json(automationEngine.getDiagnostics(baseUrl));
  });

  router.get('/automation/captured-leads', async (req: Request, res: Response) => {
    const verifiedUser = await verifyFirebaseBearerToken(req);
    if (!verifiedUser) {
      res.status(401).json({ error: 'Autenticação necessária para consultar leads capturados.' });
      return;
    }
    await automationEngine.ensureHydratedFromCloud(true);
    const diag = automationEngine.getDiagnostics();
    res.json({
      leads: automationEngine.getCapturedLeads(),
      syncedWorkflowsCount: diag.syncedWorkflowsCount,
    });
  });

  router.post('/automation/captured-leads/ack', async (req: Request, res: Response) => {
    const verifiedUser = await verifyFirebaseBearerToken(req);
    if (!verifiedUser) {
      res.status(401).json({ error: 'Autenticação necessária para confirmar leads.' });
      return;
    }
    const body = (req.body ?? {}) as { eventIds?: unknown };
    const eventIds = Array.isArray(body.eventIds)
      ? body.eventIds.map((id) => String(id || '').trim()).filter(Boolean).slice(0, 200)
      : [];
    const removed = automationEngine.ackCapturedLeads(eventIds);
    if (removed > 0) {
      await automationEngine.persistRuntimeEventsToCloud();
    }
    res.json({ ok: true, removed });
  });

  /**
   * 5. Importação direta de comentários reais dos últimos posts do Instagram como Leads no CRM
   */
  router.get('/instagram/recent-commenters', async (req: Request, res: Response) => {
    const rawIgId =
      typeof req.query.igBusinessAccountId === 'string'
        ? req.query.igBusinessAccountId.trim()
        : '';
    const ownerUsername =
      typeof req.query.ownerUsername === 'string'
        ? req.query.ownerUsername.trim().replace(/^@+/, '').toLowerCase()
        : '';

    if (!rawIgId || !/^[a-zA-Z0-9_-]{1,64}$/.test(rawIgId)) {
      res.status(400).json({ error: 'igBusinessAccountId inválido.' });
      return;
    }

    await ensureCloudMetaTokensHydrated();
    const accessToken = getServerAccessTokenForIg(rawIgId);
    if (!accessToken) {
      res.json({
        source: 'no_token',
        postsScanned: 0,
        leads: [],
        message:
          'Token OAuth da Meta não encontrado neste servidor. Conecte via OAuth ou salve META_INSTAGRAM_ACCESS_TOKEN nas variáveis da Vercel.',
      });
      return;
    }

    try {
      const version = getMetaGraphVersion();
      const isIgToken = accessToken.startsWith('IG');
      const primaryHost = isIgToken ? 'https://graph.instagram.com' : 'https://graph.facebook.com';
      const fallbackHost = isIgToken ? 'https://graph.facebook.com' : 'https://graph.instagram.com';

      const fetchPosts = async (host: string, node: string) => {
        const url = new URL(`${host}/${version}/${node}/media`);
        url.searchParams.set('fields', 'id,caption,timestamp');
        url.searchParams.set('limit', '10');
        url.searchParams.set('access_token', accessToken);
        const resp = await fetch(url.toString());
        if (!resp.ok) return null;
        const json = (await resp.json()) as {
          data?: Array<{ id?: string; caption?: string; timestamp?: string }>;
        };
        return { host, posts: json.data ?? [] };
      };

      let mediaResult = await fetchPosts(primaryHost, isIgToken ? 'me' : rawIgId);
      if (!mediaResult) {
        mediaResult = await fetchPosts(fallbackHost, isIgToken ? rawIgId : 'me');
      }

      if (!mediaResult) {
        res.json({
          source: 'meta_error',
          postsScanned: 0,
          leads: [],
          message:
            'A Meta não retornou as postagens recentes. Verifique se o token possui permissão instagram_manage_comments.',
        });
        return;
      }

      const activeHost = mediaResult.host;
      const posts = mediaResult.posts.filter((p): p is { id: string; caption?: string } =>
        Boolean(p.id),
      );

      const commentBatches = await Promise.allSettled(
        posts.map(async (post) => {
          const url = new URL(`${activeHost}/${version}/${post.id}/comments`);
          url.searchParams.set('fields', 'id,text,username,from,timestamp');
          url.searchParams.set('limit', '25');
          url.searchParams.set('access_token', accessToken);
          const resp = await fetch(url.toString());
          if (!resp.ok) return [];
          const json = (await resp.json()) as {
            data?: Array<{
              id?: string;
              text?: string;
              username?: string;
              from?: { id?: string; username?: string };
              timestamp?: string;
            }>;
          };
          return (json.data ?? []).map((c) => ({ postId: post.id, comment: c }));
        }),
      );

      const collected: CapturedLeadEvent[] = [];
      for (const batch of commentBatches) {
        if (batch.status !== 'fulfilled') continue;
        for (const { postId, comment } of batch.value) {
          const commentId = String(comment.id || '').trim();
          const text = String(comment.text || '').trim();
          const username = String(comment.username || comment.from?.username || '')
            .trim()
            .replace(/^@+/, '');
          const senderId = String(comment.from?.id || username || commentId).trim();

          if (!commentId || !username) continue;
          if (ownerUsername && username.toLowerCase() === ownerUsername) continue;
          if (senderId === rawIgId) continue;

          const tags = automationEngine.getSuggestedTagsForComment(rawIgId, postId, text);
          collected.push({
            eventId: `ig_cmt_${commentId}`,
            igBusinessAccountId: rawIgId,
            instagramAccountId: '',
            igScopedId: senderId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64),
            username,
            fullName: '',
            tags,
            lastMessagePreview: `[Post] ${text || '(comentário)'}`.slice(0, 500),
            channel: 'comment',
            workflowId: '',
            workflowName: 'Comentário importado',
            messagesSentDelta: 0,
            capturedAt: comment.timestamp || new Date().toISOString(),
          });
        }
      }

      res.json({
        source: 'meta_live',
        postsScanned: posts.length,
        leads: collected,
      });
    } catch (error) {
      console.error('Erro ao sincronizar comentários do Instagram:', error);
      res.status(500).json({ error: 'Erro ao buscar comentários recentes na API da Meta.' });
    }
  });

  return router;
}
