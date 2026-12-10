/**
 * Modelos da lista de alunos para importação, em vários formatos (Excel, Word, PDF e CSV).
 * Todos trazem um exemplo para cada situação que pode acontecer. As linhas de exemplo têm o
 * código começando com "EXEMPLO" e são ignoradas sozinhas na importação: basta escrever os
 * alunos de verdade logo abaixo (ou apagar os exemplos, tanto faz).
 */
import * as XLSX from 'xlsx';

export type FormatoModelo = 'xlsx' | 'csv' | 'docx' | 'pdf';

export const FORMATOS_MODELO: { formato: FormatoModelo; rotulo: string; detalhe: string }[] = [
  { formato: 'xlsx', rotulo: 'Excel', detalhe: '.xlsx · com exemplos e guia' },
  { formato: 'docx', rotulo: 'Word', detalhe: '.docx · tabela para preencher' },
  { formato: 'pdf', rotulo: 'PDF', detalhe: 'para imprimir e preencher' },
  { formato: 'csv', rotulo: 'CSV', detalhe: '.csv · abre em qualquer planilha' },
];

/** Linhas cujo código começa assim são exemplos do modelo e não são importadas. */
export const PREFIXO_EXEMPLO = 'EXEMPLO';
export const ehLinhaDeExemplo = (codigo: unknown) => String(codigo ?? '').trim().toUpperCase().startsWith(PREFIXO_EXEMPLO);

const NOME = 'Modelo_Importacao_AEE_Conecta';

// Títulos das colunas: são os mesmos que o sistema reconhece sozinho na importação.
const C = {
  codigo: 'Código do Aluno',
  nome: 'Nome do Aluno',
  escola: 'Escola',
  nasc: 'Data de Nascimento',
  idade: 'Idade',
  sexo: 'Sexo',
  turma: 'Turma',
  turno: 'Turno',
  ano: 'Ano do Ensino Médio',
  situacao: 'Situação Documental',
  cid: 'CID',
  processo: 'Nº Processo',
  precisaProf: 'Precisa Professor AEE',
  professor: 'Professor AEE',
  precisaAcomp: 'Precisa Acompanhante',
  temAcomp: 'Tem Acompanhante',
  acompanhante: 'Nome do Acompanhante',
  obs: 'Observações',
} as const;
type Coluna = keyof typeof C;

/** Excel e CSV: todas as colunas. */
const COLUNAS_COMPLETAS: Coluna[] = ['codigo', 'nome', 'escola', 'nasc', 'idade', 'sexo', 'turma', 'turno', 'ano', 'situacao', 'cid', 'processo', 'precisaProf', 'professor', 'precisaAcomp', 'temAcomp', 'acompanhante', 'obs'];
/** Word e PDF: as principais, para caber na folha deitada. */
const COLUNAS_PRINCIPAIS: Coluna[] = ['codigo', 'nome', 'escola', 'nasc', 'sexo', 'turno', 'ano', 'situacao', 'cid', 'precisaProf', 'professor', 'precisaAcomp', 'temAcomp', 'obs'];
const LARGURA: Record<Coluna, number> = {
  codigo: 8, nome: 14, escola: 11, nasc: 8, idade: 5, sexo: 4, turma: 6, turno: 6, ano: 6, situacao: 8, cid: 7, processo: 9,
  precisaProf: 8, professor: 11, precisaAcomp: 10, temAcomp: 9, acompanhante: 11, obs: 15,
};

type Exemplo = Partial<Record<Coluna, string>>;
const ESCOLA = 'EEEM Escola Exemplo';

