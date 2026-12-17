import { useEffect, useState } from 'react';

/** Escolha de cada pessoa, guardada só neste aparelho. Padrão: claro. */
export type PreferenciaTema = 'claro' | 'escuro' | 'sistema';
const CHAVE = 'aee_tema';
const midia = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

export function lerPreferencia(): PreferenciaTema {
  try {
    const v = localStorage.getItem(CHAVE);
    if (v === 'escuro' || v === 'sistema' || v === 'claro') return v;
  } catch { /* navegador sem armazenamento */ }
  return 'claro';
}

function aplicar(pref: PreferenciaTema) {
  const escuro = pref === 'escuro' || (pref === 'sistema' && !!midia?.matches);
  const raiz = document.documentElement;
  raiz.classList.toggle('tema-escuro', escuro);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', escuro ? '#14202c' : '#ffffff');
}

const ouvintes = new Set<(p: PreferenciaTema) => void>();

export function definirTema(pref: PreferenciaTema) {
  try { localStorage.setItem(CHAVE, pref); } catch { /* ignora */ }
  aplicar(pref);
  ouvintes.forEach(f => f(pref));
}

/** Chamado uma vez ao abrir o sistema (o index.html já aplica antes, para não piscar). */
export function iniciarTema() {
  aplicar(lerPreferencia());
  midia?.addEventListener?.('change', () => { if (lerPreferencia() === 'sistema') aplicar('sistema'); });
}

export function useTema() {
  const [pref, setPref] = useState<PreferenciaTema>(lerPreferencia);
  useEffect(() => { ouvintes.add(setPref); return () => { ouvintes.delete(setPref); }; }, []);
  return [pref, definirTema] as const;
}
