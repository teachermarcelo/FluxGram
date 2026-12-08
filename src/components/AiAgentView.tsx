import { useEffect, useState } from 'react';
import { Bot, Plus, RotateCcw, Send, Trash2 } from 'lucide-react';
import {
  deleteAiAgent,
  saveAiAgent,
  type AiAgentRecord,
  type ReplyLength,
  type ResponseStyle,
} from '../lib/stage3-repository.ts';

interface AiAgentViewProps {
  ownerId: string;
  agents: AiAgentRecord[];
  loading: boolean;
}

interface ChatMessage {
  role: 'user' | 'model';
  text: string;
}

const PERSONA_PRESETS = [
  {
    label: 'Vendas consultivas',
    name: 'Consultor Comercial',
    persona:
      'Você é o consultor comercial oficial da marca no Instagram Direct. Receba o lead com cordialidade, entenda qual objetivo ou dor ele busca resolver e apresente o próximo passo de forma objetiva. Faça apenas uma pergunta por vez para manter a conversa leve.',
  },
  {
    label: 'Suporte rápido',
    name: 'Atendimento e Suporte',
    persona:
      'Você é o especialista de suporte ao cliente no Instagram Direct. Resolva dúvidas sobre pedidos, prazos, acesso e funcionamento com clareza e empatia. Se o cliente informar um problema técnico complexo ou pedir estorno, avise que um atendente humano vai assumir a conversa.',
  },
  {
    label: 'Qualificação de leads',
    name: 'Qualificador SDR',
    persona:
      'Você qualifica novos contatos que chegaram via comentários ou DMs no Instagram. Descubra o nicho do cliente, o principal desafio atual e se ele deseja receber o link de agendamento. Mantenha respostas curtas, humanas e sem jargões.',
  },
];

