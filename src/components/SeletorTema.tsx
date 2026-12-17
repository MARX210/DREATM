import { useEffect, useRef, useState } from 'react';
import { Moon, Sun, Smartphone, Check } from 'lucide-react';
import { useTema, type PreferenciaTema } from '../lib/tema';

const OPCOES: { id: PreferenciaTema; rotulo: string; dica: string; Icone: typeof Sun }[] = [
  { id: 'claro', rotulo: 'Claro', dica: 'Fundo branco', Icone: Sun },
  { id: 'escuro', rotulo: 'Escuro', dica: 'Azul noite, descansa a vista', Icone: Moon },
  { id: 'sistema', rotulo: 'Seguir o celular', dica: 'Muda junto com o aparelho', Icone: Smartphone },
];

/** Botão da barra superior: cada pessoa escolhe claro, escuro ou seguir o aparelho. */
export default function SeletorTema() {
  const [pref, definir] = useTema();
  const [aberto, setAberto] = useState(false);
  const caixa = useRef<HTMLDivElement>(null);
  const atual = OPCOES.find(o => o.id === pref) ?? OPCOES[0];

  useEffect(() => {
    if (!aberto) return;
    const fora = (e: PointerEvent) => { if (!caixa.current?.contains(e.target as Node)) setAberto(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAberto(false); };
    document.addEventListener('pointerdown', fora);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', fora); document.removeEventListener('keydown', esc); };
  }, [aberto]);

  return (
    <div ref={caixa} className="relative shrink-0">
      <button
        id="btn-topo-tema"
        type="button"
        onClick={() => setAberto(a => !a)}
        className="p-2 rounded-lg border border-slate-200 text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
        title={`Aparência: ${atual.rotulo}`}
        aria-label={`Aparência: ${atual.rotulo}. Trocar tema`}
        aria-haspopup="menu"
        aria-expanded={aberto}
      >
        <atual.Icone className="w-4 h-4" />
      </button>

      {aberto && (
        <div role="menu" className="absolute right-0 top-full mt-2 w-60 max-w-[80vw] rounded-xl border border-slate-200 bg-white shadow-lg p-1.5 z-50">
          <p className="px-2.5 pt-1 pb-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">Aparência</p>
          {OPCOES.map(({ id, rotulo, dica, Icone }) => {
            const ativo = id === pref;
            return (
              <button
                key={id}
                type="button"
                role="menuitemradio"
                aria-checked={ativo}
                onClick={() => { definir(id); setAberto(false); }}
                className={`w-full flex items-center gap-3 rounded-md px-2.5 py-2 text-left transition-colors ${
                  ativo ? 'bg-sky-50 text-sky-800' : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Icone className="w-4 h-4 shrink-0" />
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-semibold">{rotulo}</span>
                  <span className="block text-xs text-slate-500">{dica}</span>
                </span>
                {ativo && <Check className="w-4 h-4 shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
