import React, { useState } from 'react';
import { useAppStore } from '../lib/store';
import { AlunoComStatus, Aluno, SituacaoDoc, SexoTipo, TipoDocumento, TIPOS_DOCUMENTO, rotuloTipoDocumento } from '../types';
import { StatusBadge } from './StatusBadge';
import { CamposAcompanhante } from './CamposAcompanhante';
import { CamposCid } from './CamposCid';
import { OPCOES_TURNO, normalizarTurno, ROTULO_TURNO_CURTO } from '../lib/turno';
import { normalizarCids } from '../lib/cid';
import { AlunoSchema, CidValidator } from '../lib/validators';
import { imprimirHtml } from '../lib/documentos/imprimirDocumento';
import { gerarHtmlPEI } from '../lib/documentos/geradorHtmlPEI';
import { PEIModal } from './PEIModal';
import { EstudoDeCasoModal } from './EstudoDeCasoModal';
import { ConfirmarExclusao } from './ConfirmarExclusao';
import { gerarHtmlEstudoDeCaso } from '../lib/documentos/geradorHtmlEstudoDeCaso';
import { AnexosPEI } from './AnexosPEI';
import { OPCOES_ANO } from '../lib/anoEnsino';
import { formatarNumeroOficio, remetenteDoOficio } from '../lib/oficio/gerador';
import { enviarArquivo, abrirDocumento, ACCEPT_ARQUIVOS, DESCRICAO_FORMATOS, formatoDoArquivo, podeVisualizar } from '../lib/api/files';
import { 
  X, 
  User, 
  HeartHandshake, 
  FileText, 
  Award, 
  Mail, 
  Check, 
  AlertCircle, 
  Upload, 
  Download, 
  Plus, 
  Trash2, 
  Calendar,
  Clock,
  Printer,
  Eye
} from 'lucide-react';

interface AlunoModalProps {
  aluno: AlunoComStatus | null;
  modoEdicao?: boolean;
  abaInicial?: 'dados' | 'atendimento' | 'documentos' | 'pei' | 'oficios';
  onFechar: () => void;
}

