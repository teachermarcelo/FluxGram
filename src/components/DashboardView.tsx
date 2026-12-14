import { useMemo, useState } from 'react';
import { CheckCircle2, Download, Plus, RefreshCw, Search, Tag } from 'lucide-react';
import { auth } from '../lib/firebase.ts';
import {
  createLeadAndIncrementMetrics,
  updateLeadState,
  upsertCapturedLeadAndIncrementMetrics,
  type InstagramAccountRecord,
  type LeadRecord,
} from '../lib/fluxgram-repository.ts';

interface DashboardViewProps {
  ownerId: string;
  accounts: InstagramAccountRecord[];
  activeAccountId: string;
  leads: LeadRecord[];
  loading: boolean;
  onNavigateToConnect: () => void;
}

type LeadFilter = 'all' | 'active' | 'human' | 'resolved';

interface SyncedCommentLeadPayload {
  eventId: string;
  igBusinessAccountId: string;
  instagramAccountId: string;
  igScopedId: string;
  username: string;
  fullName: string;
  tags: string[];
  lastMessagePreview: string;
  messagesSentDelta: number;
}

function escapeCsvCell(value: string): string {
  const clean = value.replace(/\r?\n/g, ' ').trim();
  const safe = /^[=+\-@\t\r]/.test(clean) ? `'${clean}` : clean;
  if (/[",;\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function DashboardView({
  ownerId,
  accounts,
  activeAccountId,
  leads,
  loading,
  onNavigateToConnect,
}: DashboardViewProps) {
  const [accountScope, setAccountScope] = useState<'active' | 'all'>('active');
  const [searchQuery, setSearchQuery] = useState('');
  const [leadFilter, setLeadFilter] = useState<LeadFilter>('all');
  const [selectedTag, setSelectedTag] = useState<string>('all');
  const [showAddLead, setShowAddLead] = useState(false);

  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [leadUsername, setLeadUsername] = useState('');
  const [leadFullName, setLeadFullName] = useState('');
  const [leadPreview, setLeadPreview] = useState('');
  const [leadTagsRaw, setLeadTagsRaw] = useState('Interessado, Material Gratuito');
  const [submittingLead, setSubmittingLead] = useState(false);
  const [syncingComments, setSyncingComments] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [feedbackSuccess, setFeedbackSuccess] = useState<string | null>(null);

  const accountById = useMemo(() => {
    const map = new Map<string, InstagramAccountRecord>();
    for (const acc of accounts) {
      map.set(acc.id, acc);
    }
    return map;
  }, [accounts]);

  const activeAccount =
    accounts.find((a) => a.id === activeAccountId) ?? accounts[0] ?? null;

  const scopedAccounts = useMemo(() => {
    if (accountScope === 'all' || !activeAccount) return accounts;
    return [activeAccount];
  }, [accounts, activeAccount, accountScope]);

  const scopedLeads = useMemo(() => {
    if (accountScope === 'all' || !activeAccount) return leads;
    return leads.filter((l) => l.instagramAccountId === activeAccount.id);
  }, [leads, activeAccount, accountScope]);

  const availableTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const lead of scopedLeads) {
      for (const tag of lead.tags) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [scopedLeads]);

  const metrics = useMemo(() => {
    const connectedAccounts = scopedAccounts.filter((a) => a.status === 'connected').length;
    const messagesSent = scopedAccounts.reduce((sum, a) => sum + (a.messagesSentCount || 0), 0);
    const leadsCaptured = Math.max(
      scopedLeads.length,
      scopedAccounts.reduce((sum, a) => sum + (a.leadsCapturedCount || 0), 0),
    );
    const activeConversations = scopedLeads.filter((l) => l.status === 'active').length;

    return {
      messagesSent,
      leadsCaptured,
      activeConversations,
      connectedAccounts,
    };
  }, [scopedAccounts, scopedLeads]);

  const filteredLeads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedLeads.filter((lead) => {
      if (leadFilter === 'active' && lead.status !== 'active') return false;
      if (leadFilter === 'human' && !lead.handoffToHuman) return false;
      if (leadFilter === 'resolved' && lead.status !== 'resolved') return false;
      if (selectedTag !== 'all' && !lead.tags.includes(selectedTag)) return false;

      if (!q) return true;
      return (
        lead.username.toLowerCase().includes(q) ||
        lead.fullName.toLowerCase().includes(q) ||
        lead.lastMessagePreview.toLowerCase().includes(q) ||
        lead.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [scopedLeads, leadFilter, selectedTag, searchQuery]);

  async function handleSyncInstagramComments() {
    if (scopedAccounts.length === 0) return;
    setSyncingComments(true);
    setFeedbackError(null);
    setFeedbackSuccess(null);

    try {
      let createdCount = 0;
      let updatedCount = 0;
      let postsScannedTotal = 0;
      let noTokenMessage = '';

      // 1. Puxa leads pendentes capturados em tempo real pelo webhook (comentários, Stories e DMs)
      try {
        const idToken = await auth.currentUser?.getIdToken();
        const liveResp = await fetch('/api/automation/captured-leads', {
          headers: idToken ? { Authorization: `Bearer ${idToken}` } : undefined,
        });
        if (liveResp.ok) {
          const liveData = (await liveResp.json()) as { leads?: SyncedCommentLeadPayload[] };
          const liveLeads = Array.isArray(liveData.leads) ? liveData.leads : [];
          const acked: string[] = [];

          for (const ev of liveLeads) {
            const matchedAcc =
              accounts.find((a) => a.id === ev.instagramAccountId) ??
              accounts.find((a) => a.igBusinessAccountId === ev.igBusinessAccountId) ??
              accounts[0];
            if (!matchedAcc) continue;

            const result = await upsertCapturedLeadAndIncrementMetrics(ownerId, {
              instagramAccountId: matchedAcc.id,
              igScopedId: ev.igScopedId || ev.username,
              username: ev.username,
              fullName: ev.fullName,
              tags: ev.tags,
              lastMessagePreview: ev.lastMessagePreview,
              messagesSentDelta: ev.messagesSentDelta,
            });
            if (result.created) createdCount += 1;
            else updatedCount += 1;
            if (ev.eventId) acked.push(ev.eventId);
          }

          if (acked.length > 0 && idToken) {
            await fetch('/api/automation/captured-leads/ack', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${idToken}`,
              },
              body: JSON.stringify({ eventIds: acked }),
            }).catch(() => {});
          }
        }
      } catch {
        // Segue para sincronização via Graph API
      }

      // 2. Puxa comentários recentes direto das postagens do Instagram via Graph API
      for (const acc of scopedAccounts) {
        const params = new URLSearchParams({
          igBusinessAccountId: acc.igBusinessAccountId,
          ownerUsername: acc.username,
        });
        const resp = await fetch(`/api/instagram/recent-commenters?${params.toString()}`);
        if (!resp.ok) continue;

        const data = (await resp.json()) as {
          source?: string;
          postsScanned?: number;
          leads?: SyncedCommentLeadPayload[];
          message?: string;
        };

        if (data.source === 'no_token' || data.source === 'meta_error') {
          if (data.message) noTokenMessage = data.message;
          continue;
        }

        postsScannedTotal += data.postsScanned ?? 0;
        const imported = Array.isArray(data.leads) ? data.leads : [];
        for (const ev of imported) {
          const result = await upsertCapturedLeadAndIncrementMetrics(ownerId, {
            instagramAccountId: acc.id,
            igScopedId: ev.igScopedId || ev.username,
            username: ev.username,
            fullName: ev.fullName,
            tags: ev.tags,
            lastMessagePreview: ev.lastMessagePreview,
            messagesSentDelta: 0,
          });
          if (result.created) createdCount += 1;
          else updatedCount += 1;
        }
      }

      if (createdCount > 0 || updatedCount > 0) {
        setFeedbackSuccess(
          `Sincronização concluída: ${createdCount} novo(s) lead(s) salvo(s) e ${updatedCount} atualizado(s) a partir de ${postsScannedTotal} post(s) e eventos ao vivo.`,
        );
      } else if (noTokenMessage) {
        setFeedbackError(noTokenMessage);
      } else {
        setFeedbackSuccess(
          postsScannedTotal > 0
            ? `Analisamos ${postsScannedTotal} post(s) recente(s) e nenhum comentário novo de seguidores foi encontrado no momento.`
            : 'Captura automática ativa! Assim que chegarem novos comentários, Stories ou DMs, os leads aparecerão aqui.',
        );
      }
    } catch {
      setFeedbackError('Não foi possível sincronizar os comentários agora. Tente novamente.');
    } finally {
      setSyncingComments(false);
    }
  }

  function handleExportCsv() {
    if (filteredLeads.length === 0) return;
    const headers = [
      'Usuario',
      'Nome',
      'Conta Instagram',
      'Tags CRM',
      'Ultima Mensagem',
      'Modo',
      'Status',
      'Atualizado em',
    ];

    const rows = filteredLeads.map((lead) => {
      const account = accountById.get(lead.instagramAccountId);
      const updatedDate = lead.updatedAt?.toDate
        ? lead.updatedAt.toDate().toLocaleString('pt-BR')
        : '';
      return [
        `@${lead.username}`,
        lead.fullName || '',
        account ? `@${account.username}` : '',
        lead.tags.join(' | '),
        lead.lastMessagePreview,
        lead.handoffToHuman ? 'Humano' : 'Automacao / IA',
        lead.status === 'resolved' ? 'Resolvido' : 'Ativo',
        updatedDate,
      ]
        .map(escapeCsvCell)
        .join(';');
    });

    const csvContent = `\uFEFF${headers.join(';')}\n${rows.join('\n')}`;
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `fluxgram-leads-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  async function handleCreateTestLead(e: React.FormEvent) {
    e.preventDefault();
    const targetAccountId = selectedAccountId || accounts[0]?.id;
    if (!targetAccountId) return;

    setSubmittingLead(true);
    setFeedbackError(null);
    setFeedbackSuccess(null);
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
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-2xl space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 text-balance">
            Visão Geral da Operação
          </h1>
          <p className="text-sm leading-relaxed text-slate-600">
            Captura automática ativa: cada comentário, resposta em Story ou DM vira lead com suas
            Tags CRM aqui no painel.
          </p>
          {accounts.length > 1 && activeAccount && (
            <div className="inline-flex items-center gap-1 p-1 bg-white border border-violet-200 rounded-lg text-xs">
              <button
                type="button"
                onClick={() => {
                  setAccountScope('active');
                  setSelectedTag('all');
                }}
                className={`px-3 py-1 rounded-md font-semibold transition-colors ${
                  accountScope === 'active'
                    ? 'bg-violet-700 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Somente @{activeAccount.username}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAccountScope('all');
                  setSelectedTag('all');
                }}
                className={`px-3 py-1 rounded-md font-semibold transition-colors ${
                  accountScope === 'all'
                    ? 'bg-violet-700 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Todas as contas ({accounts.length})
              </button>
            </div>
          )}
        </div>

        {accounts.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => void handleSyncInstagramComments()}
              disabled={syncingComments}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-gradient-to-r from-[#5B35F5] to-[#EC4899] rounded-lg hover:opacity-95 disabled:opacity-60 transition-opacity whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingComments ? 'animate-spin' : ''}`} />
              <span>{syncingComments ? 'Sincronizando...' : 'Sincronizar Comentários'}</span>
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredLeads.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-45 transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Exportar CSV</span>
            </button>

            <button
              type="button"
              onClick={() => setShowAddLead((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{showAddLead ? 'Fechar' : 'Lead Manual'}</span>
            </button>
          </div>
        )}
      </div>

      {feedbackSuccess && (
        <div
          role="status"
          className="flex items-start gap-2.5 px-4 py-3 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          <span>{feedbackSuccess}</span>
        </div>
      )}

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

      {/* Formulário inline opcional para registrar um lead manual no CRM */}
      {showAddLead && accounts.length > 0 && (
        <form
          onSubmit={(e) => void handleCreateTestLead(e)}
          className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
        >
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-slate-900">Registrar Lead Manual no CRM</h2>
            <p className="text-xs text-slate-600">
              Adiciona um contato manualmente e atualiza os contadores da conta selecionada.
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
                Última mensagem ou comentário
              </label>
              <input
                id="lead-msg"
                type="text"
                value={leadPreview}
                onChange={(e) => setLeadPreview(e.target.value)}
                placeholder="Oi! Vi seu post e quero o link do material."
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
        <div className="px-5 py-4 border-b border-slate-200 space-y-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Leads e Conversas Recentes</h2>
              <p className="text-xs text-slate-500">
                Quem comenta nos seus posts, responde Stories ou envia DM entra automaticamente aqui.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar @usuario, tag ou texto..."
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

          {/* Filtro rápido por Tags CRM */}
          {availableTags.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 mr-1">
                <Tag className="w-3 h-3" />
                <span>Tags:</span>
              </span>
              <button
                type="button"
                onClick={() => setSelectedTag('all')}
                className={`px-2.5 py-0.5 text-[11px] font-medium rounded-md border transition-colors ${
                  selectedTag === 'all'
                    ? 'bg-violet-600 text-white border-violet-600'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                Todas ({leads.length})
              </button>
              {availableTags.slice(0, 12).map(([tag, count]) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setSelectedTag(selectedTag === tag ? 'all' : tag)}
                  className={`px-2.5 py-0.5 text-[11px] font-medium rounded-md border transition-colors ${
                    selectedTag === tag
                      ? 'bg-violet-600 text-white border-violet-600'
                      : 'bg-violet-50/70 text-violet-800 border-violet-100 hover:bg-violet-100'
                  }`}
                >
                  {tag} ({count})
                </button>
              ))}
            </div>
          )}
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
          <div className="p-10 text-center space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">
              {leads.length === 0 ? 'Nenhum lead registrado ainda' : 'Nenhum lead encontrado'}
            </h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
              {leads.length === 0
                ? 'A captura automática já está ligada! Clique em "Sincronizar Comentários" para puxar quem já comentou nos seus posts ou aguarde o próximo comentário/Story.'
                : 'Tente limpar a busca ou trocar o filtro de status/tags.'}
            </p>
            {leads.length === 0 && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => void handleSyncInstagramComments()}
                  disabled={syncingComments}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-[#5B35F5] to-[#EC4899] rounded-lg hover:opacity-95 disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingComments ? 'animate-spin' : ''}`} />
                  <span>Puxar Comentários dos Meus Posts Agora</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Lead e Tags CRM</th>
                  <th className="py-2.5 px-4">Conta</th>
                  <th className="py-2.5 px-4">Última interação</th>
                  <th className="py-2.5 px-4">Modo</th>
                  <th className="py-2.5 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredLeads.map((lead) => {
                  const account = accountById.get(lead.instagramAccountId);
                  return (
                    <tr key={lead.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-1.5">
                          <a
                            href={`https://www.instagram.com/${encodeURIComponent(lead.username)}/`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-semibold text-slate-900 hover:text-violet-700 hover:underline"
                          >
                            @{lead.username}
                          </a>
                          {lead.fullName && (
                            <span className="text-slate-500 truncate max-w-[140px]">
                              · {lead.fullName}
                            </span>
                          )}
                        </div>
                        {lead.tags.length > 0 && (
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {lead.tags.map((tag) => (
                              <span
                                key={tag}
                                className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
                                  tag === 'Story'
                                    ? 'bg-pink-50 text-pink-700 border-pink-100'
                                    : tag === 'Comentário'
                                      ? 'bg-amber-50 text-amber-800 border-amber-100'
                                      : 'bg-violet-50 text-violet-800 border-violet-100'
                                }`}
                              >
                                {tag}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">
                        {account ? `@${account.username}` : '—'}
                      </td>
                      <td className="py-3 px-4 text-slate-700 max-w-xs truncate" title={lead.lastMessagePreview}>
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
