/**
 * Lê a tabela de alunos de um PDF que tenha texto (gerado pelo Word, Excel, LibreOffice, sistemas etc.).
 * PDF escaneado (foto/imagem) não tem texto e não pode ser lido.
 *
 * Passos:
 *  1. Junta os pedaços de texto em linhas (mesma altura na página).
 *  2. Acha a linha de títulos ("Nome do Aluno"...) e usa a posição dos títulos para dividir as colunas.
 *  3. Escolhe uma "coluna guia" que nunca quebra linha (Nº, código, nome curto...): cada item dela é
 *     uma linha da tabela. O texto quebrado das outras colunas é ligado à linha certa conforme o
 *     alinhamento da célula (em cima, no meio ou embaixo), que é descoberto automaticamente.
 *  4. Sem coluna guia, cai para a regra de espaçamento entre linhas.
 * Carregado só quando um PDF é escolhido, para não pesar o sistema.
 */
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { LIMITE_PAGINAS_PDF } from './lerArquivoImportacao';
// O "worker" do pdf.js roda na própria página (listas de alunos são pequenas). Assim funciona até onde
// o navegador bloqueia workers (visualizadores de arquivo, páginas com política de segurança rígida).
// @ts-ignore - módulo sem tipos
import * as pdfjsWorker from 'pdfjs-dist/legacy/build/pdf.worker.mjs';
(globalThis as any).pdfjsWorker = pdfjsWorker;

interface Pedaco { x: number; y: number; fim: number; alt: number; texto: string; pagina: number }
interface Linha { y: number; pagina: number; pedacos: Pedaco[] }
interface Frag { col: number; y: number; x: number; pagina: number; texto: string }
type Modo = 'top' | 'bottom' | 'center';
interface Grade { h: { pg: number; y: number; x1: number; x2: number }[]; v: { pg: number; x: number; y1: number; y2: number }[] }

const PADRAO_CAB = /nome|aluno|estudante/i;

async function extrairPedacos(bytes: Uint8Array): Promise<{ pedacos: Pedaco[]; grade: Grade }> {
  const tarefa = pdfjs.getDocument({ data: bytes, disableFontFace: true });
  const doc = await tarefa.promise;
  if (doc.numPages > LIMITE_PAGINAS_PDF) {
    await tarefa.destroy();
    throw new Error(`O PDF tem ${doc.numPages} páginas; o limite é ${LIMITE_PAGINAS_PDF}. Divida a lista em partes.`);
  }
  const lista: Pedaco[] = [];
  const grade: Grade = { h: [], v: [] };
  for (let n = 1; n <= doc.numPages; n++) {
    const pagina = await doc.getPage(n);
    const conteudo = await pagina.getTextContent();
    for (const item of conteudo.items as any[]) {
      const texto = String(item.str ?? '');
      if (!texto.trim()) continue;
      const t = item.transform as number[];
      const alt = Math.abs(item.height || t[3] || 8);
      lista.push({ x: t[4], y: t[5], fim: t[4] + (item.width || 0), alt, texto, pagina: n });
    }
    try { lerLinhasDaGrade(await pagina.getOperatorList(), n, grade); } catch { /* sem grade: segue só com o texto */ }
  }
  await tarefa.destroy();
  return { pedacos: lista, grade };
}

