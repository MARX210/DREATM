import React from 'react';

/**
 * Marca do sistema AEE Conecta (MV_NEXUS).
 * Símbolo: um "A" formado por três pontos conectados — atendimento, escola e família em rede.
 */
export const SimboloAEEConecta: React.FC<{ className?: string; title?: string }> = ({ className = 'w-10 h-10', title = 'AEE Conecta' }) => (
  <svg viewBox="0 0 64 64" className={className} role="img" aria-label={title} xmlns="http://www.w3.org/2000/svg">
    <title>{title}</title>
    <defs>
      <linearGradient id="aee-conecta-grad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#4f46e5" />
        <stop offset="0.55" stopColor="#0ea5e9" />
        <stop offset="1" stopColor="#10b981" />
      </linearGradient>
    </defs>
    <rect width="64" height="64" rx="16" fill="url(#aee-conecta-grad)" />
    <path d="M32 16 L18 46 M32 16 L46 46 M24.5 34 H39.5" stroke="#ffffff" strokeWidth="4.5" strokeLinecap="round" fill="none" />
    <circle cx="32" cy="16" r="6.5" fill="#ffffff" />
    <circle cx="18" cy="46" r="6.5" fill="#ffffff" />
    <circle cx="46" cy="46" r="6.5" fill="#ffffff" />
    <circle cx="32" cy="16" r="2.6" fill="#4f46e5" />
    <circle cx="18" cy="46" r="2.6" fill="#0ea5e9" />
    <circle cx="46" cy="46" r="2.6" fill="#10b981" />
  </svg>
);

/** Logo completa: símbolo + nome do sistema + assinatura da empresa. */
export const LogoAEEConecta: React.FC<{ tema?: 'claro' | 'escuro'; tamanho?: 'sm' | 'md' | 'lg'; mostrarEmpresa?: boolean }> = ({
  tema = 'claro',
  tamanho = 'md',
  mostrarEmpresa = true,
}) => {
  const simbolo = tamanho === 'lg' ? 'w-14 h-14' : tamanho === 'sm' ? 'w-8 h-8' : 'w-11 h-11';
  const nome = tamanho === 'lg' ? 'text-2xl' : tamanho === 'sm' ? 'text-sm' : 'text-lg';
  const corNome = tema === 'escuro' ? 'text-white' : 'text-slate-900';
  const corDestaque = tema === 'escuro' ? 'text-sky-400' : 'text-sky-600';
  const corEmpresa = tema === 'escuro' ? 'text-slate-400' : 'text-slate-500';
  return (
    <div className="flex items-center gap-2.5">
      <SimboloAEEConecta className={`${simbolo} shrink-0 drop-shadow-sm`} />
      <div className="leading-none">
        <div className={`${nome} font-black tracking-tight ${corNome}`}>
          AEE <span className={corDestaque}>Conecta</span>
        </div>
        {mostrarEmpresa && (
          <div className={`text-[10px] font-semibold tracking-wider uppercase mt-1 ${corEmpresa}`}>por MV_NEXUS</div>
        )}
      </div>
    </div>
  );
};
