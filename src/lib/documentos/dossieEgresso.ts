/**
 * Dossiê do egresso: um PDF para cada documento (ficha, estudo de caso, PEIs, ofícios) e os anexos originais, num ZIP.
 * Tudo é montado no navegador (o servidor só entrega os dados e os arquivos), então não esbarra no
 * limite de 4,5 MB das funções da Vercel.
 */
import JSZip from 'jszip';
import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';
import { Aluno, EstudoDeCaso, PEIOfficial, DocumentoAluno, Oficio, Escola } from '../../types';
import { gerarHtmlOficio } from '../oficio/htmlOficio';
import { gerarHtmlEstudoDeCaso } from './geradorHtmlEstudoDeCaso';
import { gerarHtmlPEI } from './geradorHtmlPEI';
import { rotuloAno } from '../anoEnsino';
import { nomeArquivoSeguro } from './exportarDocumento';

const esc = (t?: string | number | null) => String(t ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');

const dataBR = (iso?: string) => (iso ? new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString('pt-BR') : '');

export interface ContextoFicha {
  escolaNome: string;
  turmaNome?: string;
  professorNome?: string;
  anexos: DocumentoAluno[];
}

/** Ficha-resumo do aluno (primeira parte do dossiê). */
export function gerarHtmlFicha(aluno: Aluno, ctx: ContextoFicha): string {
  const rem: any = (aluno as any).rematricula;
  const eg: any = (aluno as any).egresso;
  const linhas: [string, string][] = [
    ['Nome', aluno.nome],
    ['Código / matrícula', aluno.codigo],
    ['Data de nascimento', dataBR(aluno.data_nascimento)],
    ['Escola', ctx.escolaNome],
    ['Ano do Ensino Médio', rotuloAno(aluno.ciclo) || '—'],
    ['Turma', ctx.turmaNome || '—'],
    ['Situação documental', aluno.situacao_doc === 'com_laudo' ? 'Com laudo' : aluno.situacao_doc === 'estudo_de_caso' ? 'Estudo de caso' : 'Sem laudo'],
    ['CID(s)', aluno.cid || '—'],
    ['Nº do processo', aluno.numero_processo || '—'],
    ['Professor(a) de AEE', ctx.professorNome || '—'],
    ['Observações', aluno.observacoes || '—'],
  ];
  if (eg?.ano_conclusao) linhas.push(['Concluiu o Ensino Médio em', String(eg.ano_conclusao)]);
  else if (rem?.destino === 'concluiu') linhas.push(['Concluiu o Ensino Médio em', String(Number(rem.para_ano) - 1)]);
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Ficha — ${esc(aluno.nome)}</title>
<style>
body{font-family:Arial,Helvetica,sans-serif;font-size:10pt;color:#111;margin:0;padding:28px 34px}
h1{font-size:15pt;margin:0 0 2px}.sub{color:#555;font-size:9pt;margin:0 0 16px}
table{width:100%;border-collapse:collapse;margin-bottom:16px}
td{border:1px solid #bbb;padding:6px 8px;vertical-align:top}td:first-child{width:34%;background:#f1f5f9;font-weight:bold}
h2{font-size:11pt;margin:18px 0 6px;border-bottom:2px solid #0369a1;padding-bottom:3px}
li{margin:2px 0}.rod{margin-top:24px;font-size:8pt;color:#666}
</style></head><body>
<h1>Dossiê do estudante — Atendimento Educacional Especializado</h1>
<p class="sub">${esc(ctx.escolaNome)} · gerado em ${new Date().toLocaleString('pt-BR')}</p>
<h2>Ficha do estudante</h2>
<table>${linhas.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</table>
<h2>Anexos guardados no sistema</h2>
${ctx.anexos.length ? `<ul>${ctx.anexos.map(d => `<li>${esc(d.titulo)} (${esc(d.file_name || 'sem arquivo')})</li>`).join('')}</ul><p>Os arquivos originais vão na pasta "anexos", junto com este PDF, dentro do ZIP.</p>` : '<p>Nenhum anexo.</p>'}
<p class="rod">Documento com dados pessoais sensíveis (LGPD). Guarde em local seguro e com acesso restrito.</p>
</body></html>`;
}

/** Renderiza um documento HTML num iframe invisível e acrescenta as páginas (A4) ao PDF. */
async function adicionarAoPdf(pdf: jsPDF, html: string, primeira: boolean): Promise<void> {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script, .no-print, button').forEach(el => el.remove());
  const limpo = '<!DOCTYPE html>\n' + doc.documentElement.outerHTML;

  const LARGURA = 794; // A4 a 96 dpi
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.cssText = `position:fixed;left:-12000px;top:0;width:${LARGURA}px;height:1123px;border:0;background:#fff;`;
  document.body.appendChild(iframe);
  try {
    await new Promise<void>(resolve => { iframe.onload = () => resolve(); iframe.srcdoc = limpo; });
    const d = iframe.contentDocument!;
    try { await (d as any).fonts?.ready; } catch { /* sem fontes extras */ }
    const alvo = d.body;
    const altura = Math.max(alvo.scrollHeight, d.documentElement.scrollHeight, 1123);
    iframe.style.height = `${altura}px`;
    const canvas = await html2canvas(alvo, { scale: 1.5, backgroundColor: '#ffffff', windowWidth: LARGURA, width: LARGURA, height: altura, logging: false, useCORS: true });
    const pw = pdf.internal.pageSize.getWidth(); const ph = pdf.internal.pageSize.getHeight();
    const pxPorPagina = Math.floor(canvas.width * (ph / pw));
    let y = 0; let primeiraPagina = primeira;
    while (y < canvas.height) {
      // sobra de poucos pixels no fim (margem do documento): não vira página em branco
      if (!primeiraPagina && canvas.height - y < pxPorPagina * 0.06) break;
      const fatia = document.createElement('canvas');
      fatia.width = canvas.width; fatia.height = Math.min(pxPorPagina, canvas.height - y);
      const ctx = fatia.getContext('2d')!;
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, fatia.width, fatia.height);
      ctx.drawImage(canvas, 0, y, canvas.width, fatia.height, 0, 0, canvas.width, fatia.height);
      if (!primeiraPagina) pdf.addPage();
      primeiraPagina = false;
      pdf.addImage(fatia.toDataURL('image/jpeg', 0.72), 'JPEG', 0, 0, pw, (fatia.height * pw) / canvas.width);
      y += pxPorPagina;
    }
  } finally {
    iframe.remove();
  }
}

export interface PartesDossie {
  aluno: Aluno;
  ctx: ContextoFicha;
  estudo?: EstudoDeCaso | null;
  peis: PEIOfficial[];
  /** ofícios em que o aluno aparece (a cópia leva só a linha dele) */
  oficios: { oficio: Oficio; escola?: Escola | null; outros: number }[];
}

const novoPdf = () => new jsPDF({ unit: 'mm', format: 'a4', compress: true });

/** Um PDF para cada documento do aluno: ficha, estudo de caso, cada PEI e cada ofício. */
export async function gerarPdfsDossie(p: PartesDossie): Promise<{ nome: string; blob: Blob }[]> {
  const saida: { nome: string; blob: Blob }[] = [];
  const um = async (nome: string, html: string) => { const pdf = novoPdf(); await adicionarAoPdf(pdf, html, true); saida.push({ nome, blob: pdf.output('blob') }); };
  await um('01_Ficha_do_aluno.pdf', gerarHtmlFicha(p.aluno, p.ctx));
  if (p.estudo) await um('02_Estudo_de_Caso.pdf', gerarHtmlEstudoDeCaso(p.estudo));
  const peis = [...p.peis].sort((a, b) => Number(a.ano_letivo) - Number(b.ano_letivo));
  const vistos = new Map<string, number>();
  for (const pei of peis) {
    const base = `03_PEI_${pei.ano_letivo || 'sem_ano'}`; const n = (vistos.get(base) || 0) + 1; vistos.set(base, n);
    await um(`${base}${n > 1 ? `_${n}` : ''}.pdf`, gerarHtmlPEI(pei));
  }
  const linha = { codigo: p.aluno.codigo, nome: p.aluno.nome, escola_nome: p.ctx.escolaNome, cid: p.aluno.cid, numero_processo: p.aluno.numero_processo };
  for (const o of [...p.oficios].sort((a, b) => a.oficio.ano - b.oficio.ano || a.oficio.numero - b.oficio.numero)) {
    await um(`04_Oficio_${String(o.oficio.numero).padStart(3, '0')}-${o.oficio.ano}.pdf`, gerarHtmlOficio(o.oficio, [linha], o.escola, o.outros));
  }
  return saida;
}

/** Busca o arquivo original de um anexo (com a sessão do usuário). */
export async function baixarAnexo(docId: string): Promise<Blob> {
  const res = await fetch(`/api/files?doc=${encodeURIComponent(docId)}`, { credentials: 'include' });
  if (!res.ok) { const d = await res.json().catch(() => ({})); throw new Error(d?.error || `Erro ${res.status}`); }
  return res.blob();
}

export const nomePastaAluno = (a: Aluno) => nomeArquivoSeguro(`${a.nome}_${a.codigo}`);

/** ZIP com uma pasta por aluno: os PDFs (um por documento) + os anexos originais. */
export async function montarZip(itens: { aluno: Aluno; pdfs: { nome: string; blob: Blob }[]; anexos: { nome: string; blob: Blob }[]; falhas: string[] }[]): Promise<Blob> {
  const zip = new JSZip();
  for (const it of itens) {
    const pasta = zip.folder(nomePastaAluno(it.aluno))!;
    for (const d of it.pdfs) pasta.file(d.nome, d.blob);
    const usados = new Set<string>();
    for (const an of it.anexos) {
      let nome = nomeArquivoSeguro(an.nome) || 'anexo';
      let n = 2; const base = nome;
      while (usados.has(nome)) { const ext = base.includes('.') ? base.slice(base.lastIndexOf('.')) : ''; nome = `${base.slice(0, base.length - ext.length)}_${n++}${ext}`; }
      usados.add(nome);
      pasta.file(`anexos/${nome}`, an.blob);
    }
    if (it.falhas.length) pasta.file('LEIA-ME_anexos_com_problema.txt', `Estes anexos não puderam ser baixados agora:\n\n${it.falhas.join('\n')}\n\nTente baixar de novo pelo sistema.`);
  }
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
}
