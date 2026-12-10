/**
 * Leitura do arquivo da importação de alunos em vários formatos.
 * Todos viram a mesma coisa: uma lista de linhas { "Cabeçalho": valor }.
 *
 *  - Planilhas: Excel (.xlsx .xlsm .xlsb .xls), LibreOffice/BrOffice (.ods .fods), Numbers, XML do Excel
 *  - Texto: CSV / TXT / TSV (separador ; , TAB ou | detectado; acentos em UTF-8 ou no padrão do Windows)
 *  - Tabelas em documentos: Word (.docx), LibreOffice Writer (.odt), página web (.html / .htm) e PDF com texto
 */
import * as XLSX from 'xlsx';

export const EXTENSOES_IMPORTACAO = ['xlsx', 'xlsm', 'xlsb', 'xls', 'ods', 'fods', 'numbers', 'xml', 'csv', 'tsv', 'txt', 'html', 'htm', 'docx', 'odt', 'pdf'] as const;
export const ACCEPT_IMPORTACAO = EXTENSOES_IMPORTACAO.map(e => `.${e}`).join(',');
export const DESCRICAO_IMPORTACAO = 'Excel (.xlsx, .xls, .xlsm, .xlsb), LibreOffice (.ods), CSV/TXT, Numbers, página web (.html) e tabelas em documentos Word (.docx), LibreOffice (.odt) ou PDF';

/** Limites da importação (o arquivo é lido no próprio aparelho, sem envio ao servidor). */
export const LIMITE_IMPORTACAO_MB = 20;
export const LIMITE_PAGINAS_PDF = 80;
export const TEXTO_LIMITES_IMPORTACAO = `Tamanho máximo: ${LIMITE_IMPORTACAO_MB} MB por arquivo · PDF com até ${LIMITE_PAGINAS_PDF} páginas · até 5.000 alunos por vez.`;

type Celula = string | number | boolean | Date | null | undefined;
export interface ResultadoLeitura { sheetNames: string[]; rows: Record<string, any>[]; origem: string }

const extensao = (nome: string) => (nome.toLowerCase().match(/\.([a-z0-9]{2,7})$/)?.[1] || '');
const vazia = (v: Celula) => v === null || v === undefined || String(v).trim() === '';

// ---------------------------------------------------------------- texto (CSV/TXT)

/** Decodifica em UTF-8; se houver caracteres inválidos, usa o padrão do Excel no Windows (windows-1252). */
function decodificarTexto(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^﻿/, '');
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

function detectarSeparador(texto: string): string {
  const linhas = texto.split(/\r?\n/).filter(l => l.trim()).slice(0, 10);
  const candidatos = [';', '\t', ',', '|'];
  let melhor = ',', pontos = -1;
  for (const sep of candidatos) {
    const contagens = linhas.map(l => l.split(sep).length - 1);
    const minimo = Math.min(...contagens);
    // separador bom: aparece em todas as linhas e de forma consistente
    const nota = minimo > 0 ? minimo * 10 - (Math.max(...contagens) - minimo) : -1;
    if (nota > pontos) { pontos = nota; melhor = sep; }
  }
  return melhor;
}

function matrizDeTexto(bytes: Uint8Array): Celula[][] {
  const texto = decodificarTexto(bytes);
  // raw: true mantém tudo como texto (evita "10/03/2012" virar 3 de outubro no padrão americano);
  // datas e números são interpretados depois pelos normalizadores, no padrão brasileiro.
  const wb = XLSX.read(texto, { type: 'string', FS: detectarSeparador(texto), raw: true } as XLSX.ParsingOptions);
  return XLSX.utils.sheet_to_json<Celula[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '', raw: true });
}

// ---------------------------------------------------------------- tabelas em documentos

function lerZip(bytes: Uint8Array, caminho: string): string | null {
  const zip = XLSX.CFB.read(bytes, { type: 'array' });
  const arq = XLSX.CFB.find(zip, '/' + caminho) || XLSX.CFB.find(zip, caminho);
  if (!arq?.content) return null;
  return new TextDecoder('utf-8').decode(arq.content as Uint8Array);
}

const textoDe = (el: Element) => (el.textContent || '').replace(/\s+/g, ' ').trim();