/** Bordas da tabela: traços e retângulos finos (horizontais e verticais) desenhados na página. */
function lerLinhasDaGrade(ol: { fnArray: number[]; argsArray: any[] }, pg: number, grade: Grade) {
  const OPS = pdfjs.OPS as Record<string, number>;
  let ctm = [1, 0, 0, 1, 0, 0];
  const pilha: number[][] = [];
  const mult = (m: number[], n: number[]) => [
    m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
  ];
  const ponto = (x: number, y: number) => [ctm[0] * x + ctm[2] * y + ctm[4], ctm[1] * x + ctm[3] * y + ctm[5]];
  ol.fnArray.forEach((fn, i) => {
    const a = ol.argsArray[i];
    if (fn === OPS.save) pilha.push(ctm);
    else if (fn === OPS.restore) ctm = pilha.pop() || [1, 0, 0, 1, 0, 0];
    else if (fn === OPS.transform) ctm = mult(ctm, a as number[]);
    else if (fn === OPS.constructPath) {
      const mm = a?.[2];
      if (!mm || mm.length < 4) return;
      const p1 = ponto(mm[0], mm[1]), p2 = ponto(mm[2], mm[3]);
      const x1 = Math.min(p1[0], p2[0]), x2 = Math.max(p1[0], p2[0]), y1 = Math.min(p1[1], p2[1]), y2 = Math.max(p1[1], p2[1]);
      const w = x2 - x1, h = y2 - y1;
      if (h <= 2.5 && w > 8) grade.h.push({ pg, y: (y1 + y2) / 2, x1, x2 });
      else if (w <= 2.5 && h > 8) grade.v.push({ pg, x: (x1 + x2) / 2, y1, y2 });
      else if (w > 8 && h > 4 && h < 120) { // retângulo de célula: as quatro bordas
        grade.h.push({ pg, y: y1, x1, x2 }, { pg, y: y2, x1, x2 });
        grade.v.push({ pg, x: x1, y1, y2 }, { pg, x: x2, y1, y2 });
      }
    }
  });
}

/** Agrupa valores próximos (até `tol`) e devolve a média de cada grupo, em ordem. */
function agrupar(vals: number[], tol: number): number[] {
  const out: number[][] = [];
  for (const v of [...vals].sort((a, b) => a - b)) {
    const u = out[out.length - 1];
    if (u && v - u[u.length - 1] <= tol) u.push(v); else out.push([v]);
  }
  return out.map(g => g.reduce((a, b) => a + b, 0) / g.length);
}

const mediana = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };

/** Pedaços na mesma altura viram uma linha; pedaços colados na linha são unidos. */
function emLinhas(pedacos: Pedaco[]): Linha[] {
  const linhas: Linha[] = [];
  const ordem = [...pedacos].sort((a, b) => a.pagina - b.pagina || b.y - a.y || a.x - b.x);
  for (const p of ordem) {
    const tol = Math.max(1.5, p.alt * 0.3);
    const l = linhas.find(l => l.pagina === p.pagina && Math.abs(l.y - p.y) <= tol);
    if (l) l.pedacos.push(p); else linhas.push({ y: p.y, pagina: p.pagina, pedacos: [p] });
  }
  for (const l of linhas) {
    l.pedacos.sort((a, b) => a.x - b.x);
    const unidos: Pedaco[] = [];
    for (const p of l.pedacos) {
      const u = unidos[unidos.length - 1];
      if (u && p.x - u.fim < Math.max(2, p.alt * 0.35)) { u.texto += (p.x - u.fim > 0.8 ? ' ' : '') + p.texto; u.fim = Math.max(u.fim, p.fim); }
      else unidos.push({ ...p });
    }
    l.pedacos = unidos;
  }
  return linhas.sort((a, b) => a.pagina - b.pagina || b.y - a.y);
}

const textoLinha = (l: Linha) => l.pedacos.map(p => p.texto).join(' ');
const PALAVRA_TITULO = /^(nasc\w*|cid\w*|escola|unidade|situa\w*|turma|s[ée]rie|sexo|g[êe]nero|c[óo]d\w*|data|dt|idade|obs\w*|professor\w*|prof\.?|aee|acomp\w*|cuidador\w*|laudo|processo|ciclo|turno|documental|necessita|tem|matr[íi]cula|diagn[óo]stico|de|do|da|dos|das|e|n[º°o]\.?)$/i;
/** Primeira linha de uma folha que é só título de outras colunas (colunas que não couberam na largura). */
const ehTituloDeOutraParte = (l: Linha, xEsq: number) => {
  const palavras = textoLinha(l).split(/[\s/]+/).filter(Boolean);
  return palavras.length > 0 && palavras.every(p => PALAVRA_TITULO.test(p)) && Math.abs(l.pedacos[0].x - xEsq) <= 8;
};
const pareceCabecalho = (l: Linha) => PADRAO_CAB.test(textoLinha(l)) && l.pedacos.length >= 2;

