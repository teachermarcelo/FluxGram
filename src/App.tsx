import { useEffect, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  Bot,
  Check,
  CheckCircle2,
  ChevronsUpDown,
  Database,
  FolderTree,
  GitBranch,
  Home,
  Instagram,
  KeyRound,
  LogOut,
  Menu,
  Plus,
  Settings,
  Webhook,
  X,
} from 'lucide-react';
import { AiAgentView } from './components/AiAgentView.tsx';
import { ArchitectureView } from './components/ArchitectureView.tsx';
import { AuthGate } from './components/AuthGate.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { DatabaseSchemaView } from './components/DatabaseSchemaView.tsx';
import { EnvironmentConfigView } from './components/EnvironmentConfigView.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { FlowBuilderView } from './components/FlowBuilderView.tsx';
import { InstagramConnectView } from './components/InstagramConnectView.tsx';
import { WebhookLabView } from './components/WebhookLabView.tsx';
import { ENV_TEMPLATE_TEXT, SQL_SCHEMA_TEXT } from './data/stage1-blueprint.ts';
import { auth } from './lib/firebase.ts';
import {
  subscribeInstagramAccounts,
  subscribeLeads,
  syncUserProfile,
  upsertCapturedLeadAndIncrementMetrics,
  type InstagramAccountRecord,
  type LeadRecord,
} from './lib/fluxgram-repository.ts';
import {
  incrementWorkflowExecutions,
  subscribeAiAgents,
  subscribeWorkflows,
  type AiAgentRecord,
  type WorkflowRecord,
} from './lib/stage3-repository.ts';

type SectionKey =
  | 'dashboard'
  | 'connect'
  | 'flows'
  | 'agents'
  | 'webhook'
  | 'architecture'
  | 'settings';

type SettingsTab = 'schema' | 'env';

interface NavItem {
  key: SectionKey;
  label: string;
  title: string;
  subtitle: string;
  icon: typeof Home;
}

const NAV_ITEMS: NavItem[] = [
  {
    key: 'dashboard',
    label: 'Dashboard',
    title: 'Dashboard Operacional',
    subtitle: 'Métricas em tempo real de mensagens, leads e contas conectadas',
    icon: Home,
  },
  {
    key: 'connect',
    label: 'Conexão Instagram',
    title: 'Conexão Instagram',
    subtitle: 'Vincule sua conta Profissional via Login Unificado oficial da Meta',
    icon: Instagram,
  },
  {
    key: 'flows',
    label: 'Flow Builder',
    title: 'Visual Flow Builder',
    subtitle: 'Monte automações para comentários, postagens e DMs no Instagram',
    icon: GitBranch,
  },
  {
    key: 'agents',
    label: 'Agente de IA',
    title: 'Agente de IA',
    subtitle: 'Configure a persona, tom de voz e respostas automáticas no Direct',
    icon: Bot,
  },
  {
    key: 'webhook',
    label: 'Webhooks',
    title: 'Webhook Lab',
    subtitle: 'Teste validação Meta, assinatura HMAC-SHA256 e eventos em tempo real',
    icon: Webhook,
  },
  {
    key: 'architecture',
    label: 'Arquitetura',
    title: 'Arquitetura do Sistema',
    subtitle: 'Mapa de camadas, filas e segurança da plataforma FluxGram',
    icon: FolderTree,
  },
  {
    key: 'settings',
    label: 'Configurações',
    title: 'Configurações Técnicas',
    subtitle: 'Schema do banco de dados e variáveis de ambiente (.env)',
    icon: Settings,
  },
];

function FluxGramLogoMark() {
  return (
    <div className="w-10 h-10 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M12 2.5V5M7.5 13.5H7.51M16.5 13.5H16.51M9 17C10 17.8 14 17.8 15 17"
          stroke="#FFFFFF"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <rect
          x="4"
          y="6"
          width="16"
          height="14"
          rx="5"
          stroke="#FFFFFF"
          strokeWidth="2"
        />
        <circle cx="12" cy="2.5" r="1.4" fill="#FDE047" />
      </svg>
    </div>
  );
}

function FluxGramApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);

  const [activeSection, setActiveSection] = useState<SectionKey>('flows');
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('env');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [accounts, setAccounts] = useState<InstagramAccountRecord[]>([]);
  const [activeAccountId, setActiveAccountId] = useState<string>('');
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [leads, setLeads] = useState<LeadRecord[]>([]);
  const [agents, setAgents] = useState<AiAgentRecord[]>([]);
  const [workflows, setWorkflows] = useState<WorkflowRecord[]>([]);
  const [dataLoading, setDataLoading] = useState(true);
  const [dataError, setDataError] = useState<string | null>(null);

  const [copiedSql, setCopiedSql] = useState(false);
  const [copiedEnv, setCopiedEnv] = useState(false);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);

      if (currentUser) {
        void syncUserProfile(currentUser).catch((err) => {
          console.error('Failed to sync profile:', err);
        });
      } else {
        setAccounts([]);
        setLeads([]);
        setAgents([]);
        setWorkflows([]);
        setDataLoading(false);
      }
    });

    return unsubscribe;
  }, []);

  const uid = user?.uid;

  useEffect(() => {
    if (!authReady || !uid) return;

    setDataLoading(true);
    setDataError(null);
    let pending = 4;
    const markLoaded = () => {
      pending -= 1;
      if (pending <= 0) setDataLoading(false);
    };

    const unsubAccounts = subscribeInstagramAccounts(
      uid,
      (items) => {
        setAccounts(items);
        markLoaded();
      },
      () => {
        setDataError('Não foi possível sincronizar as contas conectadas.');
        markLoaded();
      },
    );

    const unsubLeads = subscribeLeads(
      uid,
      (items) => {
        setLeads(items);
        markLoaded();
      },
      () => {
        setDataError('Não foi possível sincronizar os leads.');
        markLoaded();
      },
    );

    const unsubAgents = subscribeAiAgents(
      uid,
      (items) => {
        setAgents(items);
        markLoaded();
      },
      () => {
        setDataError('Não foi possível sincronizar os agentes de IA.');
        markLoaded();
      },
    );

    const unsubWorkflows = subscribeWorkflows(
      uid,
      (items) => {
        setWorkflows(items);
        markLoaded();
      },
      () => {
        setDataError('Não foi possível sincronizar os fluxos.');
        markLoaded();
      },
    );

    return () => {
      unsubAccounts();
      unsubLeads();
      unsubAgents();
      unsubWorkflows();
    };
  }, [authReady, uid]);

  // Mantém a conta do Instagram selecionada sincronizada e lembrada entre sessões
  useEffect(() => {
    if (!uid) {
      setActiveAccountId('');
      return;
    }
    if (accounts.length === 0) {
      setActiveAccountId('');
      return;
    }
    const storageKey = `fluxgram_active_ig_account_${uid}`;
    if (activeAccountId && accounts.some((a) => a.id === activeAccountId)) {
      try {
        window.localStorage.setItem(storageKey, activeAccountId);
      } catch {
        // Ignora erro de quota
      }
      return;
    }
    let savedId = '';
    try {
      savedId = window.localStorage.getItem(storageKey) || '';
    } catch {
      savedId = '';
    }
    const resolved =
      accounts.find((a) => a.id === savedId)?.id ??
      accounts.find((a) => a.status === 'connected')?.id ??
      accounts[0].id;
    setActiveAccountId(resolved);
  }, [uid, accounts, activeAccountId]);

  // Sincroniza fluxos ativos e agentes com o motor real de Webhooks no servidor Express
  useEffect(() => {
    if (!authReady || !uid || dataLoading) return;

    const accountMap = new Map(accounts.map((a) => [a.id, a.igBusinessAccountId]));
    const payloadWorkflows = workflows.map((wf) => ({
      id: wf.id,
      instagramAccountId: wf.instagramAccountId,
      igBusinessAccountId: wf.instagramAccountId
        ? accountMap.get(wf.instagramAccountId) ?? ''
        : '',
      name: wf.name,
      triggerType: wf.triggerType,
      triggerKeywords: wf.triggerKeywords,
      targetPostScope: wf.targetPostScope ?? 'any',
      targetPostId: wf.targetPostId ?? '',
      steps: wf.steps,
      isActive: wf.isActive,
    }));

    const payloadAgents = agents.map((ag) => ({
      id: ag.id,
      name: ag.name,
      persona: ag.persona,
      responseStyle: ag.responseStyle,
      maxReplyLength: ag.maxReplyLength,
    }));

    void (async () => {
      try {
        const idToken = await auth.currentUser?.getIdToken();
        if (!idToken) return;
        await fetch('/api/automation/sync', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            workflows: payloadWorkflows,
            agents: payloadAgents,
          }),
        });
      } catch {
        // Sincronização silenciosa; diagnóstico mostra status ao vivo
      }
    })();
  }, [authReady, uid, dataLoading, accounts, workflows, agents]);

  // Captura automática de Leads: puxa comentários, Stories e DMs recebidos pelo motor e salva no CRM (Firestore)
  useEffect(() => {
    if (!authReady || !uid || dataLoading || accounts.length === 0) return;

    let cancelled = false;
    let syncing = false;
    const storageKey = `fluxgram_synced_lead_events_v1_${uid}`;

    const loadProcessedIds = (): Set<string> => {
      try {
        const raw = window.localStorage.getItem(storageKey);
        const parsed = raw ? (JSON.parse(raw) as unknown) : [];
        return new Set(Array.isArray(parsed) ? parsed.map(String) : []);
      } catch {
        return new Set();
      }
    };

    const saveProcessedIds = (set: Set<string>) => {
      try {
        const trimmed = Array.from(set).slice(-1000);
        window.localStorage.setItem(storageKey, JSON.stringify(trimmed));
      } catch {
        // Ignora erro de quota do localStorage
      }
    };

    const workflowIds = new Set(workflows.map((w) => w.id));

    const pullCapturedLeads = async () => {
      if (syncing || cancelled) return;
      syncing = true;
      try {
        const idToken = await auth.currentUser?.getIdToken();
        if (!idToken) return;
        const resp = await fetch('/api/automation/captured-leads', {
          headers: { Authorization: `Bearer ${idToken}` },
        });
        if (!resp.ok) return;
        const data = (await resp.json()) as {
          syncedWorkflowsCount?: number;
          leads?: Array<{
            eventId: string;
            igBusinessAccountId: string;
            instagramAccountId: string;
            igScopedId: string;
            username: string;
            fullName: string;
            tags: string[];
            lastMessagePreview: string;
            workflowId: string;
            messagesSentDelta: number;
          }>;
        };

        // Se o servidor serverless reiniciou (cold start) e perdeu os fluxos da memória,
        // reenvia automaticamente fluxos + agentes (o cookie HttpOnly já restaura o token Meta de 60 dias)
        if (
          typeof data.syncedWorkflowsCount === 'number' &&
          data.syncedWorkflowsCount === 0 &&
          workflows.length > 0 &&
          !cancelled
        ) {
          const accountMap = new Map(accounts.map((a) => [a.id, a.igBusinessAccountId]));
          void fetch('/api/automation/sync', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({
              workflows: workflows.map((wf) => ({
                id: wf.id,
                instagramAccountId: wf.instagramAccountId,
                igBusinessAccountId: wf.instagramAccountId
                  ? accountMap.get(wf.instagramAccountId) ?? ''
                  : '',
                name: wf.name,
                triggerType: wf.triggerType,
                triggerKeywords: wf.triggerKeywords,
                targetPostScope: wf.targetPostScope ?? 'any',
                targetPostId: wf.targetPostId ?? '',
                steps: wf.steps,
                isActive: wf.isActive,
              })),
              agents: agents.map((ag) => ({
                id: ag.id,
                name: ag.name,
                persona: ag.persona,
                responseStyle: ag.responseStyle,
                maxReplyLength: ag.maxReplyLength,
              })),
            }),
          }).catch(() => {});
        }

        const incoming = Array.isArray(data.leads) ? data.leads : [];
        if (incoming.length === 0 || cancelled) return;

        const processedIds = loadProcessedIds();
        const ackedIds: string[] = [];

        for (const ev of incoming) {
          if (cancelled || !ev.eventId) continue;
          if (processedIds.has(ev.eventId)) {
            ackedIds.push(ev.eventId);
            continue;
          }

          const matchedAccount =
            accounts.find((a) => a.id === ev.instagramAccountId) ??
            accounts.find((a) => a.igBusinessAccountId === ev.igBusinessAccountId) ??
            accounts[0];

          if (!matchedAccount) continue;

          try {
            await upsertCapturedLeadAndIncrementMetrics(uid, {
              instagramAccountId: matchedAccount.id,
              igScopedId: ev.igScopedId || ev.username,
              username: ev.username,
              fullName: ev.fullName,
              tags: ev.tags,
              lastMessagePreview: ev.lastMessagePreview,
              messagesSentDelta: ev.messagesSentDelta,
            });

            if (ev.workflowId && workflowIds.has(ev.workflowId)) {
              void incrementWorkflowExecutions(ev.workflowId).catch(() => {});
            }

            processedIds.add(ev.eventId);
            ackedIds.push(ev.eventId);
          } catch {
            // Mantém pendente para próxima tentativa
          }
        }

        if (ackedIds.length > 0) {
          saveProcessedIds(processedIds);
          void fetch('/api/automation/captured-leads/ack', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({ eventIds: ackedIds }),
          }).catch(() => {});
        }
      } catch {
        // Silencioso em falhas transitórias de rede
      } finally {
        syncing = false;
      }
    };

    void pullCapturedLeads();
    const timer = window.setInterval(() => {
      void pullCapturedLeads();
    }, 12000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [authReady, uid, dataLoading, accounts, workflows, agents]);

  async function copySql() {
    try {
      await navigator.clipboard.writeText(SQL_SCHEMA_TEXT);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 1800);
    } catch {
      setCopiedSql(false);
    }
  }

  async function copyEnv() {
    try {
      await navigator.clipboard.writeText(ENV_TEMPLATE_TEXT);
      setCopiedEnv(true);
      setTimeout(() => setCopiedEnv(false), 1800);
    } catch {
      setCopiedEnv(false);
    }
  }

  async function handleSignOut() {
    await signOut(auth);
  }

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F5F4FF] flex items-center justify-center">
        <div className="text-xs font-medium text-violet-700">Carregando workspace FluxGram...</div>
      </div>
    );
  }

  if (!user) {
    return <AuthGate />;
  }

  const currentNav = NAV_ITEMS.find((item) => item.key === activeSection) ?? NAV_ITEMS[0];
  const CurrentIcon = currentNav.icon;
  const activeAccount =
    accounts.find((a) => a.id === activeAccountId) ?? accounts[0] ?? null;
  const connectedCount = accounts.filter((a) => a.status === 'connected').length;
  const activeFlowsCount = workflows.filter((w) => w.isActive).length;
  const totalExecutions = workflows.reduce((acc, w) => acc + (w.executionsCount || 0), 0);
  const progressPercent = Math.min(100, Math.max(8, Math.round((activeFlowsCount / 5) * 100)));

  const userInitials = (user.displayName || user.email || 'U')
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

  function handleSelectAccount(nextId: string, onSelect?: () => void) {
    setActiveAccountId(nextId);
    setAccountMenuOpen(false);
    onSelect?.();
  }

  function renderSidebarContent(onSelect?: () => void) {
    return (
      <div className="flex flex-col h-full bg-gradient-to-b from-[#35117F] via-[#4C179F] to-[#741DA1] text-white">
        {/* Marca FluxGram AI */}
        <div className="px-5 pt-6 pb-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <FluxGramLogoMark />
            <div className="min-w-0">
              <div className="text-base font-bold tracking-tight text-white leading-tight truncate">
                FluxGram <span className="text-amber-300">AI</span>
              </div>
              <div className="text-[11px] text-violet-200/90 truncate">
                Automação para Instagram
              </div>
            </div>
          </div>

          {onSelect && (
            <button
              type="button"
              onClick={onSelect}
              aria-label="Fechar menu"
              className="lg:hidden p-1.5 text-violet-200 hover:text-white rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Seletor Multi-Conta do Instagram (Switch rápido) */}
        <div className="px-3 pb-3 relative">
          <button
            type="button"
            onClick={() => setAccountMenuOpen((prev) => !prev)}
            className="w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl bg-white/12 hover:bg-white/18 border border-white/20 transition-colors text-left"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-lg bg-gradient-to-tr from-[#F59E0B] via-[#EC4899] to-[#8B5CF6] text-white flex items-center justify-center shrink-0 shadow-xs">
                <Instagram className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="text-[10px] uppercase tracking-wider font-semibold text-violet-200/90">
                  Conta ativa ({accounts.length})
                </div>
                <div className="text-xs font-bold text-white truncate">
                  {activeAccount ? `@${activeAccount.username}` : 'Conectar Instagram'}
                </div>
              </div>
            </div>
            <ChevronsUpDown className="w-4 h-4 text-violet-200 shrink-0" />
          </button>

          {accountMenuOpen && (
            <div className="mt-2 rounded-xl bg-[#270C63] border border-white/20 shadow-xl overflow-hidden">
              <div className="max-h-56 overflow-y-auto divide-y divide-white/10">
                {accounts.length === 0 ? (
                  <div className="px-3 py-2.5 text-[11px] text-violet-200">
                    Nenhuma conta vinculada ainda.
                  </div>
                ) : (
                  accounts.map((acc) => {
                    const isCurrent = activeAccount?.id === acc.id;
                    const accFlowsCount = workflows.filter(
                      (w) => w.instagramAccountId === acc.id && w.isActive,
                    ).length;
                    return (
                      <button
                        key={acc.id}
                        type="button"
                        onClick={() => handleSelectAccount(acc.id, onSelect)}
                        className={`w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left transition-colors ${
                          isCurrent ? 'bg-white/15' : 'hover:bg-white/10'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white truncate flex items-center gap-1.5">
                            <span
                              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                acc.status === 'connected' ? 'bg-emerald-400' : 'bg-amber-400'
                              }`}
                            />
                            <span className="truncate">@{acc.username}</span>
                          </div>
                          <div className="text-[10px] text-violet-200/80 truncate mt-0.5">
                            {acc.displayName} · {accFlowsCount} fluxo{accFlowsCount === 1 ? '' : 's'}
                          </div>
                        </div>
                        {isCurrent && <Check className="w-3.5 h-3.5 text-emerald-300 shrink-0" />}
                      </button>
                    );
                  })
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  setAccountMenuOpen(false);
                  setActiveSection('connect');
                  onSelect?.();
                }}
                className="w-full px-3 py-2.5 bg-white/10 hover:bg-white/20 border-t border-white/15 flex items-center gap-2 text-xs font-semibold text-pink-200 hover:text-white transition-colors"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span>Adicionar outra conta</span>
              </button>
            </div>
          )}
        </div>

        {/* Navegação */}
        <nav className="flex-1 px-3 py-2 space-y-1.5 overflow-y-auto" aria-label="Navegação principal">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.key;
            const isConnectWithAccounts = item.key === 'connect' && connectedCount > 0;

            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  setActiveSection(item.key);
                  onSelect?.();
                }}
                className={`w-full flex items-center justify-between gap-2.5 px-3.5 py-2.5 text-sm font-medium rounded-xl transition-all whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 ${
                  active
                    ? 'bg-gradient-to-r from-[#7C3AED] via-[#A855F7] to-[#EC4899] text-white shadow-md shadow-purple-950/35'
                    : 'text-violet-100/85 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      active
                        ? 'text-white'
                        : item.key === 'connect'
                          ? 'text-pink-300'
                          : 'text-violet-200/85'
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </span>

                {isConnectWithAccounts && (
                  <CheckCircle2
                    className="w-4 h-4 text-emerald-400 shrink-0"
                    aria-label="Conta conectada"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Card de Resumo Operacional no Rodapé da Sidebar */}
        <div className="p-3.5 mt-auto">
          <div className="rounded-2xl bg-white/10 border border-white/15 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-white">Workspace Ativo</div>
              <span className="font-mono text-[11px] tabular-nums text-violet-200">
                {activeFlowsCount} ativo{activeFlowsCount === 1 ? '' : 's'}
              </span>
            </div>

            <div className="text-[11px] text-violet-200/90 tabular-nums">
              {connectedCount} conta{connectedCount === 1 ? '' : 's'} · {leads.length} leads ·{' '}
              {totalExecutions} exec.
            </div>

            <div className="h-1.5 w-full bg-white/15 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-cyan-300 via-fuchsia-300 to-pink-400 rounded-full transition-all"
                style={{ width: `${progressPercent}%` }}
              />
            </div>

            <button
              type="button"
              onClick={() => {
                setActiveSection(connectedCount > 0 ? 'flows' : 'connect');
                onSelect?.();
              }}
              className="w-full py-2 px-3 text-xs font-semibold text-white bg-gradient-to-r from-[#4F46E5] to-[#EC4899] rounded-xl hover:opacity-95 transition-opacity whitespace-nowrap"
            >
              {connectedCount > 0 ? 'Criar Automação' : 'Conectar Instagram'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F5F4FF] text-slate-900 flex">
      {/* Sidebar Desktop */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 shadow-xl shadow-purple-950/15 z-30">
        {renderSidebarContent()}
      </aside>

      {/* Drawer Mobile */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/40 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-68 max-w-[82vw] flex flex-col shadow-2xl">
            {renderSidebarContent(() => setMobileMenuOpen(false))}
          </div>
        </div>
      )}

      {/* Área Principal */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 bg-white/90 backdrop-blur-md border-b border-violet-100 px-4 sm:px-7 py-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir navegação"
              className="lg:hidden p-2 -ml-1 text-violet-700 hover:bg-violet-50 rounded-xl"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-violet-100 to-fuchsia-100 text-violet-700 flex items-center justify-center shrink-0">
              <CurrentIcon className="w-5 h-5" />
            </div>

            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-900 truncate">
                {currentNav.title}
              </h1>
              <p className="text-xs text-slate-500 truncate hidden sm:block">
                {currentNav.subtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {accounts.length > 0 && (
              <div className="hidden md:flex items-center gap-1.5 px-2.5 py-1.5 bg-violet-50 border border-violet-200 rounded-xl">
                <Instagram className="w-3.5 h-3.5 text-pink-600 shrink-0" />
                <select
                  aria-label="Trocar conta do Instagram ativa"
                  value={activeAccount?.id || ''}
                  onChange={(e) => {
                    if (e.target.value === '__add_new__') {
                      setActiveSection('connect');
                      return;
                    }
                    setActiveAccountId(e.target.value);
                  }}
                  className="bg-transparent text-xs font-bold text-violet-900 focus:outline-none cursor-pointer pr-1 max-w-[165px]"
                >
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      @{acc.username}
                    </option>
                  ))}
                  <option value="__add_new__">+ Adicionar outra conta...</option>
                </select>
              </div>
            )}

            <div className="flex items-center gap-2.5 pl-1.5 pr-3 py-1 bg-white border border-violet-100 rounded-full shadow-xs">
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName || 'Operador'}
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 rounded-full object-cover"
                />
              ) : (
                <div className="w-7 h-7 rounded-full bg-gradient-to-br from-violet-600 to-pink-500 text-white text-xs font-bold flex items-center justify-center">
                  {userInitials}
                </div>
              )}
              <span className="text-xs font-semibold text-slate-800 max-w-[140px] truncate hidden sm:inline">
                {user.displayName || user.email}
              </span>
            </div>

            <button
              type="button"
              onClick={() => void handleSignOut()}
              aria-label="Sair da conta"
              title="Sair da conta"
              className="p-2 text-slate-500 hover:text-violet-700 hover:bg-violet-50 rounded-xl transition-colors"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        <main className="flex-1 px-4 py-6 sm:px-7">
          <div className={activeSection === 'flows' ? 'max-w-[1440px] mx-auto space-y-5' : 'max-w-6xl mx-auto space-y-6'}>
            {dataError && (
              <div
                role="alert"
                className="px-4 py-3 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl"
              >
                {dataError}
              </div>
            )}

            {activeSection === 'dashboard' && (
              <DashboardView
                ownerId={user.uid}
                accounts={accounts}
                activeAccountId={activeAccount?.id || ''}
                leads={leads}
                loading={dataLoading}
                onNavigateToConnect={() => setActiveSection('connect')}
              />
            )}
            {activeSection === 'connect' && (
              <InstagramConnectView
                ownerId={user.uid}
                accounts={accounts}
                activeAccountId={activeAccount?.id || ''}
                onSelectAccount={(accId) => setActiveAccountId(accId)}
                loading={dataLoading}
              />
            )}
            {activeSection === 'flows' && (
              <FlowBuilderView
                ownerId={user.uid}
                accounts={accounts}
                activeAccountId={activeAccount?.id || ''}
                onSwitchAccount={(accId) => setActiveAccountId(accId)}
                agents={agents}
                workflows={workflows}
                loading={dataLoading}
                onNavigateToAgents={() => setActiveSection('agents')}
                onNavigateToConnect={() => setActiveSection('connect')}
              />
            )}
            {activeSection === 'agents' && (
              <AiAgentView ownerId={user.uid} agents={agents} loading={dataLoading} />
            )}
            {activeSection === 'webhook' && <WebhookLabView />}
            {activeSection === 'architecture' && <ArchitectureView />}
            {activeSection === 'settings' && (
              <div className="space-y-6">
                <div className="inline-flex items-center gap-1 p-1 bg-white border border-violet-100 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setSettingsTab('env')}
                    className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                      settingsTab === 'env'
                        ? 'bg-gradient-to-r from-[#5B35F5] to-[#A855F7] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>Variáveis (.env)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSettingsTab('schema')}
                    className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                      settingsTab === 'schema'
                        ? 'bg-gradient-to-r from-[#5B35F5] to-[#A855F7] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Database className="w-3.5 h-3.5" />
                    <span>Schema do Banco (SQL)</span>
                  </button>
                </div>

                {settingsTab === 'env' ? (
                  <EnvironmentConfigView onCopyEnv={() => void copyEnv()} copiedEnv={copiedEnv} />
                ) : (
                  <DatabaseSchemaView onCopySql={() => void copySql()} copiedSql={copiedSql} />
                )}
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <FluxGramApp />
    </ErrorBoundary>
  );
}
