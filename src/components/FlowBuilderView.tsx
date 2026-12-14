import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Bot,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Flame,
  Gift,
  Image as ImageIcon,
  Instagram,
  Link2,
  Maximize2,
  MessageCircle,
  MessageSquareText,
  Minus,
  Pencil,
  Play,
  Plus,
  Search,
  Send,
  SlidersHorizontal,
  Tag,
  Trash2,
  Users,
} from 'lucide-react';
import { InstagramPostsModal } from './InstagramPostsModal.tsx';
import { PostHookWizardModal, type HookChannel } from './PostHookWizardModal.tsx';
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
  activeAccountId: string;
  onSwitchAccount: (accountId: string) => void;
  agents: AiAgentRecord[];
  workflows: WorkflowRecord[];
  loading: boolean;
  onNavigateToAgents: () => void;
  onNavigateToConnect: () => void;
}

type InspectorTab = 'properties' | 'simulator';

interface SimulationLogEntry {
  nodeTitle: string;
  actionType: string;
  output: string;
  button?: { label: string; url: string };
}

interface LiveDiagnostics {
  syncedWorkflowsCount: number;
  activeWorkflowsCount: number;
  activeTokenIgAccountIds: string[];
  metaAppSecretConfigured: boolean;
  verifyTokenConfigured: boolean;
  webhookUrl: string;
  lastSyncedAt: string | null;
  cloud24hConfigured?: boolean;
  cloud24hProvider?: string;
  cloud24hLastPersistedAt?: string | null;
  recentExecutions: Array<{
    id: string;
    timestamp: string;
    eventKind: 'comment' | 'dm' | 'story';
    workflowName: string;
    senderLabel: string;
    incomingText: string;
    deliveryMode: 'meta_live' | 'dry_run_no_token' | 'meta_error';
    actionsSummary: string[];
  }>;
}