export const AlunoModal: React.FC<AlunoModalProps> = ({
  aluno,
  modoEdicao = false,
  abaInicial = 'dados',
  onFechar,
}) => {
  const { 
    escolas, 
    turmas, 
    profissionais, 
    obterPEI, 
    obterEstudoDeCaso,
    excluirEstudoDeCaso,
    documentos, 
    oficios, 
    salvarAluno, 
    salvarDocumento, 
    excluirDocumento, 
    ehNucleo, 
    minhaEscolaId, 
    currentUser 
  } = useAppStore();

  const [abaAtiva, setAbaAtiva] = useState<'dados' | 'atendimento' | 'documentos' | 'pei' | 'oficios'>(abaInicial);
  const [editando, setEditando] = useState(modoEdicao || !aluno);
  const [salvando, setSalvando] = useState(false);
  const [erroMsg, setErroMsg] = useState<string | null>(null);
  const [sucessoMsg, setSucessoMsg] = useState<string | null>(null);

  // Formulário do Aluno
  const [formData, setFormData] = useState<Partial<Aluno>>({
    id: aluno?.id,
    codigo: aluno?.codigo || `ALU-${Date.now().toString().slice(-4)}`,
    nome: aluno?.nome || '',
    data_nascimento: aluno?.data_nascimento || '',
    idade_informada: aluno?.idade_informada,
    sexo: aluno?.sexo || 'M',
    endereco: aluno?.endereco || '',
    escola_id: aluno?.escola_id || (ehNucleo ? (escolas[0]?.id || '') : (minhaEscolaId || '')),
    turma_id: aluno?.turma_id || '',
    ciclo: aluno?.ciclo || 1,
    serie: aluno?.serie || '',
    situacao_doc: aluno?.situacao_doc || 'com_laudo',
    cid: normalizarCids(aluno?.cid || ''),
    turno: normalizarTurno(aluno?.turno) || normalizarTurno(turmas.find(t => t.id === aluno?.turma_id)?.turno),
    numero_processo: aluno?.numero_processo || '',
    contrato_acompanhante: aluno?.contrato_acompanhante ?? false,
    necessita_professor_aee: aluno?.necessita_professor_aee ?? true,
    necessita_acompanhante: aluno?.necessita_acompanhante ?? false,
    professor_aee_id: aluno?.professor_aee_id || '',
    acompanhante_id: aluno?.acompanhante_id || '',
    observacoes: aluno?.observacoes || '',
  });

  // Turmas e Profissionais da escola selecionada
  const turmasDisponiveis = turmas.filter(t => t.escola_id === formData.escola_id);
  const professoresDisponiveis = profissionais.filter(p => p.escola_id === formData.escola_id && p.tipo === 'professor_aee');

  // PEI do Aluno
  const peiDoAluno = aluno ? obterPEI(aluno.id) : undefined;
  const [peiAberto, setPeiAberto] = useState(false);

  // Estudo de Caso preenchido no sistema (fica na pasta do aluno)
  const estudoDoAluno = aluno ? obterEstudoDeCaso(aluno.id) : undefined;
  const [estudoAberto, setEstudoAberto] = useState(false);
  const [confirmarExcluirEstudo, setConfirmarExcluirEstudo] = useState(false);

  // Documentos do Aluno
  const docsDoAluno = documentos.filter(d => d.aluno_id === aluno?.id);

  // Ofícios que citam este aluno
  const oficiosDoAluno = oficios.filter(o => o.alunos_ids?.includes(aluno?.id || ''));

  // Estado de Upload de Documento
  const [docTitulo, setDocTitulo] = useState('');
  const [docTipo, setDocTipo] = useState<TipoDocumento>('laudo');

  // Manipulador de salvamento de Aluno
  const handleSalvarAluno = async (e: React.FormEvent) => {
    e.preventDefault();
    setErroMsg(null);
    setSucessoMsg(null);

    // Validação Zod
    const validacao = AlunoSchema.safeParse({
      ...formData,
      cid: normalizarCids(formData.cid || ''),
      turno: formData.turno || '',
    });

    if (!validacao.success) {
      const err = validacao.error.issues[0]?.message || 'Dados inválidos no formulário';
      setErroMsg(err);
      return;
    }

    setSalvando(true);
    const res = await salvarAluno({
      ...formData,
      cid: normalizarCids(formData.cid || ''),
      turno: formData.turno || '',
      turma_id: formData.turma_id || null,
      professor_aee_id: formData.professor_aee_id || null,
      acompanhante_id: formData.acompanhante_id || null,
    });
    setSalvando(false);

    if (res.success) {
      setSucessoMsg('Dados do aluno gravados com sucesso!');
      setEditando(false);
      setTimeout(() => setSucessoMsg(null), 3000);
      if (!aluno) {
        onFechar();
      }
    } else {
      setErroMsg(res.error || 'Erro ao gravar dados');
    }
  };

  // Envio real do arquivo (Blob privado) + registro do documento no banco
  const handleUploadDoc = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!aluno || !e.target.files?.[0]) return;
    const file = e.target.files[0];
    e.target.value = '';
    setSucessoMsg('Enviando arquivo…');
    try {
      const enviado = await enviarArquivo(aluno.id, file);
      const res = await salvarDocumento({
        aluno_id: aluno.id,
        escola_id: aluno.escola_id,
        tipo: docTipo,
        titulo: docTitulo.trim() || file.name,
        file_name: enviado.nome,
        storage_path: enviado.pathname,
        mime_type: enviado.contentType,
        tamanho_bytes: enviado.size,
        enviado_por: currentUser.id,
      });
      if (res.success) {
        setDocTitulo('');
        setSucessoMsg('Documento enviado e guardado com segurança.');
        setTimeout(() => setSucessoMsg(null), 3000);
      } else { setSucessoMsg(null); alert(res.error || 'Não foi possível registrar o documento.'); }
    } catch (err: any) {
      setSucessoMsg(null);
      alert(err?.message || 'Falha ao enviar o arquivo.');
    }
  };


  return (
    <div 
      id="aluno-modal-overlay"
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
    >
      <div 
        id="aluno-modal-container"
        className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150"
      >
        {/* Cabeçalho do Modal */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-sky-100 text-sky-700 flex items-center justify-center font-bold text-lg shadow-2xs">
              <User className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-bold text-slate-900">
                  {aluno ? aluno.nome : 'Novo Aluno da Educação Especial'}
                </h2>
                {aluno && <StatusBadge status={aluno.status_atendimento} tamanho="sm" />}
              </div>
              <p className="text-xs text-slate-500">
                {aluno ? `${aluno.codigo} • ${aluno.escola_nome}` : 'Preencha os dados de matrícula e necessidades de AEE'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onFechar}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Abas de Navegação */}
        {aluno && (
          <div className="grid grid-cols-2 sm:flex border-b border-slate-200 bg-white px-3 sm:px-5 gap-x-3 sm:gap-4 text-xs font-semibold">
            <button
              type="button"
              id="tab-dados"
              onClick={() => setAbaAtiva('dados')}
              className={`py-3 border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                abaAtiva === 'dados' ? 'border-sky-600 text-sky-700' : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <User className="w-3.5 h-3.5" />
              Dados Cadastrais
            </button>
            <button
              type="button"
              id="tab-atendimento"
              onClick={() => setAbaAtiva('atendimento')}
              className={`py-3 border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                abaAtiva === 'atendimento' ? 'border-sky-600 text-sky-700' : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <HeartHandshake className="w-3.5 h-3.5" />
              Atendimento & Semáforo
            </button>
            <button
              type="button"
              id="tab-documentos"
              onClick={() => setAbaAtiva('documentos')}
              className={`py-3 border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                abaAtiva === 'documentos' ? 'border-sky-600 text-sky-700' : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              Laudo / Estudo de Caso ({docsDoAluno.length})
            </button>
            <button
              type="button"
              id="tab-pei"
              onClick={() => setAbaAtiva('pei')}
              className={`py-3 border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                abaAtiva === 'pei' ? 'border-sky-600 text-sky-700' : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Award className="w-3.5 h-3.5" />
              PEI (Plano Individualizado)
            </button>
            {(
              <button
                type="button"
                id="tab-oficios"
                onClick={() => setAbaAtiva('oficios')}
                className={`py-3 border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                  abaAtiva === 'oficios' ? 'border-sky-600 text-sky-700' : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Mail className="w-3.5 h-3.5" />
                Ofícios Relacionados ({oficiosDoAluno.length})
              </button>
            )}
          </div>
        )}

        {/* Mensagens de Alerta */}
        {erroMsg && (
          <div className="m-4 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 flex-shrink-0 text-red-600" />
            <span>{erroMsg}</span>
          </div>
        )}
        {sucessoMsg && (
          <div className="m-4 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
            <Check className="w-4 h-4 flex-shrink-0 text-emerald-600" />
            <span>{sucessoMsg}</span>
          </div>
        )}

        {/* Corpo do Modal com Conteúdo de cada Aba */}
        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {/* ================= ABA 1: DADOS CADASTRAIS ================= */}
          {abaAtiva === 'dados' && (
            <form onSubmit={handleSalvarAluno} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Código do Aluno *</label>
                  <input
                    type="text"
                    disabled={!editando}
                    value={formData.codigo}
                    onChange={(e) => setFormData({ ...formData, codigo: e.target.value })}
                    required
                    className="w-full text-xs rounded-lg border border-slate-200 p-2 bg-slate-50 disabled:bg-slate-100 disabled:text-slate-500 focus:bg-white focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nome Completo do Estudante *</label>
                  <input
                    type="text"
                    disabled={!editando}
                    value={formData.nome}
                    onChange={(e) => setFormData({ ...formData, nome: e.target.value })}
                    required
                    className="w-full text-xs rounded-lg border border-slate-200 p-2 bg-slate-50 disabled:bg-slate-100 focus:bg-white focus:ring-2 focus:ring-sky-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Data de Nascimento</label>
                  <input
                    type="date"
                    disabled={!editando}
                    value={formData.data_nascimento || ''}
                    onChange={(e) => setFormData({ ...formData, data_nascimento: e.target.value })}
                    className="w-full text-xs rounded-lg border border-slate-200 p-2 bg-slate-50 disabled:bg-slate-100 focus:bg-white focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Idade Informada (anos)</label>
                  <input
                    type="number"
                    disabled={!editando}
                    value={formData.idade_informada || ''}
                    onChange={(e) => setFormData({ ...formData, idade_informada: e.target.value ? parseInt(e.target.value, 10) : undefined })}
                    placeholder="Se não tiver data"
                    className="w-full text-xs rounded-lg border border-slate-200 p-2 bg-slate-50 disabled:bg-slate-100 focus:bg-white focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Sexo</label>
                  <select
                    disabled={!editando}
                    value={formData.sexo || ''}
                    onChange={(e) => setFormData({ ...formData, sexo: e.target.value as SexoTipo })}
                    className="w-full text-xs rounded-lg border border-slate-200 p-2 bg-slate-50 disabled:bg-slate-100 focus:bg-white focus:ring-2 focus:ring-sky-500"
                  >
                    <option value="M">Masculino (M)</option>
                    <option value="F">Feminino (F)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Ano (Ensino Médio)</label>
                  <select
                    disabled={!editando}
                    value={formData.ciclo || 1}
                    onChange={(e) => setFormData({ ...formData, ciclo: parseInt(e.target.value, 10) as 1 | 2 | 3 })}
                    className="w-full text-xs rounded-lg border border-slate-200 p-2 bg-slate-50 disabled:bg-slate-100 focus:bg-white focus:ring-2 focus:ring-sky-500"
                  >
                    {OPCOES_ANO.map(o => <option key={o.valor} value={o.valor}>{o.rotulo}</option>)}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {/* Escola */}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Escola *</label>
                  <select
                    disabled={!editando || !ehNucleo}
                    value={formData.escola_id}
                    onChange={(e) => setFormData({ ...formData, escola_id: e.target.value, turma_id: '' })}
                    required
                    className="w-full text-xs rounded-lg border border-slate-200 p-2 bg-slate-50 disabled:bg-slate-100 focus:bg-white focus:ring-2 focus:ring-sky-500"
                  >
                    {escolas.map((e) => (
                      <option key={e.id} value={e.id}>{e.nome}</option>
                    ))}
                  </select>
                </div>

                {/* Turma */}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Turma</label>
                  <select
                    disabled={!editando}
                    value={formData.turma_id || ''}
                    onChange={(e) => {
                      const turmaEscolhida = turmasDisponiveis.find(t => t.id === e.target.value);
                      // se o turno do aluno ainda não foi marcado, usa o turno da turma
                      setFormData({ ...formData, turma_id: e.target.value, turno: formData.turno || normalizarTurno(turmaEscolhida?.turno) });
                    }}
                    className="w-full text-xs rounded-lg border border-slate-200 p-2 bg-slate-50 disabled:bg-slate-100 focus:bg-white focus:ring-2 focus:ring-sky-500"
                  >
                    <option value="">Sem Turma Cadastrada</option>
                    {turmasDisponiveis.map((t) => (
                      <option key={t.id} value={t.id}>{t.nome}{normalizarTurno(t.turno) ? ` (${ROTULO_TURNO_CURTO[normalizarTurno(t.turno) as keyof typeof ROTULO_TURNO_CURTO]})` : ''}</option>
                    ))}
                  </select>
                </div>

                {/* Turno em que o aluno estuda */}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Turno que estuda</label>
                  <select
                    disabled={!editando}
                    value={formData.turno || ''}
                    onChange={(e) => setFormData({ ...formData, turno: e.target.value as Aluno['turno'] })}
                    className="w-full text-xs rounded-lg border border-slate-200 p-2 bg-slate-50 disabled:bg-slate-100 focus:bg-white focus:ring-2 focus:ring-sky-500"
                  >
                    <option value="">Não informado</option>
                    {OPCOES_TURNO.map(o => (
                      <option key={o.valor} value={o.valor}>{o.rotulo}</option>
                    ))}
                  </select>
                </div>

              </div>

              {aluno?.importado_em && (
                <p className="text-[11px] text-slate-500">
                  Importado por planilha em <strong>{new Date(aluno.importado_em).toLocaleDateString('pt-BR')}</strong> às{' '}
                  <strong>{new Date(aluno.importado_em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</strong>
                  {aluno.importado_por ? ` por ${aluno.importado_por}` : ''}{aluno.arquivo_importacao ? ` (${aluno.arquivo_importacao})` : ''}
                </p>
              )}

              {/* Situação Documental, CID e Campos Condicionais (Regra 4.1) */}
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-4">
                <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                  Situação Documental e Laudo Médico (Regra 4.1)
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Situação Documental *</label>
                    <select
                      disabled={!editando}
                      value={formData.situacao_doc}
                      onChange={(e) => setFormData({ ...formData, situacao_doc: e.target.value as SituacaoDoc })}
                      className="w-full text-xs rounded-lg border border-slate-200 p-2 bg-white focus:ring-2 focus:ring-sky-500 font-medium"
                    >
                      <option value="com_laudo">Com Laudo Homologado</option>
                      <option value="estudo_de_caso">Estudo de Caso Pedagógico</option>
                      <option value="sem_laudo">Sem Laudo / Em Triagem</option>
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      CID(s) do aluno (opcional)
                    </label>
                    <CamposCid
                      disabled={!editando}
                      valor={formData.cid || ''}
                      onChange={(cid) => setFormData({ ...formData, cid })}
                    />
                  </div>

                  {/* Campos Condicionais: aparecem para com_laudo e estudo_de_caso */}
                  {(formData.situacao_doc === 'com_laudo' || formData.situacao_doc === 'estudo_de_caso') && (
                    <>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Nº do Processo Administrativo
                        </label>
                        <input
                          type="text"
                          disabled={!editando}
                          value={formData.numero_processo || ''}
                          onChange={(e) => setFormData({ ...formData, numero_processo: e.target.value })}
                          placeholder="Ex.: PROC-2026/0122-SEDUC"
                          className="w-full text-xs rounded-lg border border-slate-200 p-2 bg-white focus:ring-2 focus:ring-sky-500"
                        />
                      </div>
                    </>
                  )}
                </div>

                <div className="pt-2 border-t border-slate-200">
                  <CamposAcompanhante
                    dados={formData}
                    desabilitado={!editando}
                    onChange={(campos) => setFormData({ ...formData, ...campos })}
                  />
                </div>
              </div>

              {/* Endereço e Observações */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Endereço Residencial</label>
                  <input
                    type="text"
                    disabled={!editando}
                    value={formData.endereco || ''}
                    onChange={(e) => setFormData({ ...formData, endereco: e.target.value })}
                    className="w-full text-xs rounded-lg border border-slate-200 p-2 bg-slate-50 disabled:bg-slate-100 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Observações Gerais</label>
                  <input
                    type="text"
                    disabled={!editando}
                    value={formData.observacoes || ''}
                    onChange={(e) => setFormData({ ...formData, observacoes: e.target.value })}
                    className="w-full text-xs rounded-lg border border-slate-200 p-2 bg-slate-50 disabled:bg-slate-100 focus:bg-white"
                  />
                </div>
              </div>

              {/* Botões de Ação */}
              <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-2.5">
                {!editando ? (
                  <button
                    type="button"
                    onClick={() => setEditando(true)}
                    className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold shadow-xs transition-colors"
                  >
                    Editar Dados
                  </button>
                ) : (
                  <>
                    {aluno && (
                      <button
                        type="button"
                        onClick={() => setEditando(false)}
                        className="px-4 py-2 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-semibold"
                      >
                        Cancelar
                      </button>
                    )}
                    <button
                      type="submit"
                      disabled={salvando}
                      className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition-colors flex items-center gap-1.5"
                    >
                      <Check className="w-4 h-4" />
                      {salvando ? 'Gravando...' : 'Salvar Alterações'}
                    </button>
                  </>
                )}
              </div>
            </form>
          )}

          {/* ================= ABA 2: ATENDIMENTO & SEMÁFORO ================= */}
          {abaAtiva === 'atendimento' && aluno && (
            <div className="space-y-6">
              {/* Card do Semáforo Calculado */}
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-4">
                <div>
                  <div className="text-xs text-slate-500 font-medium">Status de Atendimento Atual:</div>
                  <div className="mt-1">
                    <StatusBadge status={aluno.status_atendimento} tamanho="lg" />
                  </div>
                </div>
              </div>

              {/* Gestão de Necessidades e Vínculo de Profissionais */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                {/* Professor AEE */}
                <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold uppercase text-slate-900">Professor de AEE</h4>
                    <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700">
                      <input
                        type="checkbox"
                        checked={formData.necessita_professor_aee}
                        onChange={(e) => setFormData({ ...formData, necessita_professor_aee: e.target.checked })}
                        className="w-4 h-4 rounded-sm text-sky-600"
                      />
                      Necessita
                    </label>
                  </div>

                  <div className="pt-2">
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Professor AEE Vinculado da Escola:
                    </label>
                    <select
                      value={formData.professor_aee_id || ''}
                      onChange={(e) => setFormData({ ...formData, professor_aee_id: e.target.value || null })}
                      disabled={currentUser.papel === 'professor_aee'}
                      className="w-full text-xs rounded-lg border border-slate-200 p-2 bg-slate-50 font-medium text-slate-800 focus:ring-2 focus:ring-sky-500"
                    >
                      <option value="">Nenhum professor vinculado</option>
                      {professoresDisponiveis.map(p => (
                        <option key={p.id} value={p.id}>{p.nome} ({p.documento_ou_matricula || 'SEDUC'})</option>
                      ))}
                    </select>
                  </div>

                  <div className="text-[11px] text-slate-500">
                    {formData.necessita_professor_aee && !formData.professor_aee_id && (
                      <span className="text-purple-600 font-semibold">
                        Atenção: Aluno necessita de Professor AEE mas nenhum está alocado.
                      </span>
                    )}
                  </div>
                </div>

                {/* Acompanhante */}
                <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
                  <h4 className="text-xs font-bold uppercase text-slate-900">Acompanhante / Cuidador</h4>
                  <CamposAcompanhante
                    dados={formData}
                    onChange={(campos) => setFormData({ ...formData, ...campos })}
                  />
                </div>
              </div>

              <div className="flex justify-end pt-3">
                <button
                  type="button"
                  onClick={handleSalvarAluno}
                  disabled={salvando}
                  className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition-colors flex items-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  Atualizar Vínculos de Atendimento
                </button>
              </div>
            </div>
          )}

          {/* ================= ABA 3: LAUDO / ESTUDO DE CASO (DOCUMENTOS) ================= */}
          {abaAtiva === 'documentos' && aluno && (
            <div className="space-y-5">
              {/* Estudo de Caso preenchido no sistema */}
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900">Estudo de Caso (preenchido no sistema)</h3>
                  {estudoDoAluno && (
                    <span className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                      estudoDoAluno.status === 'concluido' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                    }`}>
                      {estudoDoAluno.status === 'concluido' ? 'Concluído' : 'Rascunho'}
                    </span>
                  )}
                </div>
                <p className="text-slate-600">
                  {estudoDoAluno
                    ? `Preenchido em ${(estudoDoAluno.data_preenchimento || '').split('-').reverse().join('/')}. Fica guardado aqui na pasta do estudante — não precisa imprimir para arquivar. Imprima só se precisar do papel assinado.`
                    : 'Este estudante ainda não tem estudo de caso preenchido no sistema.'}
                </p>
                <div className="grid grid-cols-1 sm:flex gap-2">
                  <button
                    type="button"
                    onClick={() => setEstudoAberto(true)}
                    className="min-h-11 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-bold"
                  >
                    {estudoDoAluno ? 'Abrir / corrigir estudo de caso' : 'Preencher estudo de caso'}
                  </button>
                  {estudoDoAluno && (
                    <>
                      <button
                        type="button"
                        onClick={() => imprimirHtml(gerarHtmlEstudoDeCaso(estudoDoAluno), `Estudo_de_Caso_${aluno.nome.replace(/\s+/g, '_')}`)}
                        className="min-h-11 px-4 py-2 rounded-lg border border-slate-200 bg-white text-slate-700 font-semibold flex items-center justify-center gap-1.5"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        Imprimir / Baixar
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmarExcluirEstudo(true)}
                        className="min-h-11 px-4 py-2 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 font-semibold"
                      >
                        Excluir
                      </button>
                    </>
                  )}
                </div>
                {estudoAberto && <EstudoDeCasoModal key={aluno.id} aluno={aluno} isOpen onClose={() => setEstudoAberto(false)} />}
                <ConfirmarExclusao
                  aberto={confirmarExcluirEstudo}
                  titulo="Excluir este estudo de caso?"
                  descricao={<>O estudo de caso de <strong>{aluno.nome}</strong>{estudoDoAluno?.status === 'concluido' ? ' (já concluído)' : ''} será apagado do sistema. Depois, você pode preencher um novo.</>}
                  onCancelar={() => setConfirmarExcluirEstudo(false)}
                  onConfirmar={async () => {
                    if (estudoDoAluno) await excluirEstudoDeCaso(estudoDoAluno.id);
                    setConfirmarExcluirEstudo(false);
                  }}
                />
              </div>

              {/* Painel de Upload */}
              <div className="p-4 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 text-center space-y-3">
                <div className="w-10 h-10 rounded-full bg-sky-100 text-sky-600 flex items-center justify-center mx-auto">
                  <Upload className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-slate-900">
                    Anexar Laudo, Estudo de Caso, PAEE ou PEI (PDF, Word e outros formatos — até 4 MB)
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Armazenamento privado: só usuários autorizados da escola e do Núcleo abrem os arquivos. Formatos aceitos: {DESCRICAO_FORMATOS}. Até 4 MB; fotos são reduzidas automaticamente.
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  <select
                    value={docTipo}
                    onChange={(e) => setDocTipo(e.target.value as TipoDocumento)}
                    className="w-full sm:w-auto max-w-full text-xs rounded-lg border border-slate-200 px-3 py-1.5 bg-white font-medium text-slate-700"
                  >
                    {TIPOS_DOCUMENTO.map(t => <option key={t.valor} value={t.valor}>{t.rotulo}</option>)}
                  </select>

                  <input
                    type="text"
                    value={docTitulo}
                    onChange={(e) => setDocTitulo(e.target.value)}
                    placeholder="Título do documento..."
                    className="text-xs rounded-lg border border-slate-200 px-3 py-1.5 bg-white w-full sm:w-52"
                  />

                  <label className="cursor-pointer px-4 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold shadow-xs transition-colors flex items-center gap-1.5">
                    <Plus className="w-3.5 h-3.5" />
                    Selecionar Arquivo
                    <input
                      type="file"
                      accept={ACCEPT_ARQUIVOS}
                      onChange={handleUploadDoc}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              {/* Lista de Documentos Anexados */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase text-slate-700 tracking-wider">
                  Documentos Anexados ({docsDoAluno.length})
                </h4>

                {docsDoAluno.length === 0 ? (
                  <div className="text-center py-6 text-slate-400 text-xs border border-slate-200 rounded-xl bg-slate-50">
                    Nenhum laudo ou documento anexado ainda para este aluno.
                  </div>
                ) : (
                  docsDoAluno.map((doc) => (
                    <div
                      key={doc.id}
                      className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 transition-colors"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center font-bold text-xs">
                          <FileText className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-xs font-bold text-slate-900">{doc.titulo}</div>
                          <div className="text-[10px] text-slate-500 flex items-center gap-2">
                            <span>{rotuloTipoDocumento(doc.tipo)}</span>
                            <span>•</span>
                            <span>{doc.tamanho_bytes ? `${Math.round(doc.tamanho_bytes / 1024)} KB` : '—'}</span>
                            <span>•</span>
                            <span>Enviado em {new Date(doc.created_at).toLocaleDateString('pt-BR')}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {podeVisualizar(doc.file_name, doc.mime_type) && (
                          <button
                            type="button"
                            onClick={() => abrirDocumento(doc.id, doc.file_name || doc.titulo, 'abrir')}
                            className="px-2.5 py-1 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 text-xs font-medium flex items-center gap-1"
                            title="Visualizar no navegador"
                          >
                            <Eye className="w-3 h-3" />
                            Abrir
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => abrirDocumento(doc.id, doc.file_name || doc.titulo, 'baixar')}
                          className="px-2.5 py-1 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 text-xs font-medium flex items-center gap-1"
                          title={`Salvar o arquivo original (${formatoDoArquivo(doc.file_name, doc.mime_type)})`}
                        >
                          <Download className="w-3 h-3" />
                          Baixar {formatoDoArquivo(doc.file_name, doc.mime_type)}
                        </button>
                        <button
                          type="button"
                          onClick={() => { if (confirm(`Excluir o documento "${doc.titulo}"? Esta ação não pode ser desfeita.`)) excluirDocumento(doc.id); }}
                          className="p-1 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                          title="Excluir documento"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* ================= ABA 4: PEI (PLANO EDUCACIONAL INDIVIDUALIZADO) ================= */}
          {abaAtiva === 'pei' && aluno && (
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3 text-xs">
              <h3 className="text-sm font-bold text-slate-900">Plano Educacional Individualizado (PEI)</h3>
              <p className="text-slate-600">
                {peiDoAluno
                  ? `PEI ${peiDoAluno.ano_letivo} — situação: ${peiDoAluno.status}. Elaborado em ${peiDoAluno.data_elaboracao?.split('-').reverse().join('/')}.`
                  : 'Este estudante ainda não tem PEI cadastrado.'}
              </p>
              <div className="flex flex-col sm:flex-row gap-2">
                <button
                  type="button"
                  onClick={() => setPeiAberto(true)}
                  className="min-h-11 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-bold"
                >
                  {peiDoAluno ? 'Abrir / editar PEI' : 'Preencher PEI'}
                </button>
                {peiDoAluno && (
                  <button
                    type="button"
                    onClick={() => imprimirHtml(gerarHtmlPEI(peiDoAluno), `PEI_${aluno.nome.replace(/\s+/g, '_')}`)}
                    className="min-h-11 px-4 py-2 rounded-lg border border-slate-200 bg-white text-slate-700 font-semibold flex items-center justify-center gap-1.5"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Imprimir / Baixar PEI
                  </button>
                )}
              </div>
              {peiAberto && <PEIModal key={aluno.id} aluno={aluno} isOpen onClose={() => setPeiAberto(false)} />}
              <div className="pt-2 border-t border-slate-200">
                <AnexosPEI aluno={aluno} />
              </div>
            </div>
          )}

          {/* ================= ABA 5: OFÍCIOS RELACIONADOS ================= */}
          {abaAtiva === 'oficios' && aluno && (
            <div className="space-y-4">
              <h4 className="text-xs font-bold uppercase text-slate-700 tracking-wider">
                {ehNucleo ? 'Ofícios que citam este estudante' : 'Ofícios da escola que citam este estudante'}
              </h4>

              {oficiosDoAluno.length === 0 ? (
                <div className="p-6 rounded-xl border border-slate-200 bg-slate-50 text-center text-xs text-slate-500">
                  Este estudante ainda não foi incluído em nenhum ofício.
                </div>
              ) : (
                oficiosDoAluno.map((oficio) => (
                  <div key={oficio.id} className="p-3 rounded-xl border border-slate-200 bg-white space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-xs text-slate-900">
                        {formatarNumeroOficio(oficio.numero, oficio.ano, remetenteDoOficio(oficio, escolas.find(e => e.id === oficio.escola_id)).sigla)}
                      </span>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase ${
                        oficio.status === 'respondido' ? 'bg-emerald-100 text-emerald-800' : 'bg-sky-100 text-sky-800'
                      }`}>
                        {oficio.status}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 font-medium">{oficio.assunto}</p>
                    {oficio.resposta_resumo && (
                      <div className="p-2 rounded-lg bg-emerald-50 text-emerald-900 text-[11px]">
                        <strong>Resposta {oficio.escola_id ? 'da DRE Altamira' : 'da SEDUC/DEEI'}:</strong> {oficio.resposta_resumo}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
