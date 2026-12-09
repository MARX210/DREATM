import type { TurnoTipo } from '../types';

/**
 * Turno em que o aluno estuda (ensino regular).
 * Integral = estuda de manhã e de tarde.
 */
export const OPCOES_TURNO: { valor: TurnoTipo; rotulo: string }[] = [
  { valor: 'matutino', rotulo: 'Matutino' },
  { valor: 'vespertino', rotulo: 'Vespertino' },
  { valor: 'noturno', rotulo: 'Noturno' },
  { valor: 'integral', rotulo: 'Integral (manhã e tarde)' },
];

export const ROTULO_TURNO_CURTO: Record<TurnoTipo, string> = {
  matutino: 'Matutino',
  vespertino: 'Vespertino',
  noturno: 'Noturno',
  integral: 'Integral',
};

export const ROTULO_TURNO_DOC: Record<TurnoTipo, string> = {
  matutino: 'Matutino',
  vespertino: 'Vespertino',
  noturno: 'Noturno',
  integral: 'Integral',
};

/** Converte qualquer escrita (Manhã, MATUTINO, M, tarde, Vesp., Noite, Integral...) para o código padrão. */
export function normalizarTurno(valor: unknown): TurnoTipo | '' {
  if (valor === null || valor === undefined) return '';
  const t = String(valor).toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '').trim();
  if (!t) return '';
  if (t.includes('integral') || (t.includes('manha') && t.includes('tarde')) || t === 'mt' || t === 'm/t' || t === 'i') return 'integral';
  if (t.includes('noit') || t.includes('notur') || t === 'n') return 'noturno';
  if (t.includes('tard') || t.includes('vesp') || t === 'v' || t === 't') return 'vespertino';
  if (t.includes('manh') || t.includes('matu') || t === 'm') return 'matutino';
  return '';
}

/** Turno do aluno: o que foi marcado no cadastro do aluno; se não tiver, o da turma. */
export function turnoDoAluno(aluno: { turno?: unknown }, turma?: { turno?: unknown } | null): TurnoTipo | '' {
  return normalizarTurno(aluno.turno) || normalizarTurno(turma?.turno);
}

/** Contraturno do AEE (sala de recursos) a partir do turno do aluno. */
export function contraturno(turno: TurnoTipo | ''): string {
  if (turno === 'matutino') return 'Vespertino';
  if (turno === 'vespertino') return 'Matutino';
  if (turno === 'noturno') return 'Matutino ou Vespertino';
  return 'Contraturno';
}
