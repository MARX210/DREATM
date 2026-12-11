import React, { createContext, useContext, useState, useEffect, useMemo, useCallback } from 'react';
import { normalizarCids } from './cid';
import { normalizarTurno, turnoDoAluno } from './turno';
import { 
  Escola, 
  Profile, 
  Profissional, 
  Turma, 
  Aluno, 
  AlunoComStatus, 
  PDI, 
  Oficio, 
  DocumentoAluno, 
  AuditLogItem,
  PapelUsuario,
  EstudoDeCaso,
  PEIOfficial
} from '../types';
import { calcularStatusAtendimento, calcularPeiPendente, temPeiVigente, calcularIdade, temAcompanhante } from './status';
import {
  fetchBootstrap,
  dbInsertAuditLog,
  dbSalvarUsuario,
  dbStatusUsuario,
  dbExcluirUsuario,
  generateUUID,
} from './api/syncService';
import { api } from './api/client';
import { useEntitySync } from './api/useEntitySync';

// Perfil "vazio" usado apenas antes do login (nunca concede acesso a nada)
const GUEST: Profile = { id: '', nome: '', email: '', cargo: '', papel: 'secretaria_escola', escola_id: null, ativo: false, created_at: '' };

interface AppStoreContextType {
  // Autenticação & Sessão
  isAuthenticated: boolean;
  login: (emailOuNome: string, senha?: string) => Promise<{ success: boolean; error?: string }>;
  logout: () => void;

  // Usuário Atual & Permissões
  currentUser: Profile;
  setCurrentUser: (user: Profile) => void;
  ehNucleo: boolean;
  minhaEscolaId: string | null;
  minhaEscola: Escola | null;

  // Dados Brutos (Visíveis conforme escopo de quem acessa)
  escolas: Escola[];
  profissionais: Profissional[];
  turmas: Turma[];
  alunos: AlunoComStatus[];
  pdis: PDI[];
  estudosDeCaso: EstudoDeCaso[];
  peis: PEIOfficial[];
  oficios: Oficio[];
  documentos: DocumentoAluno[];
  usuarios: Profile[];
  auditLogs: AuditLogItem[];
  auditoriaLogs: AuditLogItem[];

  // Listagens Irrestritas (usadas pelo Núcleo ou para selects autorizados)
  todasEscolas: Escola[];

  // Ações CRUD com Auditoria e RLS
  salvarAluno: (dados: Partial<Aluno>) => Promise<{ success: boolean; id?: string; error?: string }>;
  inativarAluno: (id: string) => Promise<{ success: boolean; error?: string }>;
  salvarEscola: (dados: Partial<Escola>) => Promise<{ success: boolean; id?: string; error?: string }>;
  inativarEscola: (id: string) => Promise<{ success: boolean; error?: string }>;
  excluirEscola: (id: string) => Promise<{ success: boolean; error?: string }>;
  salvarTurma: (dados: Partial<Turma>) => Promise<{ success: boolean; id?: string; error?: string }>;
  excluirTurma: (id: string) => Promise<{ success: boolean; error?: string }>;
  salvarProfissional: (dados: Partial<Profissional>) => Promise<{ success: boolean; id?: string; error?: string }>;
  inativarProfissional: (id: string) => Promise<{ success: boolean; error?: string }>;
  salvarPDI: (dados: Partial<PDI>) => Promise<{ success: boolean; id?: string; error?: string }>;
  salvarEstudoDeCaso: (dados: Partial<EstudoDeCaso>) => Promise<{ success: boolean; id?: string; error?: string }>;
  excluirEstudoDeCaso: (id: string) => Promise<{ success: boolean; error?: string }>;
  salvarPEI: (dados: Partial<PEIOfficial>) => Promise<{ success: boolean; id?: string; error?: string }>;
  excluirPEI: (id: string) => Promise<{ success: boolean; error?: string }>;
  obterEstudoDeCaso: (alunoId: string) => EstudoDeCaso | undefined;
  obterPEI: (alunoId: string) => PEIOfficial | undefined;
  salvarDocumento: (doc: Omit<DocumentoAluno, 'id' | 'created_at'>) => Promise<{ success: boolean; id?: string; error?: string }>;
  excluirDocumento: (id: string) => Promise<{ success: boolean; error?: string }>;
  salvarOficio: (dados: Partial<Oficio>) => Promise<{ success: boolean; id?: string; error?: string }>;
  registrarRespostaOficio: (id: string, dataResp: string, protocolo: string, resumo: string) => Promise<{ success: boolean; error?: string }>;
  proximoNumeroOficio: (ano: number, escolaId?: string | null) => number;
  salvarUsuario: (dados: Partial<Profile>) => Promise<{ success: boolean; id?: string; error?: string }>;
  alternarStatusUsuario: (id: string) => Promise<{ success: boolean; error?: string }>;
  excluirUsuario: (id: string) => Promise<{ success: boolean; error?: string }>;
  registrarLog: (acao: string, tabela: string, registroId?: string, detalhes?: Record<string, unknown>) => void;
  importarAlunosEmLote: (linhasValidadas: any[], arquivoNome?: string) => Promise<{ success: boolean; totalImportados: number; importadoEm?: string; error?: string }>;

  // Estado da conexão com o banco (Neon)
  carregando: boolean;
  syncErro: string | null;
  limparSyncErro: () => void;
}

const AppStoreContext = createContext<AppStoreContextType | null>(null);

const normalizarNome = (n: string) => n.normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/\s+/g, ' ').trim().toLowerCase();

/** Mantém o vínculo entre o usuário "Professor(a) de AEE" e o seu cadastro em Profissionais. */
function vincularProfessorAoUsuario(lista: Profissional[], u: Profile): Profissional[] {
  const atual = lista.find(p => p.usuario_id === u.id);
  // deixou de ser professor(a) de AEE ou ficou sem escola: apenas desfaz o vínculo (o cadastro do profissional continua)
  if (u.papel !== 'professor_aee' || !u.escola_id) {
    return atual ? lista.map(p => p.id === atual.id ? { ...p, usuario_id: null } : p) : lista;
  }
  if (atual && atual.escola_id === u.escola_id) {
    return lista.map(p => p.id === atual.id ? { ...p, nome: u.nome, email: u.email, tipo: 'professor_aee' } : p);
  }
  // mudou de escola: o cadastro antigo fica na escola anterior, sem vínculo
  const base = atual ? lista.map(p => p.id === atual.id ? { ...p, usuario_id: null } : p) : lista;
  const mesmoNome = base.find(p => !p.usuario_id && p.tipo === 'professor_aee' && p.escola_id === u.escola_id && normalizarNome(p.nome) === normalizarNome(u.nome));
  if (mesmoNome) return base.map(p => p.id === mesmoNome.id ? { ...p, usuario_id: u.id, email: u.email, ativo: true } : p);
  const novo: Profissional = {
    id: generateUUID(),
    escola_id: u.escola_id,
    nome: u.nome,
    tipo: 'professor_aee',
    email: u.email,
    usuario_id: u.id,
    ativo: true,
    created_at: new Date().toISOString(),
  };
  return [novo, ...base];
}