const TRIGGER_META: Record<TriggerType, { label: string; needsKeywords: boolean; hint: string }> = {
  comment_keyword: {
    label: 'Cliente comenta palavra-chave',
    needsKeywords: true,
    hint: 'Dispara quando alguém comenta uma das palavras abaixo no post ou Reel escolhido.',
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
    label: 'Resposta ou menção em Story',
    needsKeywords: true,
    hint: 'Dispara quando o cliente responde, reage ou menciona seu @ nos Stories (palavras-chave opcionais).',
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
    badgeBg: string;
  }
> = {
  reply_comment: {
    label: 'Responder no Comentário',
    shortLabel: 'Resp. Comentário',
    icon: MessageCircle,
    borderClass: 'border-amber-400/90',
    dotClass: 'bg-amber-500',
    iconClass: 'text-amber-600',
    badgeBg: 'bg-amber-50 text-amber-800',
  },
  send_button_link: {
    label: 'Enviar DM com Botão/Link',
    shortLabel: 'DM + Botão/Link',
    icon: Send,
    borderClass: 'border-blue-400/90',
    dotClass: 'bg-blue-500',
    iconClass: 'text-blue-600',
    badgeBg: 'bg-blue-50 text-blue-800',
  },
  send_text: {
    label: 'Enviar DM de texto',
    shortLabel: 'DM de Texto',
    icon: MessageSquareText,
    borderClass: 'border-sky-400/80',
    dotClass: 'bg-sky-500',
    iconClass: 'text-sky-600',
    badgeBg: 'bg-sky-50 text-sky-800',
  },
  save_crm: {
    label: 'Salvar Tag no CRM',
    shortLabel: 'Tag CRM',
    icon: Users,
    borderClass: 'border-violet-400/90',
    dotClass: 'bg-violet-600',
    iconClass: 'text-violet-600',
    badgeBg: 'bg-violet-50 text-violet-800',
  },
  ai_agent: {
    label: 'Agente de IA (Opcional)',
    shortLabel: 'Agente IA',
    icon: Bot,
    borderClass: 'border-emerald-400/90',
    dotClass: 'bg-emerald-500',
    iconClass: 'text-emerald-600',
    badgeBg: 'bg-emerald-50 text-emerald-800',
  },
};

function InstagramIconBadge({ size = 'md' }: { size?: 'sm' | 'md' }) {
  const box = size === 'sm' ? 'w-7 h-7 rounded-lg' : 'w-8 h-8 rounded-xl';
  return (
    <span
      className={`${box} inline-flex items-center justify-center bg-gradient-to-tr from-amber-400 via-pink-500 to-violet-600 text-white shrink-0`}
    >
      <Instagram className="w-4 h-4" />
    </span>
  );
}

function createDefaultStep(
  type: StepActionType,
  index: number,
  defaultAgentId: string,
): WorkflowStep {
  const id = `step_${Date.now()}_${index}`;
  if (type === 'reply_comment') {
    return {
      id,
      type,
      label: 'Responder no Comentário',
      content: 'Enviei o link no seu Direct! Dá uma olhada lá 👇',
      buttonLabel: '',
      buttonUrl: '',
      crmTag: '',
      aiAgentId: '',
    };
  }
  if (type === 'send_button_link') {
    return {
      id,
      type,
      label: 'Enviar DM com Botão/Link',
      content: 'Oi! Aqui está o link oficial que você pediu nos comentários 👇',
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
      content: 'Continue o atendimento tirando dúvidas sobre o link enviado com cordialidade.',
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
  activeAccountId,
  onSwitchAccount,
  agents,
  workflows,
  loading,
  onNavigateToAgents,
  onNavigateToConnect,
}: FlowBuilderViewProps) {
  const inspectorRef = useRef<HTMLElement | null>(null);
  const pendingCreatedIdRef = useRef<string | null>(null);
  const lastActiveAccountRef = useRef<string>(activeAccountId);
  const [showAllAccountsFlows, setShowAllAccountsFlows] = useState(false);
  const [selectedWorkflowId, setSelectedWorkflowId] = useState<string | null>(null);
  const [isNewDraft, setIsNewDraft] = useState(false);
  const [templateKey, setTemplateKey] = useState<
    'comment_link' | 'story_reply' | 'dm_ai' | 'welcome_dm'
  >('comment_link');

  // Editable workflow draft state (estrutura profissional completa Comentário -> Resposta Pública -> DM Link -> CRM -> IA)
  const [flowName, setFlowName] = useState('Entrega de Link por Comentário');
  const [instagramAccountId, setInstagramAccountId] = useState('');
  const [triggerType, setTriggerType] = useState<TriggerType>('comment_keyword');
  const [keywordsText, setKeywordsText] = useState('quero, eu quero, link, preço');
  const [targetPostScope, setTargetPostScope] = useState<TargetPostScope>('any');
  const [targetPostId, setTargetPostId] = useState('');
  const [targetPostCaption, setTargetPostCaption] = useState('');
  const [targetPostPermalink, setTargetPostPermalink] = useState('');
  const [steps, setSteps] = useState<WorkflowStep[]>(() => [
    createDefaultStep('reply_comment', 1, ''),
    createDefaultStep('send_button_link', 2, ''),
    createDefaultStep('save_crm', 3, ''),
    createDefaultStep('ai_agent', 4, ''),
  ]);
  const [flowActive, setFlowActive] = useState(true);

  // Popup de postagens, publicação direta e assistente de gancho ilimitado (Posts + Stories)
  const [postsModalOpen, setPostsModalOpen] = useState(false);
  const [hookWizardOpen, setHookWizardOpen] = useState(false);
  const [hookWizardChannel, setHookWizardChannel] = useState<HookChannel>('post');

  // Busca e filtro para gerenciar vários fluxos/ganchos por post e Stories
  const [flowSearch, setFlowSearch] = useState('');
  const [flowFilter, setFlowFilter] = useState<'all' | 'specific_post' | 'stories' | 'active'>(
    'all',
  );

  // Diagnóstico ao vivo do motor de automação real
  const [diagnostics, setDiagnostics] = useState<LiveDiagnostics | null>(null);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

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
    let active = true;
    const loadDiagnostics = () => {
      fetch('/api/automation/diagnostics')
        .then((r) => r.json())
        .then((data: LiveDiagnostics) => {
          if (active) setDiagnostics(data);
        })
        .catch(() => {
          if (active) setDiagnostics(null);
        });
    };
    loadDiagnostics();
    const timer = setInterval(loadDiagnostics, 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [workflows.length, accounts.length]);

  const scopedWorkflows =
    !activeAccountId || showAllAccountsFlows
      ? workflows
      : workflows.filter(
          (wf) =>
            wf.instagramAccountId === activeAccountId ||
            (!wf.instagramAccountId && activeAccountId === accounts[0]?.id),
        );

  // Ao trocar a conta ativa no Switcher, filtra os fluxos e aponta o editor para a nova conta
  useEffect(() => {
    if (!activeAccountId) return;
    const accountChanged = lastActiveAccountRef.current !== activeAccountId;
    lastActiveAccountRef.current = activeAccountId;
    if (!accountChanged) return;

    const nextAccountFlows = workflows.filter(
      (wf) =>
        wf.instagramAccountId === activeAccountId ||
        (!wf.instagramAccountId && activeAccountId === accounts[0]?.id),
    );
    setNotice(null);
    if (nextAccountFlows.length > 0) {
      loadWorkflow(nextAccountFlows[0]);
    } else {
      setSelectedWorkflowId(null);
      setIsNewDraft(true);
      setInstagramAccountId(activeAccountId);
      setTargetPostScope('any');
      setTargetPostId('');
      setTargetPostCaption('');
      setTargetPostPermalink('');
    }
  }, [activeAccountId, workflows, accounts]);

  useEffect(() => {
    if (!instagramAccountId && accounts.length > 0 && scopedWorkflows.length === 0) {
      setInstagramAccountId(activeAccountId || accounts[0].id);
    }
  }, [accounts, activeAccountId, instagramAccountId, scopedWorkflows.length]);

  useEffect(() => {
    if (isNewDraft) return;
    if (scopedWorkflows.length === 0) {
      setSelectedWorkflowId(null);
      if (activeAccountId) {
        setInstagramAccountId(activeAccountId);
      }
      return;
    }

    // Se acabamos de criar/duplicar um fluxo, aguarda o Firestore entregá-lo sem voltar para o primeiro
    if (pendingCreatedIdRef.current) {
      const created = workflows.find((w) => w.id === pendingCreatedIdRef.current);
      if (created) {
        pendingCreatedIdRef.current = null;
        loadWorkflow(created);
      }
      return;
    }

    if (!selectedWorkflowId) {
      loadWorkflow(scopedWorkflows[0]);
      return;
    }

    const exists = scopedWorkflows.some((w) => w.id === selectedWorkflowId);
    if (!exists) {
      loadWorkflow(scopedWorkflows[0]);
    }
  }, [scopedWorkflows, workflows, selectedWorkflowId, isNewDraft, activeAccountId]);

  function openNodeEditor(nodeId: 'trigger' | string) {
    setSelectedNodeId(nodeId);
    setInspectorTab('properties');
    if (typeof window !== 'undefined' && window.innerWidth < 1280) {
      inspectorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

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

  function openHookWizard(channel: HookChannel) {
    setHookWizardChannel(channel);
    setHookWizardOpen(true);
  }

  function applyTemplate(template: 'comment_link' | 'story_reply' | 'dm_ai' | 'welcome_dm') {
    const firstAgentId = agents[0]?.id ?? '';
    setTemplateKey(template);
    setSelectedWorkflowId(null);
    setIsNewDraft(true);
    setInstagramAccountId(activeAccountId || accounts[0]?.id || '');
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
      setKeywordsText('quero, eu quero, link, preço');
      setSimMessage('Eu quero o link!');
      setSteps([
        createDefaultStep('reply_comment', 1, firstAgentId),
        createDefaultStep('send_button_link', 2, firstAgentId),
        createDefaultStep('save_crm', 3, firstAgentId),
        createDefaultStep('ai_agent', 4, firstAgentId),
      ]);
    } else if (template === 'story_reply') {
      setFlowName('Automação de Story · Material / Link');
      setTriggerType('story_reply');
      setSimEventType('story_reply');
      setKeywordsText('quero, eu quero, link, material');
      setSimMessage('Eu quero!');
      const storyDm = createDefaultStep('send_button_link', 1, firstAgentId);
      storyDm.label = 'Enviar DM de resposta ao Story';
      storyDm.content = 'Oi! Vi sua resposta no meu Story 🔥 Aqui está o link que você pediu 👇';
      const storyTag = createDefaultStep('save_crm', 2, firstAgentId);
      storyTag.crmTag = 'Lead Story';
      setSteps([storyDm, storyTag, createDefaultStep('ai_agent', 3, firstAgentId)]);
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

  function handleSelectAnyPost() {
    setTargetPostScope('any');
    setTargetPostId('');
    setTargetPostCaption('');
    setTargetPostPermalink('');
    if (selectedWorkflowId && !isNewDraft) {
      const parsedKeywords = keywordsText
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean);
      void saveWorkflow(ownerId, {
        id: selectedWorkflowId,
        instagramAccountId,
        name: flowName,
        triggerType,
        triggerKeywords: parsedKeywords,
        targetPostScope: 'any',
        targetPostId: '',
        targetPostCaption: '',
        targetPostPermalink: '',
        steps,
        isActive: flowActive,
      }).then(() => {
        setNotice({
          kind: 'success',
          text: 'Fluxo atualizado para disparar em qualquer post da conta.',
        });
      });
    }
  }

  function handleSelectSpecificPost(post: { id: string; caption: string; permalink: string }) {
    setTriggerType('comment_keyword');
    setSimEventType('comment_keyword');
    setTargetPostScope('specific');
    setTargetPostId(post.id);
    setTargetPostCaption(post.caption);
    setTargetPostPermalink(post.permalink);

    if (selectedWorkflowId && !isNewDraft) {
      const parsedKeywords = keywordsText
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean);
      void saveWorkflow(ownerId, {
        id: selectedWorkflowId,
        instagramAccountId,
        name: flowName,
        triggerType: 'comment_keyword',
        triggerKeywords: parsedKeywords,
        targetPostScope: 'specific',
        targetPostId: post.id,
        targetPostCaption: post.caption,
        targetPostPermalink: post.permalink,
        steps,
        isActive: flowActive,
      })
        .then(() => {
          setNotice({
            kind: 'success',
            text: `Nova postagem vinculada e salva neste fluxo: "${post.caption.slice(0, 60)}"`,
          });
        })
        .catch(() => {
          setNotice({
            kind: 'error',
            text: 'Post selecionado no editor, mas falhou ao salvar automaticamente. Clique em Salvar Alterações.',
          });
        });
    } else {
      setNotice({
        kind: 'success',
        text: `Postagem vinculada ao gatilho: "${post.caption.slice(0, 60)}". Clique em Salvar Alterações para publicar o novo fluxo.`,
      });
    }
  }

  function handleAddStep(type: StepActionType) {
    if (steps.length >= 8) {
      setNotice({ kind: 'error', text: 'Cada fluxo suporta até 8 blocos de ação.' });
      return;
    }
    const newStep = createDefaultStep(type, steps.length + 1, agents[0]?.id ?? '');
    setSteps((prev) => [...prev, newStep]);
    openNodeEditor(newStep.id);
  }

  function handleDuplicateStep(step: WorkflowStep, index: number) {
    if (steps.length >= 8) {
      setNotice({ kind: 'error', text: 'Cada fluxo suporta até 8 blocos de ação.' });
      return;
    }
    const copy: WorkflowStep = {
      ...step,
      id: `step_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      label: `${step.label} (cópia)`.slice(0, 120),
    };
    setSteps((prev) => {
      const next = [...prev];
      next.splice(index + 1, 0, copy);
      return next;
    });
    openNodeEditor(copy.id);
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

      const supportsTargetScope =
        triggerType === 'comment_keyword' || triggerType === 'story_reply';
      const creatingNew = isNewDraft || !selectedWorkflowId;
      const savedId = await saveWorkflow(ownerId, {
        id: isNewDraft ? undefined : selectedWorkflowId ?? undefined,
        instagramAccountId,
        name: flowName,
        triggerType,
        triggerKeywords: parsedKeywords,
        targetPostScope: supportsTargetScope ? targetPostScope : 'any',
        targetPostId: supportsTargetScope ? targetPostId : '',
        targetPostCaption: supportsTargetScope ? targetPostCaption : '',
        targetPostPermalink: supportsTargetScope ? targetPostPermalink : '',
        steps,
        isActive: flowActive,
      });

      if (creatingNew) {
        pendingCreatedIdRef.current = savedId;
      }
      setSelectedWorkflowId(savedId);
      setIsNewDraft(false);
      setNotice({
        kind: 'success',
        text: 'Automação salva e sincronizada com o motor de Webhooks!',
      });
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

  async function handleDuplicateWorkflow(wf: WorkflowRecord) {
    setSaving(true);
    setNotice(null);
    try {
      const suffix = wf.triggerType === 'story_reply' ? '(Novo Story)' : '(Novo Post)';
      const clonedName = `${wf.name} ${suffix}`.slice(0, 120);
      const clonedSteps: WorkflowStep[] = wf.steps.map((s, idx) => ({
        ...s,
        id: `step_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
      }));
      const clonedId = await saveWorkflow(ownerId, {
        instagramAccountId: wf.instagramAccountId,
        name: clonedName,
        triggerType: wf.triggerType,
        triggerKeywords: wf.triggerKeywords,
        targetPostScope: 'any',
        targetPostId: '',
        targetPostCaption: '',
        targetPostPermalink: '',
        steps: clonedSteps,
        isActive: true,
      });

      pendingCreatedIdRef.current = clonedId;
      setSelectedWorkflowId(clonedId);
      setIsNewDraft(false);
      setFlowName(clonedName);
      setInstagramAccountId(wf.instagramAccountId);
      setTriggerType(wf.triggerType);
      setSimEventType(wf.triggerType);
      setKeywordsText(wf.triggerKeywords.join(', '));
      setTargetPostScope('any');
      setTargetPostId('');
      setTargetPostCaption('');
      setTargetPostPermalink('');
      setSteps(clonedSteps);
      setFlowActive(true);
      setSelectedNodeId('trigger');
      setInspectorTab('properties');

      setNotice({
        kind: 'success',
        text:
          wf.triggerType === 'story_reply'
            ? 'Fluxo de Story duplicado! Ajuste as palavras-chave ou o link nas Propriedades e salve.'
            : 'Fluxo duplicado sem vínculo de post! Escolha agora o novo post em "Ver / Criar Postagem".',
      });
    } catch {
      setNotice({ kind: 'error', text: 'Não foi possível duplicar o fluxo.' });
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateHookFlow(payload: {
    name: string;
    instagramAccountId: string;
    triggerType: TriggerType;
    triggerKeywords: string[];
    targetPostScope: TargetPostScope;
    targetPostId: string;
    targetPostCaption: string;
    targetPostPermalink: string;
    steps: WorkflowStep[];
    isActive: boolean;
  }) {
    const savedId = await saveWorkflow(ownerId, {
      instagramAccountId: payload.instagramAccountId,
      name: payload.name,
      triggerType: payload.triggerType,
      triggerKeywords: payload.triggerKeywords,
      targetPostScope: payload.targetPostScope,
      targetPostId: payload.targetPostId,
      targetPostCaption: payload.targetPostCaption,
      targetPostPermalink: payload.targetPostPermalink,
      steps: payload.steps,
      isActive: payload.isActive,
    });

    pendingCreatedIdRef.current = savedId;
    setSelectedWorkflowId(savedId);
    setIsNewDraft(false);
    setFlowName(payload.name);
    setInstagramAccountId(payload.instagramAccountId);
    setTriggerType(payload.triggerType);
    setSimEventType(payload.triggerType);
    setSimMessage(
      payload.triggerType === 'story_reply'
        ? payload.triggerKeywords[0] || '[menção no story]'
        : payload.triggerKeywords[0] || 'Eu quero!',
    );
    setKeywordsText(payload.triggerKeywords.join(', '));
    setTargetPostScope(payload.targetPostScope);
    setTargetPostId(payload.targetPostId);
    setTargetPostCaption(payload.targetPostCaption);
    setTargetPostPermalink(payload.targetPostPermalink);
    setSteps(payload.steps);
    setFlowActive(payload.isActive);
    setSelectedNodeId('trigger');
    setInspectorTab('properties');

    setNotice({
      kind: 'success',
      text:
        payload.triggerType === 'story_reply'
          ? `Automação de Story "${payload.name}" criada e ativada!`
          : `Gancho "${payload.name}" criado e ativado para o post escolhido!`,
    });
  }

  async function handleCopyWebhookUrl() {
    const url =
      typeof window !== 'undefined'
        ? `${window.location.origin}/api/webhooks/instagram`
        : diagnostics?.webhookUrl || '';
    try {
      await navigator.clipboard.writeText(url);
      setCopiedWebhook(true);
      setTimeout(() => setCopiedWebhook(false), 1800);
    } catch {
      setCopiedWebhook(false);
    }
  }

  async function handleRunSimulation(e: React.FormEvent) {
    e.preventDefault();
    setSimRunning(true);
    setSimError(null);
    setSimLogs([]);
    setSimMatched(null);

    try {
      const normalize = (s: string) =>
        s
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .trim();

      const keywords = keywordsText
        .split(',')
        .map((k) => normalize(k))
        .filter(Boolean);

      const typeMatches = simEventType === triggerType;
      const lowerMessage = normalize(simMessage);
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
        if (step.type === 'reply_comment') {
          logs.push({
            nodeTitle: step.label,
            actionType: 'Resposta pública no comentário',
            output: step.content || 'Enviei no seu Direct!',
          });
        } else if (step.type === 'send_text') {
          logs.push({
            nodeTitle: step.label,
            actionType: 'DM de texto enviada',
            output: step.content || '(mensagem vazia)',
          });
        } else if (step.type === 'send_button_link') {
          logs.push({
            nodeTitle: step.label,
            actionType: 'DM Private Reply com botão',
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

  const selectedAccount =
    accounts.find((a) => a.id === (instagramAccountId || activeAccountId)) ??
    accounts.find((a) => a.id === activeAccountId) ??
    accounts[0] ??
    null;
  const hasLiveOAuthToken = Boolean(
    selectedAccount &&
      (diagnostics?.activeTokenIgAccountIds.includes(selectedAccount.igBusinessAccountId) ||
        (accounts.length <= 1 &&
          diagnostics?.activeTokenIgAccountIds.includes('env_instagram_token'))),
  );
  const webhookCallbackUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/webhooks/instagram`
      : diagnostics?.webhookUrl || '';

  return (
    <div className="space-y-4">
      {/* Barra superior do Flow Builder */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          {selectedAccount ? (
            accounts.length > 1 ? (
              <div className="inline-flex items-center gap-2">
                <span>Conta alvo:</span>
                <select
                  aria-label="Selecionar conta alvo no Flow Builder"
                  value={activeAccountId || selectedAccount.id}
                  onChange={(e) => onSwitchAccount(e.target.value)}
                  className="px-2.5 py-1 text-xs font-bold text-violet-900 bg-white border border-violet-200 rounded-lg focus:outline-none focus:border-violet-500"
                >
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      @{acc.username}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <span>
                Conta alvo:{' '}
                <strong className="font-semibold text-violet-800">@{selectedAccount.username}</strong>
              </span>
            )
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

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => openHookWizard('post')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-gradient-to-r from-[#5B35F5] via-[#7C3AED] to-[#EC4899] rounded-xl shadow-sm hover:opacity-95 transition-opacity whitespace-nowrap"
          >
            <Gift className="w-3.5 h-3.5" />
            <span>+ Novo Gancho (Post)</span>
          </button>

          <button
            type="button"
            onClick={() => openHookWizard('story')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-gradient-to-r from-amber-500 via-pink-500 to-fuchsia-600 rounded-xl shadow-sm hover:opacity-95 transition-opacity whitespace-nowrap"
          >
            <Flame className="w-3.5 h-3.5" />
            <span>+ Gancho Story</span>
          </button>

          <button
            type="button"
            onClick={() => setPostsModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-violet-800 bg-white border border-violet-200 rounded-xl shadow-xs hover:bg-violet-50 hover:border-violet-400 transition-colors whitespace-nowrap"
          >
            <ImageIcon className="w-3.5 h-3.5 text-pink-500" />
            <span>Ver / Criar Postagem</span>
          </button>

          <select
            aria-label="Escolher modelo pronto"
            value={templateKey}
            onChange={(e) =>
              applyTemplate(
                e.target.value as 'comment_link' | 'story_reply' | 'dm_ai' | 'welcome_dm',
              )
            }
            className="px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-violet-200 rounded-xl shadow-xs focus:outline-none focus:border-violet-500"
          >
            <option value="comment_link">Modelo Pro: Comentário → Resp. + DM Link + IA</option>
            <option value="story_reply">Modelo: Automação de Stories (Resposta / Menção)</option>
            <option value="welcome_dm">Modelo: Boas-vindas no DM</option>
            <option value="dm_ai">Modelo: Atendimento com IA</option>
          </select>

          <button
            type="button"
            onClick={() => applyTemplate(templateKey)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-violet-800 bg-violet-50 border border-violet-200 rounded-xl hover:bg-violet-100 transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Fluxo em Branco</span>
          </button>
        </div>
      </div>

      {/* Checklist de Execução Real no Instagram (explica em tempo real o que está pronto para disparar no post) */}
      <div className="bg-white border border-violet-100 rounded-2xl p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-bold text-slate-900">
            Status da Automação Ao Vivo no Instagram
          </div>
          <div className="flex items-center gap-2 text-[11px]">
            <code className="px-2.5 py-1 bg-violet-50 text-violet-900 rounded-lg font-mono max-w-[260px] sm:max-w-md truncate">
              {webhookCallbackUrl}
            </code>
            <button
              type="button"
              onClick={() => void handleCopyWebhookUrl()}
              className="inline-flex items-center gap-1 px-2.5 py-1 font-semibold text-violet-700 bg-white border border-violet-200 rounded-lg hover:bg-violet-50 whitespace-nowrap"
            >
              {copiedWebhook ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
              <span>{copiedWebhook ? 'Copiado' : 'Copiar Webhook'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-2.5 text-xs">
          <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-slate-50/80 border border-slate-100">
            {(diagnostics?.activeWorkflowsCount ?? 0) > 0 ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
            )}
            <div className="min-w-0">
              <div className="font-semibold text-slate-900">
                1. Fluxo ativo no motor ({diagnostics?.activeWorkflowsCount ?? 0})
              </div>
              <div className="text-[11px] text-slate-500">
                {(diagnostics?.activeWorkflowsCount ?? 0) > 0
                  ? 'Sincronizado e pronto para responder comentários, Stories e DMs.'
                  : 'Clique em "Salvar Alterações" para ativar no servidor.'}
              </div>
            </div>
          </div>

          <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-slate-50/80 border border-slate-100">
            {hasLiveOAuthToken ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
            )}
            <div className="min-w-0">
              <div className="font-semibold text-slate-900">
                2. Token OAuth da Meta {hasLiveOAuthToken ? 'Ativo' : 'Pendente'}
              </div>
              <div className="text-[11px] text-slate-500">
                {hasLiveOAuthToken ? (
                  'Pronto para enviar DM Private Reply e resposta pública.'
                ) : (
                  <button
                    type="button"
                    onClick={onNavigateToConnect}
                    className="text-violet-700 font-semibold underline hover:text-violet-900"
                  >
                    Conecte via OAuth oficial da Meta (Sandbox não envia DM real)
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-slate-50/80 border border-slate-100">
            {diagnostics?.metaAppSecretConfigured && diagnostics?.verifyTokenConfigured ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
            )}
            <div className="min-w-0">
              <div className="font-semibold text-slate-900">
                3. Webhook Meta (`comments` + `messages`)
              </div>
              <div className="text-[11px] text-slate-500">
                Cadastre a URL acima na Meta Developers e assine os campos{' '}
                <code className="font-mono text-slate-700">comments</code> e{' '}
                <code className="font-mono text-slate-700">messages</code>.
              </div>
            </div>
          </div>

          <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-slate-50/80 border border-slate-100">
            {diagnostics?.cloud24hConfigured ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
            )}
            <div className="min-w-0">
              <div className="font-semibold text-slate-900">
                4. Modo 24h na Nuvem {diagnostics?.cloud24hConfigured ? 'Ativo' : 'Pendente'}
              </div>
              <div className="text-[11px] text-slate-500">
                {diagnostics?.cloud24hConfigured
                  ? 'Fluxos, tokens e leads salvos na nuvem — responde mesmo com o site fechado.'
                  : 'Conecte Upstash Redis (grátis) na aba Storage da Vercel para rodar 24h com o site fechado.'}
              </div>
            </div>
          </div>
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
        {/* Coluna 1: Meus Fluxos (suporta dezenas/centenas de posts e materiais gratuitos) */}
        <aside className="xl:col-span-3 bg-white border border-violet-100 rounded-2xl p-4 shadow-xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Meus Fluxos{' '}
                <span className="font-mono text-xs font-medium text-slate-400 tabular-nums">
                  ({scopedWorkflows.length})
                </span>
              </h2>
              <p className="text-[11px] text-slate-500">
                {selectedAccount && !showAllAccountsFlows
                  ? `Conta @${selectedAccount.username} · Posts e Stories`
                  : 'Todas as contas · Posts, Reels e Stories'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => openHookWizard('post')}
              title="Criar novo gancho para post ou Story"
              aria-label="Criar novo gancho para post ou Story"
              className="w-7 h-7 inline-flex items-center justify-center rounded-lg bg-gradient-to-r from-[#5B35F5] to-[#EC4899] text-white hover:opacity-95 transition-opacity shrink-0"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          {accounts.length > 1 && (
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setShowAllAccountsFlows(false)}
                className={`py-1 px-2 rounded-lg truncate transition-colors ${
                  !showAllAccountsFlows
                    ? 'bg-white text-violet-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                @{selectedAccount?.username || 'Conta'}
              </button>
              <button
                type="button"
                onClick={() => setShowAllAccountsFlows(true)}
                className={`py-1 px-2 rounded-lg transition-colors ${
                  showAllAccountsFlows
                    ? 'bg-white text-violet-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Todas ({workflows.length})
              </button>
            </div>
          )}

          {scopedWorkflows.length > 0 && (
            <div className="space-y-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={flowSearch}
                  onChange={(e) => setFlowSearch(e.target.value)}
                  placeholder="Buscar por nome, post, Story ou palavra..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs text-slate-800 bg-slate-50 border border-violet-100 rounded-xl focus:bg-white focus:border-violet-400 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-4 gap-1 p-1 bg-violet-50/70 rounded-xl text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => setFlowFilter('all')}
                  className={`py-1 rounded-lg transition-colors ${
                    flowFilter === 'all'
                      ? 'bg-white text-violet-900 shadow-xs'
                      : 'text-slate-500 hover:text-violet-800'
                  }`}
                >
                  Todos
                </button>
                <button
                  type="button"
                  onClick={() => setFlowFilter('specific_post')}
                  className={`py-1 rounded-lg transition-colors ${
                    flowFilter === 'specific_post'
                      ? 'bg-white text-violet-900 shadow-xs'
                      : 'text-slate-500 hover:text-violet-800'
                  }`}
                >
                  Posts
                </button>
                <button
                  type="button"
                  onClick={() => setFlowFilter('stories')}
                  className={`py-1 rounded-lg transition-colors ${
                    flowFilter === 'stories'
                      ? 'bg-white text-pink-700 shadow-xs'
                      : 'text-slate-500 hover:text-pink-700'
                  }`}
                >
                  Stories
                </button>
                <button
                  type="button"
                  onClick={() => setFlowFilter('active')}
                  className={`py-1 rounded-lg transition-colors ${
                    flowFilter === 'active'
                      ? 'bg-white text-violet-900 shadow-xs'
                      : 'text-slate-500 hover:text-violet-800'
                  }`}
                >
                  Ativos
                </button>
              </div>
            </div>
          )}

          {loading ? (
            <div className="space-y-2.5">
              <div className="h-16 bg-violet-50 rounded-xl animate-pulse" />
              <div className="h-16 bg-violet-50 rounded-xl animate-pulse" />
            </div>
          ) : scopedWorkflows.length === 0 ? (
            <div className="p-4 rounded-xl bg-violet-50/50 border border-violet-100 text-xs text-slate-600 leading-relaxed space-y-2.5">
              <p>
                Nenhum fluxo salvo ainda{' '}
                {selectedAccount && !showAllAccountsFlows ? (
                  <>
                    para <strong className="text-violet-800">@{selectedAccount.username}</strong>
                  </>
                ) : null}
                . Crie um gancho para{' '}
                <strong className="text-violet-800">Posts/Reels</strong> ou para{' '}
                <strong className="text-pink-700">Stories</strong> em segundos.
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => openHookWizard('post')}
                  className="py-2 text-xs font-bold text-white bg-gradient-to-r from-[#5B35F5] to-[#EC4899] rounded-xl"
                >
                  Gancho Post
                </button>
                <button
                  type="button"
                  onClick={() => openHookWizard('story')}
                  className="py-2 text-xs font-bold text-white bg-gradient-to-r from-amber-500 via-pink-500 to-fuchsia-600 rounded-xl"
                >
                  Gancho Story
                </button>
              </div>
            </div>
          ) : (
            (() => {
              const queryText = flowSearch.trim().toLowerCase();
              const filteredWorkflows = scopedWorkflows.filter((wf) => {
                if (
                  flowFilter === 'specific_post' &&
                  (wf.triggerType !== 'comment_keyword' || wf.targetPostScope !== 'specific')
                ) {
                  return false;
                }
                if (flowFilter === 'stories' && wf.triggerType !== 'story_reply') {
                  return false;
                }
                if (flowFilter === 'active' && !wf.isActive) {
                  return false;
                }
                if (!queryText) return true;
                const haystack = [
                  wf.name,
                  wf.targetPostCaption || '',
                  wf.triggerKeywords.join(' '),
                  ...wf.steps.map((s) => `${s.crmTag} ${s.buttonLabel}`),
                ]
                  .join(' ')
                  .toLowerCase();
                return haystack.includes(queryText);
              });

              if (filteredWorkflows.length === 0) {
                return (
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100 text-xs text-slate-500 text-center">
                    Nenhum fluxo encontrado para este filtro.
                  </div>
                );
              }

              return (
                <ul className="space-y-2.5 max-h-[620px] overflow-y-auto pr-0.5">
                  {filteredWorkflows.map((wf) => {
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
                          ) : wf.triggerType === 'story_reply' ? (
                            <span className="w-7 h-7 rounded-lg bg-gradient-to-tr from-amber-500 via-pink-500 to-fuchsia-600 text-white inline-flex items-center justify-center shrink-0">
                              <Flame className="w-4 h-4" />
                            </span>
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
                            <div className="text-xs font-bold text-slate-900 truncate">
                              {wf.name}
                            </div>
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
                            <div className="flex items-center gap-0.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => void handleDuplicateWorkflow(wf)}
                                title={
                                  wf.triggerType === 'story_reply'
                                    ? 'Duplicar fluxo de Story'
                                    : 'Duplicar para outro post'
                                }
                                aria-label={`Duplicar ${wf.name}`}
                                className="p-1 text-slate-400 hover:text-violet-700"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(wf.id)}
                                title="Excluir fluxo"
                                aria-label={`Excluir ${wf.name}`}
                                className="p-1 text-slate-400 hover:text-red-600"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Resumo do post vinculado e palavras-chave */}
                        {wf.triggerType === 'comment_keyword' && (
                          <div className="mt-2 space-y-1">
                            <div className="flex items-center gap-1 text-[11px] text-slate-600 truncate">
                              <ImageIcon className="w-3 h-3 text-pink-500 shrink-0" />
                              <span className="truncate">
                                {wf.targetPostScope === 'specific'
                                  ? wf.targetPostCaption || 'Post específico'
                                  : 'Qualquer post da conta'}
                              </span>
                            </div>
                            {wf.triggerKeywords.length > 0 && (
                              <div className="flex flex-wrap gap-1">
                                {wf.triggerKeywords.slice(0, 3).map((kw) => (
                                  <span
                                    key={kw}
                                    className="px-1.5 py-0.5 rounded-md bg-violet-100/70 text-violet-800 text-[10px] font-semibold"
                                  >
                                    {kw}
                                  </span>
                                ))}
                                {wf.triggerKeywords.length > 3 && (
                                  <span className="text-[10px] text-slate-400">
                                    +{wf.triggerKeywords.length - 3}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Resumo de automação de Stories */}
                        {wf.triggerType === 'story_reply' && (
                          <div className="mt-2 space-y-1">
                            <div className="flex items-center gap-1 text-[11px] text-pink-700 font-medium truncate">
                              <Flame className="w-3 h-3 text-pink-500 shrink-0" />
                              <span className="truncate">
                                {wf.targetPostScope === 'specific'
                                  ? wf.targetPostCaption || 'Story específico (24h)'
                                  : 'Todos os Stories (respostas e menções)'}
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {wf.triggerKeywords.length > 0 ? (
                                <>
                                  {wf.triggerKeywords.slice(0, 3).map((kw) => (
                                    <span
                                      key={kw}
                                      className="px-1.5 py-0.5 rounded-md bg-pink-100/80 text-pink-800 text-[10px] font-semibold"
                                    >
                                      {kw}
                                    </span>
                                  ))}
                                  {wf.triggerKeywords.length > 3 && (
                                    <span className="text-[10px] text-slate-400">
                                      +{wf.triggerKeywords.length - 3}
                                    </span>
                                  )}
                                </>
                              ) : (
                                <span className="px-1.5 py-0.5 rounded-md bg-amber-100/80 text-amber-800 text-[10px] font-semibold">
                                  Qualquer resposta / menção @
                                </span>
                              )}
                            </div>
                          </div>
                        )}

                        <div className="mt-2 pt-2 border-t border-violet-100/80 flex items-center justify-between text-[11px]">
                          <span className="text-slate-500 truncate">
                            {wf.steps.length} ações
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
              );
            })()
          )}
        </aside>

        {/* Coluna 2: Canvas Visual de Nós */}
        <section className="xl:col-span-5 bg-[#F8F7FF] bg-[radial-gradient(#D8D4F6_1.2px,transparent_1.2px)] [background-size:18px_18px] border border-violet-100 rounded-2xl p-4 sm:p-5 flex flex-col justify-between min-h-[660px] gap-5">
          {/* Barra flutuante do fluxo selecionado (responsiva sem corte) */}
          <div className="bg-white border border-violet-100 rounded-2xl px-3.5 py-2.5 shadow-xs flex flex-wrap items-center justify-between gap-2.5">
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
          <div className="flex items-start gap-3 flex-1">
            {/* Mini dock lateral flutuante */}
            <div className="hidden sm:flex flex-col items-center gap-1.5 p-1.5 bg-white border border-violet-100 rounded-2xl shadow-xs shrink-0">
              <button
                type="button"
                title="Editar Gatilho"
                onClick={() => openNodeEditor('trigger')}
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
                title="Adicionar Resposta no Comentário"
                onClick={() => handleAddStep('reply_comment')}
                className="w-9 h-9 rounded-xl flex items-center justify-center text-amber-600 hover:bg-amber-50 transition-colors"
              >
                <MessageCircle className="w-4 h-4" />
              </button>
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
            <div className="flex-1 flex flex-col items-center min-w-0 pb-2">
              <div
                className="w-full max-w-md flex flex-col items-center origin-top transition-transform"
                style={{ transform: `scale(${zoom / 100})` }}
              >
                {/* Nó Gatilho (Rosa / Instagram) */}
                <div
                  className={`relative w-full bg-white rounded-2xl p-4 border-2 transition-all shadow-xs ${
                    selectedNodeId === 'trigger'
                      ? 'border-pink-500 ring-4 ring-pink-500/10'
                      : 'border-pink-300/90 hover:border-pink-400'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="w-2.5 h-2.5 rounded-full bg-pink-500 border-2 border-white absolute -left-1.5 top-1/2 -translate-y-1/2"
                  />

                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => openNodeEditor('trigger')}
                      className="flex items-center gap-2.5 text-left min-w-0 flex-1"
                    >
                      <InstagramIconBadge size="sm" />
                      <div className="min-w-0">
                        <div className="text-[11px] font-bold text-pink-600">
                          PASSO 0 · GATILHO
                        </div>
                        <div className="text-xs font-bold text-slate-900 truncate">
                          {TRIGGER_META[triggerType].label}
                        </div>
                      </div>
                    </button>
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

                  {triggerType === 'story_reply' && (
                    <div className="mt-2.5 text-[11px] text-pink-700 font-medium flex items-center gap-1.5">
                      <Flame className="w-3.5 h-3.5 text-pink-500 shrink-0" />
                      <span className="truncate">
                        {targetPostScope === 'specific'
                          ? targetPostCaption || 'Story específico (ativo 24h)'
                          : 'Todos os Stories (respostas, reações e menções @)'}
                      </span>
                    </div>
                  )}

                  {TRIGGER_META[triggerType].needsKeywords && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-violet-800">
                      {parsedKeywordsPreview.length > 0 ? (
                        parsedKeywordsPreview.slice(0, 6).map((kw) => (
                          <span
                            key={kw}
                            className="px-2.5 py-0.5 rounded-md bg-violet-100/80 text-violet-900"
                          >
                            {kw}
                          </span>
                        ))
                      ) : (
                        <span className="text-slate-400">
                          {triggerType === 'story_reply'
                            ? 'Qualquer resposta, reação ou menção @'
                            : 'Qualquer palavra'}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Barra de ações explícitas do Gatilho */}
                  <div className="mt-3 pt-2.5 border-t border-pink-100 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => openNodeEditor('trigger')}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-pink-700 bg-pink-50 hover:bg-pink-100 rounded-lg transition-colors"
                    >
                      <Pencil className="w-3 h-3" />
                      <span>Editar gatilho</span>
                    </button>
                    {triggerType === 'comment_keyword' && (
                      <button
                        type="button"
                        onClick={() => setPostsModalOpen(true)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-violet-700 bg-violet-50 hover:bg-violet-100 rounded-lg transition-colors"
                      >
                        <ImageIcon className="w-3 h-3" />
                        <span>Escolher Post</span>
                      </button>
                    )}
                    {triggerType === 'story_reply' && (
                      <button
                        type="button"
                        onClick={() => openHookWizard('story')}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-pink-700 bg-pink-50 hover:bg-pink-100 rounded-lg transition-colors"
                      >
                        <Flame className="w-3 h-3" />
                        <span>Novo Story</span>
                      </button>
                    )}
                  </div>
                </div>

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
                        height="26"
                        viewBox="0 0 24 26"
                        className="text-violet-600 shrink-0"
                        aria-hidden="true"
                      >
                        <line
                          x1="12"
                          y1="0"
                          x2="12"
                          y2="19"
                          stroke="currentColor"
                          strokeWidth="2"
                        />
                        <path
                          d="M7.5 16 L12 22 L16.5 16"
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
                            ? `${meta.borderClass} ring-4 ring-violet-500/15`
                            : `${meta.borderClass} hover:shadow-sm`
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`w-2.5 h-2.5 rounded-full ${meta.dotClass} border-2 border-white absolute -left-1.5 top-1/2 -translate-y-1/2`}
                        />

                        {/* Cabeçalho do Bloco */}
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => openNodeEditor(step.id)}
                            className="flex items-center gap-2 text-left min-w-0 flex-1"
                          >
                            <Icon className={`w-4 h-4 shrink-0 ${meta.iconClass}`} />
                            <div className="min-w-0">
                              <span className="text-[10px] font-mono font-bold text-slate-400 mr-1.5 tabular-nums">
                                {String(index + 1).padStart(2, '0')}
                              </span>
                              <span className="text-xs font-bold text-slate-900 truncate">
                                {step.label || meta.label}
                              </span>
                            </div>
                          </button>

                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleMoveStep(index, -1)}
                              disabled={index === 0}
                              title="Mover para cima"
                              aria-label="Mover ação para cima"
                              className="p-1 text-slate-400 hover:text-violet-700 disabled:opacity-30"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMoveStep(index, 1)}
                              disabled={index === steps.length - 1}
                              title="Mover para baixo"
                              aria-label="Mover ação para baixo"
                              className="p-1 text-slate-400 hover:text-violet-700 disabled:opacity-30"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Conteúdo do Bloco */}
                        <button
                          type="button"
                          onClick={() => openNodeEditor(step.id)}
                          className="mt-2.5 block w-full text-left"
                        >
                          {step.type === 'reply_comment' ? (
                            <div className="px-3 py-2 rounded-xl bg-amber-50/80 text-xs text-amber-950 line-clamp-2">
                              {step.content || 'Clique em Editar para definir a resposta no comentário'}
                            </div>
                          ) : step.type === 'send_button_link' ? (
                            <div className="space-y-2">
                              <div className="px-3 py-2 rounded-xl bg-sky-50/80 text-xs text-slate-700 line-clamp-2">
                                {step.content || 'Clique em Editar para definir o texto da DM'}
                              </div>
                              <div className="w-full py-2 px-3 rounded-xl bg-gradient-to-r from-blue-600 to-sky-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5">
                                <Link2 className="w-3.5 h-3.5" />
                                <span className="truncate">{step.buttonLabel || 'Acessar agora'}</span>
                              </div>
                              {step.buttonUrl && (
                                <div className="text-[11px] font-mono text-slate-500 truncate">
                                  {step.buttonUrl}
                                </div>
                              )}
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
                              {step.content || 'Clique em Editar para escrever a mensagem'}
                            </div>
                          )}
                        </button>

                        {/* Barra explícita: Editar · Duplicar · Remover */}
                        <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openNodeEditor(step.id)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-lg transition-colors ${
                                isSelected
                                  ? 'bg-violet-600 text-white'
                                  : 'bg-violet-50 text-violet-800 hover:bg-violet-100'
                              }`}
                            >
                              <Pencil className="w-3 h-3" />
                              <span>{isSelected ? 'Editando' : 'Editar'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDuplicateStep(step, index)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
                            >
                              <Copy className="w-3 h-3" />
                              <span>Duplicar</span>
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleRemoveStep(step.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Remover</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}

                {/* Barra de adicionar novos blocos */}
                <div className="mt-5 w-full space-y-2">
                  <div className="text-[11px] font-semibold text-slate-500 text-center">
                    Adicionar próximo passo no fluxo ({steps.length}/8)
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {(Object.keys(ACTION_META) as StepActionType[]).map((actionType) => (
                      <button
                        key={actionType}
                        type="button"
                        onClick={() => handleAddStep(actionType)}
                        className="inline-flex items-center justify-center gap-1 px-2.5 py-2 text-[11px] font-semibold text-violet-800 bg-white border border-violet-200 rounded-xl hover:border-violet-400 hover:bg-violet-50/60 transition-colors whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{ACTION_META[actionType].shortLabel}</span>
                      </button>
                    ))}
                  </div>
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

        {/* Coluna 3: Editor de Propriedades & Simulador */}
        <section
          ref={inspectorRef}
          className="xl:col-span-4 bg-white border border-violet-100 rounded-2xl p-5 shadow-xs space-y-5"
        >
          {/* Tabs */}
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
                      <h2 className="text-sm font-bold text-slate-900">Editar Gatilho</h2>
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
                      onChange={(e) => setInstagramAccountId(e.target.value)}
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

                  {triggerType === 'comment_keyword' && (
                    <div className="space-y-2 pt-1">
                      <span className="block text-xs font-semibold text-slate-700">
                        Postagem / Reel alvo
                      </span>

                      <div className="p-3 rounded-xl bg-violet-50/70 border border-violet-100 space-y-2.5">
                        <div className="flex items-start justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 truncate">
                              {targetPostScope === 'specific'
                                ? targetPostCaption || 'Post específico selecionado'
                                : 'Qualquer post ou Reel da conta'}
                            </div>
                            {targetPostScope === 'specific' && targetPostPermalink && (
                              <div className="mt-0.5 text-[11px] font-mono text-slate-500 truncate">
                                {targetPostPermalink}
                              </div>
                            )}
                          </div>
                          {targetPostScope === 'specific' && (
                            <button
                              type="button"
                              onClick={handleSelectAnyPost}
                              className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 shrink-0"
                            >
                              Limpar
                            </button>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => setPostsModalOpen(true)}
                          className="w-full inline-flex items-center justify-center gap-2 py-2 px-3 text-xs font-semibold text-violet-900 bg-white border border-violet-200 rounded-xl hover:border-pink-400 hover:text-pink-700 transition-colors"
                        >
                          <ImageIcon className="w-3.5 h-3.5 text-pink-500" />
                          <span>Abrir Popup de Postagens / Criar Post</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {triggerType === 'story_reply' && (
                    <div className="space-y-2 pt-1">
                      <span className="block text-xs font-semibold text-slate-700">
                        Alcance nos Stories
                      </span>
                      <div className="p-3 rounded-xl bg-pink-50/70 border border-pink-100 space-y-2">
                        <div className="flex items-start justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 truncate">
                              {targetPostScope === 'specific'
                                ? targetPostCaption || 'Story específico selecionado (24h)'
                                : 'Todos os Stories da conta (recomendado)'}
                            </div>
                            <div className="mt-0.5 text-[11px] text-slate-500">
                              Funciona para respostas, reações e menções @ no Story via campo{' '}
                              <code className="font-mono text-slate-700">messages</code>.
                            </div>
                          </div>
                          {targetPostScope === 'specific' && (
                            <button
                              type="button"
                              onClick={handleSelectAnyPost}
                              className="text-[11px] font-semibold text-pink-700 hover:text-pink-900 shrink-0"
                            >
                              Usar todos
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {TRIGGER_META[triggerType].needsKeywords && (
                    <div className="space-y-1.5">
                      <label
                        htmlFor="trigger-keywords"
                        className="block text-xs font-semibold text-slate-700"
                      >
                        {triggerType === 'story_reply'
                          ? 'Palavras-chave (opcional — vazio = qualquer resposta ou menção @)'
                          : 'Palavras-chave (separadas por vírgula)'}
                      </label>
                      <input
                        id="trigger-keywords"
                        type="text"
                        value={keywordsText}
                        onChange={(e) => setKeywordsText(e.target.value)}
                        placeholder={
                          triggerType === 'story_reply'
                            ? 'ex: quero, link, aula (ou deixe vazio para qualquer resposta/reação)'
                            : 'ex: quero, eu quero, link, preço'
                        }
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
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-violet-700">
                        {ACTION_META[selectedStep.type].label}
                      </div>
                      <h2 className="mt-0.5 text-sm font-bold text-slate-900">
                        Editar bloco selecionado
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveStep(selectedStep.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-red-600 bg-red-50 hover:bg-red-100 rounded-lg"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Remover</span>
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="step-label"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Título do bloco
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

                  {(selectedStep.type === 'reply_comment' ||
                    selectedStep.type === 'send_text' ||
                    selectedStep.type === 'send_button_link') && (
                    <div className="space-y-1.5">
                      <label
                        htmlFor="step-content"
                        className="block text-xs font-semibold text-slate-700"
                      >
                        {selectedStep.type === 'reply_comment'
                          ? 'Texto da resposta pública no comentário'
                          : 'Mensagem que será enviada na DM'}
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
                          Texto do botão (até 20 caracteres na Meta)
                        </label>
                        <input
                          id="step-btn-label"
                          type="text"
                          value={selectedStep.buttonLabel}
                          onChange={(e) =>
                            handleUpdateStep(selectedStep.id, { buttonLabel: e.target.value })
                          }
                          maxLength={80}
                          placeholder="Acessar agora"
                          className="w-full px-3 py-2.5 text-xs bg-white border border-violet-200 rounded-xl text-slate-900 focus:outline-none focus:border-violet-500"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="step-btn-url"
                          className="block text-xs font-semibold text-slate-700"
                        >
                          Link de destino (https://)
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
                      <label
                        htmlFor="step-tag"
                        className="block text-xs font-semibold text-slate-700"
                      >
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
                          placeholder="Ex: O cliente comentou no Reel pedindo o link da plataforma."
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

              {/* Últimas execuções reais recebidas via Webhook da Meta */}
              {diagnostics && diagnostics.recentExecutions.length > 0 && (
                <div className="pt-3 border-t border-violet-100 space-y-2">
                  <div className="text-xs font-bold text-slate-900">
                    Últimos disparos reais da Meta ({diagnostics.recentExecutions.length})
                  </div>
                  <div className="space-y-2 max-h-48 overflow-y-auto">
                    {diagnostics.recentExecutions.slice(0, 5).map((exec) => (
                      <div
                        key={exec.id}
                        className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-900 truncate">
                            {exec.eventKind === 'story'
                              ? '[Story] '
                              : exec.eventKind === 'comment'
                                ? '[Post] '
                                : '[DM] '}
                            {exec.senderLabel} · {exec.workflowName}
                          </span>
                          <span
                            className={`font-semibold shrink-0 ${
                              exec.deliveryMode === 'meta_live'
                                ? 'text-emerald-700'
                                : exec.deliveryMode === 'meta_error'
                                  ? 'text-red-600'
                                  : 'text-amber-700'
                            }`}
                          >
                            {exec.deliveryMode === 'meta_live'
                              ? 'Enviado Meta'
                              : exec.deliveryMode === 'meta_error'
                                ? 'Erro Meta'
                                : 'Sem Token'}
                          </span>
                        </div>
                        <div className="text-slate-600 truncate">"{exec.incomingText}"</div>
                        <div className="text-slate-500">{exec.actionsSummary.join(' · ')}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Popup Visual de Postagens e Publicação Direta */}
      <InstagramPostsModal
        open={postsModalOpen}
        onClose={() => setPostsModalOpen(false)}
        account={selectedAccount}
        existingWorkflows={workflows}
        selectedPostId={targetPostId}
        selectedPostPermalink={targetPostPermalink}
        selectedPostCaption={targetPostCaption}
        onSelectAnyPost={handleSelectAnyPost}
        onSelectSpecificPost={handleSelectSpecificPost}
        onNavigateToConnect={onNavigateToConnect}
      />

      {/* Assistente Rápido de Ganchos / Materiais Gratuitos Ilimitados (Posts + Stories) */}
      <PostHookWizardModal
        open={hookWizardOpen}
        initialChannel={hookWizardChannel}
        onClose={() => setHookWizardOpen(false)}
        account={selectedAccount}
        agents={agents}
        existingWorkflows={workflows}
        onCreateHookFlow={handleCreateHookFlow}
      />
    </div>
  );
}