/** Word (.docx): cada <w:tbl> vira uma matriz; parágrafos dentro da célula são unidos por espaço. */
function tabelasDocx(bytes: Uint8Array): Celula[][][] {
  const xml = lerZip(bytes, 'word/document.xml');
  if (!xml) throw new Error('Documento Word inválido ou corrompido.');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  return Array.from(doc.getElementsByTagNameNS(W, 'tbl'))
    .filter(t => !t.parentElement?.closest('tbl')) // ignora tabelas aninhadas
    .map(t => Array.from(t.getElementsByTagNameNS(W, 'tr')).filter(tr => tr.closest('tbl') === t).map(tr => {
      const linha: Celula[] = [];
      Array.from(tr.getElementsByTagNameNS(W, 'tc')).filter(tc => tc.closest('tr') === tr).forEach(tc => {
        const paragrafos = Array.from(tc.getElementsByTagNameNS(W, 'p')).map(p =>
          Array.from(p.getElementsByTagNameNS(W, 't')).map(t => t.textContent || '').join('')).filter(Boolean);
        linha.push(paragrafos.join(' ').trim());
        const span = Number(tc.getElementsByTagNameNS(W, 'gridSpan')[0]?.getAttributeNS(W, 'val') || 1);
        for (let i = 1; i < span; i++) linha.push('');
      });
      return linha;
    }));
}

/** LibreOffice Writer (.odt): <table:table> → linhas/células, respeitando células repetidas. */
function tabelasOdt(bytes: Uint8Array): Celula[][][] {
  const xml = lerZip(bytes, 'content.xml');
  if (!xml) throw new Error('Documento ODT inválido ou corrompido.');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const T = 'urn:oasis:names:tc:opendocument:xmlns:table:1.0';
  return Array.from(doc.getElementsByTagNameNS(T, 'table')).map(t =>
    Array.from(t.getElementsByTagNameNS(T, 'table-row')).map(tr => {
      const linha: Celula[] = [];
      Array.from(tr.children).forEach(c => {
        if (c.localName !== 'table-cell' && c.localName !== 'covered-table-cell') return;
        const rep = Math.min(50, Number(c.getAttributeNS(T, 'number-columns-repeated') || 1));
        for (let i = 0; i < rep; i++) linha.push(i === 0 ? textoDe(c) : '');
      });
      return linha;
    }));
}

/** Página web (.html) ou "Word salvo como página": lê as tabelas HTML. */
function tabelasHtml(bytes: Uint8Array): Celula[][][] {
  const doc = new DOMParser().parseFromString(decodificarTexto(bytes), 'text/html');
  return Array.from(doc.querySelectorAll('table')).map(t =>
    Array.from(t.rows).map(r => {
      const linha: Celula[] = [];
      Array.from(r.cells).forEach(c => { linha.push(textoDe(c)); for (let i = 1; i < (c.colSpan || 1); i++) linha.push(''); });
      return linha;
    }));
}

// ---------------------------------------------------------------- organização das linhas

const linhasPreenchidas = (m: Celula[][]) => m.filter(l => l.some(c => !vazia(c)));

/** Escolhe a tabela/aba com mais linhas preenchidas (a lista de alunos costuma ser a maior). */
function maiorTabela(tabelas: Celula[][][]): Celula[][] {
  return tabelas.reduce<Celula[][]>((melhor, t) => (linhasPreenchidas(t).length > linhasPreenchidas(melhor).length ? t : melhor), []);
}

/**
 * Acha a linha de cabeçalho (pode haver títulos acima da tabela), dá nome às colunas sem título,
 * evita nomes repetidos e descarta linhas totalmente vazias.
 */
