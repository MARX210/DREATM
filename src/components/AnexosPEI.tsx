import React, { useMemo, useState } from 'react';
import { Download, Eye, FileText, Paperclip, Trash2, Upload } from 'lucide-react';
import { useAppStore } from '../lib/store';
import { AlunoComStatus } from '../types';
import { enviarArquivo, abrirDocumento, ACCEPT_ARQUIVOS, formatoDoArquivo, podeVisualizar } from '../lib/api/files';

interface Props {
  /** Ficha do aluno: envia e lista só os PEIs deste estudante. Sem aluno: mostra seletor e lista de todos. */
  aluno?: AlunoComStatus;
  /** Filtro de texto (nome do estudante ou escola) usado na lista geral */
  busca?: string;
}

/**
 * PEI em arquivo: anexa PEIs já prontos (PDF, Word, ODT, imagem e outros formatos aceitos)
 * como documento do aluno do tipo "pei", guardado no armazenamento privado.
 */
export const AnexosPEI: React.FC<Props> = ({ aluno, busca = '' }) => {
  const { alunos, documentos, salvarDocumento, excluirDocumento, currentUser } = useAppStore();
  const [alunoId, setAlunoId] = useState('');
  const [titulo, setTitulo] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [mensagem, setMensagem] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);

  const alvo = aluno || alunos.find(a => a.id === alunoId);

  const arquivos = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return documentos
      .filter(d => d.tipo === 'pei' && (!aluno || d.aluno_id === aluno.id))
      .map(d => ({ doc: d, dono: alunos.find(a => a.id === d.aluno_id) }))
      .filter(({ doc, dono }) => !termo || `${dono?.nome || ''} ${dono?.escola_nome || ''} ${doc.titulo}`.toLowerCase().includes(termo))
      .sort((x, y) => String(y.doc.created_at).localeCompare(String(x.doc.created_at)));
  }, [documentos, alunos, aluno, busca]);

  const enviar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !alvo) return;
    setMensagem(null);
    setEnviando(true);
    try {
      const enviado = await enviarArquivo(alvo.id, file);
      const res = await salvarDocumento({
        aluno_id: alvo.id,
        escola_id: alvo.escola_id,
        tipo: 'pei',
        titulo: titulo.trim() || `PEI — ${alvo.nome}`,
        file_name: enviado.nome,
        storage_path: enviado.pathname,
        mime_type: enviado.contentType,
        tamanho_bytes: enviado.size,
        enviado_por: currentUser.id,
      });
      if (res.success) {
        setTitulo('');
        setMensagem({ tipo: 'ok', texto: `PEI de ${alvo.nome} anexado com sucesso.` });
      } else {
        setMensagem({ tipo: 'erro', texto: res.error || 'Não foi possível registrar o arquivo.' });
      }
    } catch (err: any) {
      setMensagem({ tipo: 'erro', texto: err?.message || 'Falha ao enviar o arquivo.' });
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="space-y-3 text-xs">
      <div className="p-4 rounded-xl border border-dashed border-slate-300 bg-white space-y-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 shrink-0 rounded-full bg-sky-100 text-sky-600 flex items-center justify-center">
            <Paperclip className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-sm font-bold text-slate-900">Anexar PEI em arquivo</h4>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              Já tem o PEI pronto? Envie em PDF, Word (DOC/DOCX), ODT, RTF ou foto (JPG/PNG), até 4 MB. Fica guardado de forma privada na ficha do aluno.
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          {!aluno && (
            <select
              id="anexo-pei-aluno"
              value={alunoId}
              onChange={(e) => setAlunoId(e.target.value)}
              className="min-h-11 w-full sm:w-64 rounded-lg border border-slate-200 px-3 py-2 bg-slate-50 font-medium text-slate-700"
            >
              <option value="">Selecione o estudante...</option>
              {alunos.map(a => <option key={a.id} value={a.id}>{a.nome} ({a.codigo})</option>)}
            </select>
          )}
          <input
            id="anexo-pei-titulo"
            type="text"
            value={titulo}
            onChange={(e) => setTitulo(e.target.value)}
            placeholder="Título (opcional). Ex.: PEI 2026 — 1º semestre"
            className="min-h-11 flex-1 rounded-lg border border-slate-200 px-3 py-2 bg-white"
          />
          <label
            className={`min-h-11 px-4 py-2 rounded-lg text-white font-bold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${
              alvo && !enviando ? 'bg-sky-600 hover:bg-sky-700 cursor-pointer' : 'bg-slate-300 cursor-not-allowed'
            }`}
          >
            <Upload className="w-4 h-4" />
            {enviando ? 'Enviando...' : 'Selecionar arquivo'}
            <input id="anexo-pei-arquivo" type="file" accept={ACCEPT_ARQUIVOS} onChange={enviar} disabled={!alvo || enviando} className="hidden" />
          </label>
        </div>

        {mensagem && (
          <p role="status" className={`text-[11px] font-semibold ${mensagem.tipo === 'ok' ? 'text-emerald-700' : 'text-red-700'}`}>
            {mensagem.texto}
          </p>
        )}
      </div>

      <div className="space-y-2">
        <h4 className="text-[11px] font-bold uppercase text-slate-600 tracking-wider">
          PEIs em arquivo ({arquivos.length})
        </h4>
        {arquivos.length === 0 ? (
          <div className="p-4 text-center text-slate-400 border border-slate-200 rounded-xl bg-slate-50">
            Nenhum PEI em arquivo anexado{aluno ? ' para este estudante' : ''}.
          </div>
        ) : (
          arquivos.map(({ doc, dono }) => (
            <div key={doc.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl border border-slate-200 bg-white">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-8 h-8 shrink-0 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
                  <FileText className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="font-bold text-slate-900 break-words">{doc.titulo}</div>
                  <div className="text-[10px] text-slate-500">
                    {!aluno && dono ? `${dono.nome} • ${dono.escola_nome} • ` : ''}
                    {formatoDoArquivo(doc.file_name, doc.mime_type)} • {doc.tamanho_bytes ? `${Math.max(1, Math.round(doc.tamanho_bytes / 1024))} KB` : '—'} • {new Date(doc.created_at).toLocaleDateString('pt-BR')}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {podeVisualizar(doc.file_name, doc.mime_type) && (
                  <button
                    type="button"
                    onClick={() => abrirDocumento(doc.id, doc.file_name || doc.titulo, 'abrir')}
                    className="min-h-9 px-3 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 font-medium flex items-center gap-1"
                  >
                    <Eye className="w-3.5 h-3.5" /> Abrir
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => abrirDocumento(doc.id, doc.file_name || doc.titulo, 'baixar')}
                  className="min-h-9 px-3 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 font-medium flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" /> Baixar
                </button>
                <button
                  type="button"
                  onClick={() => { if (confirm(`Excluir o arquivo "${doc.titulo}"? Esta ação não pode ser desfeita.`)) excluirDocumento(doc.id); }}
                  className="min-h-9 px-2 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50"
                  aria-label={`Excluir ${doc.titulo}`}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
