import { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bot,
  Check,
  ExternalLink,
  Image as ImageIcon,
  Instagram,
  Link2,
  Maximize2,
  MessageSquareText,
  Minus,
  Play,
  Plus,
  RefreshCw,
  Send,
  SlidersHorizontal,
  Tag,
  Trash2,
  Users,
  Video,
} from 'lucide-react';
import type { InstagramAccountRecord } from '../lib/fluxgram-repository.ts';
import {
  deleteWorkflow,
  incrementWorkflowExecutions,
  saveWorkflow,
  toggleWorkflowActive,
  type AiAgentRecord,
  type StepActionType,
  type TargetPostScope,
  type TriggerType,
  type WorkflowRecord,
  type WorkflowStep,
} from '../lib/stage3-repository.ts';

interface FlowBuilderViewProps {
  ownerId: string;
  accounts: InstagramAccountRecord[];
  agents: AiAgentRecord[];
  workflows: WorkflowRecord[];
  loading: boolean;
  onNavigateToAgents: () => void;
  onNavigateToConnect: () => void;
}

type InspectorTab = 'properties' | 'simulator';

interface InstagramMediaPost {
  id: string;
  caption: string;
  mediaType: string;
  thumbnailUrl: string;
  permalink: string;
  timestamp: string;
}

interface SimulationLogEntry {
  nodeTitle: string;
  actionType: string;
  output: string;
  button?: { label: string; url: string };
}

const TRIGGER_META: Record<TriggerType, { label: string; needsKeywords: boolean; hint: string }> = {
  comment_keyword: {
    label: 'Cliente comenta palavra-chave',
    needsKeywords: true,
    hint: 'Dispara quando alguém comenta uma das palavras abaixo em um post ou Reel.',
  },
  dm_keyword: {
    label: 'Cliente envia DM com palavra-chave',
    needsKeywords: true,
    hint: 'Dispara quando a mensagem recebida no Direct contém uma das palavras.',
  },
  first_message: {
    label: 'Primeira mensagem recebida',
    needsKeywords: false,
    hint: 'Dispara automaticamente no primeiro contato de um novo lead no Direct.',
  },
  story_reply: {
    label: 'Resposta em Story',
    needsKeywords: true,
    hint: 'Dispara quando o cliente responde a um Story (opcionalmente filtrado por palavra).',
  },
};

const ACTION_META: Record<
  StepActionType,
  {
    label: string;
    shortLabel: string;
    icon: typeof MessageSquareText;
    borderClass: string;
    dotClass: string;
    iconClass: string;
  }
> = {
  send_text: {
    label: 'Enviar DM de texto',
    shortLabel: 'Texto DM',
    icon: MessageSquareText,
    borderClass: 'border-sky-400/80',
    dotClass: 'bg-sky-500',
    iconClass: 'text-sky-600',
  },
  send_button_link: {
    label: 'Enviar DM com Botão/Link',
    shortLabel: 'Botão/Link',
    icon: Send,
    borderClass: 'border-blue-400/90',
    dotClass: 'bg-blue-500',
    iconClass: 'text-blue-600',
  },
  save_crm: {
    label: 'Salvar Tag no CRM',
    shortLabel: 'Tag CRM',
    icon: Users,
    borderClass: 'border-violet-400/90',
    dotClass: 'bg-violet-600',
    iconClass: 'text-violet-600',
  },
  ai_agent: {
    label: 'Agente de IA (Opcional)',
    shortLabel: 'Agente IA',
    icon: Bot,
    borderClass: 'border-emerald-400/90',
    dotClass: 'bg-emerald-500',
    iconClass: 'text-emerald-600',
  },
};

function InstagramIconBadge({ size = 'md' }: { size?: 'sm' | 'md' }) {
  const box = size === 'sm' ? 'w-7 h-7 rounded-lg' : 'w-8 h-8 rounded-xl';
  const icon = size === 'sm' ? 'w-4 h-4' : 'w-4 h-4';
  return (
    <span
      className={`${box} inline-flex items-center justify-center bg-gradient-to-tr from-amber-400 via-pink-500 to-violet-600 text-white shrink-0`}
    >
      <Instagram className={icon} />
    </span>
  );
}

function createDefaultStep(
  type: StepActionType,
  index: number,
  defaultAgentId: string,
): WorkflowStep {
  const id = `step_${Date.now()}_${index}`;
  if (type === 'send_button_link') {
    return {
      id,
      type,
      label: 'Enviar DM com Botão/Link',
      content: 'Aqui está o link oficial que você pediu!',
      buttonLabel: 'Acessar agora',
      buttonUrl: 'https://fluent-classes.vercel.app',
      crmTag: '',
      aiAgentId: '',
    };
  }
  if (type === 'save_crm') {
    return {
      id,
      type,
      label: 'Salvar Tag no CRM',
      content: '',
      buttonLabel: '',
      buttonUrl: '',
      crmTag: 'Interessado',
      aiAgentId: '',
    };
  }
  if (type === 'ai_agent') {
    return {
      id,
      type,
      label: 'Agente de IA',
      content: 'Continue o atendimento respondendo as dúvidas do cliente com cordialidade.',
      buttonLabel: '',
      buttonUrl: '',
      crmTag: '',
      aiAgentId: defaultAgentId,
    };
  }
  return {
    id,
    type: 'send_text',
    label: 'Boas-vindas no DM',
    content: 'Oi! Vi sua mensagem por aqui. Em que posso te ajudar agora?',
    buttonLabel: '',
    buttonUrl: '',
    crmTag: '',
    aiAgentId: '',
  };
}

