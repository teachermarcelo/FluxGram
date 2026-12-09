import {
  getActiveTokenIgAccountIds,
  getMetaGraphVersion,
  getServerAccessTokenForIg,
} from '../routes/meta-oauth.route.ts';
import {
  generateAgentReply,
  type AgentReplyLength,
  type AgentResponseStyle,
} from './ai-agent.service.ts';
import type {
  NormalizedIncomingComment,
  NormalizedIncomingDM,
} from '../types/meta-webhook.ts';

export interface SyncedWorkflowStep {
  id: string;
  type: 'reply_comment' | 'send_text' | 'send_button_link' | 'save_crm' | 'ai_agent';
  label: string;
  content: string;
  buttonLabel: string;
  buttonUrl: string;
  crmTag: string;
  aiAgentId: string;
}

export interface SyncedWorkflow {
  id: string;
  instagramAccountId: string;
  igBusinessAccountId: string;
  name: string;
  triggerType: 'dm_keyword' | 'comment_keyword' | 'first_message' | 'story_reply';
  triggerKeywords: string[];
  targetPostScope: 'any' | 'specific';
  targetPostId: string;
  steps: SyncedWorkflowStep[];
  isActive: boolean;
}

export interface SyncedAiAgent {
  id: string;
  name: string;
  persona: string;
  responseStyle: AgentResponseStyle;
  maxReplyLength: AgentReplyLength;
}

export interface AutomationExecutionLog {
  id: string;
  timestamp: string;
  eventKind: 'comment' | 'dm' | 'story';
  workflowName: string;
  senderLabel: string;
  incomingText: string;
  deliveryMode: 'meta_live' | 'dry_run_no_token' | 'meta_error';
  actionsSummary: string[];
}

const MAX_EXECUTION_LOGS = 40;

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function matchesKeywords(incomingText: string, keywords: string[]): boolean {
  if (keywords.length === 0) return true;
  const normalizedIncoming = normalizeText(incomingText);
  return keywords.some((kw) => {
    const cleanKw = normalizeText(kw);
    return cleanKw.length > 0 && normalizedIncoming.includes(cleanKw);
  });
}

function getGraphHostForToken(accessToken: string): string {
  return accessToken.startsWith('IG')
    ? 'https://graph.instagram.com'
    : 'https://graph.facebook.com';
}

async function sendMetaCommentReply(
  commentId: string,
  message: string,
  accessToken: string,
): Promise<{ ok: boolean; error?: string }> {
  const version = getMetaGraphVersion();
  const graphHost = getGraphHostForToken(accessToken);
  const params = new URLSearchParams({
    message: message.slice(0, 1000),
    access_token: accessToken,
  });

  const resp = await fetch(`${graphHost}/${version}/${commentId}/replies`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });

  if (resp.ok) return { ok: true };
  const errBody = (await resp.json().catch(() => ({}))) as { error?: { message?: string } };
  return { ok: false, error: errBody.error?.message || `HTTP ${resp.status}` };
}

