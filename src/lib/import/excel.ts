import { normalizarAno, rotuloAno } from '../anoEnsino';
import { extrairCidsDeTexto } from '../cid';
import { normalizarTurno, ROTULO_TURNO_CURTO } from '../turno';
import * as XLSX from 'xlsx';
import { lerArquivoImportacao } from './lerArquivoImportacao';
import { Aluno, Escola, Turma, Profissional, SituacaoDoc, SexoTipo } from '../../types';

export interface ColumnMapping {
  codigo: string;
  nome: string;
  escola_nome: string;
  data_nascimento: string;
  idade: string;
  sexo: string;
  turma: string;
  turno: string;
  ciclo: string;
  serie: string;
  situacao_doc: string;
  cid: string;
  numero_processo: string;
  contrato_acompanhante: string;
  necessita_professor: string;
  necessita_acompanhante: string;
  professor_aee: string;
  acompanhante: string;
  observacoes: string;
}

export interface ParsedRow {
  raw: Record<string, any>;
  normalized: Partial<Aluno> & {
    escola_nome?: string;
    turma_nome?: string;
    professor_nome?: string;
    acompanhante_nome?: string;
  };
  errors: string[];
  warnings: string[];
  valida: boolean;
}

/** Lê o arquivo da importação (planilhas, CSV/TXT, HTML e tabelas de Word/LibreOffice). */
export function parseExcelFile(file: File): Promise<{ sheetNames: string[]; rows: Record<string, any>[]; origem?: string }> {
  return lerArquivoImportacao(file);
}

// Normalizadores
export function normalizarNome(val: any): string {
  if (!val) return '';
  const str = String(val).trim();
  return str
    .toLowerCase()
    .split(' ')
    .filter(Boolean)
    .map(p => {
      const prep = ['de', 'da', 'do', 'dos', 'das', 'e'];
      if (prep.includes(p)) return p;
      return p.charAt(0).toUpperCase() + p.slice(1);
    })
    .join(' ');
}

export function normalizarSexo(val: any): SexoTipo | undefined {
  if (!val) return undefined;
  const s = String(val).trim().toUpperCase();
  if (s.startsWith('M') || s === 'MASCULINO') return 'M';
  if (s.startsWith('F') || s === 'FEMININO') return 'F';
  return undefined;
}

/** Ano do Ensino Médio (1º, 2º ou 3º). Mantém o nome antigo para não quebrar quem importa esta função. */
export function normalizarCiclo(val: any): 1 | 2 | 3 | undefined {
  return normalizarAno(val);
}

export function normalizarBoolean(val: any, defaultVal = false): boolean {
  if (val === undefined || val === null || val === '') return defaultVal;
  if (typeof val === 'boolean') return val;
  const s = String(val).trim().toLowerCase();
  if (['sim', 's', 'true', '1', 'positivo', 'yes', 'y'].includes(s)) return true;
  if (['não', 'nao', 'n', 'false', '0', 'negativo', 'no'].includes(s)) return false;
  return defaultVal;
}

export function normalizarData(val: any): string | undefined {
  if (!val) return undefined;
  if (val instanceof Date) {
    if (isNaN(val.getTime())) return undefined;
    // arredonda para o dia mais próximo: evita a data "voltar um dia" por causa do fuso horário (UTC-3)
    return new Date(Math.round(val.getTime() / 864e5) * 864e5).toISOString().split('T')[0];
  }
  const str = String(val).trim();
  // Formato DD/MM/AAAA
  const matchBR = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (matchBR) {
    const dia = matchBR[1].padStart(2, '0');
    const mes = matchBR[2].padStart(2, '0');
    const ano = matchBR[3];
    return `${ano}-${mes}-${dia}`;
  }
  // Formato AAAA-MM-DD
  const matchISO = str.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
  if (matchISO) {
    const ano = matchISO[1];
    const mes = matchISO[2].padStart(2, '0');
    const dia = matchISO[3].padStart(2, '0');
    return `${ano}-${mes}-${dia}`;
  }
  return undefined;
}

export function normalizarSituacaoDoc(val: any): SituacaoDoc {
  if (!val) return 'sem_laudo';
  const s = String(val).trim().toLowerCase();
  if (s.includes('estudo') || s.includes('caso')) return 'estudo_de_caso';
  if (s.includes('com laudo') || s.includes('laudo') || s === 'sim') return 'com_laudo';
  return 'sem_laudo';
}

