import { useEffect, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  Bot,
  Check,
  Copy,
  Database,
  FolderTree,
  GitBranch,
  Instagram,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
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
  type InstagramAccountRecord,
  type LeadRecord,
} from './lib/fluxgram-repository.ts';
import {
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
  | 'schema'
  | 'env';

interface NavItem {
  key: SectionKey;
  label: string;
  breadcrumb: string;
  group: 'workspace' | 'engineering';
  icon: typeof LayoutDashboard;
}

const NAV_ITEMS: NavItem[] = [
  {
    key: 'dashboard',
    label: 'Dashboard',
    breadcrumb: 'Dashboard',
    group: 'workspace',
    icon: LayoutDashboard,
  },
  {
    key: 'connect',
    label: 'Conexão Instagram',
    breadcrumb: 'Conexão Instagram',
    group: 'workspace',
    icon: Instagram,
  },
  {
    key: 'flows',
    label: 'Flow Builder',
    breadcrumb: 'Visual Flow Builder',
    group: 'workspace',
    icon: GitBranch,
  },
  {
    key: 'agents',
    label: 'Agente de IA',
    breadcrumb: 'Agente de IA',
    group: 'workspace',
    icon: Bot,
  },
  {
    key: 'webhook',
    label: 'Webhook Instagram',
    breadcrumb: 'Webhook Lab',
    group: 'engineering',
    icon: Webhook,
  },
  {
    key: 'architecture',
    label: 'Arquitetura',
    breadcrumb: 'Arquitetura',
    group: 'engineering',
    icon: FolderTree,
  },
  {
    key: 'schema',
    label: 'Schema do Banco',
    breadcrumb: 'Schema SQL',
    group: 'engineering',
    icon: Database,
  },
  {
    key: 'env',
    label: 'Variáveis (.env)',
    breadcrumb: 'Ambiente (.env)',
    group: 'engineering',
    icon: KeyRound,
  },
];

function FluxGramApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);

  const [activeSection, setActiveSection] = useState<SectionKey>('flows');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [accounts, setAccounts] = useState<InstagramAccountRecord[]>([]);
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
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-xs font-medium text-slate-500">Carregando workspace...</div>
      </div>
    );
  }

  if (!user) {
    return <AuthGate />;
  }

  const currentNav = NAV_ITEMS.find((item) => item.key === activeSection) ?? NAV_ITEMS[0];
  const workspaceItems = NAV_ITEMS.filter((i) => i.group === 'workspace');
  const engineeringItems = NAV_ITEMS.filter((i) => i.group === 'engineering');

  function renderPrimaryHeaderAction() {
    if (activeSection === 'dashboard') {
      return (
        <button
          type="button"
          onClick={() => setActiveSection('flows')}
          className="px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
        >
          Abrir Flow Builder
        </button>
      );
    }
    if (activeSection === 'flows') {
      return (
        <button
          type="button"
          onClick={() => setActiveSection('agents')}
          className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
        >
          Configurar Agente de IA
        </button>
      );
    }
    if (activeSection === 'agents') {
      return (
        <button
          type="button"
          onClick={() => setActiveSection('flows')}
          className="px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
        >
          Usar no Flow Builder
        </button>
      );
    }
    if (activeSection === 'connect') {
      return (
        <button
          type="button"
          onClick={() => setActiveSection('webhook')}
          className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
        >
          Abrir Webhook Lab
        </button>
      );
    }
    if (activeSection === 'schema') {
      return (
        <button
          type="button"
          onClick={() => void copySql()}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
        >
          {copiedSql ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copiedSql ? 'SQL Copiado' : 'Copiar SQL'}</span>
        </button>
      );
    }
    if (activeSection === 'env') {
      return (
        <button
          type="button"
          onClick={() => void copyEnv()}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
        >
          {copiedEnv ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copiedEnv ? 'Copiado' : 'Copiar .env'}</span>
        </button>
      );
    }
    return (
      <button
        type="button"
        onClick={() => setActiveSection('dashboard')}
        className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
      >
        Ir ao Dashboard
      </button>
    );
  }

  function renderNavGroup(title: string, items: NavItem[], onSelect?: () => void) {
    return (
      <div className="space-y-1">
        <div className="px-2.5 pb-1.5 text-xs font-medium text-slate-500">{title}</div>
        {items.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                setActiveSection(item.key);
                onSelect?.();
              }}
              className={`w-full flex items-center gap-2.5 px-2.5 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/40 ${
                active
                  ? 'bg-blue-50 text-blue-700'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-blue-600' : 'text-slate-400'}`} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Sidebar Desktop */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white border-r border-slate-200">
        <div className="h-14 px-5 flex items-center border-b border-slate-200">
          <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
            FluxGram
          </span>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-6 overflow-y-auto" aria-label="Navegação principal">
          {renderNavGroup('Operação', workspaceItems)}
          {renderNavGroup('Engenharia e Webhook', engineeringItems)}

          <div className="pt-4 border-t border-slate-100 px-2.5 space-y-1.5">
            <div className="text-xs font-medium text-slate-500">Próxima Etapa</div>
            <ul className="space-y-1 text-xs text-slate-500">
              <li>04. Live Chat em tempo real</li>
            </ul>
          </div>
        </nav>

        <div className="p-3 border-t border-slate-200 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-900 truncate">
              {user.displayName || 'Operador'}
            </div>
            <div className="text-xs text-slate-500 truncate">{user.email}</div>
          </div>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            aria-label="Sair da conta"
            className="p-2 text-slate-500 hover:text-slate-900 rounded-md transition-colors shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Drawer Mobile */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/30"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-64 max-w-[80vw] bg-white border-r border-slate-200 flex flex-col">
            <div className="h-14 px-5 flex items-center justify-between border-b border-slate-200">
              <span className="text-base font-bold tracking-tight text-slate-900">FluxGram</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Fechar menu"
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-6 overflow-y-auto">
              {renderNavGroup('Operação', workspaceItems, () => setMobileMenuOpen(false))}
              {renderNavGroup('Engenharia e Webhook', engineeringItems, () =>
                setMobileMenuOpen(false),
              )}
            </nav>
            <div className="p-3 border-t border-slate-200 flex items-center justify-between gap-2">
              <div className="min-w-0 text-xs truncate text-slate-700">{user.email}</div>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap"
              >
                Sair
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Área Principal */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 h-14 bg-white/95 backdrop-blur-xs border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir navegação"
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-md"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-500 truncate">
              <span className="font-medium text-slate-700">FluxGram</span>
              <span aria-hidden="true">/</span>
              <span className="font-medium text-slate-900 truncate">{currentNav.breadcrumb}</span>
            </div>
          </div>

          <div className="shrink-0">{renderPrimaryHeaderAction()}</div>
        </header>

        <main className="flex-1 px-4 py-8 sm:px-8">
          <div className="max-w-6xl mx-auto space-y-6">
            {dataError && (
              <div
                role="alert"
                className="px-4 py-3 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg"
              >
                {dataError}
              </div>
            )}

            {activeSection === 'dashboard' && (
              <DashboardView
                ownerId={user.uid}
                accounts={accounts}
                leads={leads}
                loading={dataLoading}
                onNavigateToConnect={() => setActiveSection('connect')}
              />
            )}
            {activeSection === 'connect' && (
              <InstagramConnectView
                ownerId={user.uid}
                accounts={accounts}
                loading={dataLoading}
              />
            )}
            {activeSection === 'flows' && (
              <FlowBuilderView
                ownerId={user.uid}
                accounts={accounts}
                agents={agents}
                workflows={workflows}
                loading={dataLoading}
                onNavigateToAgents={() => setActiveSection('agents')}
              />
            )}
            {activeSection === 'agents' && (
              <AiAgentView ownerId={user.uid} agents={agents} loading={dataLoading} />
            )}
            {activeSection === 'webhook' && <WebhookLabView />}
            {activeSection === 'architecture' && <ArchitectureView />}
            {activeSection === 'schema' && (
              <DatabaseSchemaView onCopySql={() => void copySql()} copiedSql={copiedSql} />
            )}
            {activeSection === 'env' && (
              <EnvironmentConfigView onCopyEnv={() => void copyEnv()} copiedEnv={copiedEnv} />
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
