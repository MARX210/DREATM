/**
 * Modelos da lista de alunos para importação, em vários formatos.
 * Excel e CSV levam todas as colunas; Word e PDF levam as principais (para caber na folha deitada).
 * Todos podem ser importados de volta depois de preenchidos.
 */
import * as XLSX from 'xlsx';
import { baixarPlanilhaModelo } from './excel';

export type FormatoModelo = 'xlsx' | 'csv' | 'docx' | 'pdf';

export const FORMATOS_MODELO: { formato: FormatoModelo; rotulo: string; detalhe: string }[] = [
  { formato: 'xlsx', rotulo: 'Excel', detalhe: '.xlsx · todas as colunas' },
  { formato: 'docx', rotulo: 'Word', detalhe: '.docx · tabela para preencher' },
  { formato: 'pdf', rotulo: 'PDF', detalhe: 'para imprimir e preencher' },
  { formato: 'csv', rotulo: 'CSV', detalhe: '.csv · abre em qualquer planilha' },
];

const NOME = 'Modelo_Importacao_AEE_Conecta';

/** Colunas principais (Word e PDF). Os títulos são os mesmos que o sistema reconhece na importação. */
const COLUNAS = ['Código Aluno', 'Nome do Aluno', 'Escola', 'Data de Nascimento', 'Sexo', 'Turma', 'Turno', 'Série', 'Situação Documental', 'CID', 'Tem Acompanhante', 'Professor AEE', 'Observações'];
const LARGURAS = [9, 14, 14, 9, 5, 6, 6, 7, 9, 8, 11, 11, 12]; // proporções

const EXEMPLOS: string[][] = [
  ['ALU-ALT-101', 'Arthur Miguel dos Santos', 'EEEM Polivalente de Altamira', '15/04/2010', 'M', '101-M', 'Matutino', '1ª Série EM', 'Com Laudo', 'F84.0, F90.0', 'Sim', 'Profª. Lúcia dos Anjos Ribeiro', 'Acompanhamento em SRM'],
  ['ALU-ALT-102', 'Maria Eduarda Ferreira Lima', 'EEEM Profª. Maria de Lourdes Rocha', '22/09/2011', 'F', '901-T', 'Vespertino', '9º Ano', 'Estudo de Caso', '', 'Não', '', 'Precisa de professor de AEE'],
];
const LINHAS_EM_BRANCO = 8;

const ORIENTACAO = 'Apague as linhas de exemplo antes de importar. Situação Documental: Com Laudo, Estudo de Caso ou Sem Laudo. Sexo: M ou F. Turno: Matutino, Vespertino, Noturno ou Integral. CID: pode ter mais de um, separado por vírgula (ex.: F84.0, F90.0). Tem Acompanhante: Sim, Não ou Não precisa.';

function baixar(blob: Blob, nome: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = nome;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function modeloCsv() {
  const ws = XLSX.utils.aoa_to_sheet([COLUNAS, ...EXEMPLOS]);
  const csv = XLSX.utils.sheet_to_csv(ws, { FS: ';' });
  baixar(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }), `${NOME}.csv`);
}

async function modeloDocx() {
  const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, PageOrientation } = await import('docx');
  const total = LARGURAS.reduce((a, b) => a + b, 0);
  const celula = (texto: string, titulo = false, i = 0) => new TableCell({
    width: { size: Math.round((LARGURAS[i] / total) * 5000), type: WidthType.PERCENTAGE },
    shading: titulo ? { fill: 'DCEBF7' } : undefined,
    margins: { top: 40, bottom: 40, left: 60, right: 60 },
    children: [new Paragraph({ children: [new TextRun({ text: texto, bold: titulo, size: 15, font: 'Arial' })] })],
  });
  const linhas = [
    new TableRow({ tableHeader: true, children: COLUNAS.map((c, i) => celula(c, true, i)) }),
    ...EXEMPLOS.map(l => new TableRow({ children: l.map((c, i) => celula(c, false, i)) })),
    ...Array.from({ length: LINHAS_EM_BRANCO }, () => new TableRow({ height: { value: 400, rule: 'atLeast' as any }, children: COLUNAS.map((_, i) => celula('', false, i)) })),
  ];
  const doc = new Document({
    sections: [{
      properties: { page: { size: { orientation: PageOrientation.LANDSCAPE }, margin: { top: 720, bottom: 720, left: 600, right: 600 } } },
      children: [
        new Paragraph({ children: [new TextRun({ text: 'Lista de Alunos da Educação Especial — modelo para importação (AEE Conecta)', bold: true, size: 24, font: 'Arial' })] }),
        new Paragraph({ spacing: { after: 160 }, children: [new TextRun({ text: ORIENTACAO, size: 16, font: 'Arial', color: '555555' })] }),
        new Table({ width: { size: 5000, type: WidthType.PERCENTAGE }, rows: linhas }),
      ],
    }],
  });
  baixar(await Packer.toBlob(doc), `${NOME}.docx`);
}

async function modeloPdf() {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const largura = pdf.internal.pageSize.getWidth() - 56;
  const total = LARGURAS.reduce((a, b) => a + b, 0);
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(12);
  pdf.text('Lista de Alunos da Educação Especial - modelo para importação (AEE Conecta)', 28, 34);
  pdf.setFont('helvetica', 'normal'); pdf.setFontSize(8); pdf.setTextColor(90);
  pdf.text(pdf.splitTextToSize(ORIENTACAO, largura), 28, 50);
  autoTable(pdf, {
    startY: 66,
    margin: { left: 28, right: 28 },
    head: [COLUNAS],
    body: [...EXEMPLOS, ...Array.from({ length: LINHAS_EM_BRANCO }, () => COLUNAS.map(() => ''))],
    theme: 'grid',
    styles: { font: 'helvetica', fontSize: 7, cellPadding: 4, minCellHeight: 20, textColor: 20, lineColor: 160, lineWidth: 0.5 },
    headStyles: { fillColor: [220, 235, 247], textColor: 20, fontStyle: 'bold' },
    columnStyles: Object.fromEntries(LARGURAS.map((w, i) => [i, { cellWidth: (w / total) * largura }])),
  });
  baixar(pdf.output('blob'), `${NOME}.pdf`);
}

export async function baixarModelo(formato: FormatoModelo) {
  if (formato === 'xlsx') return baixarPlanilhaModelo();
  if (formato === 'csv') return modeloCsv();
  if (formato === 'docx') return modeloDocx();
  return modeloPdf();
}
