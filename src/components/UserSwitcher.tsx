import React from 'react';
import { Shield, School } from 'lucide-react';
import { useAppStore } from '../lib/store';
import { rotuloPapel } from '../types';

/** Mostra quem está conectado (no celular, só as iniciais). */
export const UserSwitcher: React.FC = () => {
  const { currentUser, ehNucleo, minhaEscola } = useAppStore();
  const iniciais = currentUser.nome.split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]?.toUpperCase()).join('') || '?';
  const detalhe = ehNucleo ? (currentUser.cargo || rotuloPapel(currentUser.papel)) : (minhaEscola?.nome || currentUser.cargo || rotuloPapel(currentUser.papel));
  return (
    <div className="flex items-center gap-2 sm:px-3 sm:py-1.5 rounded-lg sm:border border-slate-200 sm:bg-slate-50 text-xs min-w-0 max-w-[260px]" title={`${currentUser.nome} · ${detalhe}`}>
      <span className={`sm:hidden w-9 h-9 rounded-full grid place-items-center text-xs font-black text-white ${ehNucleo ? 'bg-sky-600' : 'bg-emerald-600'}`}>{iniciais}</span>
      {ehNucleo ? <Shield className="hidden sm:block w-4 h-4 text-sky-600 shrink-0" /> : <School className="hidden sm:block w-4 h-4 text-emerald-600 shrink-0" />}
      <div className="hidden sm:block min-w-0 leading-tight">
        <div className="font-bold text-slate-800 truncate">{currentUser.nome}</div>
        <div className="text-[10px] text-slate-500 truncate">{detalhe}</div>
      </div>
    </div>
  );
};