export function FlowBuilderView({
  ownerId,
  accounts,
  agents,
  workflows,
  loading,
  onNavigateToAgents,
  onNavigateToConnect,
}: FlowBuilderViewProps) {
  const [selectedWorkflowId, setSelectedWorkflowId] = useState<string | null>(null);
  const [isNewDraft, setIsNewDraft] = useState(false);
  const [templateKey, setTemplateKey] = useState<'comment_link' | 'dm_ai' | 'welcome_dm'>(
    'comment_link',
  );

  // Editable workflow draft state
  const [flowName, setFlowName] = useState('Entrega de Link por Comentário');
  const [instagramAccountId, setInstagramAccountId] = useState('');
  const [triggerType, setTriggerType] = useState<TriggerType>('comment_keyword');
  const [keywordsText, setKeywordsText] = useState('quero, link, preço');
  const [targetPostScope, setTargetPostScope] = useState<TargetPostScope>('any');
  const [targetPostId, setTargetPostId] = useState('');
  const [targetPostCaption, setTargetPostCaption] = useState('');
  const [targetPostPermalink, setTargetPostPermalink] = useState('');
  const [steps, setSteps] = useState<WorkflowStep[]>(() => [
    createDefaultStep('send_button_link', 1, ''),
    createDefaultStep('save_crm', 2, ''),
    createDefaultStep('ai_agent', 3, ''),
  ]);
  const [flowActive, setFlowActive] = useState(true);

  // Instagram Posts / Reels picker state
  const [accountPosts, setAccountPosts] = useState<InstagramMediaPost[]>([]);
  const [loadingPosts, setLoadingPosts] = useState(false);
  const [postsSource, setPostsSource] = useState<'idle' | 'meta_live' | 'no_token' | 'error'>(
    'idle',
  );
  const [postsMessage, setPostsMessage] = useState<string | null>(null);

  // Selection, zoom & inspector tabs
  const [selectedNodeId, setSelectedNodeId] = useState<'trigger' | string>('trigger');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('properties');
  const [zoom, setZoom] = useState(100);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Live Flow Simulator state
  const [simEventType, setSimEventType] = useState<TriggerType>('comment_keyword');
  const [simMessage, setSimMessage] = useState('Eu quero o link por favor!');
  const [simRunning, setSimRunning] = useState(false);
  const [simMatched, setSimMatched] = useState<boolean | null>(null);
  const [simLogs, setSimLogs] = useState<SimulationLogEntry[]>([]);
  const [simError, setSimError] = useState<string | null>(null);

  useEffect(() => {
    if (!instagramAccountId && accounts.length > 0 && workflows.length === 0) {
      setInstagramAccountId(accounts[0].id);
    }
  }, [accounts, instagramAccountId, workflows.length]);

  useEffect(() => {
    if (isNewDraft) return;
    if (workflows.length === 0) {
      setSelectedWorkflowId(null);
      return;
    }
    const current = workflows.find((w) => w.id === selectedWorkflowId) ?? workflows[0];
    if (current && current.id !== selectedWorkflowId) {
      loadWorkflow(current);
    }
  }, [workflows, selectedWorkflowId, isNewDraft]);

  function loadWorkflow(wf: WorkflowRecord) {
    setSelectedWorkflowId(wf.id);
    setIsNewDraft(false);
    setFlowName(wf.name);
    setInstagramAccountId(wf.instagramAccountId);
    setTriggerType(wf.triggerType);
    setSimEventType(wf.triggerType);
    setKeywordsText(wf.triggerKeywords.join(', '));
    setTargetPostScope(wf.targetPostScope === 'specific' ? 'specific' : 'any');
    setTargetPostId(wf.targetPostId || '');
    setTargetPostCaption(wf.targetPostCaption || '');
    setTargetPostPermalink(wf.targetPostPermalink || '');
    setSteps(wf.steps);
    setFlowActive(wf.isActive);
    setSelectedNodeId('trigger');
    setNotice(null);
    setSimMatched(null);
    setSimLogs([]);
  }

  function applyTemplate(template: 'comment_link' | 'dm_ai' | 'welcome_dm') {
    const firstAgentId = agents[0]?.id ?? '';
    setTemplateKey(template);
    setSelectedWorkflowId(null);
    setIsNewDraft(true);
    setInstagramAccountId(accounts[0]?.id ?? '');
    setFlowActive(true);
    setTargetPostScope('any');
    setTargetPostId('');
    setTargetPostCaption('');
    setTargetPostPermalink('');
    setSelectedNodeId('trigger');
    setInspectorTab('properties');
    setNotice(null);
    setSimMatched(null);
    setSimLogs([]);

    if (template === 'comment_link') {
      setFlowName('Entrega de Link por Comentário');
      setTriggerType('comment_keyword');
      setSimEventType('comment_keyword');
      setKeywordsText('quero, link, preço');
      setSimMessage('Eu quero o link!');
      setSteps([
        createDefaultStep('send_button_link', 1, firstAgentId),
        createDefaultStep('save_crm', 2, firstAgentId),
        createDefaultStep('ai_agent', 3, firstAgentId),
      ]);
    } else if (template === 'welcome_dm') {
      setFlowName('Boas-vindas no DM');
      setTriggerType('first_message');
      setSimEventType('first_message');
      setKeywordsText('');
      setSimMessage('Olá! Tudo bem?');
      setSteps([
        createDefaultStep('send_text', 1, firstAgentId),
        createDefaultStep('save_crm', 2, firstAgentId),
      ]);
    } else {
      setFlowName('Atendimento com IA');
      setTriggerType('dm_keyword');
      setSimEventType('dm_keyword');
      setKeywordsText('preço, valor, plano, curso');
      setSimMessage('Oi! Qual o valor do curso?');
      setSteps([
        createDefaultStep('save_crm', 1, firstAgentId),
        createDefaultStep('ai_agent', 2, firstAgentId),
      ]);
    }
  }

  async function handleFetchAccountPosts() {
    const targetAccount =
      accounts.find((a) => a.id === instagramAccountId) ?? accounts[0] ?? null;

    if (!targetAccount) {
      setPostsSource('error');
      setPostsMessage('Conecte uma conta do Instagram primeiro em Conexão Instagram.');
      return;
    }

    setLoadingPosts(true);
    setPostsMessage(null);
    try {
      const resp = await fetch(
        `/api/instagram/media?igBusinessAccountId=${encodeURIComponent(targetAccount.igBusinessAccountId)}`,
      );
      const data = (await resp.json()) as {
        source?: 'meta_live' | 'no_token' | 'error';
        posts?: InstagramMediaPost[];
        message?: string;
        error?: string;
      };

      if (data.source === 'meta_live' && Array.isArray(data.posts)) {
        setAccountPosts(data.posts);
        setPostsSource('meta_live');
        if (data.posts.length === 0) {
          setPostsMessage('Nenhuma postagem encontrada nessa conta do Instagram.');
        }
      } else if (data.source === 'no_token') {
        setAccountPosts([]);
        setPostsSource('no_token');
        setPostsMessage(
          data.message ||
            'Reconecte via OAuth da Meta para carregar suas postagens automaticamente ou cole o link do post/Reel abaixo.',
        );
      } else {
        setAccountPosts([]);
        setPostsSource('error');
        setPostsMessage(data.error || 'Não foi possível buscar as postagens da conta.');
      }
    } catch {
      setPostsSource('error');
      setPostsMessage('Erro de comunicação ao buscar as postagens da conta.');
    } finally {
      setLoadingPosts(false);
    }
  }

  function handleSelectPost(post: InstagramMediaPost) {
    setTargetPostScope('specific');
    setTargetPostId(post.id);
    setTargetPostCaption(post.caption);
    setTargetPostPermalink(post.permalink);
  }

  function handleAddStep(type: StepActionType) {
    if (steps.length >= 8) {
      setNotice({ kind: 'error', text: 'Cada fluxo suporta até 8 blocos de ação.' });
      return;
    }
    const newStep = createDefaultStep(type, steps.length + 1, agents[0]?.id ?? '');
    setSteps((prev) => [...prev, newStep]);
    setSelectedNodeId(newStep.id);
    setInspectorTab('properties');
  }

  function handleUpdateStep(stepId: string, patch: Partial<WorkflowStep>) {
    setSteps((prev) => prev.map((s) => (s.id === stepId ? { ...s, ...patch } : s)));
  }

  function handleMoveStep(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= steps.length) return;
    setSteps((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  }

  function handleRemoveStep(stepId: string) {
    if (steps.length <= 1) {
      setNotice({ kind: 'error', text: 'O fluxo precisa manter pelo menos 1 bloco de ação.' });
      return;
    }
    setSteps((prev) => prev.filter((s) => s.id !== stepId));
    if (selectedNodeId === stepId) {
      setSelectedNodeId('trigger');
    }
  }

  async function handleSaveWorkflow() {
    setSaving(true);
    setNotice(null);
    try {
      const parsedKeywords = keywordsText
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean);

      const savedId = await saveWorkflow(ownerId, {
        id: isNewDraft ? undefined : selectedWorkflowId ?? undefined,
        instagramAccountId,
        name: flowName,
        triggerType,
        triggerKeywords: parsedKeywords,
        targetPostScope: triggerType === 'comment_keyword' ? targetPostScope : 'any',
        targetPostId: triggerType === 'comment_keyword' ? targetPostId : '',
        targetPostCaption: triggerType === 'comment_keyword' ? targetPostCaption : '',
        targetPostPermalink: triggerType === 'comment_keyword' ? targetPostPermalink : '',
        steps,
        isActive: flowActive,
      });

      setSelectedWorkflowId(savedId);
      setIsNewDraft(false);
      setNotice({ kind: 'success', text: 'Automação salva com sucesso e pronta para disparar!' });
    } catch {
      setNotice({ kind: 'error', text: 'Não foi possível salvar o fluxo no banco de dados.' });
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(wf: WorkflowRecord) {
    await toggleWorkflowActive(wf.id, !wf.isActive);
    if (wf.id === selectedWorkflowId) {
      setFlowActive(!wf.isActive);
    }
  }

  async function handleToggleCurrentFlowActive() {
    const next = !flowActive;
    setFlowActive(next);
    if (selectedWorkflowId && !isNewDraft) {
      await toggleWorkflowActive(selectedWorkflowId, next);
    }
  }

  async function handleDeleteWorkflow(workflowId: string) {
    await deleteWorkflow(workflowId);
    setConfirmDeleteId(null);
    if (selectedWorkflowId === workflowId) {
      setSelectedWorkflowId(null);
    }
  }

  async function handleRunSimulation(e: React.FormEvent) {
    e.preventDefault();
    setSimRunning(true);
    setSimError(null);
    setSimLogs([]);
    setSimMatched(null);

    try {
      const keywords = keywordsText
        .split(',')
        .map((k) => k.trim().toLowerCase())
        .filter(Boolean);

      const typeMatches = simEventType === triggerType;
      const lowerMessage = simMessage.trim().toLowerCase();
      const keywordMatches =
        !TRIGGER_META[triggerType].needsKeywords ||
        keywords.length === 0 ||
        keywords.some((kw) => lowerMessage.includes(kw));

      const matched = typeMatches && keywordMatches;
      setSimMatched(matched);

      if (!matched) {
        return;
      }

      const logs: SimulationLogEntry[] = [];

      for (const step of steps) {
        if (step.type === 'send_text') {
          logs.push({
            nodeTitle: step.label,
            actionType: 'DM de texto enviada',
            output: step.content || '(mensagem vazia)',
          });
        } else if (step.type === 'send_button_link') {
          logs.push({
            nodeTitle: step.label,
            actionType: 'DM com botão enviada',
            output: step.content || 'Clique no botão abaixo:',
            button: {
              label: step.buttonLabel || 'Abrir link',
              url: step.buttonUrl || 'https://',
            },
          });
        } else if (step.type === 'save_crm') {
          logs.push({
            nodeTitle: step.label,
            actionType: 'CRM atualizado',
            output: `Tag "${step.crmTag || 'Interessado'}" aplicada ao perfil do cliente.`,
          });
        } else if (step.type === 'ai_agent') {
          const linkedAgent = agents.find((a) => a.id === step.aiAgentId) ?? agents[0];
          const personaToUse =
            linkedAgent?.persona ||
            'Você é um assistente comercial cordial respondendo DMs no Instagram em português.';

          const response = await fetch('/api/ai-agent/reply', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              persona: personaToUse,
              responseStyle: linkedAgent?.responseStyle ?? 'balanced',
              maxReplyLength: linkedAgent?.maxReplyLength ?? 'short',
              history: [],
              userMessage: simMessage,
              contextNote: step.content || undefined,
            }),
          });

          const data = (await response.json()) as { reply?: string; error?: string };
          if (!response.ok || !data.reply) {
            throw new Error(data.error || 'Erro ao acionar o Agente de IA.');
          }

          logs.push({
            nodeTitle: step.label,
            actionType: linkedAgent ? `Agente de IA · ${linkedAgent.name}` : 'Agente de IA',
            output: data.reply,
          });
        }
      }

      setSimLogs(logs);

      if (selectedWorkflowId && !isNewDraft) {
        await incrementWorkflowExecutions(selectedWorkflowId);
      }
    } catch (error) {
      setSimError(error instanceof Error ? error.message : 'Erro durante a simulação do fluxo.');
    } finally {
      setSimRunning(false);
    }
  }

  const selectedStep =
    selectedNodeId === 'trigger' ? null : steps.find((s) => s.id === selectedNodeId) ?? null;

  const parsedKeywordsPreview = keywordsText
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);

  const selectedAccount = accounts.find((a) => a.id === instagramAccountId) ?? null;

  return (
    <div className="space-y-4">
      {/* Barra superior do Flow Builder (Modelos + Novo Fluxo) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-slate-500">
          {selectedAccount ? (
            <span>
              Conta alvo:{' '}
              <strong className="font-semibold text-violet-800">@{selectedAccount.username}</strong>
            </span>
          ) : accounts.length > 0 ? (
            <span>Aplicando em todas as {accounts.length} conta(s) conectada(s)</span>
          ) : (
            <button
              type="button"
              onClick={onNavigateToConnect}
              className="font-semibold text-violet-700 hover:text-violet-900 underline"
            >
              Conecte seu Instagram para puxar suas postagens e Reels
            </button>
          )}
        </div>

        <div className="flex items-center gap-2.5">
          <select
            aria-label="Escolher modelo pronto"
            value={templateKey}
            onChange={(e) =>
              applyTemplate(e.target.value as 'comment_link' | 'dm_ai' | 'welcome_dm')
            }
            className="px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-violet-200 rounded-xl shadow-xs focus:outline-none focus:border-violet-500"
          >
            <option value="comment_link">Modelo: Comentário → Link</option>
            <option value="welcome_dm">Modelo: Boas-vindas no DM</option>
            <option value="dm_ai">Modelo: Atendimento com IA</option>
          </select>

          <button
            type="button"
            onClick={() => applyTemplate(templateKey)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-[#5B35F5] via-[#7C3AED] to-[#EC4899] rounded-xl shadow-sm hover:opacity-95 transition-opacity whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Novo Fluxo</span>
          </button>
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className={`px-4 py-3 text-xs font-medium rounded-xl border ${
            notice.kind === 'success'
              ? 'text-emerald-800 bg-emerald-50 border-emerald-200'
              : 'text-red-700 bg-red-50 border-red-200'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* Estúdio em 3 Colunas */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Coluna 1: Meus Fluxos */}
        <aside className="xl:col-span-3 bg-white border border-violet-100 rounded-2xl p-4 shadow-xs space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900">
              Meus Fluxos{' '}
              <span className="font-mono text-xs font-medium text-slate-400 tabular-nums">
                ({workflows.length})
              </span>
            </h2>
            <button
              type="button"
              onClick={() => applyTemplate('comment_link')}
              aria-label="Criar novo fluxo"
              className="w-7 h-7 inline-flex items-center justify-center rounded-lg bg-gradient-to-r from-[#5B35F5] to-[#7C3AED] text-white hover:opacity-95 transition-opacity"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          {loading ? (
            <div className="space-y-2.5">
              <div className="h-16 bg-violet-50 rounded-xl animate-pulse" />
              <div className="h-16 bg-violet-50 rounded-xl animate-pulse" />
            </div>
          ) : workflows.length === 0 ? (
            <div className="p-4 rounded-xl bg-violet-50/50 border border-violet-100 text-xs text-slate-600 leading-relaxed">
              Nenhum fluxo salvo ainda. Configure o gatilho e as ações ao lado e clique em{' '}
              <strong className="text-violet-800">Salvar Alterações</strong>.
            </div>
          ) : (
            <ul className="space-y-2.5">
              {workflows.map((wf) => {
                const isSelected = !isNewDraft && wf.id === selectedWorkflowId;
                return (
                  <li
                    key={wf.id}
                    className={`rounded-xl border transition-all p-3 ${
                      isSelected
                        ? 'border-violet-500 bg-violet-50/45 shadow-xs'
                        : 'border-violet-100 bg-white hover:border-violet-200'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      {wf.triggerType === 'comment_keyword' ? (
                        <InstagramIconBadge size="sm" />
                      ) : wf.steps.some((s) => s.type === 'ai_agent') ? (
                        <span className="w-7 h-7 rounded-lg bg-violet-100 text-violet-700 inline-flex items-center justify-center shrink-0">
                          <Bot className="w-4 h-4" />
                        </span>
                      ) : (
                        <span className="w-7 h-7 rounded-lg bg-sky-100 text-sky-600 inline-flex items-center justify-center shrink-0">
                          <Send className="w-4 h-4" />
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={() => loadWorkflow(wf)}
                        className="text-left min-w-0 flex-1"
                      >
                        <div className="text-xs font-bold text-slate-900 truncate">{wf.name}</div>
                        <div className="mt-1 flex items-center gap-2 text-[11px]">
                          <span
                            className={`font-semibold ${
                              wf.isActive ? 'text-emerald-700' : 'text-slate-500'
                            }`}
                          >
                            {wf.isActive ? 'Ativo' : 'Pausado'}
                          </span>
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                          <span className="text-slate-500 font-mono tabular-nums">
                            {wf.executionsCount} exec.
                          </span>
                        </div>
                      </button>

                      {confirmDeleteId === wf.id ? (
                        <div className="flex items-center gap-1.5 text-[11px] shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleDeleteWorkflow(wf.id)}
                            className="font-bold text-red-600"
                          >
                            Sim
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="text-slate-500"
                          >
                            Não
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(wf.id)}
                          aria-label={`Excluir ${wf.name}`}
                          className="p-1 text-slate-400 hover:text-red-600 shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="mt-2 pt-2 border-t border-violet-100/80 flex items-center justify-between text-[11px]">
                      <span className="text-slate-500 truncate">
                        {wf.triggerType === 'comment_keyword' && wf.targetPostScope === 'specific'
                          ? 'Post específico'
                          : `${wf.steps.length} ações`}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleToggleActive(wf)}
                        className="font-semibold text-violet-700 hover:text-violet-900"
                      >
                        {wf.isActive ? 'Pausar' : 'Ativar'}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>

        {/* Coluna 2: Canvas Visual de Nós */}
        <section className="xl:col-span-5 bg-[#F8F7FF] bg-[radial-gradient(#D8D4F6_1.2px,transparent_1.2px)] [background-size:18px_18px] border border-violet-100 rounded-2xl p-4 sm:p-5 flex flex-col justify-between min-h-[620px] gap-5 overflow-hidden">
          {/* Barra flutuante do fluxo selecionado */}
          <div className="bg-white border border-violet-100 rounded-2xl px-4 py-2.5 shadow-xs flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <InstagramIconBadge size="sm" />
              <input
                type="text"
                value={flowName}
                onChange={(e) => setFlowName(e.target.value)}
                maxLength={120}
                aria-label="Nome da automação"
                className="text-sm font-bold text-slate-900 bg-transparent border-b border-transparent hover:border-violet-200 focus:border-violet-500 focus:outline-none min-w-0 flex-1 py-0.5"
              />
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={flowActive}
              onClick={() => void handleToggleCurrentFlowActive()}
              className={`inline-flex items-center gap-2 px-2.5 py-1 rounded-full text-xs font-semibold transition-colors shrink-0 ${
                flowActive ? 'bg-emerald-500 text-white' : 'bg-slate-200 text-slate-600'
              }`}
            >
              <span>{flowActive ? 'Ativo' : 'Pausado'}</span>
              <span className="w-3.5 h-3.5 rounded-full bg-white shadow-xs" />
            </button>
          </div>

          {/* Área de nós + Dock lateral de ações rápidas */}
          <div className="flex items-start gap-3 sm:gap-4 flex-1">
            {/* Mini dock lateral flutuante */}
            <div className="hidden sm:flex flex-col items-center gap-1.5 p-1.5 bg-white border border-violet-100 rounded-2xl shadow-xs shrink-0">
              <button
                type="button"
                title="Selecionar Gatilho"
                onClick={() => {
                  setSelectedNodeId('trigger');
                  setInspectorTab('properties');
                }}
                className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors ${
                  selectedNodeId === 'trigger'
                    ? 'bg-pink-50 text-pink-600 ring-1 ring-pink-300'
                    : 'text-pink-500 hover:bg-pink-50'
                }`}
              >
                <Instagram className="w-4 h-4" />
              </button>

              <div className="w-5 h-px bg-violet-100 my-0.5" />

              <button
                type="button"
                title="Adicionar DM com Botão/Link"
                onClick={() => handleAddStep('send_button_link')}
                className="w-9 h-9 rounded-xl flex items-center justify-center text-blue-600 hover:bg-blue-50 transition-colors"
              >
                <Send className="w-4 h-4" />
              </button>
              <button
                type="button"
                title="Adicionar DM de texto"
                onClick={() => handleAddStep('send_text')}
                className="w-9 h-9 rounded-xl flex items-center justify-center text-sky-600 hover:bg-sky-50 transition-colors"
              >
                <MessageSquareText className="w-4 h-4" />
              </button>
              <button
                type="button"
                title="Adicionar Tag no CRM"
                onClick={() => handleAddStep('save_crm')}
                className="w-9 h-9 rounded-xl flex items-center justify-center text-violet-600 hover:bg-violet-50 transition-colors"
              >
                <Tag className="w-4 h-4" />
              </button>
              <button
                type="button"
                title="Adicionar Agente de IA"
                onClick={() => handleAddStep('ai_agent')}
                className="w-9 h-9 rounded-xl flex items-center justify-center text-emerald-600 hover:bg-emerald-50 transition-colors"
              >
                <Bot className="w-4 h-4" />
              </button>
            </div>

            {/* Fluxograma central escalável */}
            <div className="flex-1 flex flex-col items-center overflow-x-auto pb-2">
              <div
                className="w-full max-w-sm flex flex-col items-center origin-top transition-transform"
                style={{ transform: `scale(${zoom / 100})` }}
              >
                {/* Nó Gatilho (Rosa / Instagram) */}
                <button
                  type="button"
                  onClick={() => {
                    setSelectedNodeId('trigger');
                    setInspectorTab('properties');
                  }}
                  className={`relative w-full text-left bg-white rounded-2xl p-4 border-2 transition-all shadow-xs ${
                    selectedNodeId === 'trigger'
                      ? 'border-pink-500 ring-4 ring-pink-500/10'
                      : 'border-pink-300/90 hover:border-pink-400'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="w-2.5 h-2.5 rounded-full bg-pink-500 border-2 border-white absolute -left-1.5 top-1/2 -translate-y-1/2"
                  />

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <InstagramIconBadge size="sm" />
                      <div className="min-w-0">
                        <div className="text-[11px] font-bold text-pink-600">Gatilho</div>
                        <div className="text-xs font-bold text-slate-900 truncate">
                          {TRIGGER_META[triggerType].label}
                        </div>
                      </div>
                    </div>
                  </div>

                  {triggerType === 'comment_keyword' && (
                    <div className="mt-2.5 text-[11px] text-slate-600 flex items-center gap-1.5">
                      <ImageIcon className="w-3.5 h-3.5 text-pink-500 shrink-0" />
                      <span className="truncate">
                        {targetPostScope === 'specific'
                          ? targetPostCaption || targetPostPermalink || 'Post específico selecionado'
                          : 'Qualquer post ou Reel da conta'}
                      </span>
                    </div>
                  )}

                  {TRIGGER_META[triggerType].needsKeywords && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-violet-800">
                      {parsedKeywordsPreview.length > 0 ? (
                        parsedKeywordsPreview.slice(0, 5).map((kw) => (
                          <span
                            key={kw}
                            className="px-2.5 py-0.5 rounded-md bg-violet-100/80 text-violet-900"
                          >
                            {kw}
                          </span>
                        ))
                      ) : (
                        <span className="text-slate-400">Qualquer palavra</span>
                      )}
                    </div>
                  )}
                </button>

                {/* Nós de Ação conectados por setas violeta */}
                {steps.map((step, index) => {
                  const meta = ACTION_META[step.type];
                  const Icon = meta.icon;
                  const isSelected = selectedNodeId === step.id;
                  const linkedAgent =
                    step.type === 'ai_agent'
                      ? agents.find((a) => a.id === step.aiAgentId) ?? agents[0]
                      : null;

                  return (
                    <div key={step.id} className="w-full flex flex-col items-center">
                      {/* Conector SVG violeta */}
                      <svg
                        width="24"
                        height="28"
                        viewBox="0 0 24 28"
                        className="text-violet-600 shrink-0"
                        aria-hidden="true"
                      >
                        <line
                          x1="12"
                          y1="0"
                          x2="12"
                          y2="21"
                          stroke="currentColor"
                          strokeWidth="2"
                        />
                        <path
                          d="M7.5 17.5 L12 23.5 L16.5 17.5"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>

                      <div
                        className={`relative w-full bg-white rounded-2xl p-4 border-2 transition-all shadow-xs ${
                          isSelected
                            ? `${meta.borderClass} ring-4 ring-violet-500/10`
                            : `${meta.borderClass} hover:shadow-sm`
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`w-2.5 h-2.5 rounded-full ${meta.dotClass} border-2 border-white absolute -left-1.5 top-1/2 -translate-y-1/2`}
                        />

                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedNodeId(step.id);
                              setInspectorTab('properties');
                            }}
                            className="flex items-center gap-2 text-left min-w-0 flex-1"
                          >
                            <Icon className={`w-4 h-4 shrink-0 ${meta.iconClass}`} />
                            <span className="text-xs font-bold text-slate-900 truncate">
                              {step.label || meta.label}
                            </span>
                          </button>

                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleMoveStep(index, -1)}
                              disabled={index === 0}
                              aria-label="Mover ação para cima"
                              className="p-1 text-slate-400 hover:text-violet-700 disabled:opacity-30"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMoveStep(index, 1)}
                              disabled={index === steps.length - 1}
                              aria-label="Mover ação para baixo"
                              className="p-1 text-slate-400 hover:text-violet-700 disabled:opacity-30"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveStep(step.id)}
                              aria-label="Remover ação"
                              className="p-1 text-slate-400 hover:text-red-600"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            setSelectedNodeId(step.id);
                            setInspectorTab('properties');
                          }}
                          className="mt-2.5 block w-full text-left"
                        >
                          {step.type === 'send_button_link' ? (
                            <div className="space-y-2">
                              <div className="px-3 py-2 rounded-xl bg-sky-50/80 text-xs text-slate-700 line-clamp-2">
                                {step.content || 'Clique para editar a mensagem da DM'}
                              </div>
                              <div className="w-full py-2 px-3 rounded-xl bg-gradient-to-r from-blue-600 to-sky-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5">
                                <Link2 className="w-3.5 h-3.5" />
                                <span className="truncate">{step.buttonLabel || 'Acessar agora'}</span>
                              </div>
                            </div>
                          ) : step.type === 'save_crm' ? (
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium">
                              <span className="px-2.5 py-0.5 rounded-md bg-violet-100 text-violet-800">
                                {step.crmTag || 'Interessado'}
                              </span>
                            </div>
                          ) : step.type === 'ai_agent' ? (
                            <p className="text-xs text-slate-600 leading-relaxed">
                              {linkedAgent
                                ? `Continuar a conversa com ${linkedAgent.name}`
                                : 'Continuar a conversa com o Agente de IA'}
                            </p>
                          ) : (
                            <div className="px-3 py-2 rounded-xl bg-slate-50 text-xs text-slate-700 line-clamp-2">
                              {step.content || 'Clique para editar a mensagem de texto'}
                            </div>
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}

                {/* Barra rápida de adicionar blocos (mobile e desktop) */}
                <div className="mt-5 w-full grid grid-cols-2 gap-2">
                  {(Object.keys(ACTION_META) as StepActionType[]).map((actionType) => (
                    <button
                      key={actionType}
                      type="button"
                      onClick={() => handleAddStep(actionType)}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-violet-800 bg-white border border-violet-200 rounded-xl hover:border-violet-400 hover:bg-violet-50/60 transition-colors whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{ACTION_META[actionType].shortLabel}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Barra inferior de Zoom real */}
          <div className="flex items-center justify-between gap-2 pt-2">
            <div className="inline-flex items-center gap-1 bg-white border border-violet-100 rounded-xl px-2 py-1 shadow-xs text-xs text-slate-600">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(80, z - 10))}
                aria-label="Diminuir zoom"
                className="p-1 hover:text-violet-700"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <span className="font-mono tabular-nums px-1.5 text-slate-800 font-semibold">
                {zoom}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(115, z + 10))}
                aria-label="Aumentar zoom"
                className="p-1 hover:text-violet-700"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setZoom(100)}
                aria-label="Restaurar zoom"
                className="p-1 hover:text-violet-700 border-l border-violet-100 ml-1 pl-1.5"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            </div>

            <span className="text-[11px] text-slate-500 font-mono tabular-nums">
              {steps.length}/8 blocos
            </span>
          </div>
        </section>

        {/* Coluna 3: Propriedades & Testar Fluxo */}
        <section className="xl:col-span-4 bg-white border border-violet-100 rounded-2xl p-5 shadow-xs space-y-5">
          {/* Tabs estilo modelo */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setInspectorTab('properties')}
              className={`inline-flex items-center justify-center gap-1.5 py-2.5 px-3 text-xs font-semibold rounded-xl transition-all whitespace-nowrap ${
                inspectorTab === 'properties'
                  ? 'bg-gradient-to-r from-[#5B35F5] to-[#7C3AED] text-white shadow-xs'
                  : 'bg-violet-50/70 text-slate-700 hover:bg-violet-100/70'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Propriedades</span>
            </button>
            <button
              type="button"
              onClick={() => setInspectorTab('simulator')}
              className={`inline-flex items-center justify-center gap-1.5 py-2.5 px-3 text-xs font-semibold rounded-xl transition-all whitespace-nowrap ${
                inspectorTab === 'simulator'
                  ? 'bg-gradient-to-r from-[#5B35F5] to-[#7C3AED] text-white shadow-xs'
                  : 'bg-violet-50/70 text-slate-700 hover:bg-violet-100/70'
              }`}
            >
              <Play className="w-3.5 h-3.5" />
              <span>Testar Fluxo</span>
            </button>
          </div>

          {inspectorTab === 'properties' ? (
            <div className="space-y-4">
              {selectedNodeId === 'trigger' ? (
                <>
                  <div className="flex items-start gap-2.5">
                    <InstagramIconBadge size="md" />
                    <div>
                      <h2 className="text-sm font-bold text-slate-900">Configurar Gatilho</h2>
                      <p className="mt-0.5 text-xs text-slate-500 leading-relaxed">
                        {TRIGGER_META[triggerType].hint}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="flow-account"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Conta Instagram alvo
                    </label>
                    <select
                      id="flow-account"
                      value={instagramAccountId}
                      onChange={(e) => {
                        setInstagramAccountId(e.target.value);
                        setAccountPosts([]);
                        setPostsSource('idle');
                        setPostsMessage(null);
                      }}
                      className="w-full px-3 py-2.5 text-xs bg-white border border-violet-200 rounded-xl text-slate-900 focus:outline-none focus:border-violet-500"
                    >
                      <option value="">Todas as contas conectadas</option>
                      {accounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          @{acc.username} ({acc.displayName})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="trigger-type"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Evento disparador
                    </label>
                    <select
                      id="trigger-type"
                      value={triggerType}
                      onChange={(e) => {
                        const next = e.target.value as TriggerType;
                        setTriggerType(next);
                        setSimEventType(next);
                      }}
                      className="w-full px-3 py-2.5 text-xs bg-white border border-violet-200 rounded-xl text-slate-900 focus:outline-none focus:border-violet-500"
                    >
                      {(Object.keys(TRIGGER_META) as TriggerType[]).map((key) => (
                        <option key={key} value={key}>
                          {TRIGGER_META[key].label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Seletor de Postagens / Reels da Conta */}
                  {triggerType === 'comment_keyword' && (
                    <div className="space-y-2.5 pt-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-700">
                          Postagem / Reel alvo
                        </span>
                        {targetPostScope === 'specific' && (
                          <button
                            type="button"
                            onClick={() => void handleFetchAccountPosts()}
                            disabled={loadingPosts}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-violet-700 hover:text-violet-900 disabled:opacity-50"
                          >
                            <RefreshCw
                              className={`w-3 h-3 ${loadingPosts ? 'animate-spin' : ''}`}
                            />
                            <span>
                              {loadingPosts ? 'Buscando...' : 'Carregar posts da conta'}
                            </span>
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-1.5 p-1 bg-violet-50/70 rounded-xl border border-violet-100">
                        <button
                          type="button"
                          onClick={() => setTargetPostScope('any')}
                          className={`py-1.5 px-2 text-[11px] font-semibold rounded-lg transition-colors ${
                            targetPostScope === 'any'
                              ? 'bg-white text-violet-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Qualquer post / Reel
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setTargetPostScope('specific');
                            if (postsSource === 'idle' && accounts.length > 0) {
                              void handleFetchAccountPosts();
                            }
                          }}
                          className={`py-1.5 px-2 text-[11px] font-semibold rounded-lg transition-colors ${
                            targetPostScope === 'specific'
                              ? 'bg-white text-violet-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Post específico
                        </button>
                      </div>

                      {targetPostScope === 'specific' && (
                        <div className="space-y-2.5">
                          {accountPosts.length > 0 && (
                            <div className="grid grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-0.5">
                              {accountPosts.map((post) => {
                                const isChosen = targetPostId === post.id;
                                return (
                                  <button
                                    key={post.id}
                                    type="button"
                                    onClick={() => handleSelectPost(post)}
                                    className={`text-left rounded-xl overflow-hidden border-2 transition-all bg-white ${
                                      isChosen
                                        ? 'border-pink-500 ring-2 ring-pink-500/15'
                                        : 'border-violet-100 hover:border-violet-300'
                                    }`}
                                  >
                                    <div className="relative h-20 bg-gradient-to-br from-violet-100 via-fuchsia-50 to-pink-100 overflow-hidden">
                                      {post.thumbnailUrl ? (
                                        <img
                                          src={post.thumbnailUrl}
                                          alt={post.caption}
                                          referrerPolicy="no-referrer"
                                          className="w-full h-full object-cover"
                                        />
                                      ) : (
                                        <div className="w-full h-full flex items-center justify-center text-violet-400">
                                          {post.mediaType === 'VIDEO' ? (
                                            <Video className="w-5 h-5" />
                                          ) : (
                                            <ImageIcon className="w-5 h-5" />
                                          )}
                                        </div>
                                      )}
                                      {isChosen && (
                                        <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-pink-500 text-white flex items-center justify-center">
                                          <Check className="w-3 h-3" />
                                        </span>
                                      )}
                                    </div>
                                    <div className="p-2">
                                      <div className="text-[11px] font-medium text-slate-800 line-clamp-2 leading-snug">
                                        {post.caption}
                                      </div>
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          {postsMessage && (
                            <div className="p-2.5 rounded-xl bg-violet-50/70 border border-violet-100 text-[11px] text-slate-600 leading-relaxed">
                              {postsMessage}
                            </div>
                          )}

                          <div className="space-y-1.5">
                            <label
                              htmlFor="target-post-url"
                              className="block text-[11px] font-medium text-slate-600"
                            >
                              Ou cole o link do Post / Reel do Instagram
                            </label>
                            <input
                              id="target-post-url"
                              type="url"
                              value={targetPostPermalink}
                              onChange={(e) => {
                                setTargetPostPermalink(e.target.value);
                                if (!targetPostId && e.target.value.trim()) {
                                  setTargetPostId(`url_${Date.now()}`);
                                }
                              }}
                              placeholder="https://www.instagram.com/reel/..."
                              className="w-full px-3 py-2 text-xs font-mono bg-white border border-violet-200 rounded-xl text-slate-900 focus:outline-none focus:border-violet-500"
                            />
                          </div>

                          <div className="space-y-1">
                            <label
                              htmlFor="target-post-label"
                              className="block text-[11px] font-medium text-slate-600"
                            >
                              Identificação da postagem (opcional)
                            </label>
                            <input
                              id="target-post-label"
                              type="text"
                              value={targetPostCaption}
                              onChange={(e) => setTargetPostCaption(e.target.value)}
                              placeholder="Ex: Reel Plataforma de Inglês"
                              maxLength={200}
                              className="w-full px-3 py-2 text-xs bg-white border border-violet-200 rounded-xl text-slate-900 focus:outline-none focus:border-violet-500"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {TRIGGER_META[triggerType].needsKeywords && (
                    <div className="space-y-1.5">
                      <label
                        htmlFor="trigger-keywords"
                        className="block text-xs font-semibold text-slate-700"
                      >
                        Palavras-chave (separadas por vírgula)
                      </label>
                      <input
                        id="trigger-keywords"
                        type="text"
                        value={keywordsText}
                        onChange={(e) => setKeywordsText(e.target.value)}
                        placeholder="ex: quero, link, preço"
                        className="w-full px-3 py-2.5 text-xs bg-white border border-violet-200 rounded-xl text-slate-900 focus:outline-none focus:border-violet-500"
                      />
                    </div>
                  )}

                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none pt-1">
                    <input
                      type="checkbox"
                      checked={flowActive}
                      onChange={(e) => setFlowActive(e.target.checked)}
                      className="rounded border-violet-300 text-violet-600 focus:ring-violet-500"
                    />
                    <span>Fluxo ativo imediatamente ao salvar</span>
                  </label>
                </>
              ) : selectedStep ? (
                <>
                  <div>
                    <div className="text-xs font-semibold text-violet-700">
                      {ACTION_META[selectedStep.type].label}
                    </div>
                    <h2 className="mt-0.5 text-sm font-bold text-slate-900">
                      Configurar bloco selecionado
                    </h2>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="step-label" className="block text-xs font-semibold text-slate-700">
                      Rótulo no canvas
                    </label>
                    <input
                      id="step-label"
                      type="text"
                      value={selectedStep.label}
                      onChange={(e) => handleUpdateStep(selectedStep.id, { label: e.target.value })}
                      maxLength={120}
                      className="w-full px-3 py-2.5 text-xs bg-white border border-violet-200 rounded-xl text-slate-900 focus:outline-none focus:border-violet-500"
                    />
                  </div>

                  {(selectedStep.type === 'send_text' ||
                    selectedStep.type === 'send_button_link') && (
                    <div className="space-y-1.5">
                      <label
                        htmlFor="step-content"
                        className="block text-xs font-semibold text-slate-700"
                      >
                        Texto da DM
                      </label>
                      <textarea
                        id="step-content"
                        value={selectedStep.content}
                        onChange={(e) =>
                          handleUpdateStep(selectedStep.id, { content: e.target.value })
                        }
                        rows={4}
                        maxLength={2000}
                        className="w-full px-3 py-2.5 text-xs leading-relaxed bg-white border border-violet-200 rounded-xl text-slate-900 focus:outline-none focus:border-violet-500"
                      />
                    </div>
                  )}

                  {selectedStep.type === 'send_button_link' && (
                    <div className="space-y-3">
                      <div className="space-y-1.5">
                        <label
                          htmlFor="step-btn-label"
                          className="block text-xs font-semibold text-slate-700"
                        >
                          Texto do botão
                        </label>
                        <input
                          id="step-btn-label"
                          type="text"
                          value={selectedStep.buttonLabel}
                          onChange={(e) =>
                            handleUpdateStep(selectedStep.id, { buttonLabel: e.target.value })
                          }
                          maxLength={80}
                          className="w-full px-3 py-2.5 text-xs bg-white border border-violet-200 rounded-xl text-slate-900 focus:outline-none focus:border-violet-500"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="step-btn-url"
                          className="block text-xs font-semibold text-slate-700"
                        >
                          URL de destino (https://)
                        </label>
                        <input
                          id="step-btn-url"
                          type="url"
                          value={selectedStep.buttonUrl}
                          onChange={(e) =>
                            handleUpdateStep(selectedStep.id, { buttonUrl: e.target.value })
                          }
                          placeholder="https://fluent-classes.vercel.app"
                          maxLength={500}
                          className="w-full px-3 py-2.5 text-xs font-mono bg-white border border-violet-200 rounded-xl text-slate-900 focus:outline-none focus:border-violet-500"
                        />
                      </div>
                    </div>
                  )}

                  {selectedStep.type === 'save_crm' && (
                    <div className="space-y-1.5">
                      <label htmlFor="step-tag" className="block text-xs font-semibold text-slate-700">
                        Tag para aplicar ao lead
                      </label>
                      <input
                        id="step-tag"
                        type="text"
                        value={selectedStep.crmTag}
                        onChange={(e) =>
                          handleUpdateStep(selectedStep.id, { crmTag: e.target.value })
                        }
                        placeholder="ex: Curso de Inglês"
                        maxLength={40}
                        className="w-full px-3 py-2.5 text-xs bg-white border border-violet-200 rounded-xl text-slate-900 focus:outline-none focus:border-violet-500"
                      />
                    </div>
                  )}

                  {selectedStep.type === 'ai_agent' && (
                    <div className="space-y-3">
                      <div className="space-y-1.5">
                        <label
                          htmlFor="step-agent"
                          className="block text-xs font-semibold text-slate-700"
                        >
                          Agente de IA responsável
                        </label>
                        {agents.length > 0 ? (
                          <select
                            id="step-agent"
                            value={selectedStep.aiAgentId || agents[0].id}
                            onChange={(e) =>
                              handleUpdateStep(selectedStep.id, { aiAgentId: e.target.value })
                            }
                            className="w-full px-3 py-2.5 text-xs bg-white border border-violet-200 rounded-xl text-slate-900 focus:outline-none focus:border-violet-500"
                          >
                            {agents.map((ag) => (
                              <option key={ag.id} value={ag.id}>
                                {ag.name}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <div className="p-3 bg-violet-50/70 border border-violet-100 rounded-xl space-y-2">
                            <p className="text-xs text-slate-600">
                              Nenhum agente personalizado salvo ainda. Você já pode testar com o
                              agente padrão ou personalizar sua persona.
                            </p>
                            <button
                              type="button"
                              onClick={onNavigateToAgents}
                              className="text-xs font-semibold text-violet-700 hover:text-violet-900"
                            >
                              Personalizar Agente de IA
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="step-ai-context"
                          className="block text-xs font-semibold text-slate-700"
                        >
                          Contexto extra deste fluxo (opcional)
                        </label>
                        <textarea
                          id="step-ai-context"
                          value={selectedStep.content}
                          onChange={(e) =>
                            handleUpdateStep(selectedStep.id, { content: e.target.value })
                          }
                          rows={3}
                          maxLength={400}
                          placeholder="Ex: O cliente acabou de comentar no Reel pedindo o link da plataforma."
                          className="w-full px-3 py-2.5 text-xs bg-white border border-violet-200 rounded-xl text-slate-900 focus:outline-none focus:border-violet-500"
                        />
                      </div>
                    </div>
                  )}
                </>
              ) : null}

              <button
                type="button"
                onClick={() => void handleSaveWorkflow()}
                disabled={saving}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-xs font-semibold text-white bg-gradient-to-r from-[#5B35F5] via-[#7C3AED] to-[#EC4899] rounded-xl shadow-sm hover:opacity-95 disabled:opacity-50 transition-opacity"
              >
                <Check className="w-4 h-4" />
                <span>{saving ? 'Salvando alterações...' : 'Salvar Alterações'}</span>
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <form onSubmit={(e) => void handleRunSimulation(e)} className="space-y-3">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">Simular Execução do Fluxo</h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Valida o gatilho e executa cada ação em sequência (incluindo IA real).
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="sim-type" className="block text-xs font-semibold text-slate-700">
                    Evento simulado
                  </label>
                  <select
                    id="sim-type"
                    value={simEventType}
                    onChange={(e) => setSimEventType(e.target.value as TriggerType)}
                    className="w-full px-3 py-2.5 text-xs bg-white border border-violet-200 rounded-xl text-slate-900 focus:outline-none focus:border-violet-500"
                  >
                    {(Object.keys(TRIGGER_META) as TriggerType[]).map((key) => (
                      <option key={key} value={key}>
                        {TRIGGER_META[key].label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="sim-msg" className="block text-xs font-semibold text-slate-700">
                    Comentário ou DM do cliente
                  </label>
                  <input
                    id="sim-msg"
                    type="text"
                    value={simMessage}
                    onChange={(e) => setSimMessage(e.target.value)}
                    required
                    className="w-full px-3 py-2.5 text-xs bg-white border border-violet-200 rounded-xl text-slate-900 focus:outline-none focus:border-violet-500"
                  />
                </div>

                <button
                  type="submit"
                  disabled={simRunning}
                  className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 px-4 text-xs font-semibold text-white bg-gradient-to-r from-[#5B35F5] via-[#7C3AED] to-[#EC4899] rounded-xl shadow-sm hover:opacity-95 disabled:opacity-50 transition-opacity"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{simRunning ? 'Executando fluxo...' : 'Executar Simulação'}</span>
                </button>
              </form>

              {simError && (
                <div
                  role="alert"
                  className="px-3 py-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl"
                >
                  {simError}
                </div>
              )}

              {simMatched === false && (
                <div className="px-3.5 py-3 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl">
                  Gatilho não disparado: o tipo de evento ou a palavra-chave não correspondeu às
                  regras configuradas.
                </div>
              )}

              {simMatched === true && simLogs.length > 0 && (
                <div className="pt-3 border-t border-violet-100 space-y-3">
                  <div className="text-xs font-bold text-emerald-700">
                    Gatilho disparado · {simLogs.length} ação(ões) executada(s)
                  </div>
                  <div className="space-y-2.5">
                    {simLogs.map((log, i) => (
                      <div
                        key={`${log.nodeTitle}-${i}`}
                        className="p-3 bg-violet-50/50 border border-violet-100 rounded-xl space-y-1.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-900">{log.nodeTitle}</span>
                          <span className="text-[11px] font-medium text-violet-700">
                            {log.actionType}
                          </span>
                        </div>
                        <p className="text-slate-700 leading-relaxed whitespace-pre-wrap">
                          {log.output}
                        </p>
                        {log.button && (
                          <div className="pt-1">
                            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 rounded-lg">
                              <span>{log.button.label}</span>
                              <ExternalLink className="w-3 h-3" />
                            </span>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
