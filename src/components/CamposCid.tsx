import React, { useState } from 'react';
import { X, Plus } from 'lucide-react';
import { separarCids, juntarCids, cidValido } from '../lib/cid';

interface Props {
  /** Valor gravado: "F84.0, F90.0" */
  valor: string;
  onChange: (valor: string) => void;
  disabled?: boolean;
}

/**
 * Campo de CIDs do aluno: aceita vários.
 * Digite o código e toque em "Adicionar" (ou Enter / vírgula). Pode colar vários de uma vez.
 */
export function CamposCid({ valor, onChange, disabled }: Props) {
  const lista = separarCids(valor);
  const [texto, setTexto] = useState('');
  const [erro, setErro] = useState<string | null>(null);

  const adicionar = (entrada: string) => {
    const novos = separarCids(entrada);
    if (!novos.length) return;
    const invalidos = novos.filter(c => !cidValido(c));
    if (invalidos.length) {
      setErro(`Formato inválido: ${invalidos.join(', ')} (ex.: F84.0, G80, F70)`);
      return;
    }
    setErro(null);
    onChange(juntarCids([...lista, ...novos.filter(c => !lista.includes(c))]));
    setTexto('');
  };

  const remover = (cid: string) => onChange(juntarCids(lista.filter(c => c !== cid)));

  return (
    <div>
      {lista.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mb-2" aria-label="CIDs do aluno">
          {lista.map(c => (
            <span
              key={c}
              className={`inline-flex items-center gap-1 rounded-full pl-2.5 pr-1 py-1 text-xs font-bold border ${
                cidValido(c) ? 'bg-sky-50 text-sky-800 border-sky-200' : 'bg-rose-50 text-rose-700 border-rose-200'
              }`}
            >
              {c}
              {!disabled && (
                <button
                  type="button"
                  onClick={() => remover(c)}
                  className="w-6 h-6 inline-flex items-center justify-center rounded-full hover:bg-white/80"
                  aria-label={`Remover CID ${c}`}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </span>
          ))}
        </div>
      )}

      {!disabled && (
        <div className="flex gap-2">
          <input
            type="text"
            inputMode="text"
            autoCapitalize="characters"
            value={texto}
            onChange={(e) => {
              const v = e.target.value.toUpperCase();
              if (/[,;\n]$/.test(v)) adicionar(v);
              else { setTexto(v); setErro(null); }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); adicionar(texto); }
            }}
            onBlur={() => { if (texto.trim()) adicionar(texto); }}
            placeholder={lista.length ? 'Outro CID' : 'Ex.: F84.0'}
            aria-label="Digite um CID"
            className="flex-1 min-w-0 text-xs rounded-lg border border-slate-200 p-2 bg-white focus:ring-2 focus:ring-sky-500 uppercase font-bold text-slate-800"
          />
          <button
            type="button"
            onClick={() => adicionar(texto)}
            disabled={!texto.trim()}
            className="shrink-0 inline-flex items-center gap-1 px-3 rounded-lg bg-sky-600 text-white text-xs font-bold disabled:opacity-40"
          >
            <Plus className="w-3.5 h-3.5" /> Adicionar
          </button>
        </div>
      )}

      {disabled && lista.length === 0 && <p className="text-xs text-slate-400 italic">Sem CID</p>}
      {erro && <p className="mt-1 text-[11px] font-semibold text-rose-600" role="alert">{erro}</p>}
      {!disabled && !erro && <p className="mt-1 text-[11px] text-slate-500">Pode adicionar mais de um CID.</p>}
    </div>
  );
}
