import { rotuloAno } from '../anoEnsino';
/**
 * Exportação da listagem de alunos em vários formatos, com colunas organizadas e rótulos em português.
 */
import * as XLSX from 'xlsx';
import { ROTULO_TURNO_CURTO } from '../turno';
import { STATUS_SEMAFORO_CONFIG } from '../status';
import { imprimirHtml } from '../documentos/imprimirDocumento';
import { baixarBlob, nomeArquivoSeguro } from '../documentos/exportarDocumento';

export type FormatoLista = 'xlsx' | 'ods' | 'csv' | 'pdf';

export const FORMATOS_LISTA: { valor: FormatoLista; rotulo: string; descricao: string }[] = [
  { valor: 'xlsx', rotulo: 'Excel (.xlsx)', descricao: 'Planilha com colunas ajustadas e filtros prontos.' },
  { valor: 'ods', rotulo: 'LibreOffice Calc (.ods)', descricao: 'Planilha no formato aberto (LibreOffice / BrOffice).' },
  { valor: 'csv', rotulo: 'CSV (.csv)', descricao: 'Texto separado por ponto e vírgula, para outros sistemas.' },
  { valor: 'pdf', rotulo: 'PDF ou Word (relatório)', descricao: 'Abre o relatório formatado; lá você imprime, salva em PDF ou baixa em Word.' },
];

const situacao = (s?: string) => (s === 'com_laudo' ? 'Com Laudo' : s === 'estudo_de_caso' ? 'Estudo de Caso' : 'Sem Laudo');
const simNao = (v: unknown) => (v ? 'Sim' : 'Não');

/** Linhas da planilha: cada aluno vira um registro com colunas em ordem lógica. */
function linhasAlunos(alunos: any[]) {
  return alunos.map(a => ({
    'Código': a.codigo || '',
    'Nome do Aluno': a.nome || '',
    'Escola': a.escola_nome || '',
    'Município': a.escola_municipio || '',
    'Turma': a.turma_nome || '',
    'Turno': a.turno_efetivo ? ROTULO_TURNO_CURTO[a.turno_efetivo as keyof typeof ROTULO_TURNO_CURTO] : '',
    'Ano do Ensino Médio': rotuloAno(a.ciclo),
    'Data de Nascimento': a.data_nascimento ? new Date(a.data_nascimento + 'T12:00:00').toLocaleDateString('pt-BR') : '',
    'Idade': a.idade_calculada ?? a.idade_informada ?? '',
    'Sexo': a.sexo === 'M' ? 'Masculino' : a.sexo === 'F' ? 'Feminino' : '',
    'Situação Documental': situacao(a.situacao_doc),
    'CID': a.cid || '',
    'Nº do Processo': a.numero_processo || '',
    'Status do Atendimento': STATUS_SEMAFORO_CONFIG[a.status_atendimento as keyof typeof STATUS_SEMAFORO_CONFIG]?.label || a.status_atendimento || '',
    'Necessita Prof. AEE': simNao(a.necessita_professor_aee),
    'Professor(a) de AEE': a.professor_nome || '',
    'Necessita Acompanhante': simNao(a.necessita_acompanhante),
    'Acompanhante': a.acompanhante_nome || '',
    'Tem Acompanhante': simNao(a.tem_acompanhante),
    'PEI Pendente': simNao(a.pei_pendente),
    'Observações': a.observacoes || '',
  }));
}

function planilha(linhas: Record<string, unknown>[]) {
  const ws = XLSX.utils.json_to_sheet(linhas);
  const cabecalhos = Object.keys(linhas[0] || { 'Sem dados': '' });
  // largura de cada coluna conforme o maior conteúdo (entre 8 e 50 caracteres)
  ws['!cols'] = cabecalhos.map(h => ({
    wch: Math.min(50, Math.max(8, h.length + 2, ...linhas.map(l => String(l[h] ?? '').length + 1))),
  }));
  if (linhas.length) ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: linhas.length, c: cabecalhos.length - 1 } }) };
  return ws;
}

const escapar = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function htmlRelatorio(linhas: Record<string, unknown>[], titulo: string) {
  const colunas = ['Código', 'Nome do Aluno', 'Escola', 'Turma', 'Turno', 'Situação Documental', 'CID', 'Status do Atendimento', 'Professor(a) de AEE', 'Acompanhante', 'PEI Pendente'];
  const data = new Date().toLocaleString('pt-BR');
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>${escapar(titulo)}</title>
<style>
  @page { size: A4 landscape; margin: 12mm; }
  body { font-family: Arial, sans-serif; color: #0f172a; margin: 0; padding: 16px; font-size: 9pt; }
  .cabecalho { border-bottom: 2px solid #0ea5e9; padding-bottom: 6px; margin-bottom: 10px; }
  .marca { font-size: 14pt; font-weight: 800; color: #0f172a; }
  .marca span { color: #0284c7; }
  .titulo { font-size: 12pt; font-weight: 700; margin-top: 4px; }
  .info { font-size: 8pt; color: #475569; margin-top: 2px; }
  table { width: 100%; border-collapse: collapse; }
  th { background: #e0f2fe; color: #0c4a6e; font-weight: 700; text-align: left; padding: 5px 6px; border: 1px solid #94a3b8; font-size: 8pt; }
  td { padding: 4px 6px; border: 1px solid #cbd5e1; vertical-align: top; font-size: 8pt; }
  tr:nth-child(even) td { background: #f8fafc; }
  thead { display: table-header-group; }
  tr { page-break-inside: avoid; }
</style></head><body>
<div class="cabecalho">
  <div class="marca">AEE <span>Conecta</span></div>
  <div class="titulo">${escapar(titulo)}</div>
  <div class="info">Gerado em ${escapar(data)} · ${linhas.length} aluno(s)</div>
</div>
<table><thead><tr>${colunas.map(c => `<th>${escapar(c)}</th>`).join('')}</tr></thead>
<tbody>${linhas.map(l => `<tr>${colunas.map(c => `<td>${escapar(l[c])}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${colunas.length}" style="text-align:center">Nenhum aluno na seleção.</td></tr>`}</tbody></table>
</body></html>`;
}

export function exportarAlunos(alunos: any[], formato: FormatoLista, titulo = 'Relatório de Alunos do AEE') {
  const linhas = linhasAlunos(alunos);
  const base = nomeArquivoSeguro(titulo);
  if (formato === 'pdf') { imprimirHtml(htmlRelatorio(linhas, titulo), titulo); return; }
  const ws = planilha(linhas);
  if (formato === 'csv') {
    const csv = XLSX.utils.sheet_to_csv(ws, { FS: ';' });
    baixarBlob(new Blob(['﻿', csv], { type: 'text/csv;charset=utf-8' }), `${base}.csv`); // BOM: acentos corretos no Excel
    return;
  }
  const wb = XLSX.utils.book_new();
  wb.Props = { Title: titulo, Author: 'AEE Conecta', Company: 'MV_NEXUS' };
  XLSX.utils.book_append_sheet(wb, ws, 'Alunos');
  XLSX.writeFile(wb, `${base}.${formato}`, { bookType: formato, compression: true });
}