/** Coluna de um trecho: a coluna onde ele começa (com pequena folga). */
function colunaDe(x: number, inicios: number[]) {
  let col = 0;
  for (let i = 0; i < inicios.length; i++) if (x >= inicios[i] - 4) col = i;
  return col;
}

/** Divide um pedaço que atravessa colunas (ex.: "1 JOSÉ DA SILVA") estimando a posição de cada palavra. */
function fragmentar(p: Pedaco, inicios: number[]): Frag[] {
  const c1 = colunaDe(p.x, inicios), c2 = colunaDe(p.fim - 1, inicios);
  if (c1 === c2 || !/\s/.test(p.texto.trim())) return [{ col: c1, y: p.y, x: p.x, pagina: p.pagina, texto: p.texto.trim() }];
  const porLetra = (p.fim - p.x) / Math.max(1, p.texto.length);
  const out: Frag[] = [];
  const re = /\S+/g; let m: RegExpExecArray | null;
  while ((m = re.exec(p.texto))) {
    const x = p.x + m.index * porLetra;
    const col = colunaDe(x, inicios);
    const u = out[out.length - 1];
    if (u && u.col === col) u.texto += ' ' + m[0];
    else out.push({ col, y: p.y, x, pagina: p.pagina, texto: m[0] });
  }
  return out;
}

/** Junta o texto quebrado de uma célula; datas e números partidos ("10/03/20" + "12") voltam inteiros. */
function juntarQuebra(antes: string, depois: string): string {
  if (!antes) return depois;
  const a = antes.trim(), d = depois.trim();
  const ultimo = a.split(' ').pop() || '';
  if (/^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(ultimo + d.split(' ')[0]) && !/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(ultimo)) return a + d;
  if (/^\d{4,}$/.test(ultimo) && /^\d+$/.test(d)) return a + d;
  if (/[\/\-]$/.test(ultimo)) return a + d;
  return a + ' ' + d;
}

/** Tabela pronta (matriz) a partir dos trechos de cada linha da tabela. */
function montar(grupos: Map<string, Frag[]>, chaves: string[], nCols: number): string[][] {
  return chaves.map(k => {
    const fr = (grupos.get(k) || []).sort((a, b) => b.y - a.y || a.x - b.x);
    return Array.from({ length: nCols }, (_, c) => fr.filter(f => f.col === c).map(f => f.texto).reduce(juntarQuebra, '').replace(/\s+/g, ' ').trim());
  });
}

/**
 * Tabela com bordas horizontais: cada faixa entre duas bordas é uma linha da tabela.
 * Só vale se nenhuma faixa tiver dois nomes separados (sinal de que faltam bordas entre as linhas).
 */
function linhasPorGrade(frags: Frag[], nCols: number, lh: number, colNome: number, grade: Grade): string[][] | null {
  const LIM = lh * 1.32;
  const paginas = [...new Set(frags.map(f => f.pagina))];
  const grupos = new Map<string, Frag[]>(); const chaves: string[] = [];
  for (const pg of paginas) {
    const fr = frags.filter(f => f.pagina === pg);
    const xMin = Math.min(...fr.map(f => f.x)), xMax = Math.max(...fr.map(f => f.x));
    const ys = agrupar(grade.h.filter(h => h.pg === pg && h.x2 - h.x1 > 20 && h.x1 <= xMax && h.x2 >= xMin).map(h => h.y), 1.5).sort((a, b) => b - a);
    if (ys.length < 2) return null;
    for (let i = 0; i < ys.length - 1; i++) {
      // a linha de base do texto fica um pouco acima da borda de baixo
      const naFaixa = fr.filter(f => f.y < ys[i] - 0.5 && f.y > ys[i + 1] - lh * 0.3);
      if (!naFaixa.length) continue;
      const nomes = naFaixa.filter(f => f.col === colNome).map(f => f.y).sort((a, b) => b - a);
      if (nomes.some((y, j) => j > 0 && nomes[j - 1] - y > LIM)) return null;
      const k = `${pg}:${i}`; chaves.push(k); grupos.set(k, naFaixa);
    }
    // texto fora das faixas (abaixo da última borda, acima da primeira) com nome = grade incompleta
    if (fr.some(f => f.col === colNome && (f.y >= ys[0] - 0.5 || f.y <= ys[ys.length - 1] - lh * 0.3))) return null;
  }
  return chaves.length >= 1 ? montar(grupos, chaves, nCols) : null;
}