export function AiAgentView({ ownerId, agents, loading }: AiAgentViewProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isNewDraft, setIsNewDraft] = useState(false);

  const [name, setName] = useState('Consultor Comercial');
  const [persona, setPersona] = useState(PERSONA_PRESETS[0].persona);
  const [responseStyle, setResponseStyle] = useState<ResponseStyle>('balanced');
  const [maxReplyLength, setMaxReplyLength] = useState<ReplyLength>('short');
  const [fallbackMessage, setFallbackMessage] = useState(
    'Um instante, vou chamar alguém da equipe para continuar seu atendimento.',
  );
  const [isActive, setIsActive] = useState(true);

  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Live chat test state
  const [chatHistory, setChatHistory] = useState<ChatMessage[]>([]);
  const [testInput, setTestInput] = useState('');
  const [sendingTest, setSendingTest] = useState(false);
  const [testError, setTestError] = useState<string | null>(null);

  useEffect(() => {
    if (isNewDraft) return;
    if (agents.length === 0) {
      setSelectedId(null);
      return;
    }

    const current = agents.find((a) => a.id === selectedId) ?? agents[0];
    if (current && current.id !== selectedId) {
      loadAgentIntoForm(current);
    }
  }, [agents, selectedId, isNewDraft]);

  function loadAgentIntoForm(agent: AiAgentRecord) {
    setSelectedId(agent.id);
    setIsNewDraft(false);
    setName(agent.name);
    setPersona(agent.persona);
    setResponseStyle(agent.responseStyle);
    setMaxReplyLength(agent.maxReplyLength);
    setFallbackMessage(agent.fallbackMessage);
    setIsActive(agent.isActive);
    setNotice(null);
  }

  function handleStartNewAgent() {
    setSelectedId(null);
    setIsNewDraft(true);
    setName('Novo Agente de DM');
    setPersona(PERSONA_PRESETS[0].persona);
    setResponseStyle('balanced');
    setMaxReplyLength('short');
    setFallbackMessage('Um instante, vou chamar alguém da equipe para continuar seu atendimento.');
    setIsActive(true);
    setChatHistory([]);
    setNotice(null);
  }

  async function handleSaveAgent(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      const savedId = await saveAiAgent(ownerId, {
        id: isNewDraft ? undefined : selectedId ?? undefined,
        name,
        persona,
        responseStyle,
        maxReplyLength,
        fallbackMessage,
        isActive,
      });
      setSelectedId(savedId);
      setIsNewDraft(false);
      setNotice({ kind: 'success', text: 'Agente de IA salvo com sucesso.' });
    } catch {
      setNotice({ kind: 'error', text: 'Não foi possível salvar o agente no banco de dados.' });
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteAgent(agentId: string) {
    setNotice(null);
    try {
      await deleteAiAgent(agentId);
      setConfirmDeleteId(null);
      if (selectedId === agentId) {
        setSelectedId(null);
      }
      setNotice({ kind: 'success', text: 'Agente removido.' });
    } catch {
      setNotice({ kind: 'error', text: 'Não foi possível remover o agente.' });
    }
  }

  async function handleSendTestMessage(e: React.FormEvent) {
    e.preventDefault();
    const message = testInput.trim();
    if (!message || sendingTest) return;

    setSendingTest(true);
    setTestError(null);
    const nextHistory: ChatMessage[] = [...chatHistory, { role: 'user', text: message }];
    setChatHistory(nextHistory);
    setTestInput('');

    try {
      const response = await fetch('/api/ai-agent/reply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          persona,
          responseStyle,
          maxReplyLength,
          history: chatHistory,
          userMessage: message,
        }),
      });

      const data = (await response.json()) as { reply?: string; error?: string };
      if (!response.ok || !data.reply) {
        throw new Error(data.error || 'Falha ao gerar resposta do agente.');
      }

      setChatHistory([...nextHistory, { role: 'model', text: data.reply }]);
    } catch (error) {
      setTestError(error instanceof Error ? error.message : 'Erro ao testar o agente.');
    } finally {
      setSendingTest(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-2xl">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 text-balance">
            Módulo de Agente de IA
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
            Configure a persona, o estilo de escrita e o tamanho das respostas para seus fluxos de
            Instagram Direct — funcionando nativamente no servidor, sem precisar de chave externa.
          </p>
        </div>

        <button
          type="button"
          onClick={handleStartNewAgent}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Novo Agente</span>
        </button>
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
        {/* Coluna 1: Lista de Agentes */}
        <aside className="lg:col-span-3 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
            <span className="text-xs font-medium text-slate-700">Agentes salvos</span>
            <span className="font-mono text-xs tabular-nums text-slate-500">{agents.length}</span>
          </div>

          {loading ? (
            <div className="p-4 space-y-2.5">
              <div className="h-10 bg-slate-100 rounded animate-pulse" />
              <div className="h-10 bg-slate-100 rounded animate-pulse" />
            </div>
          ) : agents.length === 0 ? (
            <div className="p-5 text-xs text-slate-500 leading-relaxed">
              Nenhum agente salvo ainda. Ajuste a persona ao lado e clique em{' '}
              <span className="font-medium text-slate-700">Salvar Agente</span> para usá-lo no Flow
              Builder.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {agents.map((agent) => {
                const active = !isNewDraft && agent.id === selectedId;
                return (
                  <li key={agent.id} className={active ? 'bg-blue-50/70' : 'hover:bg-slate-50'}>
                    <div className="px-4 py-3 flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => loadAgentIntoForm(agent)}
                        className="text-left min-w-0 flex-1"
                      >
                        <div
                          className={`text-xs font-semibold truncate ${
                            active ? 'text-blue-900' : 'text-slate-900'
                          }`}
                        >
                          {agent.name}
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500">
                          {agent.isActive ? 'Ativo' : 'Pausado'} ·{' '}
                          {agent.responseStyle === 'precise'
                            ? 'Preciso'
                            : agent.responseStyle === 'creative'
                              ? 'Criativo'
                              : 'Equilibrado'}
                        </div>
                      </button>

                      {confirmDeleteId === agent.id ? (
                        <div className="flex items-center gap-1.5 text-xs shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleDeleteAgent(agent.id)}
                            className="font-semibold text-red-700 hover:text-red-900"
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
                          onClick={() => setConfirmDeleteId(agent.id)}
                          aria-label={`Remover ${agent.name}`}
                          className="p-1 text-slate-400 hover:text-red-700 shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>

        {/* Coluna 2: Formulário de Configuração da Persona */}
        <form
          onSubmit={(e) => void handleSaveAgent(e)}
          className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-5"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                {isNewDraft || !selectedId ? 'Criar Agente de IA' : 'Editar Agente de IA'}
              </h2>
              <p className="text-xs text-slate-500">
                Usado pelos blocos "Ativar Agente de IA" no Flow Builder.
              </p>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none whitespace-nowrap">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
              />
              <span>Ativo</span>
            </label>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="agent-name" className="block text-xs font-medium text-slate-700">
              Nome do agente
            </label>
            <input
              id="agent-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={120}
              required
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-blue-600"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="agent-persona" className="text-xs font-medium text-slate-700">
                Persona (System Prompt)
              </label>
              <span className="font-mono text-xs tabular-nums text-slate-400">
                {persona.length}/4000
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {PERSONA_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setName(preset.name);
                    setPersona(preset.persona);
                  }}
                  className="px-2.5 py-1 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200/80 hover:text-slate-900 rounded-md transition-colors whitespace-nowrap"
                >
                  Modelo: {preset.label}
                </button>
              ))}
            </div>

            <textarea
              id="agent-persona"
              value={persona}
              onChange={(e) => setPersona(e.target.value)}
              rows={6}
              maxLength={4000}
              required
              placeholder="Descreva quem é o agente, o que ele vende, tom de voz, links permitidos e quando encaminhar para um humano..."
              className="w-full px-3 py-2 text-xs leading-relaxed bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-blue-600 resize-y"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-slate-700">
                Estilo / Criatividade
              </span>
              <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-md">
                {(
                  [
                    ['precise', 'Preciso'],
                    ['balanced', 'Equilibrado'],
                    ['creative', 'Criativo'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setResponseStyle(val)}
                    className={`py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                      responseStyle === val
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-slate-700">Tamanho da DM</span>
              <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-md">
                {(
                  [
                    ['short', 'Curta'],
                    ['medium', 'Média'],
                    ['detailed', 'Longa'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setMaxReplyLength(val)}
                    className={`py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                      maxReplyLength === val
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

          <div className="space-y-1.5">
            <label htmlFor="agent-fallback" className="block text-xs font-medium text-slate-700">
              Mensagem de contingência (fallback)
            </label>
            <input
              id="agent-fallback"
              type="text"
              value={fallbackMessage}
              onChange={(e) => setFallbackMessage(e.target.value)}
              maxLength={500}
              required
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-blue-600"
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full px-4 py-2.5 text-xs font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            {saving ? 'Salvando...' : 'Salvar Agente'}
          </button>
        </form>

        {/* Coluna 3: Chat de Teste Ao Vivo */}
        <section className="lg:col-span-4 bg-white border border-slate-200 rounded-lg flex flex-col h-[560px] overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Bot className="w-4 h-4 text-blue-600 shrink-0" />
              <span className="text-xs font-semibold text-slate-800 truncate">
                Testar DM ao vivo
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setChatHistory([]);
                setTestError(null);
              }}
              disabled={chatHistory.length === 0}
              className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900 disabled:opacity-40 whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reiniciar</span>
            </button>
          </div>

          <div className="flex-1 p-4 space-y-3 overflow-y-auto bg-slate-50/40">
            {chatHistory.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-4 space-y-2">
                <p className="text-xs font-medium text-slate-700">
                  Simule uma conversa de cliente no Instagram Direct
                </p>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Envie uma mensagem abaixo para ver como a persona configurada responde em tempo
                  real.
                </p>
              </div>
            ) : (
              chatHistory.map((msg, idx) => (
                <div
                  key={`${msg.role}-${idx}`}
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] px-3.5 py-2.5 rounded-lg text-xs leading-relaxed whitespace-pre-wrap ${
                      msg.role === 'user'
                        ? 'bg-slate-900 text-white'
                        : 'bg-white border border-slate-200 text-slate-800'
                    }`}
                  >
                    {msg.text}
                  </div>
                </div>
              ))
            )}

            {sendingTest && (
              <div className="flex justify-start">
                <div className="px-3.5 py-2 rounded-lg text-xs text-slate-500 bg-white border border-slate-200">
                  Gerando resposta...
                </div>
              </div>
            )}

            {testError && (
              <div
                role="alert"
                className="px-3 py-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md"
              >
                {testError}
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => void handleSendTestMessage(e)}
            className="p-3 border-t border-slate-200 bg-white flex items-center gap-2"
          >
            <input
              type="text"
              value={testInput}
              onChange={(e) => setTestInput(e.target.value)}
              placeholder="Digite como um cliente no Direct..."
              maxLength={1000}
              className="flex-1 px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-blue-600"
            />
            <button
              type="submit"
              disabled={sendingTest || !testInput.trim()}
              aria-label="Enviar mensagem de teste"
              className="p-2 text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:opacity-40 transition-colors shrink-0"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