export const AppStoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Todos os dados vêm do Neon (via API autenticada) após o login; nada fica salvo no navegador.
  const [escolasState, setEscolasState] = useState<Escola[]>([]);
  const [profilesState, setProfilesState] = useState<Profile[]>([]);
  const [profissionaisState, setProfissionaisState] = useState<Profissional[]>([]);
  const [turmasState, setTurmasState] = useState<Turma[]>([]);
  const [alunosState, setAlunosState] = useState<Aluno[]>([]);
  const [pdisState, setPdisState] = useState<PDI[]>([]);
  const [estudosDeCasoState, setEstudosDeCasoState] = useState<EstudoDeCaso[]>([]);
  const [peisState, setPeisState] = useState<PEIOfficial[]>([]);
  const [oficiosState, setOficiosState] = useState<Oficio[]>([]);
  const [documentosState, setDocumentosState] = useState<DocumentoAluno[]>([]);
  const [auditLogsState, setAuditLogsState] = useState<AuditLogItem[]>([]);

  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [currentUserId, setCurrentUserId] = useState<string>('');
  const [carregando, setCarregando] = useState<boolean>(true);
  const [epoch, setEpoch] = useState<number>(0);
  const [syncErro, setSyncErro] = useState<string | null>(null);

  const aplicarBootstrap = useCallback((d: Awaited<ReturnType<typeof fetchBootstrap>>) => {
    setEscolasState(d.escolas as Escola[]);
    setProfilesState(d.profiles);
    setProfissionaisState(d.profissionais as Profissional[]);
    setTurmasState(d.turmas as Turma[]);
    setAlunosState(d.alunos as Aluno[]);
    setPdisState(d.pdis as PDI[]);
    setEstudosDeCasoState(d.estudos_de_caso as EstudoDeCaso[]);
    setPeisState(d.peis as PEIOfficial[]);
    setOficiosState(d.oficios as Oficio[]);
    setDocumentosState(d.documentos as DocumentoAluno[]);
    setAuditLogsState(d.auditLogs);
    setCurrentUserId(d.user.id);
    setIsAuthenticated(true);
    setSyncErro(null);
    setEpoch(e => e + 1);
  }, []);

  const limparSessaoLocal = useCallback(() => {
    setEpoch(0);
    setIsAuthenticated(false);
    setCurrentUserId('');
    setEscolasState([]); setProfilesState([]); setProfissionaisState([]); setTurmasState([]); setAlunosState([]);
    setPdisState([]); setEstudosDeCasoState([]); setPeisState([]); setOficiosState([]); setDocumentosState([]); setAuditLogsState([]);
  }, []);

  // Retoma a sessão (cookie seguro) ao abrir o sistema
  useEffect(() => {
    fetchBootstrap().then(aplicarBootstrap).catch(() => limparSessaoLocal()).finally(() => setCarregando(false));
  }, []);

  // Persistência automática no banco: grava só o que mudou
  const onSyncResult = useCallback((module: string, ok: boolean, message?: string) => {
    if (ok) setSyncErro(null);
    else setSyncErro(message || `Não foi possível salvar (${module}). Verifique a conexão.`);
  }, []);
  useEntitySync('escolas', escolasState, epoch, onSyncResult);
  useEntitySync('profissionais', profissionaisState, epoch, onSyncResult);
  useEntitySync('turmas', turmasState, epoch, onSyncResult);
  useEntitySync('alunos', alunosState, epoch, onSyncResult);
  useEntitySync('pdis', pdisState, epoch, onSyncResult);
  useEntitySync('estudos_de_caso', estudosDeCasoState, epoch, onSyncResult);
  useEntitySync('peis', peisState, epoch, onSyncResult);
  useEntitySync('documentos', documentosState, epoch, onSyncResult);
  useEntitySync('oficios', oficiosState, epoch, onSyncResult);

  const currentUser = useMemo(() => {
    return profilesState.find(p => p.id === currentUserId) || GUEST;
  }, [profilesState, currentUserId]);

  const ehNucleo = currentUser.papel === 'nucleo_diretor' || currentUser.papel === 'nucleo_tecnico';
  const minhaEscolaId = currentUser.escola_id || null;

  // Professor(a) de AEE enxerga apenas os alunos vinculados ao próprio cadastro (o servidor aplica a mesma regra)
  const ehProfessor = currentUser.papel === 'professor_aee';
  const meuProfissionalId = useMemo(
    () => profissionaisState.find(p => p.usuario_id === currentUser.id)?.id || null,
    [profissionaisState, currentUser.id],
  );

  const minhaEscola = useMemo(() => {
    if (!minhaEscolaId) return null;
    return escolasState.find(e => e.id === minhaEscolaId) || null;
  }, [escolasState, minhaEscolaId]);

  const registrarLog = useCallback((acao: string, tabela: string, registroId?: string, detalhes?: Record<string, unknown>) => {
    const novoLog: AuditLogItem = {
      id: generateUUID(),
      user_id: currentUser.id,
      user_nome: currentUser.nome,
      acao,
      tabela,
      registro_id: registroId,
      detalhes,
      created_at: new Date().toISOString(),
    };
    setAuditLogsState(prev => [novoLog, ...prev.slice(0, 499)]); // limite de 500 logs
    dbInsertAuditLog(novoLog);
  }, [currentUser]);

  // Aplicação das políticas de segurança RLS sobre os dados expostos
  const escolas = useMemo(() => {
    if (ehNucleo) return escolasState;
    return escolasState.filter(e => e.id === minhaEscolaId);
  }, [escolasState, ehNucleo, minhaEscolaId]);

  const todasEscolas = escolasState;

  const profissionais = useMemo(() => {
    if (ehNucleo) return profissionaisState;
    return profissionaisState.filter(p => p.escola_id === minhaEscolaId);
  }, [profissionaisState, ehNucleo, minhaEscolaId]);

  const turmas = useMemo(() => {
    if (ehNucleo) return turmasState;
    return turmasState.filter(t => t.escola_id === minhaEscolaId);
  }, [turmasState, ehNucleo, minhaEscolaId]);

  const pdis = useMemo(() => {
    if (ehNucleo) return pdisState;
    return pdisState.filter(p => p.escola_id === minhaEscolaId);
  }, [pdisState, ehNucleo, minhaEscolaId]);

  const oficios = useMemo(() => {
    // Núcleo vê todos (os seus, para a SEDUC/DEEI, e os recebidos das escolas);
    // a escola vê só os ofícios que ela mesma enviou à DRE Altamira.
    if (ehNucleo) return oficiosState;
    return oficiosState.filter(o => o.escola_id && o.escola_id === minhaEscolaId);
  }, [oficiosState, ehNucleo, minhaEscolaId]);

  const documentos = useMemo(() => {
    if (ehNucleo) return documentosState;
    return documentosState.filter(d => d.escola_id === minhaEscolaId);
  }, [documentosState, ehNucleo, minhaEscolaId]);

  const usuarios = useMemo(() => {
    if (ehNucleo) return profilesState;
    // Usuários da escola só veem a si próprios
    return profilesState.filter(p => p.id === currentUser.id);
  }, [profilesState, ehNucleo, currentUser.id]);

  const auditLogs = useMemo(() => {
    if (ehNucleo) return auditLogsState;
    return [];
  }, [auditLogsState, ehNucleo]);

  // Alunos enriquecidos com status do semáforo (vw_alunos_status com RLS)
  const alunos = useMemo(() => {
    const baseAlunos = ehNucleo 
      ? alunosState.filter(a => a.ativo)
      : alunosState.filter(a => a.ativo && a.escola_id === minhaEscolaId
          && (!ehProfessor || (meuProfissionalId !== null && a.professor_aee_id === meuProfissionalId)));

    const escolaMap = new Map(escolasState.map(e => [e.id, e.nome]));
    const escolaMuniMap = new Map(escolasState.map(e => [e.id, e.municipio]));
    const turmaMap = new Map(turmasState.map(t => [t.id, t.nome]));
    const turmaTurnoMap = new Map(turmasState.map(t => [t.id, t.turno]));
    const profMap = new Map(profissionaisState.map(p => [p.id, p.nome]));

    return baseAlunos.map(a => {
      const status_atendimento = calcularStatusAtendimento(a);
      const pei_pendente = calcularPeiPendente(a, peisState);
      const idade_calculada = calcularIdade(a.data_nascimento, a.idade_informada);

      return {
        ...a,
        tem_professor: Boolean(a.professor_aee_id),
        tem_acompanhante: temAcompanhante(a),
        status_atendimento,
        pei_pendente,
        pei_vigente: temPeiVigente(a.id, peisState),
        escola_nome: escolaMap.get(a.escola_id) || 'Escola não identificada',
        escola_municipio: escolaMuniMap.get(a.escola_id) || 'Altamira',
        turma_nome: a.turma_id ? turmaMap.get(a.turma_id) || 'Sem Turma' : 'Sem Turma',
        turno_efetivo: turnoDoAluno(a, a.turma_id ? { turno: turmaTurnoMap.get(a.turma_id) } : null),
        professor_nome: a.professor_aee_id ? profMap.get(a.professor_aee_id) : undefined,
        acompanhante_nome: a.acompanhante_id ? profMap.get(a.acompanhante_id) : undefined,
        idade_calculada,
      };
    });
  }, [alunosState, ehNucleo, minhaEscolaId, escolasState, turmasState, profissionaisState, peisState, ehProfessor, meuProfissionalId]);

  // Operações de CRUD
  const salvarAluno = useCallback(async (dados: Partial<Aluno>) => {
    try {
      // Validação de permissão: escola só pode salvar na própria escola
      const escolaAlvo = dados.escola_id || minhaEscolaId;
      if (!ehNucleo && escolaAlvo !== minhaEscolaId) {
        return { success: false, error: 'Acesso negado: você só pode gerenciar alunos da sua própria escola.' };
      }

      if (ehProfessor) {
        if (!meuProfissionalId) return { success: false, error: 'Seu usuário ainda não está vinculado a um cadastro de Professor(a) de AEE. Peça ao Núcleo para salvar o seu usuário novamente.' };
        dados = { ...dados, professor_aee_id: meuProfissionalId, necessita_professor_aee: true };
      }

      const now = new Date().toISOString();
      let alunoId = dados.id;

      if (alunoId) {
        // Atualizar
        let alunoAtualizado: Aluno | null = null;
        setAlunosState(prev => prev.map(item => {
          if (item.id === alunoId) {
            alunoAtualizado = {
              ...item,
              ...dados,
              updated_by: currentUser.id,
              updated_at: now,
            } as Aluno;
            return alunoAtualizado;
          }
          return item;
        }));
        if (alunoAtualizado) {
        }
        registrarLog('ATUALIZACAO_ALUNO', 'alunos', alunoId, { codigo: dados.codigo, nome: dados.nome });
      } else {
        // Criar
        alunoId = generateUUID();
        const novoAluno: Aluno = {
          id: alunoId,
          codigo: dados.codigo || `ALU-${Date.now().toString().slice(-4)}`,
          nome: dados.nome || '',
          data_nascimento: dados.data_nascimento,
          idade_informada: dados.idade_informada,
          sexo: dados.sexo,
          endereco: dados.endereco,
          escola_id: escolaAlvo!,
          turma_id: dados.turma_id || null,
          ciclo: dados.ciclo || 1,
          serie: dados.serie || '',
          situacao_doc: dados.situacao_doc || 'sem_laudo',
          cid: normalizarCids(dados.cid || ''),
          turno: dados.turno || '',
          numero_processo: dados.numero_processo || '',
          contrato_acompanhante: Boolean(dados.contrato_acompanhante),
          necessita_professor_aee: dados.necessita_professor_aee !== undefined ? dados.necessita_professor_aee : true,
          necessita_acompanhante: Boolean(dados.necessita_acompanhante),
          professor_aee_id: dados.professor_aee_id || null,
          acompanhante_id: dados.acompanhante_id || null,
          observacoes: dados.observacoes || '',
          ativo: true,
          created_by: currentUser.id,
          updated_by: currentUser.id,
          created_at: now,
          updated_at: now,
        };

        setAlunosState(prev => [novoAluno, ...prev]);
        registrarLog('CRIACAO_ALUNO', 'alunos', alunoId, { codigo: novoAluno.codigo, nome: novoAluno.nome });
      }

      return { success: true, id: alunoId };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao salvar aluno';
      return { success: false, error: msg };
    }
  }, [ehNucleo, minhaEscolaId, currentUser.id, registrarLog, ehProfessor, meuProfissionalId]);

  const inativarAluno = useCallback(async (id: string) => {
    const alvo = alunosState.find(a => a.id === id);
    if (!alvo) return { success: false, error: 'Aluno não encontrado' };
    if (!ehNucleo && alvo.escola_id !== minhaEscolaId) {
      return { success: false, error: 'Permissão negada' };
    }

    setAlunosState(prev => prev.map(a => a.id === id ? { ...a, ativo: false, updated_at: new Date().toISOString() } : a));
    registrarLog('INATIVACAO_ALUNO', 'alunos', id, { codigo: alvo.codigo, nome: alvo.nome });
    return { success: true };
  }, [alunosState, ehNucleo, minhaEscolaId, registrarLog]);

  const salvarEscola = useCallback(async (dados: Partial<Escola>) => {
    if (!ehNucleo && dados.id && dados.id !== minhaEscolaId) {
      return { success: false, error: 'Permissão negada: você só pode alterar os dados da sua escola vinculada.' };
    }

    if (dados.id) {
      let escolaAtualizada: Escola | null = null;
      setEscolasState(prev => prev.map(e => {
        if (e.id === dados.id) {
          const srmStatus = dados.srm_status || e.srm_status;
          escolaAtualizada = {
            ...e,
            ...dados,
            possui_srm: srmStatus ? (srmStatus === 'ativa' || srmStatus === 'inativa') : e.possui_srm,
            updated_at: new Date().toISOString()
          } as Escola;
          return escolaAtualizada;
        }
        return e;
      }));
      if (escolaAtualizada) {
      }
      registrarLog('ATUALIZACAO_ESCOLA', 'escolas', dados.id, { nome: dados.nome, municipio: dados.municipio });
      return { success: true, id: dados.id };
    } else {
      const novoId = generateUUID();
      const siglaMuni = (dados.municipio || 'ALT').substring(0, 3).toUpperCase();
      const srmStatus = dados.srm_status || (dados.possui_srm ? 'ativa' : 'nao_possui');
      const nova: Escola = {
        id: novoId,
        codigo: dados.codigo?.trim() || `ESC-${siglaMuni}-${Date.now().toString().slice(-3)}`,
        nome: dados.nome?.trim() || 'Nova Escola Estadual',
        municipio: dados.municipio || 'Altamira',
        diretor_nome: dados.diretor_nome || '',
        cargo_responsavel: dados.cargo_responsavel || 'Diretor(a) Escolar',
        endereco: dados.endereco || '',
        telefone: dados.telefone || '',
        email: dados.email || '',
        modalidade: dados.modalidade || 'REGULAR',
        srm_status: srmStatus,
        possui_srm: srmStatus === 'ativa' || srmStatus === 'inativa',
        atendimento_some: dados.modalidade?.includes('SOME') || false,
        pdi_status_geral: dados.pdi_status_geral || 'parcial',
        situacao_cuidadores: dados.situacao_cuidadores || 'nenhum',
        qtd_alunos_laudo: Number(dados.qtd_alunos_laudo) || 0,
        qtd_alunos_sem_laudo: Number(dados.qtd_alunos_sem_laudo) || 0,
        detalhe_diagnosticos: dados.detalhe_diagnosticos || '',
        dificuldades_docentes: dados.dificuldades_docentes || '',
        observacoes_regionais: dados.observacoes_regionais || '',
        ativa: true,
        created_at: new Date().toISOString(),
      };
      setEscolasState(prev => [nova, ...prev]);
      registrarLog('CRIACAO_ESCOLA', 'escolas', novoId, { nome: nova.nome, codigo: nova.codigo, municipio: nova.municipio });
      return { success: true, id: novoId };
    }
  }, [ehNucleo, minhaEscolaId, registrarLog]);

  const inativarEscola = useCallback(async (id: string) => {
    if (!ehNucleo) return { success: false, error: 'Apenas a equipe do Núcleo pode inativar escolas.' };
    setEscolasState(prev => prev.map(e => e.id === id ? { ...e, ativa: false } : e));
    registrarLog('INATIVACAO_ESCOLA', 'escolas', id);
    return { success: true };
  }, [ehNucleo, registrarLog]);

  const excluirEscola = useCallback(async (id: string) => {
    if (!ehNucleo) return { success: false, error: 'Apenas a equipe do Núcleo pode excluir escolas.' };
    const qtdAlunos = alunosState.filter(a => a.escola_id === id && a.ativo).length;
    if (qtdAlunos) return { success: false, error: `Esta escola tem ${qtdAlunos} aluno(s) ativo(s). Transfira ou inative os alunos antes de excluir.` };
    const qtdUsuarios = profilesState.filter(p => p.escola_id === id).length;
    if (qtdUsuarios) return { success: false, error: `Existem ${qtdUsuarios} usuário(s) vinculados a esta escola. Exclua ou mude esses usuários antes.` };
    const nome = escolasState.find(e => e.id === id)?.nome;
    setTurmasState(prev => prev.filter(t => t.escola_id !== id));
    setProfissionaisState(prev => prev.filter(p => p.escola_id !== id));
    setEscolasState(prev => prev.filter(e => e.id !== id));
    registrarLog('EXCLUSAO_ESCOLA', 'escolas', id, { nome });
    return { success: true };
  }, [ehNucleo, alunosState, profilesState, escolasState, registrarLog]);

  const salvarTurma = useCallback(async (dados: Partial<Turma>) => {
    const escolaAlvo = dados.escola_id || minhaEscolaId;
    if (!ehNucleo && escolaAlvo !== minhaEscolaId) {
      return { success: false, error: 'Permissão negada para turmas de outra escola.' };
    }

    if (dados.id) {
      let turmaAtualizada: Turma | null = null;
      setTurmasState(prev => prev.map(t => {
        if (t.id === dados.id) {
          turmaAtualizada = { ...t, ...dados } as Turma;
          return turmaAtualizada;
        }
        return t;
      }));
      if (turmaAtualizada) {
      }
      registrarLog('ATUALIZACAO_TURMA', 'turmas', dados.id, { nome: dados.nome });
      return { success: true, id: dados.id };
    } else {
      const novoId = generateUUID();
      const nova: Turma = {
        id: novoId,
        escola_id: escolaAlvo!,
        codigo: dados.codigo || `TUR-${Date.now().toString().slice(-3)}`,
        nome: dados.nome || 'Turma',
        turno: dados.turno || 'matutino',
        ano_letivo: dados.ano_letivo || new Date().getFullYear(),
        serie_ou_etapa: dados.serie_ou_etapa || '',
        professor_aee_id: dados.professor_aee_id || null,
        created_at: new Date().toISOString(),
      };
      setTurmasState(prev => [nova, ...prev]);
      registrarLog('CRIACAO_TURMA', 'turmas', novoId, { codigo: nova.codigo, escola_id: nova.escola_id });
      return { success: true, id: novoId };
    }
  }, [ehNucleo, minhaEscolaId, registrarLog]);

  const excluirTurma = useCallback(async (id: string) => {
    const turma = turmasState.find(t => t.id === id);
    if (!turma) return { success: false, error: 'Turma não encontrada' };
    if (!ehNucleo && turma.escola_id !== minhaEscolaId) return { success: false, error: 'Permissão negada' };

    setTurmasState(prev => prev.filter(t => t.id !== id));
    registrarLog('EXCLUSAO_TURMA', 'turmas', id);
    return { success: true };
  }, [turmasState, ehNucleo, minhaEscolaId, registrarLog]);

  const salvarProfissional = useCallback(async (dados: Partial<Profissional>) => {
    const escolaAlvo = dados.escola_id || minhaEscolaId;
    if (!ehNucleo && escolaAlvo !== minhaEscolaId) {
      return { success: false, error: 'Permissão negada.' };
    }

    if (dados.id) {
      let profAtualizado: Profissional | null = null;
      setProfissionaisState(prev => prev.map(p => {
        if (p.id === dados.id) {
          profAtualizado = { ...p, ...dados } as Profissional;
          return profAtualizado;
        }
        return p;
      }));
      if (profAtualizado) {
      }
      registrarLog('ATUALIZACAO_PROFISSIONAL', 'profissionais', dados.id, { nome: dados.nome });
      return { success: true, id: dados.id };
    } else {
      const novoId = generateUUID();
      const novo: Profissional = {
        id: novoId,
        escola_id: escolaAlvo!,
        nome: dados.nome || '',
        tipo: dados.tipo || 'professor_aee',
        documento_ou_matricula: dados.documento_ou_matricula,
        telefone: dados.telefone,
        ativo: true,
        created_at: new Date().toISOString(),
      };
      setProfissionaisState(prev => [novo, ...prev]);
      registrarLog('CRIACAO_PROFISSIONAL', 'profissionais', novoId, { nome: novo.nome, tipo: novo.tipo });
      return { success: true, id: novoId };
    }
  }, [ehNucleo, minhaEscolaId, registrarLog]);

  const inativarProfissional = useCallback(async (id: string) => {
    const prof = profissionaisState.find(p => p.id === id);
    if (!prof) return { success: false, error: 'Profissional não encontrado' };
    if (!ehNucleo && prof.escola_id !== minhaEscolaId) return { success: false, error: 'Permissão negada' };

    setProfissionaisState(prev => prev.map(p => p.id === id ? { ...p, ativo: false } : p));
    registrarLog('INATIVACAO_PROFISSIONAL', 'profissionais', id);
    return { success: true };
  }, [profissionaisState, ehNucleo, minhaEscolaId, registrarLog]);

  const salvarPDI = useCallback(async (dados: Partial<PDI>) => {
    const aluno = alunosState.find(a => a.id === dados.aluno_id);
    if (!aluno) return { success: false, error: 'Aluno não encontrado' };
    if (!ehNucleo && aluno.escola_id !== minhaEscolaId) return { success: false, error: 'Permissão negada' };

    const ano = dados.ano_letivo || new Date().getFullYear();
    const now = new Date().toISOString();

    // Regra do banco: se o status for 'vigente', apenas 1 PDI pode ser vigente por aluno no ano
    if (dados.status === 'vigente') {
      const jaExisteVigente = pdisState.some(
        p => p.aluno_id === aluno.id && p.ano_letivo === ano && p.status === 'vigente' && p.id !== dados.id
      );
      if (jaExisteVigente) {
        // Encerra ou altera o anterior para evitar conflito
        setPdisState(prev => prev.map(p => {
          if (p.aluno_id === aluno.id && p.ano_letivo === ano && p.status === 'vigente' && p.id !== dados.id) {
            return { ...p, status: 'encerrado', updated_at: now };
          }
          return p;
        }));
      }
    }

    if (dados.id) {
      let pdiAtualizado: PDI | null = null;
      setPdisState(prev => prev.map(p => {
        if (p.id === dados.id) {
          pdiAtualizado = { ...p, ...dados, updated_at: now } as PDI;
          return pdiAtualizado;
        }
        return p;
      }));
      if (pdiAtualizado) {
      }
      registrarLog('ATUALIZACAO_PDI', 'pdis', dados.id, { aluno_id: aluno.id, ano });
      return { success: true, id: dados.id };
    } else {
      const novoId = generateUUID();
      const novo: PDI = {
        id: novoId,
        aluno_id: aluno.id,
        escola_id: aluno.escola_id,
        ano_letivo: ano,
        status: dados.status || 'rascunho',
        conteudo: dados.conteudo || {},
        elaborado_por: dados.elaborado_por || currentUser.nome,
        data_elaboracao: dados.data_elaboracao || new Date().toISOString().split('T')[0],
        created_by: currentUser.id,
        created_at: now,
        updated_at: now,
      };
      setPdisState(prev => [novo, ...prev]);
      registrarLog('CRIACAO_PDI', 'pdis', novoId, { aluno_id: aluno.id, ano });
      return { success: true, id: novoId };
    }
  }, [alunosState, ehNucleo, minhaEscolaId, pdisState, currentUser, registrarLog]);

  const salvarEstudoDeCaso = useCallback(async (dados: Partial<EstudoDeCaso>) => {
    const now = new Date().toISOString();
    if (!dados.aluno_id) {
      return { success: false, error: 'Aluno não informado' };
    }

    // Proteção: nunca grava o estudo de um aluno por cima do estudo de outro aluno
    if (dados.id) {
      const registro = estudosDeCasoState.find(e => e.id === dados.id);
      if (registro && registro.aluno_id !== dados.aluno_id) {
        dados = { ...dados, id: undefined };
      }
    }
    // Se o aluno já tem estudo e veio sem id, atualiza o dele (não cria duplicado)
    if (!dados.id) {
      const doAluno = estudosDeCasoState.find(e => e.aluno_id === dados.aluno_id);
      if (doAluno) dados = { ...dados, id: doAluno.id };
    }

    if (dados.id) {
      setEstudosDeCasoState(prev => prev.map(e => e.id === dados.id ? { ...e, ...dados, updated_at: now } as EstudoDeCaso : e));
      registrarLog('ATUALIZACAO_ESTUDO_CASO', 'estudos_de_caso', dados.id, { aluno_id: dados.aluno_id });
      return { success: true, id: dados.id };
    } else {
      const novoId = generateUUID();
      const novo: EstudoDeCaso = {
        ...(dados as EstudoDeCaso),
        id: novoId,
        status: dados.status || 'rascunho',
        data_preenchimento: dados.data_preenchimento || new Date().toISOString().split('T')[0],
        created_by: currentUser.id,
        updated_at: now,
      };
      setEstudosDeCasoState(prev => [novo, ...prev]);
      registrarLog('CRIACAO_ESTUDO_CASO', 'estudos_de_caso', novoId, { aluno_id: dados.aluno_id });
      return { success: true, id: novoId };
    }
  }, [currentUser.id, registrarLog, estudosDeCasoState]);

  const excluirEstudoDeCaso = useCallback(async (id: string) => {
    const registro = estudosDeCasoState.find(e => e.id === id);
    setEstudosDeCasoState(prev => prev.filter(e => e.id !== id));
    registrarLog('EXCLUSAO_ESTUDO_CASO', 'estudos_de_caso', id, { aluno_id: registro?.aluno_id, status: registro?.status });
    return { success: true };
  }, [registrarLog, estudosDeCasoState]);

  const salvarPEI = useCallback(async (dados: Partial<PEIOfficial>) => {
    const now = new Date().toISOString();
    if (!dados.aluno_id) {
      return { success: false, error: 'Aluno não informado' };
    }

    // Proteção: nunca grava o PEI de um aluno por cima do PEI de outro aluno
    if (dados.id) {
      const registro = peisState.find(p => p.id === dados.id);
      if (registro && registro.aluno_id !== dados.aluno_id) dados = { ...dados, id: undefined };
    }

    if (dados.id) {
      setPeisState(prev => prev.map(p => p.id === dados.id ? { ...p, ...dados, updated_at: now } as PEIOfficial : p));
      registrarLog('ATUALIZACAO_PEI', 'peis', dados.id, { aluno_id: dados.aluno_id });
      return { success: true, id: dados.id };
    } else {
      const novoId = generateUUID();
      const novo: PEIOfficial = {
        ...(dados as PEIOfficial),
        id: novoId,
        status: dados.status || 'rascunho',
        ano_letivo: dados.ano_letivo || new Date().getFullYear(),
        data_elaboracao: dados.data_elaboracao || new Date().toISOString().split('T')[0],
        created_by: currentUser.id,
        updated_at: now,
      };
      setPeisState(prev => [novo, ...prev]);
      registrarLog('CRIACAO_PEI', 'peis', novoId, { aluno_id: dados.aluno_id });
      return { success: true, id: novoId };
    }
  }, [currentUser.id, registrarLog, peisState]);

  const excluirPEI = useCallback(async (id: string) => {
    setPeisState(prev => prev.filter(p => p.id !== id));
    registrarLog('EXCLUSAO_PEI', 'peis', id);
    return { success: true };
  }, [registrarLog]);

  const obterEstudoDeCaso = useCallback((alunoId: string) => {
    return estudosDeCasoState.find(e => e.aluno_id === alunoId);
  }, [estudosDeCasoState]);

  const obterPEI = useCallback((alunoId: string) => {
    return peisState.find(p => p.aluno_id === alunoId);
  }, [peisState]);

  const salvarDocumento = useCallback(async (doc: Omit<DocumentoAluno, 'id' | 'created_at'>) => {
    if (!ehNucleo && doc.escola_id !== minhaEscolaId) {
      return { success: false, error: 'Permissão negada' };
    }
    const novoId = `doc-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    const novoDoc: DocumentoAluno = {
      ...doc,
      id: novoId,
      created_at: new Date().toISOString(),
    };
    setDocumentosState(prev => [novoDoc, ...prev]);
    registrarLog('UPLOAD_DOCUMENTO', 'documentos_aluno', novoId, { tipo: doc.tipo, titulo: doc.titulo });
    return { success: true, id: novoId };
  }, [ehNucleo, minhaEscolaId, registrarLog]);

  const excluirDocumento = useCallback(async (id: string) => {
    const doc = documentosState.find(d => d.id === id);
    if (!doc) return { success: false, error: 'Documento não encontrado' };
    if (!ehNucleo && doc.escola_id !== minhaEscolaId) return { success: false, error: 'Permissão negada' };

    setDocumentosState(prev => prev.filter(d => d.id !== id));
    registrarLog('EXCLUSAO_DOCUMENTO', 'documentos_aluno', id);
    return { success: true };
  }, [documentosState, ehNucleo, minhaEscolaId, registrarLog]);

  // Numeração anual separada: uma sequência para o Núcleo e uma para cada escola
  const proximoNumeroOficio = useCallback((ano: number, escolaId: string | null = ehNucleo ? null : minhaEscolaId) => {
    const oficiosAno = oficiosState.filter(o => o.ano === ano && (o.escola_id || null) === (escolaId || null));
    if (oficiosAno.length === 0) return 1;
    const max = Math.max(...oficiosAno.map(o => o.numero));
    return max + 1;
  }, [oficiosState, ehNucleo, minhaEscolaId]);

  const salvarOficio = useCallback(async (dados: Partial<Oficio>) => {
    // Escola emite ofícios só em nome dela (para a DRE Altamira); o Núcleo emite em nome da DRE (para a SEDUC/DEEI)
    if (!ehNucleo) {
      if (!minhaEscolaId) return { success: false, error: 'Seu usuário não está vinculado a uma escola.' };
      if (dados.id && !oficiosState.some(o => o.id === dados.id && o.escola_id === minhaEscolaId)) {
        return { success: false, error: 'Você só pode alterar ofícios da sua escola.' };
      }
      dados = { ...dados, escola_id: minhaEscolaId };
    }

    const ano = dados.ano || new Date().getFullYear();
    const now = new Date().toISOString();

    if (dados.id) {
      let oficioAtualizado: Oficio | null = null;
      setOficiosState(prev => prev.map(o => {
        if (o.id === dados.id) {
          oficioAtualizado = {
            ...o,
            ...dados,
            emitido_em: dados.status === 'emitido' && !o.emitido_em ? now : o.emitido_em,
          } as Oficio;
          return oficioAtualizado;
        }
        return o;
      }));
      if (oficioAtualizado) {
      }
      registrarLog('ATUALIZACAO_OFICIO', 'oficios', dados.id, { numero: dados.numero, status: dados.status });
      return { success: true, id: dados.id };
    } else {
      const numero = proximoNumeroOficio(ano, dados.escola_id || null);
      const novoId = generateUUID();
      const novo: Oficio = {
        id: novoId,
        ano,
        numero,
        assunto: dados.assunto || 'Solicitação de Atendimento Educacional Especializado',
        destinatario: dados.destinatario || (dados.escola_id ? 'DRE Altamira — Núcleo de Educação Especial (NEE)' : 'SEDUC/DEEI — Diretoria de Educação Especial Inclusiva'),
        corpo: dados.corpo || '',
        status: dados.status || 'rascunho',
        escola_id: dados.escola_id || null,
        criado_por: currentUser.id,
        criado_por_nome: currentUser.cargo ? `${currentUser.nome} (${currentUser.cargo})` : currentUser.nome,
        emitido_em: dados.status === 'emitido' ? now : undefined,
        created_at: now,
        alunos_ids: dados.alunos_ids || [],
      };
      setOficiosState(prev => [novo, ...prev]);
      registrarLog('EMISSAO_OFICIO', 'oficios', novoId, { numero, ano, destinatario: novo.destinatario });
      return { success: true, id: novoId };
    }
  }, [ehNucleo, minhaEscolaId, oficiosState, proximoNumeroOficio, currentUser, registrarLog]);

  const registrarRespostaOficio = useCallback(async (
    id: string,
    dataResp: string,
    protocolo: string,
    resumo: string
  ) => {
    // Núcleo registra respostas da SEDUC e responde às escolas; a escola registra a resposta da DRE aos ofícios dela
    if (!ehNucleo && !oficiosState.some(o => o.id === id && o.escola_id === minhaEscolaId)) {
      return { success: false, error: 'Você só pode registrar respostas dos ofícios da sua escola.' };
    }
    let respOficio: Oficio | null = null;
    setOficiosState(prev => prev.map(o => {
      if (o.id === id) {
        respOficio = {
          ...o,
          status: 'respondido',
          resposta_recebida_em: dataResp,
          resposta_resumo: protocolo ? `[Protocolo ${protocolo}] ${resumo}` : resumo,
        };
        return respOficio;
      }
      return o;
    }));
    if (respOficio) {
    }
    registrarLog('RESPOSTA_OFICIO', 'oficios', id, { dataResp, protocolo, resumo });
    return { success: true };
  }, [ehNucleo, minhaEscolaId, oficiosState, registrarLog]);

  const salvarUsuario = useCallback(async (dados: Partial<Profile>) => {
    try {
      const salvo = await dbSalvarUsuario({
        id: dados.id,
        nome: dados.nome,
        email: dados.email,
        cargo: dados.cargo,
        papel: dados.papel,
        escola_id: dados.papel?.startsWith('nucleo') ? null : dados.escola_id,
        ativo: dados.ativo,
        senha: dados.senha?.trim() || undefined,
      });
      setProfilesState(prev => prev.some(p => p.id === salvo.id) ? prev.map(p => p.id === salvo.id ? salvo : p) : [...prev, salvo]);
      // Professor(a) de AEE com login: garante o cadastro correspondente em Profissionais da escola,
      // para que possa ser indicado(a) como professor(a) do aluno e da turma.
      setProfissionaisState(prev => vincularProfessorAoUsuario(prev, salvo));
      registrarLog(dados.id ? 'ATUALIZACAO_USUARIO' : 'CRIACAO_USUARIO', 'profiles', salvo.id, { nome: salvo.nome, email: salvo.email, papel: salvo.papel });
      return { success: true, id: salvo.id };
    } catch (e: any) {
      return { success: false, error: e?.message || 'Não foi possível salvar o usuário.' };
    }
  }, [registrarLog]);

  const alternarStatusUsuario = useCallback(async (id: string) => {
    if (id === currentUser.id) return { success: false, error: 'Você não pode desativar seu próprio usuário atualmente conectado.' };
    const target = profilesState.find(p => p.id === id);
    if (!target) return { success: false, error: 'Usuário não encontrado.' };
    const novoStatus = !target.ativo;
    try {
      await dbStatusUsuario(id, novoStatus);
    } catch (e: any) {
      return { success: false, error: e?.message || 'Não foi possível alterar o status.' };
    }
    setProfilesState(prev => prev.map(p => p.id === id ? { ...p, ativo: novoStatus } : p));
    registrarLog(novoStatus ? 'ATIVACAO_USUARIO' : 'DESATIVACAO_USUARIO', 'profiles', id, { nome: target.nome, email: target.email, novoStatus: novoStatus ? 'ativo' : 'inativo' });
    return { success: true, novoStatus };
  }, [currentUser.id, profilesState, registrarLog]);

  const excluirUsuario = useCallback(async (id: string) => {
    if (id === currentUser.id) return { success: false, error: 'Você não pode excluir seu próprio usuário atualmente conectado.' };
    const target = profilesState.find(p => p.id === id);
    if (!target) return { success: false, error: 'Usuário não encontrado.' };
    try {
      await dbExcluirUsuario(id);
    } catch (e: any) {
      return { success: false, error: e?.message || 'Não foi possível excluir o usuário.' };
    }
    setProfilesState(prev => prev.filter(p => p.id !== id));
    setProfissionaisState(prev => prev.some(p => p.usuario_id === id) ? prev.map(p => p.usuario_id === id ? { ...p, usuario_id: null } : p) : prev);
    registrarLog('EXCLUSAO_USUARIO', 'profiles', id, { nome: target.nome, email: target.email, papel: target.papel });
    return { success: true };
  }, [currentUser.id, profilesState, registrarLog]);

  // Login validado no servidor (senha com hash scrypt, cookie HttpOnly, bloqueio após tentativas falhas)
  const login = useCallback(async (emailOuNome: string, senhaDigitada?: string) => {
    const email = emailOuNome.trim();
    if (!email) return { success: false, error: 'Por favor, informe seu e-mail institucional.' };
    try {
      await api('auth/login', { method: 'POST', body: { email, senha: senhaDigitada || '' } });
      const dados = await fetchBootstrap();
      aplicarBootstrap(dados);
      dbInsertAuditLog({ id: generateUUID(), user_id: dados.user.id, user_nome: dados.user.nome, acao: 'LOGIN_SISTEMA', tabela: 'auth', registro_id: dados.user.id, detalhes: { email: dados.user.email }, created_at: new Date().toISOString() } as AuditLogItem);
      return { success: true };
    } catch (e: any) {
      return { success: false, error: e?.message || 'Não foi possível entrar. Tente novamente.' };
    }
  }, [aplicarBootstrap]);

  const logout = useCallback(() => {
    registrarLog('LOGOUT_SISTEMA', 'auth', currentUser.id, { email: currentUser.email });
    setTimeout(() => { api('auth/logout', { method: 'POST', body: {} }).catch(() => {}).finally(limparSessaoLocal); }, 150);
  }, [currentUser.id, currentUser.email, registrarLog, limparSessaoLocal]);

  const importarAlunosEmLote = useCallback(async (linhasValidadas: any[], arquivoNome?: string) => {
    // Núcleo importa para qualquer escola. Usuário de escola importa só para a escola dele;
    // o(a) Professor(a) de AEE importa e os alunos ficam vinculados a ele(a).
    if (!ehNucleo && !minhaEscolaId) return { success: false, totalImportados: 0, error: 'Seu usuário não está vinculado a uma escola.' };
    if (ehProfessor && !meuProfissionalId) {
      return { success: false, totalImportados: 0, error: 'Seu cadastro de Professor(a) de AEE ainda não está ligado ao seu usuário. Peça ao Núcleo para conferir em Usuários.' };
    }

    const agora = new Date().toISOString();
    const escolas = [...escolasState];
    const turmas = [...turmasState];
    const profs = [...profissionaisState];
    const alunos = [...alunosState];
    const mesma = (a?: string, b?: string) => normalizarNome(a || '') === normalizarNome(b || '');
    let total = 0;

    for (const linha of linhasValidadas.filter((r: any) => r.valida)) {
      const { escola_nome, turma_nome, professor_nome, acompanhante_nome, ...dados } = linha.normalized;

      let escolaId: string = ehNucleo ? dados.escola_id : (minhaEscolaId as string);
      if (!escolaId) {
        let esc = escolas.find(e => mesma(e.nome, escola_nome));
        if (!esc) {
          esc = { id: generateUUID(), codigo: `ESC-IMP-${generateUUID().slice(0, 6).toUpperCase()}`, nome: escola_nome, municipio: 'Altamira', ativa: true, created_at: agora };
          escolas.push(esc);
        }
        escolaId = esc.id;
      }

      let turmaId: string | null = null;
      if (turma_nome) {
        let t = turmas.find(x => x.escola_id === escolaId && (mesma(x.nome, turma_nome) || mesma(x.codigo, turma_nome)));
        if (!t) {
          // turma nova: usa o turno informado na planilha (não presume "manhã")
          t = { id: generateUUID(), escola_id: escolaId, codigo: turma_nome, nome: turma_nome, turno: dados.turno || '', ano_letivo: new Date().getFullYear(), created_at: agora } as Turma;
          turmas.push(t);
        }
        turmaId = t.id;
        // turma que já existia sem turno: completa com o turno da planilha
        if (!normalizarTurno(t.turno) && dados.turno) {
          const atualizada = { ...t, turno: dados.turno } as Turma;
          turmas[turmas.indexOf(t)] = atualizada;
        }
      }

      let profId: string | null = ehProfessor ? meuProfissionalId : null;
      if (professor_nome && !ehProfessor) {
        let p = profs.find(x => x.escola_id === escolaId && x.tipo === 'professor_aee' && mesma(x.nome, professor_nome));
        if (!p) {
          p = { id: generateUUID(), escola_id: escolaId, nome: professor_nome, tipo: 'professor_aee', ativo: true, created_at: agora } as Profissional;
          profs.push(p);
        }
        profId = p.id;
      }

      const temAcomp = Boolean(dados.contrato_acompanhante || acompanhante_nome);
      // campos vazios da planilha não apagam o que já está cadastrado
      const preenchidos = Object.fromEntries(Object.entries(dados).filter(([, v]) => v !== '' && v !== undefined && v !== null));
      const vinculos = {
        escola_id: escolaId,
        // registro de quando/quem/qual arquivo importou este aluno
        importado_em: agora,
        importado_por: currentUser.nome,
        ...(arquivoNome ? { arquivo_importacao: arquivoNome } : {}),
        ...(turmaId ? { turma_id: turmaId } : {}),
        ...(profId ? { professor_aee_id: profId } : {}),
        ...(temAcomp ? { contrato_acompanhante: true, necessita_acompanhante: true } : {}),
      };

      const idx = alunos.findIndex(x => x.codigo.toLowerCase() === String(dados.codigo).toLowerCase() && (ehNucleo || x.escola_id === escolaId));
      if (idx >= 0) {
        alunos[idx] = { ...alunos[idx], ...preenchidos, ...vinculos, ativo: true, updated_by: currentUser.id, updated_at: agora } as Aluno;
      } else {
        alunos.unshift({
          ciclo: 1, serie: '', cid: '', numero_processo: '', observacoes: '', turma_id: null, professor_aee_id: null, acompanhante_id: null,
          ...dados, ...vinculos,
          id: generateUUID(), ativo: true, created_by: currentUser.id, updated_by: currentUser.id, created_at: agora, updated_at: agora,
        } as Aluno);
      }
      total++;
    }

    setEscolasState(escolas);
    setTurmasState(turmas);
    setProfissionaisState(profs);
    setAlunosState(alunos);
    registrarLog('IMPORTACAO_EXCEL', 'alunos', undefined, { total, data_hora: agora, arquivo: arquivoNome || '' });
    return { success: total > 0, totalImportados: total, importadoEm: agora, error: total ? undefined : 'Nenhuma linha válida.' };
  }, [ehNucleo, minhaEscolaId, ehProfessor, meuProfissionalId, currentUser.id, currentUser.nome, escolasState, turmasState, profissionaisState, alunosState, registrarLog]);

  const value = useMemo(() => ({
    isAuthenticated,
    login,
    logout,
    currentUser,
    setCurrentUser: (u: Profile) => setCurrentUserId(u.id),
    carregando,
    syncErro,
    limparSyncErro: () => setSyncErro(null),
    ehNucleo,
    minhaEscolaId,
    minhaEscola,
    escolas,
    profissionais,
    turmas,
    alunos,
    pdis,
    estudosDeCaso: estudosDeCasoState,
    peis: peisState,
    oficios,
    documentos,
    usuarios,
    auditLogs,
    auditoriaLogs: auditLogs,
    todasEscolas,
    salvarAluno,
    inativarAluno,
    salvarEscola,
    inativarEscola,
    excluirEscola,
    salvarTurma,
    excluirTurma,
    salvarProfissional,
    inativarProfissional,
    salvarPDI,
    salvarEstudoDeCaso,
    excluirEstudoDeCaso,
    salvarPEI,
    excluirPEI,
    obterEstudoDeCaso,
    obterPEI,
    salvarDocumento,
    excluirDocumento,
    salvarOficio,
    registrarRespostaOficio,
    proximoNumeroOficio,
    salvarUsuario,
    alternarStatusUsuario,
    excluirUsuario,
    registrarLog,
    importarAlunosEmLote,
  }), [
    isAuthenticated,
    login,
    logout,
    currentUser,
    ehNucleo,
    minhaEscolaId,
    minhaEscola,
    escolas,
    profissionais,
    turmas,
    alunos,
    pdis,
    estudosDeCasoState,
    peisState,
    oficios,
    documentos,
    usuarios,
    auditLogs,
    todasEscolas,
    salvarAluno,
    inativarAluno,
    salvarEscola,
    inativarEscola,
    excluirEscola,
    salvarTurma,
    excluirTurma,
    salvarProfissional,
    inativarProfissional,
    salvarPDI,
    salvarEstudoDeCaso,
    excluirEstudoDeCaso,
    salvarPEI,
    excluirPEI,
    obterEstudoDeCaso,
    obterPEI,
    salvarDocumento,
    excluirDocumento,
    salvarOficio,
    registrarRespostaOficio,
    proximoNumeroOficio,
    salvarUsuario,
    alternarStatusUsuario,
    excluirUsuario,
    registrarLog,
    importarAlunosEmLote,
    carregando,
    syncErro,
  ]);

  return (
    <AppStoreContext.Provider value={value}>
      {children}
    </AppStoreContext.Provider>
  );
};

export const useAppStore = () => {
  const context = useContext(AppStoreContext);
  if (!context) {
    throw new Error('useAppStore deve ser usado dentro de AppStoreProvider');
  }
  return context;
};
