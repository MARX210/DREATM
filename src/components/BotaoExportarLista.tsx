import React, { useEffect, useRef, useState } from 'react';
import { Download, ChevronDown } from 'lucide-react';
import { FORMATOS_LISTA, FormatoLista, exportarAlunos } from '../lib/import/exportarListas';

/** Botão "Exportar" com escolha do formato (Excel, LibreOffice, CSV, PDF/Word). */
export const BotaoExportarLista: React.FC<{ alunos: any[]; titulo: string; rotulo?: string; className?: string }> = ({
  alunos,
  titulo,
  rotulo = 'Exportar',
  className = '',
}) => {
  const [aberto, setAberto] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!aberto) return;
    const fechar = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setAberto(false); };
    document.addEventListener('mousedown', fechar);
    return () => document.removeEventListener('mousedown', fechar);
  }, [aberto]);

  const escolher = (f: FormatoLista) => {
    setAberto(false);
    try { exportarAlunos(alunos, f, titulo); }
    catch (e) { console.error(e); alert('Não foi possível gerar o arquivo. Tente outro formato.'); }
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setAberto(v => !v)}
        aria-haspopup="menu"
        aria-expanded={aberto}
        className={className || 'flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold shadow-2xs transition-colors'}
      >
        <Download className="w-3.5 h-3.5" />
        <span>{rotulo}</span>
        <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
      </button>
      {aberto && (
        <div role="menu" className="absolute left-0 sm:left-auto sm:right-0 mt-2 w-[min(18rem,calc(100vw-2rem))] bg-white rounded-xl shadow-2xl border border-slate-200 overflow-hidden z-40">
          <div className="px-4 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-slate-50 border-b border-slate-100">
            Escolha o formato · {alunos.length} aluno(s)
          </div>
          {FORMATOS_LISTA.map(f => (
            <button
              key={f.valor}
              type="button"
              role="menuitem"
              onClick={() => escolher(f.valor)}
              className="w-full text-left px-4 py-2.5 hover:bg-sky-50 border-b border-slate-100 last:border-0"
            >
              <div className="text-xs font-bold text-slate-900">{f.rotulo}</div>
              <div className="text-[11px] text-slate-500 leading-snug">{f.descricao}</div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
