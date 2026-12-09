/**
 * CIDs do aluno.
 * Um aluno pode ter mais de um CID. Eles ficam guardados no mesmo campo `cid`,
 * separados por vírgula (ex.: "F84.0, F90.0"), para manter compatibilidade com
 * os alunos já cadastrados (que têm um só) e com documentos, ofícios e listas.
 */

// CID-10 (F84.0, G80, H90.3) ou CID-11 (6A02, 6A02.0, 9D90.2)
const CID_REGEX = /^(?:[A-Z][0-9]{2}(?:\.[0-9A-Z]{1,2})?|[0-9][A-Z][0-9A-Z]{2}(?:\.[0-9A-Z]{1,2})?)$/;

/** Quebra o texto em CIDs: aceita vírgula, ponto e vírgula, barra, "e", "+", quebra de linha ou espaço. */
export function separarCids(valor: unknown): string[] {
  if (valor === null || valor === undefined) return [];
  const texto = String(valor)
    .toUpperCase()
    .replace(/CID[\s-]*(10|11)?\s*[:\-]?/g, ' ') // remove prefixos "CID", "CID-10:", "CID 11"
    .replace(/\b([A-Z][0-9]{2}),([0-9]{1,2})\b/g, '$1.$2') // "F84,0" -> "F84.0"
    .replace(/\s+E\s+/g, ',');
  const vistos = new Set<string>();
  const lista: string[] = [];
  for (const parte of texto.split(/[,;/|+\n\r\t ]+/)) {
    let c = parte.trim().replace(/[.\-]+$/, '').replace(/^[.\-]+/, '');
    // "F840" -> "F84.0" e "F84-0" -> "F84.0" (forma comum em laudos)
    const semPonto = c.match(/^([A-Z][0-9]{2})[-]?([0-9]{1,2})$/);
    if (semPonto) c = `${semPonto[1]}.${semPonto[2]}`;
    if (!c || vistos.has(c)) continue;
    vistos.add(c);
    lista.push(c);
  }
  return lista;
}

/** Junta a lista no formato gravado no banco: "F84.0, F90.0". */
export function juntarCids(lista: string[]): string {
  return lista.map(c => c.trim().toUpperCase()).filter(Boolean).join(', ');
}

/** Normaliza qualquer entrada (texto livre ou lista) para o formato gravado. */
export function normalizarCids(valor: unknown): string {
  return juntarCids(separarCids(valor));
}

export function cidValido(cid: string): boolean {
  return CID_REGEX.test(cid.trim().toUpperCase());
}

/** CIDs com formato inválido (para mostrar erro no formulário). */
export function cidsInvalidos(valor: unknown): string[] {
  return separarCids(valor).filter(c => !cidValido(c));
}

/** true se algum CID do aluno começa com um dos prefixos (ex.: 'F84', 'H90'). */
export function temCid(valor: unknown, ...prefixos: string[]): boolean {
  const lista = separarCids(valor);
  return lista.some(c => prefixos.some(p => c.startsWith(p.toUpperCase())));
}

/**
 * Para importação de planilhas/PDF: pega só os códigos CID que aparecem no texto
 * (ex.: "F84.0 (autismo) e F90" -> "F84.0, F90"). Se não achar nenhum código,
 * devolve o texto original em maiúsculas, para não perder a informação.
 */
export function extrairCidsDeTexto(valor: unknown): string {
  if (valor === null || valor === undefined) return '';
  const texto = String(valor).toUpperCase();
  const achados = texto.replace(/\b([A-Z][0-9]{2}),([0-9]{1,2})\b/g, '$1.$2').match(/\b(?:[A-Z][0-9]{2}(?:\.[0-9A-Z]{1,2})?|[0-9][A-Z][0-9A-Z]{2}(?:\.[0-9A-Z]{1,2})?)\b/g);
  if (achados && achados.length) return juntarCids([...new Set(achados)]);
  return texto.trim();
}