/** Um ou mais CIDs: "F84.0 / F90" ou "F84.0 e F90 (TDAH)" viram "F84.0, F90". */
export function normalizarCid(val: any): string {
  if (!val) return '';
  return extrairCidsDeTexto(val);
}

/**
 * Mapeamento inteligente de colunas a partir dos cabeçalhos encontrados na planilha
 */
export function detectarMapeamentoAutomatico(headers: string[]): ColumnMapping {
  // compara PALAVRAS INTEIRAS (ex.: "id" não casa dentro de "CID"); termo terminado em "*" aceita prefixo
  const norm = (h: string) => ' ' + h.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
  const casa = (h: string, termo: string) => termo.endsWith('*')
    ? new RegExp(' ' + termo.slice(0, -1)).test(norm(h))
    : norm(h).includes(' ' + termo + ' ');
  const usados = new Set<string>();
  const achar = (termos: string[], excluir: string[] = []) => {
    for (const termo of termos) { // a ordem dos termos é a prioridade
      const h = headers.find(x => !usados.has(x) && casa(x, termo) && !excluir.some(e => casa(x, e)));
      if (h) { usados.add(h); return h; }
    }
    return '';
  };
  const NEG = ['necessita', 'precisa', 'tem', 'contrato', 'possui'];

  // campos mais específicos primeiro, para não "roubarem" colunas uns dos outros
  const necessita_professor = achar(['necessita prof aee', 'necessita professor aee', 'necessita aee', 'precisa aee', 'precisa professor', 'necessita professor']);
  const necessita_acompanhante = achar(['necessita acomp', 'necessita acompanhante', 'precisa acompanhante', 'necessita cuidador', 'precisa cuidador']);
  const contrato_acompanhante = achar(['tem acompanhante', 'tem acomp', 'tem acomp*', 'contrato acompanhante', 'contrato acomp', 'contrato']);
  const professor_aee = achar(['professor a de aee', 'professor de aee', 'professor aee', 'prof aee', 'docente aee', 'professor'], NEG);
  const acompanhante = achar(['acompanhante', 'cuidador', 'mediador'], NEG);
  const data_nascimento = achar(['data de nascimento', 'data nascimento', 'data nasc', 'dt nasc', 'nascimento', 'nasc*', 'd n']);
  const numero_processo = achar(['n do processo', 'numero do processo', 'processo', 'protocolo']);
  const cid = achar(['cid', 'cid 10', 'cid10', 'diagnostico']);
  const nome = achar(['nome do aluno', 'nome do estudante', 'nome aluno', 'nome completo', 'aluno', 'estudante', 'nome'], ['escola', 'mae', 'pai', 'responsavel', 'professor', 'acompanhante', 'cuidador', 'turma']);
  const codigo = achar(['codigo do aluno', 'codigo aluno', 'codigo', 'cod', 'matricula', 'id'], ['escola', 'turma', 'inep']);
  const escola_nome = achar(['escola', 'unidade escolar', 'unidade', 'colegio']);
  const idade = achar(['idade', 'anos']);
  const sexo = achar(['sexo', 'genero']);
  const turno = achar(['turno que estuda', 'turno do aluno', 'turno', 'periodo']);
  const turma = achar(['turma', 'classe', 'sala']);
  // Ano do Ensino Médio: aceita "Ano", "Série", "Ano/Série", "Ciclo" (mas não "Ano letivo" nem datas)
  const ciclo = achar(['ano do ensino medio', 'ano ensino medio', 'ano em', 'ciclo', 'ano escolar', 'ano serie', 'serie', 'ano'], ['letivo', 'nascimento', 'nasc*', 'data', 'idade']);
  const serie = achar(['serie', 'ano escolar', 'ano serie', 'etapa']);
  const situacao_doc = achar(['situacao documental', 'situacao', 'documental', 'laudo', 'condicao'], ['contrato']);
  const observacoes = achar(['observac*', 'obs', 'detalhes']);

  return {
    codigo, nome, escola_nome, data_nascimento, idade, sexo, turma, turno, ciclo, serie, situacao_doc, cid,
    numero_processo, contrato_acompanhante, necessita_professor, necessita_acompanhante, professor_aee, acompanhante, observacoes,
  };
}