/** Liga cada trecho à linha da tabela usando a coluna guia. Devolve null se não houver coluna guia. */
function linhasPorGuia(frags: Frag[], nCols: number, lh: number, colNome: number): string[][] | null {
  const LIM = lh * 1.32; // até essa distância = texto quebrado dentro da mesma célula
  const paginas = [...new Set(frags.map(f => f.pagina))];
  const ysCol = (c: number, pg: number) => [...new Set(frags.filter(f => f.col === c && f.pagina === pg).map(f => Math.round(f.y * 2) / 2))].sort((a, b) => b - a);

  // coluna guia: a que tem mais itens sem nunca ter dois itens colados (não quebra linha)
  let guia = -1, melhor = 1;
  for (let c = 0; c < nCols; c++) {
    let total = 0, ok = true;
    for (const pg of paginas) {
      const ys = ysCol(c, pg);
      for (let i = 1; i < ys.length; i++) if (ys[i - 1] - ys[i] <= LIM) { ok = false; break; }
      total += ys.length;
      if (!ok) break;
    }
    if (ok && total > melhor) { melhor = total; guia = c; }
  }
  if (guia < 0) return null;
  // a guia precisa ter pelo menos um item por nome (senão pula linhas, ex.: coluna CID com vazios)
  const cadeiasNome = paginas.reduce((t, pg) => t + ysCol(colNome, pg).filter((y, i, ys) => i === 0 || ys[i - 1] - y > LIM).length, 0);
  if (melhor < cadeiasNome) return null;

  type Cadeia = { pg: number; ys: number[]; frags: Frag[][] };
  const cadeias: Cadeia[] = [];
  const ancoras = new Map<number, number[]>();
  for (const pg of paginas) {
    ancoras.set(pg, ysCol(guia, pg));
    for (let c = 0; c < nCols; c++) {
      if (c === guia) continue;
      let atual: Cadeia | null = null;
      for (const y of ysCol(c, pg)) {
        const fr = frags.filter(f => f.col === c && f.pagina === pg && Math.abs(f.y - y) <= 0.6);
        if (atual && atual.ys[atual.ys.length - 1] - y <= LIM) { atual.ys.push(y); atual.frags.push(fr); }
        else { atual = { pg, ys: [y], frags: [fr] }; cadeias.push(atual); }
      }
    }
  }
  const casa = (y: number, anc: number[]) => anc.findIndex(a => Math.abs(a - y) <= 2);
  const casadas = (cd: Cadeia) => {
    const anc = ancoras.get(cd.pg)!;
    const idx = cd.ys.map(y => casa(y, anc));
    return { anc, idx, achados: idx.map((a, i) => (a >= 0 ? i : -1)).filter(i => i >= 0) };
  };

  // alinhamento vertical das células: votos dos blocos de várias linhas que tocam uma única linha-guia
  const votos: Record<Modo, number> = { top: 0, bottom: 0, center: 0 };
  for (const cd of cadeias) {
    if (cd.ys.length < 2) continue;
    const { achados } = casadas(cd);
    if (achados.length !== 1) continue;
    const i = achados[0];
    votos[i === cd.ys.length - 1 ? 'bottom' : i === 0 ? 'top' : 'center']++;
  }
  const modo = (Object.keys(votos) as Modo[]).reduce<Modo>((a, b) => (votos[b] > votos[a] ? b : a), 'top');

  const grupos = new Map<string, Frag[]>();
  const add = (pg: number, a: number, fr: Frag[]) => { const k = `${pg}:${a}`; grupos.set(k, [...(grupos.get(k) || []), ...fr]); };
  for (const pg of paginas) {
    ancoras.get(pg)!.forEach((y, a) => add(pg, a, frags.filter(f => f.col === guia && f.pagina === pg && Math.abs(f.y - y) <= 0.6)));
  }
  for (const cd of cadeias) {
    const { anc, idx, achados } = casadas(cd);
    if (!anc.length) continue;
    if (!achados.length) {
      const centro = (cd.ys[0] + cd.ys[cd.ys.length - 1]) / 2;
      const a = anc.reduce((b, ay, i) => (Math.abs(ay - centro) < Math.abs(anc[b] - centro) ? i : b), 0);
      if (Math.min(...cd.ys.map(y => Math.abs(y - anc[a]))) > lh * 2.5) continue; // longe da tabela (rodapé, título)
      cd.frags.forEach(fr => add(cd.pg, a, fr));
      continue;
    }
    cd.ys.forEach((y, i) => {
      let a = idx[i];
      if (a < 0) {
        const acima = [...achados].reverse().find(j => j < i);
        const abaixo = achados.find(j => j > i);
        if (acima !== undefined && abaixo !== undefined) {
          a = modo === 'bottom' ? idx[abaixo] : modo === 'top' ? idx[acima] : (cd.ys[acima] - y < y - cd.ys[abaixo] ? idx[acima] : idx[abaixo]);
        } else if (abaixo !== undefined) { // acima da primeira linha casada
          a = modo === 'top' && idx[abaixo] > 0 ? idx[abaixo] - 1 : idx[abaixo];
        } else { // abaixo da última linha casada
          a = modo === 'bottom' && idx[acima!] < anc.length - 1 ? idx[acima!] + 1 : idx[acima!];
        }
      }
      add(cd.pg, a, cd.frags[i]);
    });
  }
  const chaves = paginas.flatMap(pg => ancoras.get(pg)!.map((_, a) => `${pg}:${a}`));
  return montar(grupos, chaves, nCols);
}

