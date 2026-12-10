import { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, AlignmentType, BorderStyle } from 'docx';
import { Oficio, AlunoComStatus, Escola } from '../../types';
import { ROTULOS_SITUACAO_DOC } from '../status';

/**
 * Quem emite o ofício:
 *  - Núcleo de Educação Especial da DRE Altamira → envia à SEDUC/DEEI (Belém);
 *  - Escola → envia ao Núcleo da DRE Altamira.
 * A numeração é separada: cada escola tem a sua sequência anual, e o Núcleo tem a dele.
 */
export interface RemetenteOficio {
  tipo: 'nucleo' | 'escola';
  /** Linhas do timbre (a última aparece em destaque) */
  timbre: string[];
  /** Sigla que vai no número do ofício */
  sigla: string;
  /** Cidade de onde o ofício é emitido (local e data) */
  cidade: string;
  /** Cidade do destinatário */
  cidadeDestino: string;
  /** Destinatário padrão sugerido no formulário */
  destinatarioPadrao: string;
  /** Linhas abaixo do nome de quem assina */
  assinatura: string[];
  /** Quem responde a este ofício (para os textos da tela) */
  respondente: string;
}

export const DESTINATARIO_SEDUC = 'SEDUC/DEEI — Diretoria de Educação Especial Inclusiva';
export const DESTINATARIO_DRE = 'DRE Altamira — Núcleo de Educação Especial (NEE)';

export function remetenteDoOficio(oficio: Pick<Oficio, 'escola_id'> | null | undefined, escola?: Escola | null): RemetenteOficio {
  if (oficio?.escola_id && escola) {
    const cidade = String(escola.municipio || 'Altamira');
    return {
      tipo: 'escola',
      timbre: [
        'GOVERNO DO ESTADO DO PARÁ',
        'SECRETARIA DE ESTADO DE EDUCAÇÃO — SEDUC',
        'DIRETORIA REGIONAL DE ENSINO — DRE ALTAMIRA',
        escola.nome.toUpperCase(),
      ],
      sigla: escola.nome.toUpperCase(),
      cidade,
      cidadeDestino: 'Altamira - PA',
      destinatarioPadrao: DESTINATARIO_DRE,
      assinatura: [escola.nome, `${cidade} - PA`],
      respondente: 'DRE Altamira',
    };
  }
  return {
    tipo: 'nucleo',
    timbre: [
      'GOVERNO DO ESTADO DO PARÁ',
      'SECRETARIA DE ESTADO DE EDUCAÇÃO — SEDUC',
      'DIRETORIA REGIONAL DE ENSINO — DRE ALTAMIRA',
      'NÚCLEO DE EDUCAÇÃO ESPECIAL (NEE)',
    ],
    sigla: 'NEE/DRE ALTAMIRA',
    cidade: 'Altamira',
    cidadeDestino: 'Belém - PA',
    destinatarioPadrao: DESTINATARIO_SEDUC,
    assinatura: ['Diretoria Regional de Ensino — DRE Altamira', 'SEDUC — Secretaria de Estado de Educação do Pará'],
    respondente: 'SEDUC/DEEI',
  };
}

export function formatarNumeroOficio(numero: number, ano: number, sigla = 'NEE/DRE ALTAMIRA'): string {
  const numPad = String(numero).padStart(3, '0');
  return `Ofício nº ${numPad}/${ano} – ${sigla}`;
}

export function formatarDataExtenso(dataStr?: string, cidade = 'Altamira'): string {
  const data = dataStr ? new Date(dataStr) : new Date();
  const meses = [
    'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
    'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'
  ];
  const dia = data.getDate();
  const mes = meses[data.getMonth()];
  const ano = data.getFullYear();
  return `${cidade} - PA, ${dia} de ${mes} de ${ano}.`;
}

/**
 * Monta o texto padrão de corpo de ofício para determinada demanda
 */
