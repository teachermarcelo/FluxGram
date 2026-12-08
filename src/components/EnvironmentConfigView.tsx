import { useState } from 'react';
import { Copy, Check } from 'lucide-react';
import {
  ENV_TEMPLATE_TEXT,
  ENV_VARS_CATALOG,
  type EnvVarSpec,
} from '../data/stage1-blueprint.ts';

type EnvGroupFilter = 'Todas' | EnvVarSpec['group'];

const ENV_GROUPS: EnvGroupFilter[] = [
  'Todas',
  'Meta Graph API',
  'OpenAI API',
  'Banco de Dados',
  'Segurança & App',
];

interface EnvironmentConfigViewProps {
  onCopyEnv: () => void;
  copiedEnv: boolean;
}

export function EnvironmentConfigView({ onCopyEnv, copiedEnv }: EnvironmentConfigViewProps) {
  const [groupFilter, setGroupFilter] = useState<EnvGroupFilter>('Todas');

  const visibleVars =
    groupFilter === 'Todas'
      ? ENV_VARS_CATALOG
      : ENV_VARS_CATALOG.filter((item) => item.group === groupFilter);

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-2xl">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 text-balance">
            Configuração de Ambiente (.env)
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
            Todas as credenciais sensíveis da Meta, OpenAI e PostgreSQL permanecem estritamente no
            servidor. Nenhuma chave privada deve receber prefixo público de cliente.
          </p>
        </div>

        <div
          className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 self-start sm:self-auto"
          role="tablist"
          aria-label="Filtrar variáveis de ambiente por serviço"
        >
          {ENV_GROUPS.map((group) => {
            const active = groupFilter === group;
            return (
              <button
                key={group}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setGroupFilter(group)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {group}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tabela de referência das variáveis */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">Variável</th>
                <th className="py-2.5 px-4">Serviço</th>
                <th className="py-2.5 px-4">Requisito</th>
                <th className="py-2.5 px-4">Finalidade e Onde Obter</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {visibleVars.map((envVar) => (
                <tr key={envVar.key} className="hover:bg-slate-50/70 transition-colors align-top">
                  <td className="py-3 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                    {envVar.key}
                    <div className="mt-1 font-sans font-normal text-slate-400">
                      {envVar.scope}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-slate-600 whitespace-nowrap">{envVar.group}</td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <span
                      className={
                        envVar.required
                          ? 'font-medium text-slate-900'
                          : 'text-slate-500'
                      }
                    >
                      {envVar.required ? 'Obrigatória' : 'Opcional'}
                    </span>
                  </td>
                  <td className="py-3 px-4 space-y-1">
                    <p className="text-slate-700 leading-relaxed">{envVar.description}</p>
                    <p className="text-slate-500">
                      <span className="font-medium text-slate-600">Origem:</span> {envVar.whereToGet}
                    </p>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Bloco .env.example pronto para copiar */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 bg-slate-50/70">
          <span className="font-mono text-xs text-slate-700">.env.example</span>
          <button
            type="button"
            onClick={onCopyEnv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            {copiedEnv ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedEnv ? 'Template Copiado' : 'Copiar .env.example'}</span>
          </button>
        </div>
        <pre className="p-5 text-xs leading-relaxed font-mono text-slate-800 overflow-x-auto">
          <code>{ENV_TEMPLATE_TEXT}</code>
        </pre>
      </div>
    </div>
  );
}
