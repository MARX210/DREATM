// Ano do Ensino Médio do estudante.
// O campo no banco continua se chamando "ciclo" (valores 1, 2 e 3) para não perder nenhum cadastro:
// 1 = 1º Ano, 2 = 2º Ano, 3 = 3º Ano do Ensino Médio.
export type AnoEnsinoMedio = 1 | 2 | 3;

export const OPCOES_ANO: { valor: AnoEnsinoMedio; rotulo: string }[] = [
  { valor: 1, rotulo: '1º Ano' },
  { valor: 2, rotulo: '2º Ano' },
  { valor: 3, rotulo: '3º Ano' },
];

/** "1º Ano" */
export const rotuloAno = (ano?: number | null): string =>
  ano === 1 || ano === 2 || ano === 3 ? `${ano}º Ano` : '';

/** "1º Ano do Ensino Médio" */
export const rotuloAnoCompleto = (ano?: number | null): string =>
  rotuloAno(ano) ? `${rotuloAno(ano)} do Ensino Médio` : '';

/** Lê "1º ano", "1ª série", "primeiro", "III", "3" etc. (planilhas). */
export function normalizarAno(val: unknown): AnoEnsinoMedio | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  const s = String(val).trim().toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const n = s.match(/(^|[^0-9])([123])(?![0-9])/);
  if (n) return Number(n[2]) as AnoEnsinoMedio;
  if (/\bPRIMEIR/.test(s)) return 1;
  if (/\bSEGUND/.test(s)) return 2;
  if (/\bTERCEIR/.test(s)) return 3;
  if (/\bIII\b/.test(s)) return 3;
  if (/\bII\b/.test(s)) return 2;
  if (/\bI\b/.test(s)) return 1;
  return undefined;
}
