import { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bot,
  ExternalLink,
  Link2,
  MessageSquareText,
  Play,
  Plus,
  Tag,
  Trash2,
  Zap,
} from 'lucide-react';
import type { InstagramAccountRecord } from '../lib/fluxgram-repository.ts';
import {
  deleteWorkflow,
  incrementWorkflowExecutions,
  saveWorkflow,
  toggleWorkflowActive,
  type AiAgentRecord,
  type StepActionType,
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
}

type InspectorTab = 'properties' | 'simulator';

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
  { label: string; shortLabel: string; icon: typeof MessageSquareText }
> = {
  send_text: { label: 'Enviar DM de texto', shortLabel: '+ Texto DM', icon: MessageSquareText },
  send_button_link: { label: 'Enviar DM com Botão/Link', shortLabel: '+ Botão/Link', icon: Link2 },
  save_crm: { label: 'Salvar Tag no CRM', shortLabel: '+ Tag CRM', icon: Tag },
  ai_agent: { label: 'Ativar Agente de IA', shortLabel: '+ Agente IA', icon: Bot },
};

function createDefaultStep(type: StepActionType, index: number, defaultAgentId: string): WorkflowStep {
  const id = `step_${Date.now()}_${index}`;
  if (type === 'send_button_link') {
    return {
      id,
      type,
      label: 'Enviar link oficial',
      content: 'Separei o link direto que você pediu! Clique no botão abaixo para acessar:',
      buttonLabel: 'Acessar agora',
      buttonUrl: 'https://seusite.com.br/oferta',
      crmTag: '',
      aiAgentId: '',
    };
  }
  if (type === 'save_crm') {
    return {
      id,
      type,
      label: 'Classificar no CRM',
      content: '',
      buttonLabel: '',
      buttonUrl: '',
      crmTag: 'lead_quente',
      aiAgentId: '',
    };
  }
  if (type === 'ai_agent') {
    return {
      id,
      type,
      label: 'Responder com Agente de IA',
      content: 'Continue o atendimento respondendo a dúvida específica do cliente.',
      buttonLabel: '',
      buttonUrl: '',
      crmTag: '',
      aiAgentId: defaultAgentId,
    };
  }
  return {
    id,
    type: 'send_text',
    label: 'Boas-vindas no Direct',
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
}: FlowBuilderViewProps) {
  const [selectedWorkflowId, setSelectedWorkflowId] = useState<string | null>(null);
  const [isNewDraft, setIsNewDraft] = useState(false);

  // Editable workflow draft state
  const [flowName, setFlowName] = useState('Entrega de Link por Comentário');
  const [instagramAccountId, setInstagramAccountId] = useState('');
  const [triggerType, setTriggerType] = useState<TriggerType>('comment_keyword');
  const [keywordsText, setKeywordsText] = useState('quero, link, preço');
  const [steps, setSteps] = useState<WorkflowStep[]>(() => [
    createDefaultStep('send_button_link', 1, ''),
    createDefaultStep('save_crm', 2, ''),
  ]);
  const [flowActive, setFlowActive] = useState(true);

  // Selection & inspector tabs
  const [selectedNodeId, setSelectedNodeId] = useState<'trigger' | string>('trigger');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('properties');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Live Flow Simulator state
  const [simEventType, setSimEventType] = useState<TriggerType>('comment_keyword');
  const [simMessage, setSimMessage] = useState('Quero o link por favor!');
  const [simRunning, setSimRunning] = useState(false);
  const [simMatched, setSimMatched] = useState<boolean | null>(null);
  const [simLogs, setSimLogs] = useState<SimulationLogEntry[]>([]);
  const [simError, setSimError] = useState<string | null>(null);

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
    setSteps(wf.steps);
    setFlowActive(wf.isActive);
    setSelectedNodeId('trigger');
    setNotice(null);
    setSimMatched(null);
    setSimLogs([]);
  }

  function applyTemplate(template: 'comment_link' | 'dm_ai') {
    const firstAgentId = agents[0]?.id ?? '';
    setSelectedWorkflowId(null);
    setIsNewDraft(true);
    setInstagramAccountId(accounts[0]?.id ?? '');
    setFlowActive(true);
    setSelectedNodeId('trigger');
    setNotice(null);
    setSimMatched(null);
    setSimLogs([]);

    if (template === 'comment_link') {
      setFlowName('Entrega de Link por Comentário');
      setTriggerType('comment_keyword');
      setSimEventType('comment_keyword');
      setKeywordsText('quero, link, eu quero');
      setSimMessage('Eu quero o link!');
      setSteps([
        createDefaultStep('send_button_link', 1, firstAgentId),
        createDefaultStep('save_crm', 2, firstAgentId),
      ]);
    } else {
      setFlowName('Atendimento Comercial com IA');
      setTriggerType('dm_keyword');
      setSimEventType('dm_keyword');
      setKeywordsText('preço, valor, plano, orçamento');
      setSimMessage('Oi! Qual o valor do plano mensal?');
      setSteps([
        createDefaultStep('save_crm', 1, firstAgentId),
        createDefaultStep('ai_agent', 2, firstAgentId),
      ]);
    }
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
        steps,
        isActive: flowActive,
      });

      setSelectedWorkflowId(savedId);
      setIsNewDraft(false);
      setNotice({ kind: 'success', text: 'Fluxo salvo e pronto para execução.' });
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
            output: `Tag "${step.crmTag || 'lead'}" aplicada ao perfil do cliente.`,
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-2xl">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 text-balance">
            Visual Flow Builder
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
            Monte automações conectando gatilhos de comentários e DMs a mensagens, botões com link,
            tags de CRM e ao Agente de IA.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => applyTemplate('comment_link')}
            className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            Modelo: Comentário → Link
          </button>
          <button
            type="button"
            onClick={() => applyTemplate('dm_ai')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Modelo: DM → IA</span>
          </button>
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className={`px-4 py-3 text-xs rounded-lg border ${
            notice.kind === 'success'
              ? 'text-emerald-800 bg-emerald-50 border-emerald-200'
              : 'text-red-700 bg-red-50 border-red-200'
          }`}
        >
          {notice.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Coluna 1: Lista de Fluxos Salvos */}
        <aside className="lg:col-span-3 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
            <span className="text-xs font-medium text-slate-700">Seus fluxos</span>
            <span className="font-mono text-xs tabular-nums text-slate-500">
              {workflows.length}
            </span>
          </div>

          {loading ? (
            <div className="p-4 space-y-2.5">
              <div className="h-10 bg-slate-100 rounded animate-pulse" />
              <div className="h-10 bg-slate-100 rounded animate-pulse" />
            </div>
          ) : workflows.length === 0 ? (
            <div className="p-5 text-xs text-slate-500 leading-relaxed">
              Nenhum fluxo salvo ainda. Edite o fluxo no canvas ao lado e clique em{' '}
              <span className="font-medium text-slate-700">Salvar Fluxo</span>.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {workflows.map((wf) => {
                const isSelected = !isNewDraft && wf.id === selectedWorkflowId;
                return (
                  <li key={wf.id} className={isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'}>
                    <div className="px-4 py-3 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => loadWorkflow(wf)}
                          className="text-left min-w-0 flex-1"
                        >
                          <div
                            className={`text-xs font-semibold truncate ${
                              isSelected ? 'text-blue-900' : 'text-slate-900'
                            }`}
                          >
                            {wf.name}
                          </div>
                          <div className="mt-0.5 text-xs text-slate-500">
                            {wf.steps.length} ações ·{' '}
                            <span className="font-mono tabular-nums">{wf.executionsCount}</span>{' '}
                            exec.
                          </div>
                        </button>

                        {confirmDeleteId === wf.id ? (
                          <div className="flex items-center gap-1.5 text-xs shrink-0">
                            <button
                              type="button"
                              onClick={() => void handleDeleteWorkflow(wf.id)}
                              className="font-semibold text-red-700"
                            >
                              Excluir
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
                            className="p-1 text-slate-400 hover:text-red-700 shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="flex items-center justify-between text-xs">
                        <span className={wf.isActive ? 'text-emerald-700 font-medium' : 'text-slate-500'}>
                          {wf.isActive ? 'Ativo' : 'Pausado'}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleToggleActive(wf)}
                          className="text-blue-700 hover:text-blue-900 font-medium"
                        >
                          {wf.isActive ? 'Pausar' : 'Ativar'}
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>

        {/* Coluna 2: Canvas Visual de Nós */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-white flex items-center justify-between gap-3">
            <input
              type="text"
              value={flowName}
              onChange={(e) => setFlowName(e.target.value)}
              maxLength={120}
              aria-label="Nome do fluxo"
              className="text-sm font-semibold text-slate-900 bg-transparent border-b border-transparent hover:border-slate-200 focus:border-blue-600 focus:outline-none min-w-0 flex-1 py-0.5"
            />
            <button
              type="button"
              onClick={() => void handleSaveWorkflow()}
              disabled={saving}
              className="px-3.5 py-1.5 text-xs font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              {saving ? 'Salvando...' : 'Salvar Fluxo'}
            </button>
          </div>

          {/* Dot-grid Visual Canvas */}
          <div className="p-6 bg-slate-50 bg-[radial-gradient(#cbd5e1_1px,transparent_1px)] [background-size:16px_16px] flex flex-col items-center">
            {/* Nó Gatilho */}
            <button
              type="button"
              onClick={() => {
                setSelectedNodeId('trigger');
                setInspectorTab('properties');
              }}
              className={`w-full max-w-sm text-left bg-white rounded-lg p-4 border transition-colors ${
                selectedNodeId === 'trigger'
                  ? 'border-blue-600 ring-2 ring-blue-600/15'
                  : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-blue-700">
                  <Zap className="w-3.5 h-3.5" />
                  <span>Gatilho</span>
                </span>
                <span className="text-slate-400">
                  {instagramAccountId
                    ? `@${accounts.find((a) => a.id === instagramAccountId)?.username ?? 'conta'}`
                    : 'Todas as contas'}
                </span>
              </div>
              <div className="mt-1.5 text-sm font-semibold text-slate-900">
                {TRIGGER_META[triggerType].label}
              </div>
              {TRIGGER_META[triggerType].needsKeywords && (
                <div className="mt-1 text-xs font-mono text-slate-500 truncate">
                  {parsedKeywordsPreview.length > 0
                    ? parsedKeywordsPreview.join(' · ')
                    : 'Qualquer palavra'}
                </div>
              )}
            </button>

            {/* Nós de Ação conectados por linha SVG */}
            {steps.map((step, index) => {
              const meta = ACTION_META[step.type];
              const Icon = meta.icon;
              const isSelected = selectedNodeId === step.id;
              const linkedAgent =
                step.type === 'ai_agent'
                  ? agents.find((a) => a.id === step.aiAgentId) ?? agents[0]
                  : null;

              return (
                <div key={step.id} className="w-full max-w-sm flex flex-col items-center">
                  {/* Conector SVG */}
                  <svg
                    width="24"
                    height="28"
                    viewBox="0 0 24 28"
                    className="text-slate-300 shrink-0"
                    aria-hidden="true"
                  >
                    <line
                      x1="12"
                      y1="0"
                      x2="12"
                      y2="21"
                      stroke="currentColor"
                      strokeWidth="1.5"
                    />
                    <path d="M8 18 L12 24 L16 18" fill="none" stroke="currentColor" strokeWidth="1.5" />
                  </svg>

                  <div
                    className={`w-full bg-white rounded-lg p-4 border transition-colors ${
                      isSelected
                        ? 'border-blue-600 ring-2 ring-blue-600/15'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedNodeId(step.id);
                          setInspectorTab('properties');
                        }}
                        className="flex items-center gap-2 text-left min-w-0 flex-1"
                      >
                        <span className="font-mono text-xs text-slate-400 tabular-nums">
                          {String(index + 1).padStart(2, '0')}
                        </span>
                        <Icon className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                        <span className="text-xs font-medium text-slate-600 truncate">
                          {meta.label}
                        </span>
                      </button>

                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleMoveStep(index, -1)}
                          disabled={index === 0}
                          aria-label="Mover ação para cima"
                          className="p-1 text-slate-400 hover:text-slate-800 disabled:opacity-30"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMoveStep(index, 1)}
                          disabled={index === steps.length - 1}
                          aria-label="Mover ação para baixo"
                          className="p-1 text-slate-400 hover:text-slate-800 disabled:opacity-30"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveStep(step.id)}
                          aria-label="Remover ação"
                          className="p-1 text-slate-400 hover:text-red-700"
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
                      className="mt-2 block w-full text-left"
                    >
                      <div className="text-sm font-semibold text-slate-900 truncate">
                        {step.label}
                      </div>
                      <p className="mt-1 text-xs text-slate-500 line-clamp-2 leading-relaxed">
                        {step.type === 'save_crm'
                          ? `Aplicar tag: ${step.crmTag || '(não definida)'}`
                          : step.type === 'ai_agent'
                            ? linkedAgent
                              ? `Agente: ${linkedAgent.name}`
                              : 'Usando agente padrão (configure em Agente de IA)'
                            : step.type === 'send_button_link'
                              ? `${step.content || ''} [${step.buttonLabel || 'Botão'}]`
                              : step.content || '(clique para editar o texto)'}
                      </p>
                    </button>
                  </div>
                </div>
              );
            })}

            {/* Barra de adição de novos blocos */}
            <div className="mt-6 pt-4 border-t border-slate-200/80 w-full max-w-sm">
              <div className="text-xs font-medium text-slate-500 text-center mb-2.5">
                Adicionar próxima ação ({steps.length}/8)
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(Object.keys(ACTION_META) as StepActionType[]).map((actionType) => (
                  <button
                    key={actionType}
                    type="button"
                    onClick={() => handleAddStep(actionType)}
                    className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:border-blue-600 hover:text-blue-700 transition-colors whitespace-nowrap"
                  >
                    {ACTION_META[actionType].shortLabel}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Coluna 3: Inspetor de Propriedades & Simulador do Fluxo */}
        <section className="lg:col-span-4 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="p-2 border-b border-slate-200 bg-slate-50/70">
            <div className="grid grid-cols-2 gap-1 p-0.5 bg-slate-200/70 rounded-md">
              <button
                type="button"
                onClick={() => setInspectorTab('properties')}
                className={`py-1.5 text-xs font-medium rounded transition-colors ${
                  inspectorTab === 'properties'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Propriedades
              </button>
              <button
                type="button"
                onClick={() => setInspectorTab('simulator')}
                className={`py-1.5 text-xs font-medium rounded transition-colors ${
                  inspectorTab === 'simulator'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Testar Fluxo
              </button>
            </div>
          </div>

          {inspectorTab === 'properties' ? (
            <div className="p-5 space-y-4">
              {selectedNodeId === 'trigger' ? (
                <>
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">Configurar Gatilho</h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {TRIGGER_META[triggerType].hint}
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="flow-account"
                      className="block text-xs font-medium text-slate-700"
                    >
                      Conta Instagram alvo
                    </label>
                    <select
                      id="flow-account"
                      value={instagramAccountId}
                      onChange={(e) => setInstagramAccountId(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-blue-600"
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
                      className="block text-xs font-medium text-slate-700"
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
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-blue-600"
                    >
                      {(Object.keys(TRIGGER_META) as TriggerType[]).map((key) => (
                        <option key={key} value={key}>
                          {TRIGGER_META[key].label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {TRIGGER_META[triggerType].needsKeywords && (
                    <div className="space-y-1.5">
                      <label
                        htmlFor="trigger-keywords"
                        className="block text-xs font-medium text-slate-700"
                      >
                        Palavras-chave (separadas por vírgula)
                      </label>
                      <input
                        id="trigger-keywords"
                        type="text"
                        value={keywordsText}
                        onChange={(e) => setKeywordsText(e.target.value)}
                        placeholder="ex: quero, link, preço"
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-blue-600"
                      />
                    </div>
                  )}

                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none pt-1">
                    <input
                      type="checkbox"
                      checked={flowActive}
                      onChange={(e) => setFlowActive(e.target.checked)}
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                    />
                    <span>Fluxo ativo imediatamente ao salvar</span>
                  </label>
                </>
              ) : selectedStep ? (
                <>
                  <div>
                    <div className="text-xs font-medium text-blue-700">
                      {ACTION_META[selectedStep.type].label}
                    </div>
                    <h2 className="mt-0.5 text-sm font-semibold text-slate-900">
                      Configurar bloco selecionado
                    </h2>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="step-label" className="block text-xs font-medium text-slate-700">
                      Rótulo no canvas
                    </label>
                    <input
                      id="step-label"
                      type="text"
                      value={selectedStep.label}
                      onChange={(e) => handleUpdateStep(selectedStep.id, { label: e.target.value })}
                      maxLength={120}
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-blue-600"
                    />
                  </div>

                  {(selectedStep.type === 'send_text' ||
                    selectedStep.type === 'send_button_link') && (
                    <div className="space-y-1.5">
                      <label
                        htmlFor="step-content"
                        className="block text-xs font-medium text-slate-700"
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
                        className="w-full px-3 py-2 text-xs leading-relaxed bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-blue-600"
                      />
                    </div>
                  )}

                  {selectedStep.type === 'send_button_link' && (
                    <div className="space-y-3">
                      <div className="space-y-1">
                        <label
                          htmlFor="step-btn-label"
                          className="block text-xs font-medium text-slate-700"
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
                          className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-blue-600"
                        />
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor="step-btn-url"
                          className="block text-xs font-medium text-slate-700"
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
                          placeholder="https://seusite.com.br"
                          maxLength={500}
                          className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-blue-600"
                        />
                      </div>
                    </div>
                  )}

                  {selectedStep.type === 'save_crm' && (
                    <div className="space-y-1.5">
                      <label htmlFor="step-tag" className="block text-xs font-medium text-slate-700">
                        Tag para aplicar ao lead
                      </label>
                      <input
                        id="step-tag"
                        type="text"
                        value={selectedStep.crmTag}
                        onChange={(e) =>
                          handleUpdateStep(selectedStep.id, { crmTag: e.target.value })
                        }
                        placeholder="ex: interessado_ebook"
                        maxLength={40}
                        className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-blue-600"
                      />
                    </div>
                  )}

                  {selectedStep.type === 'ai_agent' && (
                    <div className="space-y-3">
                      <div className="space-y-1.5">
                        <label
                          htmlFor="step-agent"
                          className="block text-xs font-medium text-slate-700"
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
                            className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-blue-600"
                          >
                            {agents.map((ag) => (
                              <option key={ag.id} value={ag.id}>
                                {ag.name}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <div className="p-3 bg-slate-50 border border-slate-200 rounded-md space-y-2">
                            <p className="text-xs text-slate-600">
                              Nenhum agente personalizado salvo ainda. Você pode testar com o agente
                              padrão ou criar um personalizado.
                            </p>
                            <button
                              type="button"
                              onClick={onNavigateToAgents}
                              className="text-xs font-medium text-blue-700 hover:text-blue-900"
                            >
                              Criar Agente de IA agora
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="step-ai-context"
                          className="block text-xs font-medium text-slate-700"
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
                          placeholder="Ex: O cliente acabou de comentar no Reel sobre o curso de inglês."
                          className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-blue-600"
                        />
                      </div>
                    </div>
                  )}
                </>
              ) : null}
            </div>
          ) : (
            <div className="p-5 space-y-4">
              <form onSubmit={(e) => void handleRunSimulation(e)} className="space-y-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Simular Execução do Fluxo
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Valida o gatilho e executa todos os blocos em sequência (incluindo IA real).
                  </p>
                </div>

                <div className="space-y-1">
                  <label htmlFor="sim-type" className="block text-xs font-medium text-slate-700">
                    Tipo de evento recebido
                  </label>
                  <select
                    id="sim-type"
                    value={simEventType}
                    onChange={(e) => setSimEventType(e.target.value as TriggerType)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-blue-600"
                  >
                    {(Object.keys(TRIGGER_META) as TriggerType[]).map((key) => (
                      <option key={key} value={key}>
                        {TRIGGER_META[key].label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="sim-msg" className="block text-xs font-medium text-slate-700">
                    Mensagem ou comentário do cliente
                  </label>
                  <input
                    id="sim-msg"
                    type="text"
                    value={simMessage}
                    onChange={(e) => setSimMessage(e.target.value)}
                    required
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-blue-600"
                  />
                </div>

                <button
                  type="submit"
                  disabled={simRunning}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:opacity-50 transition-colors"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{simRunning ? 'Executando fluxo...' : 'Executar Simulação'}</span>
                </button>
              </form>

              {simError && (
                <div
                  role="alert"
                  className="px-3 py-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md"
                >
                  {simError}
                </div>
              )}

              {simMatched === false && (
                <div className="px-3.5 py-3 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md">
                  Gatilho não disparado: o tipo de evento ou a palavra-chave não correspondeu às
                  regras configuradas.
                </div>
              )}

              {simMatched === true && simLogs.length > 0 && (
                <div className="pt-3 border-t border-slate-100 space-y-3">
                  <div className="text-xs font-semibold text-emerald-700">
                    Gatilho disparado · {simLogs.length} ação(ões) executada(s)
                  </div>
                  <div className="space-y-2.5">
                    {simLogs.map((log, i) => (
                      <div
                        key={`${log.nodeTitle}-${i}`}
                        className="p-3 bg-slate-50 border border-slate-200 rounded-md space-y-1.5 text-xs"
                      >
                        <div className="flex items-center justify-between text-slate-500">
                          <span className="font-semibold text-slate-800">{log.nodeTitle}</span>
                          <span>{log.actionType}</span>
                        </div>
                        <p className="text-slate-700 leading-relaxed whitespace-pre-wrap">
                          {log.output}
                        </p>
                        {log.button && (
                          <div className="pt-1">
                            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-white border border-blue-200 rounded-md">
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
