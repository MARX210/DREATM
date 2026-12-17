import React from 'react';
import { StatusAtendimento } from '../types';
import { STATUS_SEMAFORO_CONFIG } from '../lib/status';

interface StatusBadgeProps {
  status: StatusAtendimento;
  tamanho?: 'sm' | 'md' | 'lg';
  mostrarIcone?: boolean;
  className?: string;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({
  status,
  tamanho = 'md',
  mostrarIcone = true,
  className = '',
}) => {
  const config = STATUS_SEMAFORO_CONFIG[status] || STATUS_SEMAFORO_CONFIG.nao_se_aplica;
  const Icon = config.icon;

  // pill com raio = altura/2 e ícone concêntrico (ver .pill em index.css)
  const sizeClasses = {
    sm: 'pill pill-sm text-[11px]',
    md: 'pill pill-sm text-xs',
    lg: 'pill pill-md text-sm',
  }[tamanho];

  return (
    <span
      id={`status-badge-${status}`}
      className={`font-medium border transition-colors ${config.badgeBg} ${config.badgeText} ${config.badgeBorder} ${sizeClasses} ${className}`}
      title={config.descricao}
      role="status"
      aria-label={config.label}
    >
      {mostrarIcone && <Icon className="pill-icone" aria-hidden="true" />}
      <span>{config.label}</span>
    </span>
  );
};