async function sendMetaDirectMessage(options: {
  igBusinessAccountId: string;
  recipient: { id: string } | { comment_id: string };
  text: string;
  button?: { label: string; url: string };
  accessToken: string;
}): Promise<{ ok: boolean; error?: string }> {
  const version = getMetaGraphVersion();
  const isIgToken = options.accessToken.startsWith('IG');
  const graphHost = getGraphHostForToken(options.accessToken);
  const targetNode = isIgToken ? 'me' : options.igBusinessAccountId;
  const endpoint = `${graphHost}/${version}/${targetNode}/messages`;

  const trySend = async (messageBody: Record<string, unknown>) => {
    const resp = await fetch(`${endpoint}?access_token=${encodeURIComponent(options.accessToken)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        recipient: options.recipient,
        message: messageBody,
      }),
    });
    if (resp.ok) return { ok: true };
    const errBody = (await resp.json().catch(() => ({}))) as { error?: { message?: string } };
    return { ok: false, error: errBody.error?.message || `HTTP ${resp.status}` };
  };

  if (options.button?.url && /^https?:\/\//i.test(options.button.url)) {
    const templateRes = await trySend({
      attachment: {
        type: 'template',
        payload: {
          template_type: 'button',
          text: options.text.slice(0, 640) || 'Acesse o link abaixo:',
          buttons: [
            {
              type: 'web_url',
              url: options.button.url,
              title: (options.button.label || 'Acessar agora').slice(0, 20),
            },
          ],
        },
      },
    });
    if (templateRes.ok) return templateRes;

    // Fallback seguro em texto com link clicável caso o template de botão não seja aceito para Private Reply
    const fallbackText = `${options.text}\n\n${options.button.label || 'Acesse aqui'}: ${options.button.url}`;
    return trySend({ text: fallbackText.slice(0, 1000) });
  }

  return trySend({ text: options.text.slice(0, 1000) });
}

class AutomationEngineService {
  private workflows: SyncedWorkflow[] = [];
  private agents: SyncedAiAgent[] = [];
  private lastSyncedAt: string | null = null;
  private readonly executions: AutomationExecutionLog[] = [];

  syncState(workflows: SyncedWorkflow[], agents: SyncedAiAgent[]): void {
    this.workflows = workflows.slice(0, 500);
    this.agents = agents.slice(0, 50);
    this.lastSyncedAt = new Date().toISOString();
  }

  getDiagnostics(baseUrlOverride?: string) {
    const activeWorkflows = this.workflows.filter((w) => w.isActive);
    const activeTokenIgIds = getActiveTokenIgAccountIds();
    const envBase =
      process.env.APP_URL?.trim() ||
      (process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim()
        ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL.trim()}`
        : process.env.VERCEL_URL?.trim()
          ? `https://${process.env.VERCEL_URL.trim()}`
          : '');
    const rawAppUrl = baseUrlOverride || envBase || 'http://localhost:3000';
    const webhookUrl = `${rawAppUrl.replace(/\/+$/, '')}/api/webhooks/instagram`;

    return {
      syncedWorkflowsCount: this.workflows.length,
      activeWorkflowsCount: activeWorkflows.length,
      activeTokenIgAccountIds: activeTokenIgIds,
      metaAppSecretConfigured: Boolean(process.env.META_APP_SECRET?.trim()),
      verifyTokenConfigured: Boolean(process.env.META_WEBHOOK_VERIFY_TOKEN?.trim()),
      webhookUrl,
      lastSyncedAt: this.lastSyncedAt,
      recentExecutions: [...this.executions],
    };
  }

  private recordExecution(entry: Omit<AutomationExecutionLog, 'id' | 'timestamp'>): void {
    this.executions.unshift({
      ...entry,
      id: `exec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
    });
    if (this.executions.length > MAX_EXECUTION_LOGS) {
      this.executions.length = MAX_EXECUTION_LOGS;
    }
  }

  private isAccountIdCompatible(workflowIgId: string, incomingIgId: string): boolean {
    if (!workflowIgId) return true;
    if (workflowIgId === incomingIgId) return true;
    // Contas criadas em modo Sandbox têm IDs sintéticos (ex.: ig_sandbox_...) — permite disparo se houver fluxo ativo
    if (!/^\d+$/.test(workflowIgId)) return true;
    return false;
  }

  private findMatchingCommentWorkflow(comment: NormalizedIncomingComment): SyncedWorkflow | null {
    const activeCommentFlows = this.workflows.filter(
      (wf) =>
        wf.isActive &&
        wf.triggerType === 'comment_keyword' &&
        matchesKeywords(comment.text, wf.triggerKeywords),
    );

    if (activeCommentFlows.length === 0) return null;

    const pickByAccountPriority = (candidates: SyncedWorkflow[]): SyncedWorkflow | null => {
      if (candidates.length === 0) return null;
      return (
        candidates.find((wf) =>
          this.isAccountIdCompatible(wf.igBusinessAccountId, comment.instagramAccountId),
        ) ?? candidates[0]
      );
    };

    // Prioridade 1: Fluxo vinculado exatamente ao post/Reel comentado (permite ganchos diferentes até com a mesma palavra-chave!)
    if (comment.mediaId) {
      const exactPostMatches = activeCommentFlows.filter(
        (wf) =>
          wf.targetPostScope === 'specific' &&
          Boolean(wf.targetPostId) &&
          wf.targetPostId === comment.mediaId,
      );
      const exactWinner = pickByAccountPriority(exactPostMatches);
      if (exactWinner) return exactWinner;
    }

    // Prioridade 2: Fluxo específico vinculado por link/rascunho (sem ID numérico da Meta) quando corresponde à palavra-chave
    const manualSpecificMatches = activeCommentFlows.filter(
      (wf) =>
        wf.targetPostScope === 'specific' &&
        (!wf.targetPostId ||
          wf.targetPostId.startsWith('url_') ||
          wf.targetPostId.startsWith('draft_')),
    );
    const manualWinner = pickByAccountPriority(manualSpecificMatches);
    if (manualWinner) return manualWinner;

    // Prioridade 3: Fluxo global ("Qualquer post ou Reel da conta") como fallback
    const anyPostMatches = activeCommentFlows.filter((wf) => wf.targetPostScope !== 'specific');
    return pickByAccountPriority(anyPostMatches);
  }

  private findMatchingDmWorkflow(dm: NormalizedIncomingDM): SyncedWorkflow | null {
    const pickByAccountPriority = (candidates: SyncedWorkflow[]): SyncedWorkflow | null => {
      if (candidates.length === 0) return null;
      return (
        candidates.find((wf) =>
          this.isAccountIdCompatible(wf.igBusinessAccountId, dm.instagramAccountId),
        ) ?? candidates[0]
      );
    };

    // Prioridade 1: Se for resposta ou menção em Story, busca fluxos de gatilho "story_reply" primeiro
    if (dm.isStoryReply || dm.isStoryMention) {
      const activeStoryFlows = this.workflows.filter(
        (wf) =>
          wf.isActive &&
          wf.triggerType === 'story_reply' &&
          matchesKeywords(dm.text, wf.triggerKeywords),
      );

      if (activeStoryFlows.length > 0) {
        if (dm.storyId) {
          const exactStoryMatches = activeStoryFlows.filter(
            (wf) =>
              wf.targetPostScope === 'specific' &&
              Boolean(wf.targetPostId) &&
              wf.targetPostId === dm.storyId,
          );
          const exactWinner = pickByAccountPriority(exactStoryMatches);
          if (exactWinner) return exactWinner;
        }

        const anyStoryMatches = activeStoryFlows.filter((wf) => wf.targetPostScope !== 'specific');
        const anyWinner = pickByAccountPriority(anyStoryMatches);
        if (anyWinner) return anyWinner;

        return pickByAccountPriority(activeStoryFlows);
      }
    }

    // Prioridade 2: Fluxos de DM por palavra-chave ou primeira mensagem
    const matchingDmFlows = this.workflows.filter((wf) => {
      if (!wf.isActive) return false;
      if (wf.triggerType !== 'dm_keyword' && wf.triggerType !== 'first_message') return false;
      if (wf.triggerType === 'first_message') return true;
      return matchesKeywords(dm.text, wf.triggerKeywords);
    });

    return pickByAccountPriority(matchingDmFlows);
  }

  async processIncomingComment(comment: NormalizedIncomingComment): Promise<string> {
    const workflow = this.findMatchingCommentWorkflow(comment);
    if (!workflow) {
      return `Comentário de @${comment.senderUsername} recebido, mas nenhum fluxo ativo correspondeu à palavra-chave "${comment.text.slice(0, 40)}".`;
    }

    const accessToken = getServerAccessTokenForIg(comment.instagramAccountId);
    const actionsSummary: string[] = [];
    let hadMetaError = false;

    for (const step of workflow.steps) {
      if (step.type === 'reply_comment') {
        const replyText =
          step.content || 'Enviei o link no seu Direct! Dá uma olhada lá.';
        if (accessToken && comment.source === 'live_meta') {
          const res = await sendMetaCommentReply(comment.commentId, replyText, accessToken);
          if (res.ok) {
            actionsSummary.push(`Comentário respondido publicamente`);
          } else {
            hadMetaError = true;
            actionsSummary.push(`Erro ao responder comentário: ${res.error}`);
          }
        } else {
          actionsSummary.push(`Resposta pública preparada: "${replyText.slice(0, 48)}"`);
        }
      } else if (step.type === 'send_button_link' || step.type === 'send_text') {
        const dmText = step.content || 'Aqui está o link que você pediu!';
        const button =
          step.type === 'send_button_link' && step.buttonUrl
            ? { label: step.buttonLabel || 'Acessar agora', url: step.buttonUrl }
            : undefined;

        if (accessToken && comment.source === 'live_meta') {
          const res = await sendMetaDirectMessage({
            igBusinessAccountId: comment.instagramAccountId,
            recipient: { comment_id: comment.commentId },
            text: dmText,
            button,
            accessToken,
          });
          if (res.ok) {
            actionsSummary.push(`DM Private Reply enviada para @${comment.senderUsername}`);
          } else {
            hadMetaError = true;
            actionsSummary.push(`Erro ao enviar DM via Meta: ${res.error}`);
          }
        } else {
          actionsSummary.push(
            button
              ? `DM com botão [${button.label}] preparada (sem token OAuth ao vivo)`
              : `DM de texto preparada (sem token OAuth ao vivo)`,
          );
        }
      } else if (step.type === 'save_crm') {
        actionsSummary.push(`Tag CRM "${step.crmTag || 'Interessado'}" aplicada`);
      } else if (step.type === 'ai_agent') {
        const agent = this.agents.find((a) => a.id === step.aiAgentId) ?? this.agents[0];
        try {
          const reply = await generateAgentReply({
            persona:
              agent?.persona ||
              'Você é um assistente comercial cordial respondendo leads no Instagram em português.',
            responseStyle: agent?.responseStyle ?? 'balanced',
            maxReplyLength: agent?.maxReplyLength ?? 'short',
            history: [],
            userMessage: comment.text,
            contextNote: step.content || undefined,
          });
          if (accessToken && comment.source === 'live_meta') {
            const res = await sendMetaDirectMessage({
              igBusinessAccountId: comment.instagramAccountId,
              recipient: { comment_id: comment.commentId },
              text: reply,
              accessToken,
            });
            actionsSummary.push(
              res.ok ? `Resposta de IA enviada na DM` : `Erro ao enviar IA: ${res.error}`,
            );
            if (!res.ok) hadMetaError = true;
          } else {
            actionsSummary.push(`IA gerou resposta: "${reply.slice(0, 60)}"`);
          }
        } catch {
          actionsSummary.push('Agente de IA indisponível neste evento');
        }
      }
    }

    const deliveryMode =
      accessToken && comment.source === 'live_meta'
        ? hadMetaError
          ? 'meta_error'
          : 'meta_live'
        : 'dry_run_no_token';

    this.recordExecution({
      eventKind: 'comment',
      workflowName: workflow.name,
      senderLabel: `@${comment.senderUsername}`,
      incomingText: comment.text,
      deliveryMode,
      actionsSummary,
    });

    return `Fluxo "${workflow.name}" disparado (${actionsSummary.join(' · ')}).`;
  }

  async processIncomingDM(dm: NormalizedIncomingDM): Promise<string> {
    const workflow = this.findMatchingDmWorkflow(dm);
    if (!workflow) {
      return `DM recebida de ${dm.senderIgsid}, sem fluxo ativo correspondente.`;
    }

    const accessToken = getServerAccessTokenForIg(dm.instagramAccountId);
    const actionsSummary: string[] = [];
    let hadMetaError = false;

    for (const step of workflow.steps) {
      if (step.type === 'send_button_link' || step.type === 'send_text') {
        const dmText = step.content || 'Oi! Como posso ajudar?';
        const button =
          step.type === 'send_button_link' && step.buttonUrl
            ? { label: step.buttonLabel || 'Acessar agora', url: step.buttonUrl }
            : undefined;

        if (accessToken && dm.source === 'live_meta') {
          const res = await sendMetaDirectMessage({
            igBusinessAccountId: dm.instagramAccountId,
            recipient: { id: dm.senderIgsid },
            text: dmText,
            button,
            accessToken,
          });
          if (res.ok) {
            actionsSummary.push('DM enviada via Meta Send API');
          } else {
            hadMetaError = true;
            actionsSummary.push(`Erro Meta Send API: ${res.error}`);
          }
        } else {
          actionsSummary.push('DM preparada (modo laboratório/sem token ao vivo)');
        }
      } else if (step.type === 'save_crm') {
        actionsSummary.push(`Tag CRM "${step.crmTag || 'Lead'}" aplicada`);
      } else if (step.type === 'ai_agent') {
        const agent = this.agents.find((a) => a.id === step.aiAgentId) ?? this.agents[0];
        try {
          const reply = await generateAgentReply({
            persona:
              agent?.persona ||
              'Você é um assistente comercial cordial respondendo DMs no Instagram em português.',
            responseStyle: agent?.responseStyle ?? 'balanced',
            maxReplyLength: agent?.maxReplyLength ?? 'short',
            history: [],
            userMessage: dm.text,
            contextNote: step.content || undefined,
          });
          if (accessToken && dm.source === 'live_meta') {
            const res = await sendMetaDirectMessage({
              igBusinessAccountId: dm.instagramAccountId,
              recipient: { id: dm.senderIgsid },
              text: reply,
              accessToken,
            });
            actionsSummary.push(
              res.ok ? 'Resposta da IA enviada na DM' : `Erro ao enviar IA: ${res.error}`,
            );
            if (!res.ok) hadMetaError = true;
          } else {
            actionsSummary.push(`IA respondeu: "${reply.slice(0, 60)}"`);
          }
        } catch {
          actionsSummary.push('Agente de IA indisponível neste evento');
        }
      }
    }

    const deliveryMode =
      accessToken && dm.source === 'live_meta'
        ? hadMetaError
          ? 'meta_error'
          : 'meta_live'
        : 'dry_run_no_token';

    this.recordExecution({
      eventKind: dm.isStoryReply || dm.isStoryMention ? 'story' : 'dm',
      workflowName: workflow.name,
      senderLabel: dm.senderIgsid,
      incomingText: dm.text,
      deliveryMode,
      actionsSummary,
    });

    return `Fluxo "${workflow.name}" executado (${actionsSummary.join(' · ')}).`;
  }
}

export const automationEngine = new AutomationEngineService();