/**
 * Sem coluna guia: cada bloco de texto da coluna do nome é uma linha da tabela, e os blocos das outras
 * colunas vão para o nome com que mais se sobrepõem na altura. Serve quando as linhas têm folga entre si.
 */
function linhasPorNome(frags: Frag[], nCols: number, lh: number, colNome: number): string[][] | null {
  const LIM = lh * 1.32;
  type Bloco = { pg: number; topo: number; base: number; frags: Frag[] };
  const blocosDe = (c: number): Bloco[] => {
    const out: Bloco[] = [];
    const fr = frags.filter(f => f.col === c).sort((a, b) => a.pagina - b.pagina || b.y - a.y);
    for (const f of fr) {
      const u = out[out.length - 1];
      if (u && u.pg === f.pagina && u.base - f.y <= LIM) { u.base = Math.min(u.base, f.y); u.frags.push(f); }
      else out.push({ pg: f.pagina, topo: f.y, base: f.y, frags: [f] });
    }
    return out;
  };
  const nomes = blocosDe(colNome);
  if (nomes.length < 2) return null;
  const grupos = new Map<string, Frag[]>();
  nomes.forEach((b, i) => grupos.set(String(i), [...b.frags]));
  for (let c = 0; c < nCols; c++) {
    if (c === colNome) continue;
    for (const b of blocosDe(c)) {
      let alvo = -1, melhor = -Infinity;
      nomes.forEach((n, i) => {
        if (n.pg !== b.pg) return;
        const sobre = Math.min(n.topo, b.topo) - Math.max(n.base, b.base) + lh; // sobreposição (com folga de uma linha)
        const nota = sobre > 0 ? sobre : -Math.abs((n.topo + n.base) / 2 - (b.topo + b.base) / 2);
        if (nota > melhor) { melhor = nota; alvo = i; }
      });
      if (alvo < 0 || melhor < -lh * 2.5) continue;
      grupos.get(String(alvo))!.push(...b.frags);
    }
  }
  return montar(grupos, nomes.map((_, i) => String(i)), nCols);
}