export function gerarTextoPadraoOficio(tipoDemanda: string, nomeEscola?: string, remetente: 'nucleo' | 'escola' = 'nucleo'): string {
  if (remetente === 'escola') return gerarTextoPadraoOficioEscola(tipoDemanda, nomeEscola);
  const escolaRef = nomeEscola ? `na unidade escolar ${nomeEscola}` : 'nas unidades escolares da regional';
  
  if (tipoDemanda === 'sem_professor') {
    return `Cumprimentando-o cordialmente, dirigimo-nos a Vossa Senhoria por meio deste Núcleo de Educação Especial da Diretoria Regional de Ensino de Altamira (DRE Altamira) com a finalidade de solicitar a imediata lotação de Professor(a) com habilitação em Atendimento Educacional Especializado (AEE) para atender aos estudantes matriculados ${escolaRef}.\n\nRessaltamos que os estudantes listados no quadro anexo possuem necessidades específicas devidamente comprovadas e a ausência do profissional de AEE compromete gravemente a garantia do direito fundamental à educação inclusiva e as adaptações curriculares necessárias.`;
  }

  if (tipoDemanda === 'sem_acompanhante') {
    return `Ao cumprimentá-lo cordialmente, servimo-nos do presente para solicitar, em caráter de urgência, a designação e contratação de profissional de Apoio Escolar / Acompanhante Especializado para prestar suporte individualizado aos estudantes ${escolaRef}.\n\nOs alunos em questão demandam auxílio contínuo para locomoção, higiene, alimentação e mediação pedagógica em sala de aula comum, conforme laudos médicos e relatórios pedagógicos anexos aos respectivos processos administrativos.`;
  }

  if (tipoDemanda === 'contrato_pendente') {
    return `Dirigimo-nos a Vossa Senhoria para requerer a célere regularização da situação funcional e contratual dos profissionais acompanhantes atuantes junto aos educandos da Educação Especial ${escolaRef}.\n\nA continuidade do atendimento especializado e a segurança jurídica de nossa rede pública estadual dependem da rápida formalização dos referidos contratos ou aditivos.`;
  }

  return `Cumprimentando-o cordialmente, dirigimo-nos a Vossa Senhoria por meio deste Núcleo de Educação Especial da DRE Altamira para encaminhar o relatório consolidado de demandas e pendências de atendimento aos estudantes da Educação Especial, solicitando providências tempestivas por parte desta Secretaria de Estado de Educação.`;
}

/** Textos padrão quando quem escreve é a escola, dirigindo-se ao Núcleo da DRE Altamira. */
function gerarTextoPadraoOficioEscola(tipoDemanda: string, nomeEscola?: string): string {
  const escola = nomeEscola ? `a ${nomeEscola}` : 'esta unidade escolar';
  if (tipoDemanda === 'sem_professor') {
    return `Cumprimentando-o cordialmente, ${escola} vem, por meio deste, solicitar ao Núcleo de Educação Especial da Diretoria Regional de Ensino de Altamira (DRE Altamira) providências para a lotação de Professor(a) com habilitação em Atendimento Educacional Especializado (AEE) para atender aos estudantes matriculados nesta escola.\n\nOs estudantes relacionados no quadro abaixo possuem necessidades específicas e, sem o profissional de AEE, ficam prejudicados o atendimento especializado e as adaptações curriculares de que necessitam.`;
  }
  if (tipoDemanda === 'sem_acompanhante') {
    return `Cumprimentando-o cordialmente, ${escola} vem, por meio deste, solicitar ao Núcleo de Educação Especial da DRE Altamira a designação de profissional de Apoio Escolar / Acompanhante Especializado para os estudantes relacionados abaixo.\n\nOs alunos demandam auxílio contínuo para locomoção, higiene, alimentação e mediação pedagógica em sala de aula comum, conforme laudos e relatórios pedagógicos arquivados na escola.`;
  }
  if (tipoDemanda === 'contrato_pendente') {
    return `Cumprimentando-o cordialmente, ${escola} vem, por meio deste, solicitar ao Núcleo de Educação Especial da DRE Altamira apoio para a regularização da situação contratual dos acompanhantes que atuam junto aos estudantes da Educação Especial desta unidade.`;
  }
  return `Cumprimentando-o cordialmente, ${escola} vem, por meio deste, encaminhar ao Núcleo de Educação Especial da DRE Altamira a relação de demandas e pendências de atendimento aos estudantes da Educação Especial desta unidade, solicitando as providências cabíveis.`;
}

/**
 * Gera arquivo DOCX formatado para download
 */