/** Um exemplo para cada situação. A coluna Observações explica o caso. */
const EXEMPLOS: Exemplo[] = [
  { codigo: 'EXEMPLO-01', nome: 'Aluno Exemplo Um', escola: ESCOLA, nasc: '15/04/2010', sexo: 'M', turma: '1A', turno: 'Manhã', ano: '1º Ano', situacao: 'Com Laudo', cid: 'F84.0', processo: 'PROC-2026/0001', precisaProf: 'Sim', professor: 'Profª. Ana Exemplo', precisaAcomp: 'Não', temAcomp: 'Não precisa',
    obs: 'EXEMPLO – Atendimento completo (verde): tem laudo e professor de AEE; não precisa de acompanhante.' },
  { codigo: 'EXEMPLO-02', nome: 'Aluna Exemplo Dois', escola: ESCOLA, nasc: '22/09/2009', sexo: 'F', turma: '2B', turno: 'Tarde', ano: '2º Ano', situacao: 'Com Laudo', cid: 'F90.0', precisaProf: 'Sim', professor: '', precisaAcomp: 'Não', temAcomp: 'Não precisa',
    obs: 'EXEMPLO – Falta professor de AEE: precisa (Sim), mas a coluna Professor AEE fica em branco.' },
  { codigo: 'EXEMPLO-03', nome: 'Aluno Exemplo Três', escola: ESCOLA, nasc: '03/01/2008', sexo: 'M', turma: '3A', turno: 'Manhã', ano: '3º Ano', situacao: 'Com Laudo', cid: 'G80', precisaProf: 'Sim', professor: 'Profª. Ana Exemplo', precisaAcomp: 'Sim', temAcomp: 'Não, está faltando',
    obs: 'EXEMPLO – Falta acompanhante: precisa de acompanhante (Sim), mas ainda não tem.' },
  { codigo: 'EXEMPLO-04', nome: 'Aluna Exemplo Quatro', escola: ESCOLA, nasc: '10/06/2009', sexo: 'F', turma: '2A', turno: 'Tarde', ano: '2º Ano', situacao: 'Com Laudo', cid: 'F72', precisaProf: 'Sim', professor: '', precisaAcomp: 'Sim', temAcomp: 'Não, está faltando',
    obs: 'EXEMPLO – Falta professor E acompanhante (vermelho): precisa dos dois e não tem nenhum.' },
  { codigo: 'EXEMPLO-05', nome: 'Aluno Exemplo Cinco', escola: ESCOLA, nasc: '28/02/2010', sexo: 'M', turma: '1B', turno: 'Manhã', ano: '1º Ano', situacao: 'Com Laudo', cid: 'Q90', precisaProf: 'Sim', professor: 'Prof. Bruno Exemplo', precisaAcomp: 'Sim', temAcomp: 'Sim', acompanhante: 'Carla Exemplo',
    obs: 'EXEMPLO – Tem acompanhante: marque Sim em Tem Acompanhante (o nome é opcional).' },
  { codigo: 'EXEMPLO-06', nome: 'Aluna Exemplo Seis', escola: ESCOLA, nasc: '19/11/2008', sexo: 'F', turma: '3B', turno: 'Noite', ano: '3º Ano', situacao: 'Com Laudo', cid: 'F84.0, F90.0', precisaProf: 'Sim', professor: 'Prof. Bruno Exemplo', precisaAcomp: 'Não', temAcomp: 'Não precisa',
    obs: 'EXEMPLO – Mais de um CID: escreva todos na mesma célula, separados por vírgula.' },
  { codigo: 'EXEMPLO-07', nome: 'Aluno Exemplo Sete', escola: ESCOLA, nasc: '05/08/2009', sexo: 'M', turma: '2A', turno: 'Manhã', ano: '2º Ano', situacao: 'Estudo de Caso', cid: '', precisaProf: 'Sim', professor: 'Profª. Ana Exemplo', precisaAcomp: 'Não', temAcomp: 'Não precisa',
    obs: 'EXEMPLO – Ainda sem laudo, com estudo de caso: Situação = Estudo de Caso e o CID pode ficar em branco.' },
  { codigo: 'EXEMPLO-08', nome: 'Aluna Exemplo Oito', escola: ESCOLA, nasc: '12/03/2010', sexo: 'F', turma: '1A', turno: 'Tarde', ano: '1º Ano', situacao: 'Sem Laudo', cid: '', precisaProf: 'Sim', professor: '', precisaAcomp: 'Não', temAcomp: 'Não precisa',
    obs: 'EXEMPLO – Sem laudo e sem estudo de caso ainda (aguardando avaliação).' },
  { codigo: 'EXEMPLO-09', nome: 'Aluno Exemplo Nove', escola: ESCOLA, nasc: '30/07/2008', sexo: 'M', turma: '3A', turno: 'Manhã', ano: '3º Ano', situacao: 'Com Laudo', cid: 'H54', precisaProf: 'Não', professor: '', precisaAcomp: 'Não', temAcomp: 'Não precisa',
    obs: 'EXEMPLO – Não precisa de atendimento agora (cinza): Não nas duas colunas de Precisa.' },
  { codigo: 'EXEMPLO-10', nome: 'Aluna Exemplo Dez', escola: ESCOLA, nasc: '', idade: '17', sexo: 'F', turma: 'Integral 2', turno: 'Integral', ano: '2º Ano', situacao: 'Com Laudo', cid: 'F70', precisaProf: 'Sim', professor: 'Profª. Ana Exemplo', precisaAcomp: 'Não', temAcomp: 'Não precisa',
    obs: 'EXEMPLO – Sem data de nascimento: deixe a data em branco e informe só a Idade.' },
];