/** Sem coluna guia: junta linhas pelo espaçamento (linhas de uma mesma célula ficam mais próximas). */
function linhasPorEspaco(frags: Frag[], nCols: number): string[][] {
  const linhas = [...new Map(frags.map(f => [`${f.pagina}:${Math.round(f.y)}`, { pg: f.pagina, y: Math.round(f.y) }])).values()]
    .sort((a, b) => a.pg - b.pg || b.y - a.y);
  const gaps = linhas.slice(1).map((l, i) => (l.pg === linhas[i].pg ? linhas[i].y - l.y : 0)).filter(g => g > 0).sort((a, b) => a - b);
  let limite = 0;
  if (gaps.length >= 2) { const menor = gaps[0], tipico = gaps[Math.floor(gaps.length * 0.75)]; if (tipico / menor > 1.3) limite = (menor + tipico) / 2; }
  const grupos = new Map<string, Frag[]>(); const chaves: string[] = [];
  let atual = '';
  linhas.forEach((l, i) => {
    const ant = linhas[i - 1];
    if (!(ant && ant.pg === l.pg && limite > 0 && ant.y - l.y < limite)) { atual = `${l.pg}:${i}`; chaves.push(atual); }
    grupos.set(atual, [...(grupos.get(atual) || []), ...frags.filter(f => f.pagina === l.pg && Math.round(f.y) === l.y)]);
  });
  return montar(grupos, chaves, nCols);
}