/**
 * Validação linha a linha com mapeamento
 */
/**
 * @param escolaFixa usuário de escola: todos os alunos vão para a escola dele (a coluna Escola é ignorada)
 */
export function validarLinha(row: Record<string, any>, mapping: ColumnMapping, escolasExistentes: Escola[], escolaFixa?: Escola | null): ParsedRow {
  const errors: string[] = [];
  const warnings: string[] = [];

  const getVal = (key: keyof ColumnMapping) => {
    const colName = mapping[key];
    return colName ? row[colName] : undefined;
  };

  const nome = normalizarNome(getVal('nome'));
  if (!nome || nome.length < 3) {
    errors.push('Nome do aluno é obrigatório (mínimo 3 caracteres)');
  }

  const codigo = String(getVal('codigo') || '').trim() || `ALU-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;

  let escolaNome = String(getVal('escola_nome') || '').trim();
  let escolaId = '';
  if (escolaFixa) {
    escolaId = escolaFixa.id;
    escolaNome = escolaFixa.nome;
  } else if (escolaNome) {
    const match = escolasExistentes.find(e => 
      e.nome.toLowerCase().includes(escolaNome.toLowerCase()) ||
      escolaNome.toLowerCase().includes(e.nome.toLowerCase()) ||
      e.codigo.toLowerCase() === escolaNome.toLowerCase()
    );
    if (match) {
      escolaId = match.id;
    } else {
      warnings.push(`Escola "${escolaNome}" não encontrada no cadastro atual. Será criada automaticamente se confirmada.`);
    }
  } else {
    errors.push('Escola não informada');
  }

  const dataNascimento = normalizarData(getVal('data_nascimento'));
  const idadeInformada = getVal('idade') ? parseInt(String(getVal('idade')), 10) : undefined;

  const situacao_doc = normalizarSituacaoDoc(getVal('situacao_doc'));
  const cid = normalizarCid(getVal('cid'));
  const numeroProcesso = String(getVal('numero_processo') || '').trim();
  const contratoAcompanhante = normalizarBoolean(getVal('contrato_acompanhante'), false);

  const necessitaProfessor = normalizarBoolean(getVal('necessita_professor'), true);
  const necessitaAcompanhante = normalizarBoolean(getVal('necessita_acompanhante'), false);

  const professorNome = normalizarNome(getVal('professor_aee'));
  const acompanhanteNome = normalizarNome(getVal('acompanhante'));

  if (situacao_doc === 'com_laudo' && !cid) {
    warnings.push('Aluno marcado com laudo sem CID preenchido');
  }

  return {
    raw: row,
    normalized: {
      codigo,
      nome,
      escola_id: escolaId,
      escola_nome: escolaNome,
      data_nascimento: dataNascimento,
      idade_informada: isNaN(Number(idadeInformada)) ? undefined : idadeInformada,
      sexo: normalizarSexo(getVal('sexo')),
      turma_nome: String(getVal('turma') || '').trim(),
      turno: normalizarTurno(getVal('turno')),
      ciclo: normalizarCiclo(getVal('ciclo')) ?? normalizarCiclo(getVal('serie')),
      serie: String(getVal('serie') || '').trim(),
      situacao_doc,
      cid,
      numero_processo: numeroProcesso,
      contrato_acompanhante: contratoAcompanhante,
      necessita_professor_aee: necessitaProfessor,
      necessita_acompanhante: necessitaAcompanhante,
      professor_nome: professorNome,
      acompanhante_nome: acompanhanteNome,
      observacoes: String(getVal('observacoes') || '').trim(),
    },
    errors,
    warnings,
    valida: errors.length === 0,
  };
}

/**
 * Gera e baixa uma planilha modelo do Excel preenchida para testes
 */
export function baixarPlanilhaModelo() {
  const dadosExemplo = [
    {
      'Código Aluno': 'ALU-ALT-101',
      'Nome do Aluno': 'Arthur Miguel dos Santos',
      'Escola': 'EEEM Polivalente de Altamira',
      'Data de Nascimento': '15/04/2010',
      'Idade': 16,
      'Sexo': 'M',
      'Turma': '101-M',
      'Turno': 'Manhã',
      'Ano do Ensino Médio': '1º Ano',
      'Situação Documental': 'Com Laudo',
      'CID': 'F84.0, F90.0',
      'Nº Processo': 'PROC-2026/0890',
      'Tem Acompanhante': 'Sim',
      'Necessita Professor AEE': 'Sim',
      'Necessita Acompanhante': 'Sim',
      'Professor AEE': 'Profª. Lúcia dos Anjos Ribeiro',
      'Acompanhante': 'Carlos Eduardo da Silva',
      'Observações': 'Aluno com acompanhamento em SRM.',
    },
    {
      'Código Aluno': 'ALU-ALT-102',
      'Nome do Aluno': 'Maria Eduarda Ferreira Lima',
      'Escola': 'EEEM Profª. Maria de Lourdes Rocha',
      'Data de Nascimento': '22/09/2011',
      'Idade': 15,
      'Sexo': 'F',
      'Turma': '901-T',
      'Turno': 'Tarde',
      'Ano do Ensino Médio': '2º Ano',
      'Situação Documental': 'Estudo de Caso',
      'CID': 'F70',
      'Nº Processo': 'PROC-2026/0912',
      'Tem Acompanhante': 'Não',
      'Necessita Professor AEE': 'Sim',
      'Necessita Acompanhante': 'Não',
      'Professor AEE': '',
      'Acompanhante': '',
      'Observações': 'Necessita alocação de professor de AEE no contraturno.',
    },
    {
      'Código Aluno': 'ALU-ALT-103',
      'Nome do Aluno': 'Kauã Victor Bezerra',
      'Escola': 'EEEM Ducila Almeida do Nascimento',
      'Data de Nascimento': '03/01/2009',
      'Idade': 17,
      'Sexo': 'M',
      'Turma': '301-N',
      'Turno': 'Noite',
      'Ano do Ensino Médio': '3º Ano',
      'Situação Documental': 'Com Laudo',
      'CID': 'G80',
      'Nº Processo': 'PROC-2025/3310',
      'Tem Acompanhante': 'Não',
      'Necessita Professor AEE': 'Sim',
      'Necessita Acompanhante': 'Sim',
      'Professor AEE': 'Profª. Elenice Pinheiro Farias',
      'Acompanhante': '',
      'Observações': 'Urgente: aluno sem acompanhante na unidade.',
    },
  ];

  const ws = XLSX.utils.json_to_sheet(dadosExemplo);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Alunos_AEE');
  XLSX.writeFile(wb, 'Modelo_Importacao_AEE_Conecta.xlsx');
}

/**
 * Exporta os alunos atuais para Excel
 */
export function exportarAlunosExcel(alunos: any[], nomeArquivo = 'Alunos_AEE_SEDUC_PA.xlsx') {
  const linhas = alunos.map(a => ({
    'Código': a.codigo,
    'Nome': a.nome,
    'Escola': a.escola_nome || '',
    'Turma': a.turma_nome || '',
    'Turno': a.turno_efetivo ? ROTULO_TURNO_CURTO[a.turno_efetivo as keyof typeof ROTULO_TURNO_CURTO] : '',
    'Ano do Ensino Médio': rotuloAno(a.ciclo),
    'Data Nasc.': a.data_nascimento || '',
    'Idade': a.idade_calculada || a.idade_informada || '',
    'Sexo': a.sexo || '',
    'Situação Doc.': a.situacao_doc === 'com_laudo' ? 'Com Laudo' : a.situacao_doc === 'estudo_de_caso' ? 'Estudo de Caso' : 'Sem Laudo',
    'CID': a.cid || '',
    'Nº Processo': a.numero_processo || '',
    'Status Atendimento': a.status_atendimento,
    'Necessita Prof. AEE': a.necessita_professor_aee ? 'Sim' : 'Não',
    'Tem Prof. AEE': a.tem_professor ? 'Sim' : 'Não',
    'Professor AEE': a.professor_nome || '',
    'Necessita Acomp.': a.necessita_acompanhante ? 'Sim' : 'Não',
    'Tem Acomp.': a.tem_acompanhante ? 'Sim' : 'Não',
    'Acompanhante': a.acompanhante_nome || '',
    'PEI Pendente': a.pei_pendente ? 'Sim' : 'Não',
    'Observações': a.observacoes || '',
  }));

  const ws = XLSX.utils.json_to_sheet(linhas);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Alunos');
  XLSX.writeFile(wb, nomeArquivo);
}
