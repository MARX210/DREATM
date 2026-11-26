import React from 'react';
import { LogoAEEConecta } from './LogoAEEConecta';

interface CabecalhoProps {
  compacto?: boolean;
  className?: string;
  subtitulo?: string;
}

export const CabecalhoInstitucional: React.FC<CabecalhoProps> = ({
  compacto = false,
  className = '',
  subtitulo
}) => {
  return (
    <header
      id="cabecalho-institucional"
      className={`bg-white border-b border-slate-200 px-4 sm:px-6 ${compacto ? 'py-2.5' : 'py-3.5'} shadow-xs ${className}`}
    >
      <div className="max-w-[1600px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
        <LogoAEEConecta tamanho={compacto ? 'sm' : 'md'} />

        {subtitulo && (
          <div className="text-right hidden sm:block">
            <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-sky-50 text-sky-800 border border-sky-200">
              {subtitulo}
            </span>
          </div>
        )}
      </div>
    </header>
  );
};
