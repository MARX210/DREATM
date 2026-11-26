/**
 * Exportação dos documentos gerados pelo sistema (PDI, PEI, Estudo de Caso, Ofícios...) em vários formatos.
 *
 * O Word (.docx) é montado a partir do documento JÁ RENDERIZADO na tela de visualização: cada título,
 * parágrafo, tabela, negrito, alinhamento e cor de fundo é lido do estilo calculado pelo navegador e
 * convertido em elementos nativos do Word — o arquivo abre organizado e editável (não é uma imagem).
 */
import {
  AlignmentType,
  BorderStyle,
  Document,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from 'docx';

export type FormatoDownload = 'pdf' | 'docx' | 'doc' | 'html';

export const FORMATOS_DOWNLOAD: { valor: FormatoDownload; rotulo: string; descricao: string }[] = [
  { valor: 'pdf', rotulo: 'PDF (.pdf)', descricao: 'Abre a janela de impressão: em "Destino", escolha "Salvar como PDF".' },
  { valor: 'docx', rotulo: 'Word (.docx)', descricao: 'Documento editável, organizado em títulos e tabelas (Word, LibreOffice, Google Docs).' },
  { valor: 'doc', rotulo: 'Word 97-2003 (.doc)', descricao: 'Para versões antigas do Word, mantendo o visual do documento.' },
  { valor: 'html', rotulo: 'Página web (.html)', descricao: 'Abre em qualquer navegador, com o mesmo visual da tela.' },
];

// ---------------------------------------------------------------- utilidades

/** Nome de arquivo sem acentos nem caracteres proibidos no Windows. */
export const nomeArquivoSeguro = (titulo: string) =>
  (titulo || 'documento')
    .normalize('NFD').replace(/\p{Diacritic}/gu, '')
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 120) || 'documento';