/** Devolve a tabela do PDF como matriz (primeira linha = títulos). */
export async function tabelaDoPdf(bytes: Uint8Array): Promise<string[][]> {
  let pedacos: Pedaco[];
  let grade: Grade;
  try { ({ pedacos, grade } = await extrairPedacos(bytes)); }
  catch (e: any) {
    if (/limite/.test(String(e?.message))) throw e;
    if (/password/i.test(String(e?.name || e?.message))) throw new Error('O PDF está protegido por senha. Salve uma cópia sem senha e tente de novo.');
    throw new Error('Não foi possível abrir o PDF. Ele pode estar corrompido.');
  }
  if (!pedacos.length) {
    throw new Error('Este PDF não tem texto (parece uma imagem ou foto escaneada), então a lista não pode ser lida. Use o arquivo original (Excel/Word) ou digite os alunos na planilha modelo.');
  }

  const linhas = emLinhas(pedacos);
  const iCab = linhas.findIndex(pareceCabecalho);
  if (iCab < 0) throw new Error('Não encontrei a linha de títulos da tabela no PDF (ex.: "Nome do Aluno"). Confira se a lista está em formato de tabela.');
  const lh = mediana(pedacos.map(p => p.alt)) || 10;

  // títulos quebrados em duas linhas: junta linhas curtas, sem números, logo acima/abaixo do título
  const cab = linhas[iCab];
  const blocoCab = [cab];
  const xEsq = cab.pedacos[0].x;
  const curta = (l: Linha) => !/\d/.test(textoLinha(l)) && l.pedacos.length <= Math.max(1, Math.floor(cab.pedacos.length / 2));
  for (let i = iCab - 1; i >= 0; i--) {
    const l = linhas[i];
    if (l.pagina !== cab.pagina || l.y - blocoCab[0].y > lh * 1.4 || !curta(l) || l.pedacos[0].x <= xEsq + 6) break; // título da folha fica de fora
    blocoCab.unshift(l);
  }
  for (let i = iCab + 1; i < linhas.length; i++) {
    const l = linhas[i];
    if (l.pagina !== cab.pagina || blocoCab[blocoCab.length - 1].y - l.y > lh * 1.3 || !curta(l)) break;
    blocoCab.push(l);
  }

  let inicios: number[] = [];
  for (const x of blocoCab.flatMap(l => l.pedacos.map(p => p.x)).sort((a, b) => a - b)) {
    if (!inicios.length || x - inicios[inicios.length - 1] > 6) inicios.push(x);
  }
  // com bordas verticais na altura do título, as colunas vêm delas (resolve títulos centralizados)
  const pecasCab = blocoCab.flatMap(l => l.pedacos);
  const topoCab = Math.max(...blocoCab.map(l => l.y)) + lh, baseCab = Math.min(...blocoCab.map(l => l.y)) - lh * 0.5;
  const verticais = agrupar(grade.v.filter(v => v.pg === cab.pagina && v.y1 <= baseCab + lh && v.y2 >= topoCab - lh).map(v => v.x), 3);
  if (verticais.length >= 3) {
    const faixas = verticais.slice(0, -1).filter((x, i) => pecasCab.some(p => p.x >= x - 2 && p.x < verticais[i + 1] - 2));
    if (faixas.length >= 2) inicios = faixas.map(x => x + 1);
  }
  const nCols = inicios.length;
  const titulos = Array.from({ length: nCols }, (_, c) =>
    blocoCab.flatMap(l => l.pedacos).filter(p => colunaDe(p.x, inicios) === c).sort((a, b) => b.y - a.y || a.x - b.x).map(p => p.texto.trim())
      // palavra partida no título ("Nascimen" + "to") volta inteira
      .reduce((a, t) => (!a ? t : /[a-zà-ú]$/.test(a) && /^[a-zà-ú]{1,3}$/.test(t) && !/^(de|do|da|e|em|no|na|ou)$/.test(t) ? a + t : a + ' ' + t), ''));
  const colNome = Math.max(0, titulos.findIndex(t => PADRAO_CAB.test(t)));
  const assinatura = titulos.join(' ').replace(/\s+/g, ' ').toLowerCase();

  // dados: abaixo do título na 1ª página; nas outras, abaixo do título repetido (se houver)
  const ultimaCab = blocoCab[blocoCab.length - 1];
  const dados: Linha[] = [];
  const paginas = [...new Set(linhas.filter(l => l.pagina >= cab.pagina).map(l => l.pagina))];
  const ehGuia = (l: Linha) => /^\s*como preencher/i.test(textoLinha(l));
  const guiaAntes = (pg: number) => linhas.some(l => l.pagina < pg && l.pagina >= cab.pagina && ehGuia(l));
  for (const pg of paginas) {
    let daPg = linhas.filter(l => l.pagina === pg);
    if (pg === cab.pagina) daPg = daPg.filter(l => l.y < ultimaCab.y - 0.5);
    else {
      // folha que começa com títulos de outras colunas (colunas que não couberam na largura): ignorada
      const primeira = daPg[0];
      if (primeira && ehTituloDeOutraParte(primeira, inicios[0])) continue;
      const rep = daPg.find(pareceCabecalho);
      if (rep) daPg = daPg.filter(l => l.y < rep.y - lh * 0.6 && !(rep.y - l.y <= lh * 1.3 && !/\d/.test(textoLinha(l)) && PADRAO_CAB.test(textoLinha(l))));
    }
    // seção de instruções ("Como preencher…", ex.: guia do modelo do AEE Conecta): dali para baixo não é a lista
    if (guiaAntes(pg)) continue;
    const guia = linhas.find(l => l.pagina === pg && ehGuia(l));
    if (guia) daPg = daPg.filter(l => l.y > guia.y + 0.5);
    const ehNumPagina = (l: Linha) => /^\s*(p[áa]g(ina)?\.?\s*)?\d+\s*((de|\/)\s*\d+)?\s*$/i.test(textoLinha(l));
    const todas = linhas.filter(l => l.pagina === pg);
    // número de página: primeira ou última linha da folha, afastada do resto do texto
    const pontas = new Set<Linha>();
    if (todas.length > 1 && todas[0].y - todas[1].y > lh * 2) pontas.add(todas[0]);
    if (todas.length > 1 && todas[todas.length - 2].y - todas[todas.length - 1].y > lh * 2) pontas.add(todas[todas.length - 1]);
    dados.push(...daPg.filter(l => !(pontas.has(l) && ehNumPagina(l))));
  }
  const todosFrags = dados.flatMap(l => l.pedacos.flatMap(p => fragmentar(p, inicios)));
  // folhas sem nenhum nome são partes da tabela impressas à parte (colunas que não couberam): ignoradas
  const pgsComNome = new Set(todosFrags.filter(f => f.col === colNome).map(f => f.pagina));
  const frags = todosFrags.filter(f => pgsComNome.has(f.pagina));

  const corpo = (linhasPorGrade(frags, nCols, lh, colNome, grade) || linhasPorGuia(frags, nCols, lh, colNome) || linhasPorNome(frags, nCols, lh, colNome) || linhasPorEspaco(frags, nCols))
    .filter(l => /[A-Za-zÀ-ÿ]{2,}/.test(l[colNome] || '')) // sem nome: restos (rodapé, colunas impressas em outra folha)
    .filter(l => l.join(' ').replace(/\s+/g, ' ').toLowerCase() !== assinatura);
  return [titulos, ...corpo];
}