export async function gerarOficioDOCX(oficio: Oficio, alunosAfetados: AlunoComStatus[], escola?: Escola | null): Promise<Blob> {
  const rem = remetenteDoOficio(oficio, escola);
  const numeroFormatado = formatarNumeroOficio(oficio.numero, oficio.ano, rem.sigla);
  const dataExtenso = formatarDataExtenso(oficio.emitido_em, rem.cidade);

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: 1440, // 2.5cm
              bottom: 1440,
              left: 1700, // 3cm
              right: 1134, // 2cm
            },
          },
        },
        children: [
          // Cabeçalho Institucional
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              ...rem.timbre.map((linha, i) => new TextRun({
                text: linha,
                break: i === 0 ? undefined : 1,
                bold: true,
                size: i === 0 ? 22 : i === 1 ? 20 : 18,
                color: i === rem.timbre.length - 1 ? '0284c7' : undefined,
              })),
            ],
            spacing: { after: 400 },
          }),

          // Numeração e Local/Data
          new Paragraph({
            children: [
              new TextRun({ text: numeroFormatado, bold: true, size: 22 }),
            ],
            spacing: { after: 150 },
          }),
          new Paragraph({
            children: [
              new TextRun({ text: dataExtenso, size: 20, italics: true }),
            ],
            spacing: { after: 400 },
          }),

          // Destinatário
          new Paragraph({
            children: [
              new TextRun({ text: 'A Sua Senhoria', size: 20 }),
              new TextRun({ text: oficio.destinatario, break: 1, bold: true, size: 20 }),
              new TextRun({ text: rem.cidadeDestino, break: 1, size: 20 }),
            ],
            spacing: { after: 300 },
          }),

          // Assunto
          new Paragraph({
            children: [
              new TextRun({ text: 'Assunto: ', bold: true, size: 20 }),
              new TextRun({ text: oficio.assunto, size: 20 }),
            ],
            spacing: { after: 300 },
          }),

          // Corpo do Ofício
          ...oficio.corpo.split('\n\n').map(paragrafo => 
            new Paragraph({
              children: [new TextRun({ text: `    ${paragrafo}`, size: 21 })],
              spacing: { after: 200, line: 360 },
              alignment: AlignmentType.JUSTIFIED,
            })
          ),

          // Tabela de Alunos Afetados (se houver)
          new Paragraph({
            children: [
              new TextRun({ text: 'Relação de Alunos Abrangidos pela Solicitação:', bold: true, size: 20 }),
            ],
            spacing: { before: 200, after: 150 },
          }),

          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [
              new TableRow({
                children: [
                  new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Código', bold: true, size: 18 })] })] }),
                  new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Estudante', bold: true, size: 18 })] })] }),
                  new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Escola / Turma', bold: true, size: 18 })] })] }),
                  new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'CID / Situação', bold: true, size: 18 })] })] }),
                  new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Nº Processo', bold: true, size: 18 })] })] }),
                ],
              }),
              ...alunosAfetados.map(a => new TableRow({
                children: [
                  new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: a.codigo, size: 17 })] })] }),
                  new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: a.nome, bold: true, size: 17 })] })] }),
                  new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: a.escola_nome, size: 16 }), new TextRun({ text: a.turma_nome || '-', size: 16, break: 1 })] })] }),
                  new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: `${a.cid || 'S/ CID'} (${ROTULOS_SITUACAO_DOC[a.situacao_doc] || a.situacao_doc})`, size: 16 })] })] }),
                  new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: a.numero_processo || '-', size: 16 })] })] }),
                ],
              })),
            ],
          }),

          // Fecho e Assinatura
          new Paragraph({
            children: [new TextRun({ text: 'Atenciosamente,', size: 20 })],
            spacing: { before: 400, after: 800 },
          }),

          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              new TextRun({ text: '_____________________________________________________', color: '94a3b8' }),
              new TextRun({ text: oficio.criado_por_nome || (rem.tipo === 'escola' ? 'Direção da Escola' : 'Diretor do Núcleo de Educação Especial'), break: 1, bold: true, size: 20 }),
              new TextRun({ text: rem.assinatura[0], break: 1, size: 18 }),
              new TextRun({ text: rem.assinatura[1], break: 1, size: 16, italics: true }),
            ],
            spacing: { after: 200 },
          }),
        ],
      },
    ],
  });

  return await Packer.toBlob(doc);
}