/** Guia de preenchimento: o que vai em cada coluna. */
const GUIA: [string, string][] = [
  [C.codigo, 'Matrícula ou código do aluno. Serve para atualizar o mesmo aluno numa próxima importação, sem duplicar. Linhas com código começando em EXEMPLO são ignoradas.'],
  [C.nome, 'Obrigatório. Nome completo do estudante.'],
  [C.escola, 'Só para o Núcleo da DRE. Usuários de escola podem deixar em branco: os alunos entram na escola de quem importa.'],
  [C.nasc, 'Dia/mês/ano (ex.: 15/04/2010). Se não souber, deixe em branco e preencha a Idade.'],
  [C.idade, 'Só números (ex.: 16). Use quando não tiver a data de nascimento.'],
  [C.sexo, 'M ou F.'],
  [C.turma, 'Nome da turma como a escola usa (ex.: 1A, 301-N). Turma nova é criada sozinha.'],
  [C.turno, 'Manhã, Tarde, Noite ou Integral.'],
  [C.ano, '1º Ano, 2º Ano ou 3º Ano (também aceita 1ª série, 2, III...).'],
  [C.situacao, 'Com Laudo, Estudo de Caso ou Sem Laudo.'],
  [C.cid, 'Um ou mais códigos, separados por vírgula (ex.: F84.0, F90.0). Pode ficar em branco se não tiver laudo.'],
  [C.processo, 'Opcional. Número do processo na SEDUC.'],
  [C.precisaProf, 'Sim ou Não. Em branco conta como Sim.'],
  [C.professor, 'Nome do(a) professor(a) de AEE que atende. Em branco = falta professor. Se quem importa é o professor, pode deixar em branco: o aluno fica com ele(a).'],
  [C.precisaAcomp, 'Sim ou Não. Em branco conta como Não.'],
  [C.temAcomp, 'Sim (tem), Não, está faltando, ou Não precisa.'],
  [C.acompanhante, 'Opcional. Nome do acompanhante, se tiver.'],
  [C.obs, 'Opcional. Qualquer informação útil sobre o aluno.'],
];

const ORIENTACAO = 'Os exemplos (código EXEMPLO-01 a EXEMPLO-10) mostram cada situação e são ignorados na importação: escreva os seus alunos logo abaixo deles. '
  + 'Situação Documental: Com Laudo, Estudo de Caso ou Sem Laudo. Turno: Manhã, Tarde, Noite ou Integral. Ano: 1º, 2º ou 3º Ano. '
  + 'CID: mais de um separado por vírgula. Precisa/Tem: Sim ou Não. Usuário de escola pode deixar a coluna Escola em branco.';

const linha = (ex: Exemplo, colunas: Coluna[]) => colunas.map(c => ex[c] ?? '');
const titulos = (colunas: Coluna[]) => colunas.map(c => C[c]);

function baixar(blob: Blob, nome: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = nome;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function modeloXlsx() {
  const wb = XLSX.utils.book_new();
  const lista = XLSX.utils.aoa_to_sheet([titulos(COLUNAS_COMPLETAS), ...EXEMPLOS.map(e => linha(e, COLUNAS_COMPLETAS))]);
  lista['!cols'] = COLUNAS_COMPLETAS.map(c => ({ wch: Math.max(C[c].length + 2, LARGURA[c] * 2) }));
  lista['!cols'][COLUNAS_COMPLETAS.indexOf('obs')] = { wch: 70 };
  XLSX.utils.book_append_sheet(wb, lista, 'Lista de Alunos');
  const guia = XLSX.utils.aoa_to_sheet([['Coluna', 'O que colocar'], ...GUIA]);
  guia['!cols'] = [{ wch: 24 }, { wch: 110 }];
  XLSX.utils.book_append_sheet(wb, guia, 'Como preencher');
  XLSX.writeFile(wb, `${NOME}.xlsx`);
}

function modeloCsv() {
  const ws = XLSX.utils.aoa_to_sheet([titulos(COLUNAS_COMPLETAS), ...EXEMPLOS.map(e => linha(e, COLUNAS_COMPLETAS))]);
  const csv = XLSX.utils.sheet_to_csv(ws, { FS: ';' });
  baixar(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }), `${NOME}.csv`);
}

const LINHAS_EM_BRANCO = 8;

