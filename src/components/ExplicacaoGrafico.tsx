import React from 'react';
import { HelpCircle } from 'lucide-react';

interface Props {
  /** O que o gráfico mostra */
  mostra: string;
  /** Como os números são contados */
  calculo: string;
  /** Como ler / o que observar */
  leitura: string;
}

/**
 * Explicação de um gráfico do painel: abre e fecha ao tocar (cabe bem no celular).
 */
export function ExplicacaoGrafico({ mostra, calculo, leitura }: Props) {
  return (
    <details className="group mb-3 rounded-lg border border-sky-100 bg-sky-50/60 text-xs text-slate-700">
      <summary className="flex items-center gap-1.5 cursor-pointer select-none list-none px-3 py-2 font-semibold text-sky-800 [&::-webkit-details-marker]:hidden">
        <HelpCircle className="w-4 h-4 shrink-0" />
        Como ler este gráfico
        <span className="ml-auto text-sky-600 group-open:rotate-180 transition-transform" aria-hidden>▾</span>
      </summary>
      <dl className="px-3 pb-3 space-y-2 leading-relaxed">
        <div>
          <dt className="font-bold text-slate-900">O que mostra</dt>
          <dd>{mostra}</dd>
        </div>
        <div>
          <dt className="font-bold text-slate-900">Como é contado</dt>
          <dd>{calculo}</dd>
        </div>
        <div>
          <dt className="font-bold text-slate-900">Como usar</dt>
          <dd>{leitura}</dd>
        </div>
      </dl>
    </details>
  );
}
