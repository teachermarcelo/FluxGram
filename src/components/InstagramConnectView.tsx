import { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, Plus, Trash2 } from 'lucide-react';
import {
  createInstagramAccount,
  deleteInstagramAccount,
  updateInstagramAccountSettings,
  type InstagramAccountRecord,
} from '../lib/fluxgram-repository.ts';

interface MetaOAuthStatus {
  metaAppIdConfigured: boolean;
  metaAppSecretConfigured: boolean;
  metaLoginConfigIdConfigured: boolean;
  graphApiVersion: string;
  redirectUri: string;
  activeTokenIgAccountIds?: string[];
  sessionPersisted?: boolean;
  sessionExpiresAt?: string | null;
  envTokenConfigured?: boolean;
  envTokenMalformed?: boolean;
}

interface DiscoveredAccount {
  igBusinessAccountId: string;
  username: string;
  displayName: string;
  metaPageId: string;
  loginConfigId: string;
}

interface InstagramConnectViewProps {
  ownerId: string;
  accounts: InstagramAccountRecord[];
  activeAccountId: string;
  onSelectAccount: (accountId: string) => void;
  loading: boolean;
}

export function InstagramConnectView({
  ownerId,
  accounts,
  activeAccountId,
  onSelectAccount,
  loading,
}: InstagramConnectViewProps) {
  const [oauthStatus, setOauthStatus] = useState<MetaOAuthStatus | null>(null);
  const [connectingMeta, setConnectingMeta] = useState(false);
  const [discoveredAccounts, setDiscoveredAccounts] = useState<DiscoveredAccount[]>([]);
  const [oauthNotice, setOauthNotice] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);
  const [copiedUri, setCopiedUri] = useState(false);

  // Manual sandbox form state
  const [manualUsername, setManualUsername] = useState('');
  const [manualDisplayName, setManualDisplayName] = useState('');
  const [manualIgId, setManualIgId] = useState('');
  const [manualConfigId, setManualConfigId] = useState('5637462859812358');
  const [savingManual, setSavingManual] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const clientCallbackUri =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/auth/meta/callback`
      : oauthStatus?.redirectUri || '';

  async function refreshOAuthStatus() {
    try {
      const r = await fetch('/api/auth/meta/status');
      const data = (await r.json()) as MetaOAuthStatus;
      setOauthStatus(data);
    } catch {
      setOauthStatus(null);
    }
  }

  useEffect(() => {
    void refreshOAuthStatus();
  }, []);

  useEffect(() => {
    function handlePopupMessage(event: MessageEvent) {
      const origin = event.origin;
      if (
        !origin.endsWith('.run.app') &&
        !origin.includes('localhost') &&
        origin !== window.location.origin
      ) {
        return;
      }

      const payload = event.data as {
        type?: string;
        accounts?: DiscoveredAccount[];
        message?: string;
        sessionExpiresAt?: string;
      };

      if (payload?.type === 'META_OAUTH_SUCCESS') {
        const list = Array.isArray(payload.accounts) ? payload.accounts : [];
        const existingByIgId = new Map(accounts.map((a) => [a.igBusinessAccountId, a]));
        const newAccounts: DiscoveredAccount[] = [];
        const refreshedExisting: string[] = [];

        for (const acc of list) {
          const existing = existingByIgId.get(acc.igBusinessAccountId);
          if (existing) {
            refreshedExisting.push(`@${acc.username}`);
            if (existing.status !== 'connected' || !existing.webhookSubscribed) {
              void updateInstagramAccountSettings(existing.id, {
                status: 'connected',
                webhookSubscribed: true,
              }).catch(() => {});
            }
          } else {
            newAccounts.push(acc);
          }
        }

        setDiscoveredAccounts(newAccounts);
        void refreshOAuthStatus();

        if (list.length === 0) {
          setOauthNotice({
            kind: 'error',
            text: 'Login na Meta concluído, mas nenhuma conta Instagram Comercial vinculada foi retornada.',
          });
        } else if (refreshedExisting.length > 0 && newAccounts.length === 0) {
          setOauthNotice({
            kind: 'success',
            text: `Conexão de 60 dias renovada e salva com segurança para ${refreshedExisting.join(', ')}! Não será preciso reconectar ao recarregar a página.`,
          });
        } else {
          setOauthNotice({
            kind: 'success',
            text: `${newAccounts.length} nova(s) conta(s) Comercial do Instagram encontrada(s). Clique em "Vincular conta" abaixo para salvar.`,
          });
        }
      } else if (payload?.type === 'META_OAUTH_ERROR') {
        setOauthNotice({
          kind: 'error',
          text: payload.message || 'Não foi possível concluir a autenticação com a Meta.',
        });
      }
    }

    window.addEventListener('message', handlePopupMessage);
    return () => window.removeEventListener('message', handlePopupMessage);
  }, [accounts]);

  async function handleStartMetaOAuth(reselect = false) {
    setConnectingMeta(true);
    setOauthNotice(null);
    try {
      const response = await fetch(`/api/auth/meta/url${reselect ? '?reselect=1' : ''}`);
      const data = (await response.json()) as { url?: string; error?: string };

      if (!response.ok || !data.url) {
        setOauthNotice({
          kind: 'error',
          text:
            data.error ||
            'Configure META_APP_ID e META_APP_SECRET nas variáveis de ambiente do servidor.',
        });
        return;
      }

      const popup = window.open(data.url, 'meta_oauth_popup', 'width=640,height=720');
      if (!popup) {
        setOauthNotice({
          kind: 'error',
          text: 'O navegador bloqueou o popup de login da Meta. Libere popups para este site e tente novamente.',
        });
      }
    } catch {
      setOauthNotice({
        kind: 'error',
        text: 'Erro de comunicação ao solicitar URL de autenticação da Meta.',
      });
    } finally {
      setConnectingMeta(false);
    }
  }

  async function handleSaveDiscoveredAccount(account: DiscoveredAccount) {
    setOauthNotice(null);
    try {
      const createdId = await createInstagramAccount(ownerId, {
        igBusinessAccountId: account.igBusinessAccountId,
        username: account.username,
        displayName: account.displayName,
        metaPageId: account.metaPageId,
        loginConfigId: account.loginConfigId,
        connectionMethod: 'meta_oauth',
        webhookSubscribed: true,
      });
      onSelectAccount(createdId);
      setDiscoveredAccounts((prev) =>
        prev.filter((item) => item.igBusinessAccountId !== account.igBusinessAccountId),
      );
      setOauthNotice({
        kind: 'success',
        text: `Conta @${account.username} salva, conectada e selecionada como conta ativa!`,
      });
    } catch {
      setOauthNotice({
        kind: 'error',
        text: 'Não foi possível salvar a conta no banco de dados.',
      });
    }
  }

  async function handleSaveManualAccount(e: React.FormEvent) {
    e.preventDefault();
    setSavingManual(true);
    setOauthNotice(null);
    try {
      const igId =
        manualIgId.trim() || `178414${Math.floor(1000000000 + Math.random() * 8999999999)}`;
      const createdId = await createInstagramAccount(ownerId, {
        igBusinessAccountId: igId,
        username: manualUsername,
        displayName: manualDisplayName || manualUsername,
        metaPageId: '',
        loginConfigId: manualConfigId,
        connectionMethod: 'sandbox',
        webhookSubscribed: true,
      });
      onSelectAccount(createdId);

      setManualUsername('');
      setManualDisplayName('');
      setManualIgId('');
      setOauthNotice({
        kind: 'success',
        text: 'Conta registrada no workspace com sucesso.',
      });
    } catch {
      setOauthNotice({
        kind: 'error',
        text: 'Erro ao salvar a conta. Verifique os campos preenchidos.',
      });
    } finally {
      setSavingManual(false);
    }
  }

  async function handleToggleAccountStatus(account: InstagramAccountRecord) {
    const nextStatus = account.status === 'connected' ? 'paused' : 'connected';
    await updateInstagramAccountSettings(account.id, { status: nextStatus });
  }

  async function handleToggleWebhook(account: InstagramAccountRecord) {
    await updateInstagramAccountSettings(account.id, {
      webhookSubscribed: !account.webhookSubscribed,
    });
  }

  async function handleConfirmDelete(accountId: string) {
    await deleteInstagramAccount(accountId);
    setConfirmDeleteId(null);
  }

  async function handleCopyCallbackUri() {
    try {
      await navigator.clipboard.writeText(clientCallbackUri);
      setCopiedUri(true);
      setTimeout(() => setCopiedUri(false), 1800);
    } catch {
      setCopiedUri(false);
    }
  }

  const metaReady =
    Boolean(oauthStatus?.metaAppIdConfigured) && Boolean(oauthStatus?.metaAppSecretConfigured);

  return (
    <div className="space-y-8">
      <div className="max-w-2xl">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 text-balance">
          Conexão com o Instagram Comercial
        </h1>
        <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
          Integre sua conta Profissional via Login Unificado da Meta (OAuth) ou cadastre uma conta
          em modo sandbox para testar o painel e os fluxos imediatamente.
        </p>
      </div>

      {oauthNotice && (
        <div
          role="status"
          className={`px-4 py-3 text-xs rounded-lg border ${
            oauthNotice.kind === 'success'
              ? 'text-emerald-800 bg-emerald-50 border-emerald-200'
              : 'text-red-700 bg-red-50 border-red-200'
          }`}
        >
          {oauthNotice.text}
        </div>
      )}

      {/* Duas opções lado a lado: OAuth Oficial vs Sandbox */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Bloco 1: Meta Unified Login OAuth */}
        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-6 flex flex-col justify-between gap-6">
          <div className="space-y-4">
            <div className="space-y-1">
              <div className="text-xs font-medium text-blue-700">Integração Oficial Meta</div>
              <h2 className="text-base font-semibold text-slate-900">
                Conectar direto com o Instagram (Login Unificado)
              </h2>
              <p className="text-xs leading-relaxed text-slate-600">
                Compatível com contas Profissionais do Instagram sem precisar de Página do Facebook
                vinculada. Na janela da Meta, escolha entrar com o Instagram para autorizar sua
                conta.
              </p>
            </div>

            <div className="pt-3 border-t border-slate-100 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-mono text-slate-700">META_APP_ID</span>
                <span
                  className={
                    oauthStatus?.metaAppIdConfigured
                      ? 'font-medium text-emerald-700'
                      : 'text-amber-700'
                  }
                >
                  {oauthStatus?.metaAppIdConfigured ? 'Configurado' : 'Pendente nos Secrets'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-mono text-slate-700">META_APP_SECRET</span>
                <span
                  className={
                    oauthStatus?.metaAppSecretConfigured
                      ? 'font-medium text-emerald-700'
                      : 'text-amber-700'
                  }
                >
                  {oauthStatus?.metaAppSecretConfigured ? 'Configurado' : 'Pendente nos Secrets'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-mono text-slate-700">META_LOGIN_CONFIG_ID</span>
                <span
                  className={
                    oauthStatus?.metaLoginConfigIdConfigured
                      ? 'font-medium text-emerald-700'
                      : 'text-slate-500'
                  }
                >
                  {oauthStatus?.metaLoginConfigIdConfigured ? 'Configurado' : 'Opcional (recomendado)'}
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-medium text-slate-700">
                URL de redirecionamento OAuth (Meta Developers)
              </div>
              <div className="flex items-center gap-2">
                <code className="flex-1 px-3 py-2 text-xs font-mono text-slate-700 bg-slate-50 border border-slate-200 rounded-md truncate">
                  {clientCallbackUri}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopyCallbackUri()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                >
                  {copiedUri ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedUri ? 'Copiado' : 'Copiar'}</span>
                </button>
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            {(oauthStatus?.sessionPersisted || oauthStatus?.envTokenConfigured) && (
              <div className="px-3 py-2 text-xs rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-center justify-between gap-2">
                <span>
                  <strong>Sessão Meta ativa (60 dias)</strong>
                  {oauthStatus.sessionExpiresAt
                    ? ` · válida até ${new Date(oauthStatus.sessionExpiresAt).toLocaleDateString('pt-BR')}`
                    : ' · token fixo ativo no servidor'}
                </span>
                <Check className="w-4 h-4 text-emerald-600 shrink-0" />
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleStartMetaOAuth(false)}
              disabled={connectingMeta}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>
                {connectingMeta
                  ? 'Abrindo Meta...'
                  : oauthStatus?.sessionPersisted
                    ? 'Renovar Conexão Meta (OAuth)'
                    : metaReady
                      ? 'Conectar Instagram via Meta (OAuth)'
                      : 'Iniciar OAuth da Meta (requer Secrets)'}
              </span>
            </button>

            {accounts.length > 0 && metaReady && (
              <button
                type="button"
                onClick={() => void handleStartMetaOAuth(true)}
                disabled={connectingMeta}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-violet-800 bg-violet-50 border border-violet-200 rounded-md hover:bg-violet-100 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Adicionar outra conta do Instagram (OAuth)</span>
              </button>
            )}

            <p className="text-[11px] leading-relaxed text-slate-500">
              Dica: na janela da Meta, selecione em <strong>Portfólio empresarial</strong> a empresa
              dona da sua conta (ex.: <strong>Fluent&apos;s student</strong>) e marque todas as contas
              do Instagram que deseja gerenciar no mesmo painel. A sessão fica salva por 60 dias.
            </p>
          </div>
        </section>

        {/* Bloco 2: Cadastro Sandbox para testes imediatos */}
        <form
          onSubmit={(e) => void handleSaveManualAccount(e)}
          className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-6 flex flex-col justify-between gap-5"
        >
          <div className="space-y-4">
            <div className="space-y-1">
              <div className="text-xs font-medium text-slate-500">Ambiente de Testes</div>
              <h2 className="text-base font-semibold text-slate-900">
                Vincular conta manualmente (Sandbox)
              </h2>
              <p className="text-xs leading-relaxed text-slate-600">
                Permite cadastrar sua conta Profissional agora mesmo para testar métricas do
                Dashboard, CRM e o Webhook Lab enquanto finaliza os Secrets da Meta.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="manual-user" className="block text-xs font-medium text-slate-700">
                  @usuario do Instagram
                </label>
                <input
                  id="manual-user"
                  type="text"
                  value={manualUsername}
                  onChange={(e) => setManualUsername(e.target.value)}
                  placeholder="ex: minha.marca"
                  required
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-blue-600"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="manual-name" className="block text-xs font-medium text-slate-700">
                  Nome da Página / Marca
                </label>
                <input
                  id="manual-name"
                  type="text"
                  value={manualDisplayName}
                  onChange={(e) => setManualDisplayName(e.target.value)}
                  placeholder="Ex: Fluent's Student"
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-blue-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="manual-ig-id" className="block text-xs font-medium text-slate-700">
                  Instagram Account ID (opcional)
                </label>
                <input
                  id="manual-ig-id"
                  type="text"
                  value={manualIgId}
                  onChange={(e) => setManualIgId(e.target.value)}
                  placeholder="Gerado automaticamente"
                  className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-blue-600"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="manual-config-id"
                  className="block text-xs font-medium text-slate-700"
                >
                  Login Config ID (Meta)
                </label>
                <input
                  id="manual-config-id"
                  type="text"
                  value={manualConfigId}
                  onChange={(e) => setManualConfigId(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-blue-600"
                />
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={savingManual}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{savingManual ? 'Salvando...' : 'Adicionar Conta de Teste'}</span>
          </button>
        </form>
      </div>

      {/* Seleção de contas descobertas no popup OAuth da Meta */}
      {discoveredAccounts.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 bg-blue-50/50">
            <h2 className="text-sm font-semibold text-slate-900">
              Selecione a conta do Instagram retornada pela Meta
            </h2>
          </div>
          <ul className="divide-y divide-slate-100">
            {discoveredAccounts.map((acc) => (
              <li
                key={acc.igBusinessAccountId}
                className="px-5 py-3.5 flex items-center justify-between gap-4"
              >
                <div className="text-xs">
                  <div className="font-semibold text-slate-900">
                    @{acc.username} · {acc.displayName}
                  </div>
                  <div className="font-mono text-slate-500 mt-0.5">
                    IG ID: {acc.igBusinessAccountId}
                    {acc.metaPageId ? ` · Page ID: ${acc.metaPageId}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSaveDiscoveredAccount(acc)}
                  className="px-3.5 py-1.5 text-xs font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
                >
                  Vincular conta
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Tabela de Contas Salvas no Firestore */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Contas Vinculadas</h2>
            <p className="text-xs text-slate-500">
              Contas persistidas na sua base para automação de Direct e comentários.
            </p>
          </div>
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {accounts.length} conta{accounts.length === 1 ? '' : 's'}
          </span>
        </div>

        {loading ? (
          <div className="p-5 space-y-3">
            <div className="h-10 bg-slate-100 rounded animate-pulse" />
            <div className="h-10 bg-slate-100 rounded animate-pulse" />
          </div>
        ) : accounts.length === 0 ? (
          <div className="p-10 text-center space-y-1.5">
            <div className="text-sm font-medium text-slate-800">Nenhuma conta conectada</div>
            <p className="text-xs text-slate-500">
              Conecte pelo OAuth da Meta ou adicione uma conta de teste acima.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Conta</th>
                  <th className="py-2.5 px-4">IG Account ID</th>
                  <th className="py-2.5 px-4">Origem</th>
                  <th className="py-2.5 px-4">Webhook</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {accounts.map((acc) => {
                  const isActiveInPanel = acc.id === activeAccountId;
                  const hasLiveToken = Boolean(
                    oauthStatus?.activeTokenIgAccountIds?.includes(acc.igBusinessAccountId) ||
                      (accounts.length <= 1 &&
                        oauthStatus?.activeTokenIgAccountIds?.includes('env_instagram_token')),
                  );
                  return (
                    <tr
                      key={acc.id}
                      className={`transition-colors ${
                        isActiveInPanel ? 'bg-violet-50/50' : 'hover:bg-slate-50/70'
                      }`}
                    >
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-semibold text-slate-900 flex items-center gap-2">
                          <span>@{acc.username}</span>
                          {isActiveInPanel && (
                            <span className="px-2 py-0.5 text-[10px] font-bold text-violet-800 bg-violet-100 rounded-md">
                              Ativa no painel
                            </span>
                          )}
                        </div>
                        <div className="text-slate-500">{acc.displayName}</div>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">
                        {acc.igBusinessAccountId}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="text-slate-600">
                          {acc.connectionMethod === 'meta_oauth' ? 'Meta OAuth' : 'Sandbox'}
                        </div>
                        <div
                          className={`text-[10px] font-medium ${
                            hasLiveToken ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {hasLiveToken ? 'Token 24h ativo' : 'Autorizar via OAuth'}
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => void handleToggleWebhook(acc)}
                          className={`font-medium ${
                            acc.webhookSubscribed ? 'text-emerald-700' : 'text-slate-500'
                          } hover:underline`}
                        >
                          {acc.webhookSubscribed ? 'Inscrito' : 'Inativo'}
                        </button>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={
                            acc.status === 'connected'
                              ? 'font-medium text-emerald-700'
                              : 'font-medium text-amber-700'
                          }
                        >
                          {acc.status === 'connected' ? 'Ativa' : 'Pausada'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-3">
                        {!isActiveInPanel && (
                          <button
                            type="button"
                            onClick={() => onSelectAccount(acc.id)}
                            className="font-semibold text-violet-700 hover:text-violet-900"
                          >
                            Usar conta
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleToggleAccountStatus(acc)}
                          className="font-medium text-blue-700 hover:text-blue-900"
                        >
                          {acc.status === 'connected' ? 'Pausar' : 'Ativar'}
                        </button>
                        {confirmDeleteId === acc.id ? (
                          <span className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void handleConfirmDelete(acc.id)}
                              className="font-semibold text-red-700 hover:text-red-900"
                            >
                              Confirmar
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="text-slate-500 hover:text-slate-800"
                            >
                              Cancelar
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(acc.id)}
                            aria-label={`Remover @${acc.username}`}
                            className="inline-flex items-center text-slate-400 hover:text-red-700 align-middle"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
