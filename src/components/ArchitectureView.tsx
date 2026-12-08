import { useState } from 'react';
import { FileCode2, Folder, ArrowRight } from 'lucide-react';
import { ARCHITECTURE_TREE, type ArchitectureNode } from '../data/stage1-blueprint.ts';

type StageFilter = 'Todas' | 'Etapa 1' | 'Etapa 2' | 'Etapa 3' | 'Etapa 4';

const STAGE_FILTERS: StageFilter[] = ['Todas', 'Etapa 1', 'Etapa 2', 'Etapa 3', 'Etapa 4'];

const PIPELINE_STEPS = [
  {
    index: '01',
    title: 'Recepção Meta Webhook',
    detail: 'Valida HMAC-SHA256 com rawBody e responde HTTP 200 em milissegundos.',
  },
  {
    index: '02',
    title: 'Filtro e Idempotência',
    detail: 'Descarta mensagens is_echo e eventos duplicados pelo identificador mid.',
  },
  {
    index: '03',
    title: 'Motor de Fluxo e CRM',
    detail: 'Verifica handoff humano, avalia palavras-chave e atualiza o lead no PostgreSQL.',
  },
  {
    index: '04',
    title: 'Agente OpenAI e Send API',
    detail: 'Monta histórico de contexto, consulta o modelo configurado e envia a DM.',
  },
];

export function ArchitectureView() {
  const [stageFilter, setStageFilter] = useState<StageFilter>('Todas');
  const [selectedId, setSelectedId] = useState<string>(ARCHITECTURE_TREE[4].id);

  const visibleNodes =
    stageFilter === 'Todas'
      ? ARCHITECTURE_TREE
      : ARCHITECTURE_TREE.filter((node) => node.stage === stageFilter);

  const selectedNode: ArchitectureNode =
    visibleNodes.find((n) => n.id === selectedId) ?? visibleNodes[0] ?? ARCHITECTURE_TREE[0];

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-2xl">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 text-balance">
            Arquitetura Modular do Projeto
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
            Estrutura desenhada com Clean Architecture em TypeScript, separando ingestão de Webhooks,
            serviços da Meta/OpenAI, persistência relacional e interface de operação.
          </p>
        </div>

        <div
          className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 self-start sm:self-auto"
          role="tablist"
          aria-label="Filtrar arquivos por etapa"
        >
          {STAGE_FILTERS.map((stage) => {
            const active = stageFilter === stage;
            return (
              <button
                key={stage}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setStageFilter(stage)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/40 ${
                  active
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {stage}
              </button>
            );
          })}
        </div>
      </div>

      {/* Master-Detail: Explorer + Detalhes */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 bg-slate-50/70">
            <span className="text-xs font-medium text-slate-700">Estrutura de diretórios</span>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {visibleNodes.length} itens
            </span>
          </div>

          <ul className="divide-y divide-slate-100" role="listbox" aria-label="Arquivos do projeto">
            {visibleNodes.map((node) => {
              const isSelected = node.id === selectedNode.id;
              return (
                <li key={node.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(node.id)}
                    className={`w-full text-left px-4 py-2.5 flex items-center justify-between gap-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600/40 ${
                      isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                    }`}
                    style={{ paddingLeft: `${16 + node.depth * 20}px` }}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {node.kind === 'folder' ? (
                        <Folder
                          className={`w-4 h-4 shrink-0 ${
                            isSelected ? 'text-blue-600' : 'text-slate-400'
                          }`}
                        />
                      ) : (
                        <FileCode2
                          className={`w-4 h-4 shrink-0 ${
                            isSelected ? 'text-blue-600' : 'text-slate-400'
                          }`}
                        />
                      )}
                      <span
                        className={`font-mono text-xs truncate ${
                          isSelected ? 'font-semibold text-blue-900' : 'text-slate-800'
                        }`}
                      >
                        {node.path}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 text-xs text-slate-500 shrink-0 whitespace-nowrap">
                      <span>{node.layer}</span>
                      <span aria-hidden="true">·</span>
                      <span className={node.stage === 'Etapa 1' ? 'font-medium text-blue-700' : ''}>
                        {node.stage}
                      </span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-6 space-y-5">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>{selectedNode.layer}</span>
              <span aria-hidden="true">·</span>
              <span>{selectedNode.stage}</span>
              <span aria-hidden="true">·</span>
              <span>{selectedNode.kind === 'folder' ? 'Diretório' : 'Arquivo'}</span>
            </div>
            <h2 className="font-mono text-base font-semibold text-slate-900 break-all">
              {selectedNode.path}
            </h2>
          </div>

          <p className="text-sm font-medium text-slate-800">{selectedNode.summary}</p>
          <p className="text-sm leading-relaxed text-slate-600">{selectedNode.details}</p>

          <div className="pt-4 border-t border-slate-100 space-y-2">
            <h3 className="text-xs font-semibold text-slate-700">Diretrizes de Clean Code</h3>
            <ul className="space-y-1.5 text-xs leading-relaxed text-slate-600">
              <li>Rotas Express apenas validam HTTP e delegam regra de negócio aos serviços.</li>
              <li>Segredos da Meta e OpenAI jamais são importados em componentes React.</li>
              <li>Webhooks respondem HTTP 200 imediato antes de enfileirar chamadas à OpenAI.</li>
            </ul>
          </div>
        </div>
      </div>

      {/* Fluxo ponta a ponta da mensagem */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-slate-900">
          Ciclo de vida de uma DM recebida
        </h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {PIPELINE_STEPS.map((step, idx) => (
            <div
              key={step.index}
              className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col justify-between gap-2"
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-semibold text-blue-700 tabular-nums">
                  {step.index}
                </span>
                {idx < PIPELINE_STEPS.length - 1 && (
                  <ArrowRight className="w-3.5 h-3.5 text-slate-300 hidden xl:block" />
                )}
              </div>
              <div>
                <h3 className="text-sm font-semibold text-slate-900">{step.title}</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">{step.detail}</p>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
