import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Play, RefreshCw, Trash2 } from 'lucide-react';
import { WEBHOOK_CODE_SNIPPET } from '../data/stage1-blueprint.ts';
import type { WebhookAuditEvent } from '../server/types/meta-webhook.ts';

type WebhookTab = 'lab' | 'code';

interface LastResponseState {
  endpoint: string;
  httpStatus: number;
  body: string;
}

const STATUS_LABELS: Record<WebhookAuditEvent['status'], { label: string; colorClass: string }> = {
  processed: { label: 'DM Processada', colorClass: 'text-emerald-700' },
  challenge_verified: { label: 'Handshake Aprovado', colorClass: 'text-emerald-700' },
  ignored_echo: { label: 'Eco Ignorado', colorClass: 'text-amber-700' },
  ignored_duplicate: { label: 'Duplicado Ignorado', colorClass: 'text-amber-700' },
  ignored_non_text: { label: 'Sem Texto', colorClass: 'text-slate-600' },
  rejected_signature: { label: 'Assinatura Inválida', colorClass: 'text-red-700' },
  challenge_rejected: { label: 'Token Rejeitado', colorClass: 'text-red-700' },
};

export function WebhookLabView() {
  const [activeTab, setActiveTab] = useState<WebhookTab>('lab');
  const [copiedCode, setCopiedCode] = useState(false);

  // Handshake GET form state
  const [challengeValue, setChallengeValue] = useState('1158201444');
  const [useValidToken, setUseValidToken] = useState(true);
  const [challengeLoading, setChallengeLoading] = useState(false);

  // DM POST form state
  const [senderIgsid, setSenderIgsid] = useState('17841405793187218');
  const [accountId, setAccountId] = useState('17841400008460056');
  const [dmText, setDmText] = useState('Oi! Quero receber o link do catálogo.');
  const [customMid, setCustomMid] = useState('');
  const [isEcho, setIsEcho] = useState(false);
  const [invalidSignature, setInvalidSignature] = useState(false);
  const [dmLoading, setDmLoading] = useState(false);

  // Live audit log state
  const [events, setEvents] = useState<WebhookAuditEvent[]>([]);
  const [loadingEvents, setLoadingEvents] = useState(true);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [lastResponse, setLastResponse] = useState<LastResponseState | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadEvents = useCallback(async () => {
    setLoadingEvents(true);
    setErrorMessage(null);
    try {
      const response = await fetch('/api/webhook-lab/events');
      if (!response.ok) {
        throw new Error('Não foi possível consultar o histórico de eventos.');
      }
      const data = (await response.json()) as { events: WebhookAuditEvent[] };
      setEvents(data.events ?? []);
      setSelectedEventId((prev) => prev ?? data.events?.[0]?.id ?? null);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Erro ao carregar eventos.');
    } finally {
      setLoadingEvents(false);
    }
  }, []);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  async function handleSimulateChallenge(e: React.FormEvent) {
    e.preventDefault();
    setChallengeLoading(true);
    setErrorMessage(null);
    try {
      const response = await fetch('/api/webhook-lab/simulate-challenge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challenge: challengeValue,
          useValidToken,
        }),
      });
      const data = (await response.json()) as {
        simulatedHttpStatus: number;
        responseBody: string;
        event: WebhookAuditEvent;
      };
      setLastResponse({
        endpoint: 'GET /api/webhooks/instagram',
        httpStatus: data.simulatedHttpStatus,
        body: data.responseBody,
      });
      if (data.event) {
        setEvents((prev) => [data.event, ...prev].slice(0, 50));
        setSelectedEventId(data.event.id);
      }
    } catch {
      setErrorMessage('Falha ao executar o handshake no servidor local.');
    } finally {
      setChallengeLoading(false);
    }
  }

  async function handleSimulateDm(e: React.FormEvent) {
    e.preventDefault();
    setDmLoading(true);
    setErrorMessage(null);
    try {
      const response = await fetch('/api/webhook-lab/simulate-dm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          senderIgsid,
          instagramAccountId: accountId,
          text: dmText,
          messageId: customMid.trim() || undefined,
          isEcho,
          invalidSignature,
        }),
      });
      const data = (await response.json()) as {
        simulatedHttpStatus: number;
        responseBody: string;
        event: WebhookAuditEvent;
      };
      setLastResponse({
        endpoint: 'POST /api/webhooks/instagram',
        httpStatus: data.simulatedHttpStatus,
        body: data.responseBody,
      });
      if (data.event) {
        setEvents((prev) => [data.event, ...prev].slice(0, 50));
        setSelectedEventId(data.event.id);
      }
    } catch {
      setErrorMessage('Falha ao enviar DM de teste ao servidor local.');
    } finally {
      setDmLoading(false);
    }
  }

  async function handleClearEvents() {
    setErrorMessage(null);
    try {
      await fetch('/api/webhook-lab/events', { method: 'DELETE' });
      setEvents([]);
      setSelectedEventId(null);
      setLastResponse(null);
    } catch {
      setErrorMessage('Não foi possível limpar o histórico.');
    }
  }

  async function handleCopyCode() {
    try {
      await navigator.clipboard.writeText(WEBHOOK_CODE_SNIPPET);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      setCopiedCode(false);
    }
  }

  const selectedEvent = events.find((ev) => ev.id === selectedEventId) ?? events[0] ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-2xl">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 text-balance">
            Webhook do Instagram (Node.js + TypeScript)
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
            Endpoint real ativo em <code className="font-mono text-slate-800">/api/webhooks/instagram</code>{' '}
            com verificação <code className="font-mono text-slate-800">hub.challenge</code>, assinatura{' '}
            <code className="font-mono text-slate-800">X-Hub-Signature-256</code>, filtro de eco e
            idempotência por <code className="font-mono text-slate-800">mid</code>.
          </p>
        </div>

        <div
          className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 self-start sm:self-auto"
          role="tablist"
          aria-label="Modo do módulo Webhook"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'lab'}
            onClick={() => setActiveTab('lab')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'lab'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Laboratório Ao Vivo
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'code'}
            onClick={() => setActiveTab('code')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'code'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Código Backend (TS)
          </button>
        </div>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="px-4 py-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg"
        >
          {errorMessage}
        </div>
      )}

      {activeTab === 'lab' ? (
        <div className="space-y-6">
          {/* Dois painéis de teste lado a lado */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
            {/* Teste 1: GET hub.challenge */}
            <form
              onSubmit={handleSimulateChallenge}
              className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between gap-5"
            >
              <div className="space-y-4">
                <div>
                  <div className="text-xs font-mono text-blue-700 font-semibold">
                    GET /api/webhooks/instagram
                  </div>
                  <h2 className="mt-1 text-base font-semibold text-slate-900">
                    1. Validar Handshake da Meta
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    Simula a requisição inicial da Meta enviando hub.mode=subscribe,
                    hub.verify_token e hub.challenge.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="challenge-input" className="block text-xs font-medium text-slate-700">
                    Valor de hub.challenge
                  </label>
                  <input
                    id="challenge-input"
                    type="text"
                    value={challengeValue}
                    onChange={(e) => setChallengeValue(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-blue-600"
                    required
                  />
                </div>

                <label className="flex items-center gap-2.5 text-xs text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={useValidToken}
                    onChange={(e) => setUseValidToken(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                  />
                  <span>Usar token válido do servidor (desmarque para testar HTTP 403)</span>
                </label>
              </div>

              <button
                type="submit"
                disabled={challengeLoading}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{challengeLoading ? 'Validando...' : 'Executar Handshake'}</span>
              </button>
            </form>

            {/* Teste 2: POST DM Event */}
            <form
              onSubmit={handleSimulateDm}
              className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between gap-5"
            >
              <div className="space-y-4">
                <div>
                  <div className="text-xs font-mono text-blue-700 font-semibold">
                    POST /api/webhooks/instagram
                  </div>
                  <h2 className="mt-1 text-base font-semibold text-slate-900">
                    2. Simular Mensagem de Texto (DM)
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    Assina o payload no servidor com HMAC-SHA256 e executa o parser oficial de
                    mensagens Direct.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label htmlFor="sender-igsid" className="block text-xs font-medium text-slate-700">
                      Sender IGSID (Cliente)
                    </label>
                    <input
                      id="sender-igsid"
                      type="text"
                      value={senderIgsid}
                      onChange={(e) => setSenderIgsid(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-blue-600"
                      required
                    />
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="account-id" className="block text-xs font-medium text-slate-700">
                      Instagram Account ID
                    </label>
                    <input
                      id="account-id"
                      type="text"
                      value={accountId}
                      onChange={(e) => setAccountId(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-blue-600"
                      required
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-2 space-y-1">
                    <label htmlFor="dm-text" className="block text-xs font-medium text-slate-700">
                      Texto da DM
                    </label>
                    <input
                      id="dm-text"
                      type="text"
                      value={dmText}
                      onChange={(e) => setDmText(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-blue-600"
                      required
                    />
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="custom-mid" className="block text-xs font-medium text-slate-700">
                      mid fixo (opcional)
                    </label>
                    <input
                      id="custom-mid"
                      type="text"
                      value={customMid}
                      onChange={(e) => setCustomMid(e.target.value)}
                      placeholder="Auto"
                      className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap gap-x-6 gap-y-2">
                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={isEcho}
                      onChange={(e) => setIsEcho(e.target.checked)}
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                    />
                    <span>Simular is_echo: true (mensagem do próprio bot)</span>
                  </label>

                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={invalidSignature}
                      onChange={(e) => setInvalidSignature(e.target.checked)}
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                    />
                    <span>Simular assinatura HMAC inválida (HTTP 401)</span>
                  </label>
                </div>
              </div>

              <button
                type="submit"
                disabled={dmLoading}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{dmLoading ? 'Enviando...' : 'Enviar DM de Teste'}</span>
              </button>
            </form>
          </div>

          {/* Resposta da última chamada */}
          {lastResponse && (
            <div className="bg-white border border-slate-200 rounded-lg px-5 py-3.5 flex flex-wrap items-center justify-between gap-4 text-xs">
              <div className="flex items-center gap-3 font-mono">
                <span className="text-slate-500">Última resposta:</span>
                <span className="font-semibold text-slate-900">{lastResponse.endpoint}</span>
                <span aria-hidden="true" className="text-slate-300">
                  /
                </span>
                <span
                  className={`font-semibold tabular-nums ${
                    lastResponse.httpStatus === 200 ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  HTTP {lastResponse.httpStatus}
                </span>
              </div>
              <div className="font-mono text-slate-700">
                Body: <span className="font-semibold text-slate-900">{lastResponse.body}</span>
              </div>
            </div>
          )}

          {/* Histórico de eventos + Inspetor de Payload */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 bg-slate-50/70">
                <span className="text-xs font-medium text-slate-700">
                  Eventos recebidos nesta sessão ({events.length})
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void loadEvents()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 rounded-md transition-colors whitespace-nowrap"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Atualizar</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleClearEvents()}
                    disabled={events.length === 0}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-red-700 disabled:opacity-40 rounded-md transition-colors whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Limpar</span>
                  </button>
                </div>
              </div>

              {loadingEvents ? (
                <div className="p-5 space-y-3">
                  <div className="h-9 bg-slate-100 rounded animate-pulse" />
                  <div className="h-9 bg-slate-100 rounded animate-pulse" />
                </div>
              ) : events.length === 0 ? (
                <div className="p-8 text-center space-y-2">
                  <p className="text-sm font-medium text-slate-800">
                    Nenhum evento registrado ainda
                  </p>
                  <p className="text-xs text-slate-500 max-w-sm mx-auto">
                    Execute o handshake GET ou envie uma DM de teste acima para inspecionar a
                    validação HMAC-SHA256 e a normalização do payload.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/40 text-xs font-medium text-slate-500">
                        <th className="py-2 px-4">Método</th>
                        <th className="py-2 px-4">HTTP</th>
                        <th className="py-2 px-4">Resultado</th>
                        <th className="py-2 px-4">Resumo</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {events.map((ev) => {
                        const meta = STATUS_LABELS[ev.status];
                        const isSelected = selectedEvent?.id === ev.id;
                        return (
                          <tr
                            key={ev.id}
                            onClick={() => setSelectedEventId(ev.id)}
                            className={`cursor-pointer transition-colors ${
                              isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                            }`}
                          >
                            <td className="py-2.5 px-4 font-mono font-semibold text-slate-800 whitespace-nowrap">
                              {ev.method}
                            </td>
                            <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                              {ev.httpStatus}
                            </td>
                            <td className={`py-2.5 px-4 font-medium whitespace-nowrap ${meta.colorClass}`}>
                              {meta.label}
                            </td>
                            <td className="py-2.5 px-4 text-slate-600 max-w-xs truncate">
                              {ev.summary}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Inspetor de evento selecionado */}
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70">
                <span className="text-xs font-medium text-slate-700">Inspetor de Payload</span>
              </div>

              {selectedEvent ? (
                <div className="p-4 space-y-4">
                  <div className="space-y-1 text-xs text-slate-600">
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-semibold text-slate-900">
                        {selectedEvent.method} {selectedEvent.path}
                      </span>
                      <span className="font-mono tabular-nums text-slate-500">
                        {new Date(selectedEvent.receivedAt).toLocaleTimeString('pt-BR')}
                      </span>
                    </div>
                    <p>{selectedEvent.summary}</p>
                  </div>

                  {selectedEvent.normalizedMessages.length > 0 && (
                    <div className="pt-3 border-t border-slate-100 space-y-2">
                      <div className="text-xs font-semibold text-slate-800">
                        DM Normalizada (pronta para o Motor de Fluxo)
                      </div>
                      <pre className="p-3 text-xs font-mono leading-relaxed text-slate-800 bg-slate-50 rounded-md overflow-x-auto">
                        <code>{JSON.stringify(selectedEvent.normalizedMessages[0], null, 2)}</code>
                      </pre>
                    </div>
                  )}

                  <div className="pt-3 border-t border-slate-100 space-y-2">
                    <div className="text-xs font-semibold text-slate-800">Payload Recebido</div>
                    <pre className="p-3 text-xs font-mono leading-relaxed text-slate-700 bg-slate-50 rounded-md overflow-x-auto max-h-64">
                      <code>{JSON.stringify(selectedEvent.rawPayload, null, 2)}</code>
                    </pre>
                  </div>
                </div>
              ) : (
                <div className="p-8 text-center text-xs text-slate-500">
                  Selecione um evento na tabela para inspecionar o JSON bruto e os campos extraídos.
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 bg-slate-50/70">
            <span className="font-mono text-xs text-slate-700">
              src/server/routes/instagram-webhook.route.ts
            </span>
            <button
              type="button"
              onClick={() => void handleCopyCode()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              {copiedCode ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copiedCode ? 'Código Copiado' : 'Copiar TypeScript'}</span>
            </button>
          </div>
          <pre className="p-5 text-xs leading-relaxed font-mono text-slate-800 overflow-x-auto">
            <code>{WEBHOOK_CODE_SNIPPET}</code>
          </pre>
        </div>
      )}
    </div>
  );
}
