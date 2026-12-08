import { useState } from 'react';
import { Search, Copy, Check } from 'lucide-react';
import { DATABASE_TABLES, SQL_SCHEMA_TEXT } from '../data/stage1-blueprint.ts';

type SchemaTab = 'explorer' | 'sql';

interface DatabaseSchemaViewProps {
  onCopySql: () => void;
  copiedSql: boolean;
}

export function DatabaseSchemaView({ onCopySql, copiedSql }: DatabaseSchemaViewProps) {
  const [activeTab, setActiveTab] = useState<SchemaTab>('explorer');
  const [selectedTableName, setSelectedTableName] = useState<string>(DATABASE_TABLES[0].name);
  const [searchQuery, setSearchQuery] = useState('');

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredTables = normalizedQuery
    ? DATABASE_TABLES.filter(
        (t) =>
          t.name.toLowerCase().includes(normalizedQuery) ||
          t.domain.toLowerCase().includes(normalizedQuery) ||
          t.columns.some((c) => c.name.toLowerCase().includes(normalizedQuery)),
      )
    : DATABASE_TABLES;

  const selectedTable =
    filteredTables.find((t) => t.name === selectedTableName) ??
    filteredTables[0] ??
    DATABASE_TABLES[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-2xl">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 text-balance">
            Schema do Banco de Dados (PostgreSQL)
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
            Modelagem relacional preparada para Supabase, Cloud SQL ou PostgreSQL self-hosted, com
            chaves estrangeiras em cascata, suporte a multi-tenant e idempotência de Webhooks.
          </p>
        </div>

        <div
          className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 self-start sm:self-auto"
          role="tablist"
          aria-label="Modo de visualização do schema"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'explorer'}
            onClick={() => setActiveTab('explorer')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'explorer'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Explorar Tabelas
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'sql'}
            onClick={() => setActiveTab('sql')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'sql'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            SQL Completo
          </button>
        </div>
      </div>

      {activeTab === 'explorer' ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
          {/* Lista de tabelas */}
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="p-3 border-b border-slate-200">
              <label className="relative block">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filtrar tabela ou coluna..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-blue-600"
                />
              </label>
            </div>

            {filteredTables.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                Nenhuma tabela corresponde a "{searchQuery}".
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {filteredTables.map((table) => {
                  const active = table.name === selectedTable.name;
                  return (
                    <li key={table.name}>
                      <button
                        type="button"
                        onClick={() => setSelectedTableName(table.name)}
                        className={`w-full text-left px-4 py-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600/40 ${
                          active ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`font-mono text-xs font-semibold ${
                              active ? 'text-blue-900' : 'text-slate-900'
                            }`}
                          >
                            {table.name}
                          </span>
                          <span className="font-mono text-xs text-slate-400 tabular-nums">
                            {table.columns.length} cols
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500 truncate">{table.domain}</p>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Grid de colunas da tabela selecionada */}
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-mono text-base font-semibold text-slate-900">
                  {selectedTable.name}
                </h2>
                <span className="text-xs text-slate-500">{selectedTable.domain}</span>
              </div>
              <p className="text-xs leading-relaxed text-slate-600">{selectedTable.summary}</p>
              <div className="pt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                <span className="font-medium text-slate-700">Relações:</span>
                {selectedTable.relations.map((rel, i) => (
                  <span key={rel} className="inline-flex items-center gap-2">
                    <span>{rel}</span>
                    {i < selectedTable.relations.length - 1 && <span aria-hidden="true">·</span>}
                  </span>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="py-2.5 px-4">Coluna</th>
                    <th className="py-2.5 px-4">Tipo</th>
                    <th className="py-2.5 px-4">Restrições</th>
                    <th className="py-2.5 px-4">Finalidade</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {selectedTable.columns.map((col) => (
                    <tr key={col.name} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-2.5 px-4 font-mono font-medium text-slate-900 whitespace-nowrap">
                        {col.name}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-blue-700 whitespace-nowrap">
                        {col.type}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-slate-600 whitespace-nowrap">
                        {col.constraints}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 leading-relaxed">
                        {col.description}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 bg-slate-50/70">
            <span className="font-mono text-xs text-slate-700">src/schema/database.sql</span>
            <button
              type="button"
              onClick={onCopySql}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              {copiedSql ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedSql ? 'SQL Copiado' : 'Copiar SQL'}</span>
            </button>
          </div>
          <pre className="p-5 text-xs leading-relaxed font-mono text-slate-800 overflow-x-auto bg-white">
            <code>{SQL_SCHEMA_TEXT}</code>
          </pre>
        </div>
      )}
    </div>
  );
}
