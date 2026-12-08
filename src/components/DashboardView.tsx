import { useMemo, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import {
  createLeadAndIncrementMetrics,
  updateLeadState,
  type InstagramAccountRecord,
  type LeadRecord,
} from '../lib/fluxgram-repository.ts';

interface DashboardViewProps {
  ownerId: string;
  accounts: InstagramAccountRecord[];
  leads: LeadRecord[];
  loading: boolean;
  onNavigateToConnect: () => void;
}

type LeadFilter = 'all' | 'active' | 'human' | 'resolved';

export function DashboardView({
  ownerId,
  accounts,
  leads,
  loading,
  onNavigateToConnect,
}: DashboardViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [leadFilter, setLeadFilter] = useState<LeadFilter>('all');
  const [showAddLead, setShowAddLead] = useState(false);

  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [leadUsername, setLeadUsername] = useState('');
  const [leadFullName, setLeadFullName] = useState('');
  const [leadPreview, setLeadPreview] = useState('');
  const [leadTagsRaw, setLeadTagsRaw] = useState('interessado, dm');
  const [submittingLead, setSubmittingLead] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);

  const accountById = useMemo(() => {
    const map = new Map<string, InstagramAccountRecord>();
    for (const acc of accounts) {
      map.set(acc.id, acc);
    }
    return map;
  }, [accounts]);

  const metrics = useMemo(() => {
    const connectedAccounts = accounts.filter((a) => a.status === 'connected').length;
    const messagesSent = accounts.reduce((sum, a) => sum + (a.messagesSentCount || 0), 0);
    const leadsCaptured = Math.max(
      leads.length,
      accounts.reduce((sum, a) => sum + (a.leadsCapturedCount || 0), 0),
    );
    const activeConversations = leads.filter((l) => l.status === 'active').length;

    return {
      messagesSent,
      leadsCaptured,
      activeConversations,
      connectedAccounts,
    };
  }, [accounts, leads]);

  const filteredLeads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return leads.filter((lead) => {
      if (leadFilter === 'active' && lead.status !== 'active') return false;
      if (leadFilter === 'human' && !lead.handoffToHuman) return false;
      if (leadFilter === 'resolved' && lead.status !== 'resolved') return false;

      if (!q) return true;
      return (
        lead.username.toLowerCase().includes(q) ||
        lead.fullName.toLowerCase().includes(q) ||
        lead.lastMessagePreview.toLowerCase().includes(q)
      );
    });
  }, [leads, leadFilter, searchQuery]);

  async function handleCreateTestLead(e: React.FormEvent) {
    e.preventDefault();
    const targetAccountId = selectedAccountId || accounts[0]?.id;
    if (!targetAccountId) return;

    setSubmittingLead(true);
    setFeedbackError(null);
    try {
      const tags = leadTagsRaw
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

      await createLeadAndIncrementMetrics(ownerId, {
        instagramAccountId: targetAccountId,
        igScopedId: `igsid_${Date.now()}`,
        username: leadUsername,
        fullName: leadFullName,
        tags,
        lastMessagePreview: leadPreview,
      });

      setLeadUsername('');
      setLeadFullName('');
      setLeadPreview('');
      setShowAddLead(false);
    } catch {
      setFeedbackError('Não foi possível salvar o lead no banco de dados.');
    } finally {
      setSubmittingLead(false);
    }
  }

  async function handleToggleHandoff(lead: LeadRecord) {
    setFeedbackError(null);
    try {
      await updateLeadState(lead.id, !lead.handoffToHuman, lead.status);
    } catch {
      setFeedbackError('Não foi possível atualizar o modo de atendimento.');
    }
  }

  async function handleToggleResolved(lead: LeadRecord) {
    setFeedbackError(null);
    try {
      const nextStatus = lead.status === 'resolved' ? 'active' : 'resolved';
      await updateLeadState(lead.id, lead.handoffToHuman, nextStatus);
    } catch {
      setFeedbackError('Não foi possível atualizar o status da conversa.');
    }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-2xl">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 text-balance">
            Visão Geral da Operação
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
            Métricas persistidas das contas do Instagram conectadas, leads capturados via Direct e
            controle de atendimento humano.
          </p>
        </div>

        {accounts.length > 0 && (
          <button
            type="button"
            onClick={() => setShowAddLead((v) => !v)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{showAddLead ? 'Fechar formulário' : 'Registrar Lead de Teste'}</span>
          </button>
        )}
      </div>

      {feedbackError && (
        <div
          role="alert"
          className="px-4 py-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg"
        >
          {feedbackError}
        </div>
      )}

      {/* Faixa de 4 KPIs sem cards aninhados */}
      <section
        aria-label="Métricas principais"
        className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-slate-200"
      >
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">Mensagens enviadas</div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {loading ? '—' : metrics.messagesSent.toLocaleString('pt-BR')}
          </div>
          <div className="mt-1 text-xs text-slate-500">Total acumulado nas contas</div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">Leads capturados</div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {loading ? '—' : metrics.leadsCaptured.toLocaleString('pt-BR')}
          </div>
          <div className="mt-1 text-xs text-slate-500">Contatos salvos no CRM</div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">Conversas ativas</div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {loading ? '—' : metrics.activeConversations.toLocaleString('pt-BR')}
          </div>
          <div className="mt-1 text-xs text-slate-500">Em aberto no Instagram Direct</div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">Contas conectadas</div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {loading ? '—' : metrics.connectedAccounts.toLocaleString('pt-BR')}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            de {accounts.length} cadastrada{accounts.length === 1 ? '' : 's'}
          </div>
        </div>
      </section>

      {/* Formulário inline opcional para registrar um lead real no Firestore */}
      {showAddLead && accounts.length > 0 && (
        <form
          onSubmit={(e) => void handleCreateTestLead(e)}
          className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
        >
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-slate-900">Registrar Lead no CRM</h2>
            <p className="text-xs text-slate-600">
              Cria um documento real em <code className="font-mono">/leads</code> e incrementa os
              contadores da conta selecionada.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label htmlFor="lead-account" className="block text-xs font-medium text-slate-700">
                Conta Instagram
              </label>
              <select
                id="lead-account"
                value={selectedAccountId || accounts[0].id}
                onChange={(e) => setSelectedAccountId(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-blue-600"
              >
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    @{acc.username} ({acc.displayName})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="lead-user" className="block text-xs font-medium text-slate-700">
                @usuario do lead
              </label>
              <input
                id="lead-user"
                type="text"
                value={leadUsername}
                onChange={(e) => setLeadUsername(e.target.value)}
                placeholder="ex: maria.silva"
                required
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-blue-600"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="lead-name" className="block text-xs font-medium text-slate-700">
                Nome completo
              </label>
              <input
                id="lead-name"
                type="text"
                value={leadFullName}
                onChange={(e) => setLeadFullName(e.target.value)}
                placeholder="Maria Silva"
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-blue-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2 space-y-1">
              <label htmlFor="lead-msg" className="block text-xs font-medium text-slate-700">
                Última mensagem recebida
              </label>
              <input
                id="lead-msg"
                type="text"
                value={leadPreview}
                onChange={(e) => setLeadPreview(e.target.value)}
                placeholder="Oi! Vi seu post e quero o link do plano."
                required
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-blue-600"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="lead-tags" className="block text-xs font-medium text-slate-700">
                Tags (separadas por vírgula)
              </label>
              <input
                id="lead-tags"
                type="text"
                value={leadTagsRaw}
                onChange={(e) => setLeadTagsRaw(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-blue-600"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddLead(false)}
              className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 rounded-md"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submittingLead}
              className="px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:opacity-50 transition-colors"
            >
              {submittingLead ? 'Salvando...' : 'Salvar Lead'}
            </button>
          </div>
        </form>
      )}

      {/* Lista de Leads / Conversas Recentes */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Leads e Conversas Recentes</h2>
            <p className="text-xs text-slate-500">
              Alterne entre automação e atendimento humano em tempo real.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar @usuario ou texto..."
                className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-blue-600"
              />
            </label>

            <div className="inline-flex items-center gap-1 rounded-md bg-slate-100 p-0.5">
              {(
                [
                  ['all', 'Todos'],
                  ['active', 'Ativos'],
                  ['human', 'Humano'],
                  ['resolved', 'Resolvidos'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setLeadFilter(key)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                    leadFilter === key
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {loading ? (
          <div className="p-5 space-y-3">
            <div className="h-10 bg-slate-100 rounded animate-pulse" />
            <div className="h-10 bg-slate-100 rounded animate-pulse" />
            <div className="h-10 bg-slate-100 rounded animate-pulse" />
          </div>
        ) : accounts.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Nenhuma conta do Instagram conectada ainda
            </h3>
            <p className="text-xs text-slate-600 max-w-md mx-auto leading-relaxed">
              Conecte sua conta Profissional do Instagram via OAuth da Meta (ou registre uma conta
              de testes) para começar a capturar leads e acompanhar as métricas aqui.
            </p>
            <div className="pt-1">
              <button
                type="button"
                onClick={onNavigateToConnect}
                className="px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 transition-colors"
              >
                Conectar Instagram
              </button>
            </div>
          </div>
        ) : filteredLeads.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <h3 className="text-sm font-semibold text-slate-900">
              {leads.length === 0 ? 'Nenhum lead registrado ainda' : 'Nenhum lead encontrado'}
            </h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              {leads.length === 0
                ? 'Clique em "Registrar Lead de Teste" acima para simular uma captura real no CRM.'
                : 'Tente limpar a busca ou trocar o filtro de status.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Lead</th>
                  <th className="py-2.5 px-4">Conta</th>
                  <th className="py-2.5 px-4">Última mensagem</th>
                  <th className="py-2.5 px-4">Modo</th>
                  <th className="py-2.5 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredLeads.map((lead) => {
                  const account = accountById.get(lead.instagramAccountId);
                  return (
                    <tr key={lead.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-medium text-slate-900">@{lead.username}</div>
                        <div className="text-slate-500">
                          {lead.fullName || lead.igScopedId}
                          {lead.tags.length > 0 && ` · ${lead.tags.join(', ')}`}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">
                        {account ? `@${account.username}` : '—'}
                      </td>
                      <td className="py-3 px-4 text-slate-700 max-w-xs truncate">
                        {lead.lastMessagePreview}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={
                            lead.handoffToHuman
                              ? 'font-medium text-amber-700'
                              : lead.status === 'resolved'
                                ? 'text-slate-500'
                                : 'font-medium text-emerald-700'
                          }
                        >
                          {lead.handoffToHuman
                            ? 'Controle humano'
                            : lead.status === 'resolved'
                              ? 'Resolvida'
                              : 'Automação / IA'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-3">
                        <button
                          type="button"
                          onClick={() => void handleToggleHandoff(lead)}
                          className="text-xs font-medium text-blue-700 hover:text-blue-900"
                        >
                          {lead.handoffToHuman ? 'Retomar IA' : 'Assumir'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleResolved(lead)}
                          className="text-xs font-medium text-slate-600 hover:text-slate-900"
                        >
                          {lead.status === 'resolved' ? 'Reabrir' : 'Resolver'}
                        </button>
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
