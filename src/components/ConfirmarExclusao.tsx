import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Trash2 } from 'lucide-react';

interface Props {
  aberto: boolean;
  titulo: string;
  /** Texto explicando o que será apagado */
  descricao: React.ReactNode;
  textoConfirmar?: string;
  onConfirmar: () => Promise<void> | void;
  onCancelar: () => void;
}

/**
 * Janela de confirmação para excluir algo de verdade.
 * Pergunta antes; o botão "Cancelar" é o padrão (foco inicial) para evitar exclusão sem querer.
 */
export function ConfirmarExclusao({ aberto, titulo, descricao, textoConfirmar = 'Sim, excluir', onConfirmar, onCancelar }: Props) {
  const [excluindo, setExcluindo] = useState(false);
  const cancelarRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!aberto) return;
    cancelarRef.current?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !excluindo) onCancelar(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [aberto, excluindo, onCancelar]);

  if (!aberto) return null;

  return (
    <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-slate-900/60 p-3" onClick={() => !excluindo && onCancelar()}>
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirmar-exclusao-titulo"
        className="w-full max-w-sm bg-white rounded-2xl shadow-xl p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <span className="shrink-0 w-10 h-10 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center">
            <AlertTriangle className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <h2 id="confirmar-exclusao-titulo" className="text-sm font-bold text-slate-900">{titulo}</h2>
            <div className="mt-1 text-xs text-slate-600 leading-relaxed">{descricao}</div>
            <p className="mt-2 text-xs font-semibold text-rose-700">Esta ação não pode ser desfeita.</p>
          </div>
        </div>
        <div className="mt-5 grid grid-cols-2 gap-2">
          <button
            ref={cancelarRef}
            type="button"
            disabled={excluindo}
            onClick={onCancelar}
            className="min-h-11 rounded-xl border border-slate-300 bg-white text-slate-700 text-sm font-semibold hover:bg-slate-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={excluindo}
            onClick={async () => {
              setExcluindo(true);
              try { await onConfirmar(); } finally { setExcluindo(false); }
            }}
            className="min-h-11 inline-flex items-center justify-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-bold disabled:opacity-60"
          >
            <Trash2 className="w-4 h-4" />
            {excluindo ? 'Excluindo…' : textoConfirmar}
          </button>
        </div>
      </div>
    </div>
  );
}
