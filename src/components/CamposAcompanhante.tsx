import React from 'react';
import { Aluno } from '../types';
import { temAcompanhante } from '../lib/status';

interface Props {
  dados: Partial<Aluno>;
  desabilitado?: boolean;
  onChange: (campos: Partial<Aluno>) => void;
}

export const CamposAcompanhante: React.FC<Props> = ({ dados, desabilitado = false, onChange }) => {
  const tem = temAcompanhante({
    contrato_acompanhante: Boolean(dados.contrato_acompanhante),
    acompanhante_id: dados.acompanhante_id,
  });

  const atual = tem ? 'sim' : dados.necessita_acompanhante ? 'falta' : 'nao_precisa';

  const opcoes = [
    { valor: 'sim', rotulo: 'Sim', cor: 'bg-emerald-600 border-emerald-600',
      campos: { necessita_acompanhante: true, contrato_acompanhante: true } },
    { valor: 'falta', rotulo: 'Não, está faltando', cor: 'bg-amber-600 border-amber-600',
      campos: { necessita_acompanhante: true, contrato_acompanhante: false, acompanhante_id: null } },
    { valor: 'nao_precisa', rotulo: 'Não precisa', cor: 'bg-slate-600 border-slate-600',
      campos: { necessita_acompanhante: false, contrato_acompanhante: false, acompanhante_id: null } },
  ];

  return (
    <fieldset disabled={desabilitado} className="space-y-2 disabled:opacity-60">
      <legend className="text-xs font-semibold text-slate-800 mb-2">Tem acompanhante?</legend>
      <div className="flex flex-col sm:flex-row gap-2">
        {opcoes.map(o => (
          <button
            key={o.valor}
            type="button"
            aria-pressed={atual === o.valor}
            onClick={() => onChange(o.campos)}
            className={`flex-1 min-h-11 px-3 py-2 rounded-lg border text-xs font-bold transition-colors ${
              atual === o.valor ? `${o.cor} text-white` : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            {o.rotulo}
          </button>
        ))}
      </div>
    </fieldset>
  );
};