export function baixarBlob(blob: Blob, nomeArquivo: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nomeArquivo;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Remove barras de botões, scripts e tudo que só existe para a tela. */
function htmlLimpo(html: string): globalThis.Document {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script, .no-print, button').forEach(el => el.remove());
  return doc;
}

const serializar = (doc: globalThis.Document) => '<!DOCTYPE html>\n' + doc.documentElement.outerHTML;

// ---------------------------------------------------------------- HTML e Word 97-2003

export function gerarHtmlParaDownload(html: string): Blob {
  const doc = htmlLimpo(html) as globalThis.Document;
  if (!doc.querySelector('meta[charset]')) {
    const meta = doc.createElement('meta'); meta.setAttribute('charset', 'utf-8'); doc.head.prepend(meta);
  }
  return new Blob([serializar(doc)], { type: 'text/html;charset=utf-8' });
}

export function gerarDocWord97(html: string, titulo: string): Blob {
  const doc = htmlLimpo(html) as globalThis.Document;
  const estilos = Array.from(doc.querySelectorAll('style')).map(s => s.textContent || '').join('\n');
  const corpo = (doc.querySelector('.pagina-documento') || doc.body).innerHTML;
  const conteudo = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="utf-8"><title>${titulo.replace(/</g, '&lt;')}</title>
<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom></w:WordDocument></xml><![endif]-->
<style>${estilos}
@page WordSection1 { size: 21cm 29.7cm; margin: 2cm 2cm 2cm 2cm; }
div.WordSection1 { page: WordSection1; }
body { font-family: Arial, sans-serif; }
table { border-collapse: collapse; width: 100%; }
</style></head>
<body><div class="WordSection1">${corpo}</div></body></html>`;
  // BOM UTF-8 para o Word reconhecer os acentos
  return new Blob(['﻿', conteudo], { type: 'application/msword' });
}

// ---------------------------------------------------------------- Word (.docx) nativo

const LARGURA_UTIL_TWIPS = 11906 - 2 * 1134; // A4 menos margens de 2 cm
const IGNORAR = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'BUTTON', 'SVG', 'TEMPLATE', 'HEAD', 'IMG', 'IFRAME', 'SELECT', 'OPTION']);

type Bloco = Paragraph | Table;
interface Trecho { texto?: string; quebra?: boolean; pre?: boolean; estilo?: CSSStyleDeclaration }

function corHex(cor: string | null | undefined): string | undefined {
  const m = cor?.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+))?/);
  if (!m) return undefined;
  if (m[4] !== undefined && Number(m[4]) < 0.1) return undefined; // transparente
  return [m[1], m[2], m[3]].map(n => Number(n).toString(16).padStart(2, '0')).join('').toUpperCase();
}
const fundo = (cs: CSSStyleDeclaration) => {
  const hex = corHex(cs.backgroundColor);
  return hex && hex !== 'FFFFFF' ? hex : undefined;
};

class ConversorDocx {
  constructor(private win: Window) {}

  private css(el: Element) { return this.win.getComputedStyle(el); }

  private ignorar(el: Element): boolean {
    if (IGNORAR.has(el.tagName.toUpperCase())) return true;
    if (el.classList.contains('no-print') || el.classList.contains('btn-bar')) return true;
    const cs = this.css(el);
    return cs.display === 'none' || cs.visibility === 'hidden';
  }

  private ehBloco(el: Element): boolean {
    if (el.tagName === 'TABLE') return true;
    const d = this.css(el).display;
    return !(d.startsWith('inline') || d === 'contents' || d === 'none');
  }

  private temFilhoBloco(el: Element): boolean {
    return Array.from(el.children).some(c => !this.ignorar(c) && this.ehBloco(c));
  }

  // ---- texto
  private coletar(nos: NodeListOf<ChildNode> | ChildNode[], saida: Trecho[] = []): Trecho[] {
    for (const no of Array.from(nos)) {
      if (no.nodeType === 3) {
        const pai = no.parentElement;
        const cs = pai ? this.css(pai) : undefined;
        const ws = cs?.whiteSpace || 'normal';
        saida.push({ texto: no.textContent || '', pre: ws.startsWith('pre') || ws === 'break-spaces', estilo: cs });
      } else if (no.nodeType === 1) {
        const el = no as Element;
        if (this.ignorar(el)) continue;
        if (el.tagName === 'BR') { saida.push({ quebra: true }); continue; }
        if (el.tagName === 'INPUT') {
          const inp = el as HTMLInputElement;
          if (inp.type === 'checkbox' || inp.type === 'radio') saida.push({ texto: inp.checked ? '☒ ' : '☐ ', estilo: this.css(el) });
          else if (inp.value) saida.push({ texto: inp.value, estilo: this.css(el) });
          continue;
        }
        if (el.tagName === 'TEXTAREA') { saida.push({ texto: (el as HTMLTextAreaElement).value, pre: true, estilo: this.css(el) }); continue; }
        this.coletar(el.childNodes, saida);
      }
    }
    return saida;
  }

  private runs(trechos: Trecho[]): TextRun[] {
    // normaliza espaços: texto comum vira uma linha só; texto "pre" mantém as quebras digitadas pelo usuário
    type Peca = { texto: string; quebraAntes: boolean; estilo?: CSSStyleDeclaration };
    const pecas: Peca[] = [];
    let quebraPendente = false;
    for (const t of trechos) {
      if (t.quebra) { quebraPendente = true; continue; }
      if (!t.texto) continue;
      if (t.pre) {
        const linhas = t.texto.replace(/\r/g, '').split('\n').map(l => l.trim());
        while (linhas.length && !linhas[0]) linhas.shift();
        while (linhas.length && !linhas[linhas.length - 1]) linhas.pop();
        const compactas = linhas.filter((l, i) => l || linhas[i - 1]); // no máximo uma linha em branco seguida
        compactas.forEach((l, i) => {
          pecas.push({ texto: l, quebraAntes: quebraPendente || (i > 0), estilo: t.estilo });
          quebraPendente = false;
        });
      } else {
        const texto = t.texto.replace(/\s+/g, ' ');
        if (!texto.trim() && !pecas.length) continue;
        pecas.push({ texto, quebraAntes: quebraPendente, estilo: t.estilo });
        quebraPendente = false;
      }
    }
    // apara espaços nas pontas e espaços duplos entre peças
    for (let i = 0; i < pecas.length; i++) {
      const ant = pecas[i - 1];
      if (i === 0 || pecas[i].quebraAntes) pecas[i].texto = pecas[i].texto.replace(/^ +/, '');
      else if (ant && / $/.test(ant.texto)) pecas[i].texto = pecas[i].texto.replace(/^ +/, '');
    }
    for (let i = pecas.length - 1; i >= 0; i--) {
      const prox = pecas[i + 1];
      if (!prox || prox.quebraAntes) pecas[i].texto = pecas[i].texto.replace(/ +$/, '');
    }
    return pecas
      .filter(p => p.texto || p.quebraAntes)
      .map(p => {
        const cs = p.estilo;
        const peso = cs ? Number(cs.fontWeight) || (cs.fontWeight === 'bold' ? 700 : 400) : 400;
        const px = cs ? parseFloat(cs.fontSize) : 13.33;
        const cor = corHex(cs?.color);
        return new TextRun({
          text: cs?.textTransform === 'uppercase' ? p.texto.toUpperCase() : p.texto,
          break: p.quebraAntes ? 1 : undefined,
          bold: peso >= 600 || undefined,
          italics: cs?.fontStyle === 'italic' || undefined,
          underline: cs?.textDecorationLine?.includes('underline') ? {} : undefined,
          size: Math.max(14, Math.min(48, Math.round(px * 0.75 * 2))), // meio-pontos, entre 7 e 24 pt
          color: cor && cor !== '000000' ? cor : undefined,
          font: 'Arial',
        });
      });
  }

  private paragrafo(el: Element, nos: ChildNode[]): Paragraph | null {
    const filhos = this.runs(this.coletar(nos));
    if (!filhos.length) return null;
    const cs = this.css(el);
    const alinh = cs.textAlign === 'center' ? AlignmentType.CENTER
      : cs.textAlign === 'right' || cs.textAlign === 'end' ? AlignmentType.RIGHT
      : cs.textAlign === 'justify' ? AlignmentType.JUSTIFIED : undefined;
    const bg = fundo(cs);
    const dentroDeCelula = !!el.closest('td, th');
    return new Paragraph({
      children: filhos,
      alignment: alinh,
      shading: bg ? { type: ShadingType.CLEAR, color: 'auto', fill: bg } : undefined,
      spacing: { before: bg && !dentroDeCelula ? 160 : 0, after: dentroDeCelula ? 40 : 100, line: 276 },
      keepNext: bg ? true : undefined, // título de seção nunca fica sozinho no fim da página
      pageBreakBefore: cs.breakBefore === 'page' || (cs as any).pageBreakBefore === 'always' || undefined,
    });
  }

  // ---- blocos
  blocos(el: Element): Bloco[] {
    if (this.ignorar(el)) return [];
    if (el.tagName === 'TABLE') return [this.tabela(el as HTMLTableElement)];
    const lado = this.ladoALado(el);
    if (lado) return [lado];
    if (!this.temFilhoBloco(el)) {
      const p = this.paragrafo(el, Array.from(el.childNodes));
      return p ? [p] : [];
    }
    const saida: Bloco[] = [];
    let pendentes: ChildNode[] = [];
    const descarregar = () => {
      if (pendentes.length) { const p = this.paragrafo(el, pendentes); if (p) saida.push(p); pendentes = []; }
    };
    for (const no of Array.from(el.childNodes)) {
      if (no.nodeType === 1 && !this.ignorar(no as Element) && this.ehBloco(no as Element)) {
        descarregar();
        saida.push(...this.blocos(no as Element));
      } else pendentes.push(no);
    }
    descarregar();
    return saida;
  }

  /** Blocos exibidos lado a lado (flex/grid em linha, ex.: assinaturas) viram uma tabela sem bordas. */
  private ladoALado(el: Element): Table | null {
    const cs = this.css(el);
    const emLinha = (cs.display.includes('flex') && !cs.flexDirection.startsWith('column'))
      || (cs.display.includes('grid') && cs.gridTemplateColumns.trim().split(/\s+/).length > 1);
    if (!emLinha) return null;
    const itens = Array.from(el.children).filter(c => !this.ignorar(c));
    if (itens.length < 2 || itens.length > 6) return null;
    const topos = itens.map(c => Math.round(c.getBoundingClientRect().top));
    if (Math.max(...topos) - Math.min(...topos) > 4) return null; // quebrou em várias linhas: segue o fluxo normal
    const medidas = itens.map(c => Math.max(1, c.getBoundingClientRect().width));
    const total = medidas.reduce((a, b) => a + b, 0);
    const larguras = medidas.map(w => Math.round((w / total) * LARGURA_UTIL_TWIPS));
    const sem = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
    return new Table({
      width: { size: LARGURA_UTIL_TWIPS, type: WidthType.DXA },
      columnWidths: larguras,
      borders: { top: sem, bottom: sem, left: sem, right: sem, insideHorizontal: sem, insideVertical: sem },
      rows: [new TableRow({
        cantSplit: true,
        children: itens.map((c, i) => {
          const conteudo = this.ehBloco(c) ? this.blocos(c) : [this.paragrafo(el, [c])].filter(Boolean) as Bloco[];
          if (!conteudo.length || conteudo[conteudo.length - 1] instanceof Table) conteudo.push(new Paragraph({ children: [] }));
          return new TableCell({ children: conteudo, width: { size: larguras[i], type: WidthType.DXA }, margins: { top: 60, bottom: 60, left: 120, right: 120 } });
        }),
      })],
    });
  }

  private tabela(t: HTMLTableElement): Table {
    const linhas = Array.from(t.rows).filter(r => !this.ignorar(r));
    const colunas = Math.max(1, ...linhas.map(r => Array.from(r.cells).reduce((s, c) => s + (c.colSpan || 1), 0)));
    // larguras proporcionais às da tela (usa a primeira linha sem células mescladas)
    const ref = linhas.find(r => r.cells.length === colunas && Array.from(r.cells).every(c => (c.colSpan || 1) === 1));
    const medidas = ref ? Array.from(ref.cells).map(c => Math.max(1, c.getBoundingClientRect().width)) : Array(colunas).fill(1);
    const total = medidas.reduce((a, b) => a + b, 0);
    const larguras = medidas.map(w => Math.round((w / total) * LARGURA_UTIL_TWIPS));
    const borda = { style: BorderStyle.SINGLE, size: 4, color: '94A3B8' };

    return new Table({
      width: { size: LARGURA_UTIL_TWIPS, type: WidthType.DXA },
      columnWidths: larguras,
      borders: { top: borda, bottom: borda, left: borda, right: borda, insideHorizontal: borda, insideVertical: borda },
      rows: linhas.map(r => {
        let col = 0;
        return new TableRow({
          tableHeader: r.parentElement?.tagName === 'THEAD' || undefined,
          cantSplit: true,
          children: Array.from(r.cells).filter(c => !this.ignorar(c)).map(c => {
            const span = c.colSpan || 1;
            const largura = larguras.slice(col, col + span).reduce((a, b) => a + b, 0) || Math.round(LARGURA_UTIL_TWIPS / colunas);
            col += span;
            const conteudo = this.blocos(c);
            if (!conteudo.length || conteudo[conteudo.length - 1] instanceof Table) conteudo.push(new Paragraph({ children: [] }));
            const bg = fundo(this.css(c));
            return new TableCell({
              children: conteudo,
              columnSpan: span > 1 ? span : undefined,
              rowSpan: c.rowSpan > 1 ? c.rowSpan : undefined,
              width: { size: largura, type: WidthType.DXA },
              shading: bg ? { type: ShadingType.CLEAR, color: 'auto', fill: bg } : undefined,
              margins: { top: 70, bottom: 70, left: 110, right: 110 },
              verticalAlign: VerticalAlign.TOP,
            });
          }),
        });
      }),
    });
  }
}

/**
 * Gera o .docx a partir de um documento renderizado (o iframe da tela de visualização).
 * Se não houver documento renderizado, monta um iframe invisível temporário.
 */
export async function gerarDocx(html: string, titulo: string, docRenderizado?: globalThis.Document | null): Promise<Blob> {
  let iframeTemp: HTMLIFrameElement | null = null;
  let doc = docRenderizado;
  if (!doc?.body || !doc.defaultView) {
    iframeTemp = document.createElement('iframe');
    iframeTemp.style.cssText = 'position:fixed;left:-10000px;top:0;width:210mm;height:297mm;border:0;';
    document.body.appendChild(iframeTemp);
    await new Promise<void>(resolve => { iframeTemp!.onload = () => resolve(); iframeTemp!.srcdoc = html; });
    doc = iframeTemp.contentDocument!;
  }
  try {
    const conv = new ConversorDocx(doc.defaultView!);
    const raiz = doc.querySelector('.pagina-documento') || doc.body;
    const blocos = conv.blocos(raiz);
    if (!blocos.length) blocos.push(new Paragraph({ children: [new TextRun({ text: titulo })] }));
    const arquivo = new Document({
      creator: 'AEE Conecta',
      title: titulo,
      description: 'Documento gerado pelo sistema AEE Conecta (MV_NEXUS)',
      styles: { default: { document: { run: { font: 'Arial', size: 20 }, paragraph: { spacing: { after: 100 } } } } },
      sections: [{
        properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } },
        children: blocos,
      }],
    });
    return await Packer.toBlob(arquivo);
  } finally {
    iframeTemp?.remove();
  }
}