async function modeloDocx() {
  const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, PageOrientation } = await import('docx');
  const cols = COLUNAS_PRINCIPAIS;
  const total = cols.reduce((a, c) => a + LARGURA[c], 0);
  const celula = (texto: string, i: number, tipo: 'titulo' | 'exemplo' | 'branco') => new TableCell({
    width: { size: Math.round((LARGURA[cols[i]] / total) * 5000), type: WidthType.PERCENTAGE },
    shading: tipo === 'titulo' ? { fill: 'DCEBF7' } : tipo === 'exemplo' ? { fill: 'F3F4F6' } : undefined,
    margins: { top: 30, bottom: 30, left: 50, right: 50 },
    children: [new Paragraph({ children: [new TextRun({ text: texto, bold: tipo === 'titulo', italics: tipo === 'exemplo', size: 13, font: 'Arial', color: tipo === 'exemplo' ? '555555' : undefined })] })],
  });
  const linhas = [
    new TableRow({ tableHeader: true, children: titulos(cols).map((c, i) => celula(c, i, 'titulo')) }),
    ...EXEMPLOS.map(e => new TableRow({ children: linha(e, cols).map((c, i) => celula(c, i, 'exemplo')) })),
    ...Array.from({ length: LINHAS_EM_BRANCO }, () => new TableRow({ height: { value: 420, rule: 'atLeast' as any }, children: cols.map((_, i) => celula('', i, 'branco')) })),
  ];
  const p = (texto: string, opts: { bold?: boolean; size?: number; color?: string; after?: number } = {}) =>
    new Paragraph({ spacing: { after: opts.after ?? 60 }, children: [new TextRun({ text: texto, bold: opts.bold, size: opts.size ?? 16, font: 'Arial', color: opts.color })] });
  const doc = new Document({
    sections: [{
      properties: { page: { size: { orientation: PageOrientation.LANDSCAPE }, margin: { top: 640, bottom: 640, left: 500, right: 500 } } },
      children: [
        p('Lista de Alunos da Educação Especial — modelo para importação (AEE Conecta)', { bold: true, size: 24 }),
        p(ORIENTACAO, { color: '555555', after: 160 }),
        new Table({ width: { size: 5000, type: WidthType.PERCENTAGE }, rows: linhas }),
        p('', { after: 200 }),
        p('Como preencher cada coluna', { bold: true, size: 20, after: 100 }),
        ...GUIA.map(([coluna, texto]) => new Paragraph({ spacing: { after: 40 }, children: [
          new TextRun({ text: `${coluna}: `, bold: true, size: 16, font: 'Arial' }),
          new TextRun({ text: texto, size: 16, font: 'Arial' }),
        ] })),
      ],
    }],
  });
  baixar(await Packer.toBlob(doc), `${NOME}.docx`);
}

async function modeloPdf() {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const cols = COLUNAS_PRINCIPAIS;
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const largura = pdf.internal.pageSize.getWidth() - 48;
  const total = cols.reduce((a, c) => a + LARGURA[c], 0);
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(12);
  pdf.text('Lista de Alunos da Educação Especial - modelo para importação (AEE Conecta)', 24, 30);
  pdf.setFont('helvetica', 'normal'); pdf.setFontSize(7.5); pdf.setTextColor(90);
  const orient = pdf.splitTextToSize(ORIENTACAO, largura);
  pdf.text(orient, 24, 44);
  autoTable(pdf, {
    startY: 48 + orient.length * 9,
    margin: { left: 24, right: 24 },
    head: [titulos(cols)],
    body: [...EXEMPLOS.map(e => linha(e, cols)), ...Array.from({ length: LINHAS_EM_BRANCO }, () => cols.map(() => ''))],
    theme: 'grid',
    styles: { font: 'helvetica', fontSize: 6.3, cellPadding: 3, minCellHeight: 18, textColor: 20, lineColor: 160, lineWidth: 0.5, overflow: 'linebreak' },
    headStyles: { fillColor: [220, 235, 247], textColor: 20, fontStyle: 'bold' },
    didParseCell: (d: any) => { if (d.section === 'body' && d.row.index < EXEMPLOS.length) { d.cell.styles.fillColor = [243, 244, 246]; d.cell.styles.textColor = 85; d.cell.styles.fontStyle = 'italic'; } },
    columnStyles: Object.fromEntries(cols.map((c, i) => [i, { cellWidth: (LARGURA[c] / total) * largura }])),
  });
  pdf.addPage();
  pdf.setTextColor(20); pdf.setFont('helvetica', 'bold'); pdf.setFontSize(12);
  pdf.text('Como preencher cada coluna', 24, 34);
  let y = 54;
  pdf.setFontSize(9);
  for (const [coluna, texto] of GUIA) {
    pdf.setFont('helvetica', 'bold'); pdf.text(`${coluna}:`, 24, y);
    pdf.setFont('helvetica', 'normal');
    const t = pdf.splitTextToSize(texto, largura - 150);
    pdf.text(t, 170, y);
    y += Math.max(1, t.length) * 11 + 6;
  }
  baixar(pdf.output('blob'), `${NOME}.pdf`);
}

export async function baixarModelo(formato: FormatoModelo) {
  if (formato === 'xlsx') return modeloXlsx();
  if (formato === 'csv') return modeloCsv();
  if (formato === 'docx') return modeloDocx();
  return modeloPdf();
}