export function matrizParaLinhas(matriz: Celula[][]): Record<string, any>[] {
  const linhas = linhasPreenchidas(matriz);
  if (!linhas.length) return [];
  const limite = Math.min(15, linhas.length);
  let idxCab = linhas.slice(0, limite).findIndex(l => l.some(c => /nome|aluno|estudante/i.test(String(c ?? ''))) && l.filter(c => !vazia(c)).length >= 2);
  if (idxCab < 0) idxCab = linhas.slice(0, limite).findIndex(l => l.filter(c => !vazia(c)).length >= 2);
  if (idxCab < 0) idxCab = 0;

  const largura = Math.max(...linhas.map(l => l.length));
  const usados = new Map<string, number>();
  const cabecalhos = Array.from({ length: largura }, (_, i) => {
    let h = String(linhas[idxCab][i] ?? '').replace(/\s+/g, ' ').trim() || `Coluna ${i + 1}`;
    const n = (usados.get(h) || 0) + 1; usados.set(h, n);
    if (n > 1) h = `${h} (${n})`;
    return h;
  });

  return linhas.slice(idxCab + 1).map(l => {
    const obj: Record<string, any> = {};
    cabecalhos.forEach((h, i) => { const v = l[i]; obj[h] = typeof v === 'string' ? v.trim() : (v ?? ''); });
    return obj;
  });
}

// ---------------------------------------------------------------- entrada principal

export async function lerArquivoImportacao(file: File): Promise<ResultadoLeitura> {
  const ext = extensao(file.name);
  if (file.size > LIMITE_IMPORTACAO_MB * 1024 * 1024) {
    throw new Error(`O arquivo tem ${(file.size / 1024 / 1024).toFixed(1)} MB e o limite é ${LIMITE_IMPORTACAO_MB} MB. Salve só a aba/tabela com os alunos ou divida a lista em partes.`);
  }
  let bytes: Uint8Array;
  try { bytes = new Uint8Array(await file.arrayBuffer()); }
  catch { throw new Error('Não foi possível ler o arquivo. Feche-o se estiver aberto em outro programa e tente de novo.'); }
  if (!bytes.length) throw new Error('O arquivo está vazio.');

  if (ext === 'doc') throw new Error('Arquivo do Word antigo (.doc): abra no Word e use "Salvar como" → Documento do Word (.docx), ou copie a tabela para o Excel.');

  let matriz: Celula[][];
  let sheetNames: string[] = [];
  let origem = 'planilha';

  if (ext === 'pdf') {
    const { tabelaDoPdf } = await import('./lerPdf');
    matriz = await tabelaDoPdf(bytes); origem = 'tabela do PDF';
  }
  else if (ext === 'docx') { matriz = maiorTabela(tabelasDocx(bytes)); origem = 'tabela do documento Word'; }
  else if (ext === 'odt') { matriz = maiorTabela(tabelasOdt(bytes)); origem = 'tabela do documento LibreOffice'; }
  else if (ext === 'html' || ext === 'htm') { matriz = maiorTabela(tabelasHtml(bytes)); origem = 'tabela da página'; }
  else if (ext === 'csv' || ext === 'txt' || ext === 'tsv') { matriz = matrizDeTexto(bytes); origem = 'arquivo de texto'; }
  else {
    const wb = XLSX.read(bytes, { type: 'array', cellDates: true });
    sheetNames = wb.SheetNames;
    // abas de instruções (ex.: "Como preencher" do modelo) não são a lista de alunos
    const ehGuia = (n: string) => /como preencher|instru|orienta|leia-?me|ajuda/i.test(n);
    const abas = wb.SheetNames.map(n => ehGuia(n) && wb.SheetNames.some(o => !ehGuia(o))
      ? []
      : XLSX.utils.sheet_to_json<Celula[]>(wb.Sheets[n], { header: 1, defval: '', raw: true }));
    matriz = maiorTabela(abas);
    const idx = abas.indexOf(matriz);
    origem = idx >= 0 ? `aba "${wb.SheetNames[idx]}"` : 'planilha';
  }

  if (!matriz.length) {
    throw new Error(ext === 'docx' || ext === 'odt' || ext === 'pdf' || ext === 'html' || ext === 'htm'
      ? 'Nenhuma tabela foi encontrada no documento. A lista de alunos precisa estar dentro de uma tabela.'
      : 'Nenhum dado foi encontrado no arquivo.');
  }
  const rows = matrizParaLinhas(matriz);
  if (rows.length > 5000) throw new Error(`A lista tem ${rows.length} linhas; o limite é 5.000 alunos por importação. Divida a lista em partes.`);
  return { sheetNames, rows, origem };
}
