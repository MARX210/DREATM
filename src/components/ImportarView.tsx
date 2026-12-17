import React, { useState } from 'react';
import { useAppStore } from '../lib/store';
import { 
  parseExcelFile, 
  detectarMapeamentoAutomatico, 
  validarLinha, 
  ColumnMapping, 
  ParsedRow 
} from '../lib/import/excel';
import { 
  UploadCloud, 
  FileSpreadsheet, 
  Download, 
  CheckCircle2, 
  AlertTriangle, 
  XCircle, 
  ArrowRight, 
  ArrowLeft, 
  Check, 
  Sparkles,
  Info,
  X,
  History
} from 'lucide-react';
import confetti from 'canvas-confetti';
import * as XLSX from 'xlsx';
import { ACCEPT_IMPORTACAO, DESCRICAO_IMPORTACAO, TEXTO_LIMITES_IMPORTACAO } from '../lib/import/lerArquivoImportacao';
import { baixarModelo, FORMATOS_MODELO, FormatoModelo, ehLinhaDeExemplo } from '../lib/import/modelos';

export const ImportarView: React.FC = () => {
  const { escolas, turmas, alunos, importarAlunosEmLote, ehNucleo, minhaEscola, currentUser } = useAppStore();
  // Usuário de escola: todos os alunos vão para a escola dele; Professor(a) de AEE: ficam vinculados a ele(a)
  const escolaFixa = ehNucleo ? null : (minhaEscola || null);
  const ehProfessor = currentUser.papel === 'professor_aee';

  // Aviso rápido ao abrir a importação (pode fechar; volta a aparecer na próxima vez que abrir)
  const [avisoAberto, setAvisoAberto] = useState(true);

  // Histórico: agrupa os alunos pela data/hora da importação que os cadastrou/atualizou
  const historicoImportacoes = React.useMemo(() => {
    const grupos = new Map<string, { quando: string; por: string; arquivo: string; total: number }>();
    for (const a of alunos) {
      if (!a.importado_em) continue;
      const g = grupos.get(a.importado_em) || { quando: a.importado_em, por: a.importado_por || '', arquivo: a.arquivo_importacao || '', total: 0 };
      g.total++;
      grupos.set(a.importado_em, g);
    }
    return [...grupos.values()].sort((x, y) => y.quando.localeCompare(x.quando)).slice(0, 5);
  }, [alunos]);

  const formatarDataHora = (iso?: string) => {
    if (!iso) return '';
    const d = new Date(iso);
    return `${d.toLocaleDateString('pt-BR')} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
  };
  const [importadoEm, setImportadoEm] = useState<string | undefined>(undefined);
  const [gerandoModelo, setGerandoModelo] = useState<FormatoModelo | null>(null);
  const handleBaixarModelo = async (formato: FormatoModelo) => {
    setGerandoModelo(formato);
    try { await baixarModelo(formato); }
    catch { alert('Não foi possível gerar o modelo agora. Tente de novo.'); }
    finally { setGerandoModelo(null); }
  };

  const [passo, setPasso] = useState<1 | 2 | 3 | 4>(1);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [cabecalhos, setCabecalhos] = useState<string[]>([]);
  const [linhasBrutas, setLinhasBrutas] = useState<Record<string, any>[]>([]);
  const [mapeamento, setMapeamento] = useState<ColumnMapping>({
    codigo: '',
    nome: '',
    escola_nome: '',
    data_nascimento: '',
    idade: '',
    sexo: '',
    turma: '',
    turno: '',
    ciclo: '',
    serie: '',
    situacao_doc: '',
    cid: '',
    numero_processo: '',
    contrato_acompanhante: '',
    necessita_professor: '',
    necessita_acompanhante: '',
    professor_aee: '',
    acompanhante: '',
    observacoes: '',
  });

  const [linhasValidadas, setLinhasValidadas] = useState<ParsedRow[]>([]);
  const [exemplosIgnorados, setExemplosIgnorados] = useState(0);
  const [importando, setImportando] = useState(false);
  const [origemLeitura, setOrigemLeitura] = useState('');
  const [arrastando, setArrastando] = useState(false);
  const [importadoSucesso, setImportadoSucesso] = useState(false);
  const [totalImportados, setTotalImportados] = useState(0);
  const [falhasImportacao, setFalhasImportacao] = useState<{ nome: string; codigo: string; motivo: string }[]>([]);

  // Upload do Arquivo
  const handleFileChange = async (file: File) => {
    try {
      setArquivo(file);
      const { rows, origem } = await parseExcelFile(file);
      if (rows.length === 0) {
        alert('Nenhum aluno encontrado no arquivo. Confira se a lista tem uma linha de títulos (ex.: "Nome do Aluno") e os alunos logo abaixo.');
        return;
      }
      setOrigemLeitura(origem || '');
      const headers = Object.keys(rows[0] || {});
      setCabecalhos(headers);
      setLinhasBrutas(rows);

      // Auto detecção de colunas
      const autoMap = detectarMapeamentoAutomatico(headers);
      setMapeamento(autoMap);
      setPasso(2);
    } catch (err: any) {
      alert(`Erro ao ler arquivo: ${err?.message || err}`);
    }
  };

  // Processar Validação Linha por Linha
  const handleAvancarParaValidacao = () => {
    if (!mapeamento.nome) {
      alert('A coluna "Nome do Aluno" é obrigatória para prosseguir.');
      return;
    }

    // linhas de exemplo do modelo (código EXEMPLO-...) não são alunos de verdade: ficam de fora
    const colCodigo = mapeamento.codigo;
    const reais = colCodigo ? linhasBrutas.filter(row => !ehLinhaDeExemplo(row[colCodigo])) : linhasBrutas;
    setExemplosIgnorados(linhasBrutas.length - reais.length);
    if (reais.length === 0) {
      alert('A lista só tem as linhas de exemplo do modelo. Escreva os seus alunos abaixo dos exemplos e envie de novo.');
      return;
    }
    const validadas = reais.map(row => validarLinha(row, mapeamento, escolas, escolaFixa));
    setLinhasValidadas(validadas);
    setPasso(3);
  };

  // Baixar relatório de erros em Excel
  const handleBaixarRelatorioErros = () => {
    const invalidas = linhasValidadas.filter(r => !r.valida || r.warnings.length > 0);
    const dados = invalidas.map((r, idx) => ({
      Linha: idx + 2,
      Nome: r.normalized.nome || '',
      Escola: r.normalized.escola_nome || '',
      Status: r.valida ? 'Aviso' : 'Erro',
      Erros: r.errors.join('; '),
      Avisos: r.warnings.join('; '),
    }));

    const ws = XLSX.utils.json_to_sheet(dados);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Inconsistencias');
    XLSX.writeFile(wb, 'Relatorio_Inconsistencias_Importacao.xlsx');
  };

  // Efetivar Importação
  const handleConfirmarImportacao = async () => {
    const validas = linhasValidadas.filter(r => r.valida);
    if (validas.length === 0) {
      alert('Não há linhas válidas para importar.');
      return;
    }

    setImportando(true);
    const resultado = await importarAlunosEmLote(validas, arquivo?.name);
    setImportando(false);

    if (resultado.success) {
      setTotalImportados(resultado.totalImportados);
      setFalhasImportacao(resultado.falhas || []);
      setImportadoEm(resultado.importadoEm);
      setImportadoSucesso(true);
      setPasso(4);
      if (!resultado.falhas?.length) confetti({
        particleCount: 100,
        spread: 70,
        origin: { y: 0.6 }
      });
    } else {
      alert(`Erro durante importação: ${resultado.error}`);
      setFalhasImportacao(resultado.falhas || []);
    }
  };

  const totalValidas = linhasValidadas.filter(r => r.valida).length;
  const totalErros = linhasValidadas.filter(r => !r.valida).length;
  const totalAvisos = linhasValidadas.filter(r => r.warnings.length > 0).length;

  return (
    <div id="importar-view" className="space-y-6 pb-12 max-w-5xl mx-auto">
      {/* Topo */}
      <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4 bg-white p-4 sm:p-6 rounded-xl border border-slate-200 shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
              Importação de Planilha de Alunos
            </h1>
            <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${ehNucleo ? 'bg-sky-100 text-sky-800' : 'bg-emerald-100 text-emerald-800'}`}>
              {ehNucleo ? 'Toda a regional' : (minhaEscola?.nome || 'Sua escola')}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Assistente passo a passo para carregar planilhas de matrículas (Excel, CSV, Word ou PDF exportado do sistema da escola) com validação em tempo real.
          </p>
          {!ehNucleo && (
            <p id="aviso-importacao-escola" className="mt-2 text-[11px] sm:text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
              {ehProfessor
                ? 'Os alunos importados entram na sua escola e ficam vinculados a você como Professor(a) de AEE. A coluna Escola da planilha não é necessária.'
                : 'Os alunos importados entram direto na sua escola. A coluna Escola da planilha não é necessária.'}
            </p>
          )}
        </div>

        <div id="baixar-modelo" className="w-full lg:w-auto">
          <p className="flex items-center gap-1.5 text-xs font-bold text-slate-700 mb-1.5">
            <Download className="w-4 h-4 text-emerald-600" />
            Baixar modelo da lista
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {FORMATOS_MODELO.map(m => (
              <button
                key={m.formato}
                type="button"
                disabled={gerandoModelo !== null}
                onClick={() => handleBaixarModelo(m.formato)}
                className="flex flex-col items-start px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-60 text-left shadow-2xs transition-colors min-w-0"
              >
                <span className="text-xs font-bold text-slate-800">{gerandoModelo === m.formato ? 'Gerando…' : m.rotulo}</span>
                <span className="text-[10px] text-slate-500 leading-tight">{m.detalhe}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Aviso rápido */}
      {avisoAberto && (
        <div role="status" className="relative flex gap-3 p-4 pr-10 rounded-xl border border-amber-200 bg-amber-50 text-amber-900 shadow-xs">
          <AlertTriangle className="w-5 h-5 shrink-0 text-amber-600 mt-0.5" />
          <div className="text-xs leading-relaxed space-y-1">
            <p className="font-bold text-sm">Atenção antes de importar</p>
            <p>Inclua a coluna <strong>Turno</strong> na planilha (Manhã, Tarde, Noite ou Integral). Sem ela, o aluno fica com o turno da turma ou como “não informado”.</p>
            <p>O <strong>CID</strong> pode ter mais de um código na mesma célula, separados por vírgula (ex.: F84.0, F90.0).</p>
            <p>Alunos já cadastrados são atualizados pelo <strong>código</strong>, sem duplicar. Reimportar a planilha com a coluna Turno corrige o turno de quem já está no sistema.</p>
            <p>Os <strong>modelos</strong> acima trazem um exemplo para cada situação (falta professor, falta acompanhante, vários CIDs, sem laudo…). As linhas de exemplo são ignoradas: é só escrever os seus alunos logo abaixo delas.</p>
          </div>
          <button
            type="button"
            onClick={() => setAvisoAberto(false)}
            className="absolute top-2 right-2 w-8 h-8 inline-flex items-center justify-center rounded-lg hover:bg-amber-100"
            aria-label="Fechar aviso"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Histórico das últimas importações (data, hora, quem e arquivo) */}
      {passo === 1 && historicoImportacoes.length > 0 && (
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <p className="flex items-center gap-1.5 text-xs font-bold text-slate-800 mb-2">
            <History className="w-4 h-4 text-sky-600" /> Últimas importações
          </p>
          <ul className="divide-y divide-slate-100">
            {historicoImportacoes.map(h => (
              <li key={h.quando} className="py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5 text-xs">
                <span className="font-semibold text-slate-800">{formatarDataHora(h.quando)}</span>
                <span className="text-slate-500 min-w-0 truncate">
                  {h.total} aluno{h.total === 1 ? '' : 's'}{h.por ? ` · por ${h.por}` : ''}{h.arquivo ? ` · ${h.arquivo}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Indicador de Passos */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
        <div className="grid grid-cols-4 gap-2 text-center text-xs font-bold">
          <div className={`py-2 px-1 rounded-lg border ${passo === 1 ? 'border-sky-500 bg-sky-50 text-sky-800' : 'border-slate-100 text-slate-400'}`}>
            1. Enviar Arquivo
          </div>
          <div className={`py-2 px-1 rounded-lg border ${passo === 2 ? 'border-sky-500 bg-sky-50 text-sky-800' : 'border-slate-100 text-slate-400'}`}>
            2. Mapear Colunas
          </div>
          <div className={`py-2 px-1 rounded-lg border ${passo === 3 ? 'border-sky-500 bg-sky-50 text-sky-800' : 'border-slate-100 text-slate-400'}`}>
            3. Prévia & Validação
          </div>
          <div className={`py-2 px-1 rounded-lg border ${passo === 4 ? 'border-sky-500 bg-sky-50 text-sky-800' : 'border-slate-100 text-slate-400'}`}>
            4. Conclusão
          </div>
        </div>
      </div>

      {/* PASSO 1: UPLOAD DO ARQUIVO */}
      {passo === 1 && (
        <div
          className={`bg-white rounded-xl border-2 p-8 shadow-xs text-center space-y-4 transition-colors ${arrastando ? 'border-dashed border-sky-500 bg-sky-50' : 'border-slate-200'}`}
          onDragOver={(e) => { e.preventDefault(); setArrastando(true); }}
          onDragLeave={() => setArrastando(false)}
          onDrop={(e) => { e.preventDefault(); setArrastando(false); const f = e.dataTransfer.files?.[0]; if (f) handleFileChange(f); }}
        >
          <div className="w-16 h-16 rounded-full bg-sky-100 text-sky-600 flex items-center justify-center mx-auto">
            <UploadCloud className="w-8 h-8" />
          </div>

          <div>
            <h2 className="text-base font-bold text-slate-900">Selecione ou Arraste o Arquivo com a Lista de Alunos</h2>
            <p className="text-xs text-slate-500 mt-1 max-w-lg mx-auto">
              Formatos aceitos: {DESCRICAO_IMPORTACAO}.
            </p>
            <p className="text-xs font-semibold text-slate-700 mt-2 max-w-lg mx-auto">
              {TEXTO_LIMITES_IMPORTACAO}
            </p>
            <p className="text-[11px] text-slate-400 mt-1 max-w-lg mx-auto">
              Em documentos e PDF, a lista precisa estar em tabela. A linha de títulos é encontrada automaticamente, mesmo com título ou logo acima. PDF escaneado (foto) não pode ser lido.
            </p>
          </div>

          <label className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold shadow-md cursor-pointer transition-colors">
            <FileSpreadsheet className="w-4 h-4" />
            Escolher arquivo
            <input
              type="file"
              accept={ACCEPT_IMPORTACAO}
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) handleFileChange(f); }}
              className="hidden"
            />
          </label>

          <div className="pt-6 border-t border-slate-100 text-xs text-slate-500 max-w-lg mx-auto flex items-start gap-2 text-left bg-slate-50 p-3 rounded-lg">
            <Info className="w-4 h-4 text-sky-600 flex-shrink-0 mt-0.5" />
            <div>
              <strong>Dica:</strong> O assistente reconhece automaticamente cabeçalhos comuns (ex.: "Nome do Aluno", "Escola", "CID", "Data Nasc"). Você poderá revisar todas as colunas no próximo passo.
            </div>
          </div>
        </div>
      )}

      {/* PASSO 2: MAPEAMENTO DE COLUNAS */}
      {passo === 2 && (
        <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-6 shadow-xs space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900">Mapeamento de Colunas</h2>
              <p className="text-xs text-slate-500">
                Arquivo: <strong>{arquivo?.name}</strong> ({linhasBrutas.length} linhas detectadas{origemLeitura ? ` · lido da ${origemLeitura}` : ''})
              </p>
            </div>

            <button
              type="button"
              onClick={() => setPasso(1)}
              className="text-xs text-slate-500 hover:text-slate-800 font-medium"
            >
              Trocar Arquivo
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
            {[
              { key: 'nome', label: 'Nome do Aluno *', obrigatorio: true },
              { key: 'codigo', label: 'Código / Matrícula' },
              ...(ehNucleo ? [{ key: 'escola_nome', label: 'Escola / Unidade Escolar *', obrigatorio: true }] : []),
              { key: 'data_nascimento', label: 'Data de Nascimento' },
              { key: 'idade', label: 'Idade Informada' },
              { key: 'sexo', label: 'Sexo (M/F)' },
              { key: 'turma', label: 'Turma' },
              { key: 'turno', label: 'Turno (Manhã/Tarde/Noite/Integral)' },
              { key: 'ciclo', label: 'Ano do Ensino Médio (1º, 2º ou 3º)' },
              { key: 'serie', label: 'Série / Ano' },
              { key: 'situacao_doc', label: 'Situação Documental (Laudo/Estudo)' },
              { key: 'cid', label: 'CID(s) / Diagnóstico — aceita mais de um' },
              { key: 'numero_processo', label: 'Nº do Processo SEDUC' },
              { key: 'contrato_acompanhante', label: 'Tem Acompanhante?' },
              { key: 'necessita_professor', label: 'Necessita Professor AEE' },
              { key: 'necessita_acompanhante', label: 'Necessita Acompanhante' },
              ...(ehProfessor ? [] : [{ key: 'professor_aee', label: 'Nome do Professor de AEE' }]),
              { key: 'acompanhante', label: 'Nome do Acompanhante' },
              { key: 'observacoes', label: 'Observações' },
            ].map(col => (
              <div key={col.key} className="p-3 rounded-lg border border-slate-200 bg-slate-50/60">
                <label className="block font-bold text-slate-700 mb-1">
                  {col.label}
                </label>
                <select
                  value={(mapeamento as any)[col.key] || ''}
                  onChange={(e) => setMapeamento({ ...mapeamento, [col.key]: e.target.value })}
                  className="w-full rounded-md border border-slate-200 p-2 bg-white text-xs font-medium"
                >
                  <option value="">-- Não Mapear / Ignorar --</option>
                  {cabecalhos.map(h => (
                    <option key={h} value={h}>{h}</option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between pt-4 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setPasso(1)}
              className="px-4 py-2 rounded-lg border border-slate-200 text-slate-700 text-xs font-semibold flex items-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Voltar
            </button>

            <button
              type="button"
              onClick={handleAvancarParaValidacao}
              className="px-5 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold shadow-xs flex items-center gap-1.5"
            >
              Avançar para Prévia & Validação
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* PASSO 3: PRÉVIA E VALIDAÇÃO */}
      {passo === 3 && (
        <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-6 shadow-xs space-y-6">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">Relatório de Consistência e Prévia</h2>
              <p className="text-xs text-slate-500">
                Linhas verificadas com as regras do sistema antes da gravação definitiva.
              </p>
              {exemplosIgnorados > 0 && (
                <p id="aviso-exemplos-ignorados" className="text-xs font-semibold text-sky-700 mt-1">
                  {exemplosIgnorados} {exemplosIgnorados === 1 ? 'linha de exemplo do modelo foi ignorada' : 'linhas de exemplo do modelo foram ignoradas'}.
                </p>
              )}
            </div>

            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={handleBaixarRelatorioErros}
                className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold flex items-center gap-1"
              >
                <Download className="w-3.5 h-3.5" />
                Baixar Inconsistências
              </button>
            </div>
          </div>

          {/* Cards de Resumo da Validação */}
          <div className="grid grid-cols-3 gap-4">
            <div className="p-3 rounded-lg border border-emerald-200 bg-emerald-50/50">
              <div className="text-xs text-emerald-800 font-bold flex items-center gap-1">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                Linhas Válidas
              </div>
              <div className="text-2xl font-black text-emerald-700 mt-1">{totalValidas}</div>
              <div className="text-[11px] text-emerald-600">Prontas para inclusão</div>
            </div>

            <div className="p-3 rounded-lg border border-amber-200 bg-amber-50/50">
              <div className="text-xs text-amber-800 font-bold flex items-center gap-1">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                Avisos / Alertas
              </div>
              <div className="text-2xl font-black text-amber-700 mt-1">{totalAvisos}</div>
              <div className="text-[11px] text-amber-600">Serão importadas com ajuste</div>
            </div>

            <div className="p-3 rounded-lg border border-red-200 bg-red-50/50">
              <div className="text-xs text-red-800 font-bold flex items-center gap-1">
                <XCircle className="w-4 h-4 text-red-600" />
                Erros Impeditivos
              </div>
              <div className="text-2xl font-black text-red-700 mt-1">{totalErros}</div>
              <div className="text-[11px] text-red-600">Não serão gravadas</div>
            </div>
          </div>

          {/* Tabela de Prévia Linha a Linha */}
          <div className="border border-slate-200 rounded-lg overflow-x-auto max-h-96">
            <table className="tabela-cartoes w-full text-left text-xs border-collapse">
              <thead className="sticky top-0 bg-slate-50 border-b border-slate-200">
                <tr className="text-slate-600 font-bold uppercase text-[10px]">
                  <th className="p-2.5">Status</th>
                  <th className="p-2.5">Estudante</th>
                  <th className="p-2.5">Escola</th>
                  <th className="p-2.5">CID</th>
                  <th className="p-2.5">Verificação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {linhasValidadas.slice(0, 50).map((r, i) => (
                  <tr key={i} className={!r.valida ? 'bg-red-50/30' : r.warnings.length > 0 ? 'bg-amber-50/20' : ''}>
                    <td className="p-2.5">
                      <span className="inline-flex items-center gap-1.5">
                      <span className="font-mono text-[10px] text-slate-400">linha {i + 1}</span>
                      {r.valida ? (
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                          OK
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-red-100 text-red-800">
                          Erro
                        </span>
                      )}
                      </span>
                    </td>
                    <td className="p-2.5 font-bold text-slate-900">{r.normalized.nome || '-'}</td>
                    <td className="p-2.5 text-slate-700">{r.normalized.escola_nome || '-'}</td>
                    <td className="p-2.5 font-mono">{r.normalized.cid || '-'}</td>
                    <td className="p-2.5 text-[11px]">
                      {r.errors.length > 0 && (
                        <div className="text-red-700 font-semibold">{r.errors.join('; ')}</div>
                      )}
                      {r.warnings.length > 0 && (
                        <div className="text-amber-700">{r.warnings.join('; ')}</div>
                      )}
                      {r.errors.length === 0 && r.warnings.length === 0 && (
                        <span className="text-emerald-600">Nenhuma restrição</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="sticky bottom-0 z-10 -mx-4 sm:mx-0 px-4 sm:px-0 py-3 sm:pb-0 bg-white flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2 border-t border-slate-200 shadow-[0_-6px_12px_-8px_rgb(15_23_42/0.25)] sm:shadow-none">
            <button
              type="button"
              onClick={() => setPasso(2)}
              className="px-4 py-2.5 rounded-lg border border-slate-200 text-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Ajustar Mapeamento
            </button>

            <button
              type="button"
              disabled={totalValidas === 0 || importando}
              onClick={handleConfirmarImportacao}
              className="px-6 py-3 sm:py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white text-sm sm:text-xs font-bold shadow-md flex items-center justify-center gap-2 transition-colors"
            >
              <Check className="w-4 h-4" />
              {importando ? 'Gravando no Sistema...' : `Importar ${totalValidas} ${totalValidas === 1 ? 'estudante' : 'estudantes'}`}
            </button>
          </div>
        </div>
      )}

      {/* PASSO 4: CONCLUSÃO */}
      {passo === 4 && (
        <div className="bg-white rounded-xl border border-slate-200 p-8 shadow-xs text-center space-y-4">
          <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
            <Sparkles className="w-8 h-8" />
          </div>

          <div>
            <h2 className="text-lg font-black text-slate-900">{falhasImportacao.length ? 'Importação concluída com pendências' : 'Importação Concluída com Sucesso!'}</h2>
            <p className="text-xs text-slate-600 mt-1">
              Foram cadastrados e atualizados <strong>{totalImportados} estudantes</strong> da Educação Especial na base de dados da DRE Altamira.
            </p>
            {falhasImportacao.length > 0 && (
              <div className="mt-3 text-left rounded-lg border border-amber-300 bg-amber-50 p-3">
                <p className="text-xs font-bold text-amber-900">
                  {falhasImportacao.length} aluno(s) NÃO foram gravados. Corrija na planilha e importe de novo só estes:
                </p>
                <ul className="mt-2 max-h-48 overflow-y-auto space-y-1">
                  {falhasImportacao.map((f, i) => (
                    <li key={i} className="text-xs text-amber-900 break-words">
                      <strong>{f.nome || 'Sem nome'}</strong>{f.codigo ? ` (${f.codigo})` : ''} — {f.motivo}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {importadoEm && (
              <p className="text-xs text-slate-500 mt-1">
                Importação registrada em <strong>{formatarDataHora(importadoEm)}</strong>{arquivo?.name ? <> · arquivo <strong>{arquivo.name}</strong></> : null}.
              </p>
            )}
          </div>

          <div className="pt-4 flex justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                setPasso(1);
                setArquivo(null);
                setLinhasBrutas([]);
                setLinhasValidadas([]);
              }}
              className="px-4 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold"
            >
              Nova Importação
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
