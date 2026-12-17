import React, { useMemo, useState } from 'react';
import { useAppStore } from '../lib/store';
import { Aluno, DestinoRematricula } from '../types';
import { rotuloAno } from '../lib/anoEnsino';
import { OPCOES_TURNO } from '../lib/turno';
import { gerarPdfsDossie, baixarAnexo, montarZip, nomePastaAluno } from '../lib/documentos/dossieEgresso';
import { baixarBlob, nomeArquivoSeguro } from '../lib/documentos/exportarDocumento';
import {
  ArrowRight, CheckCircle2, Download, Info, AlertTriangle, Undo2, ChevronDown, ChevronUp, X, Loader2, ShieldCheck, Trash2, RotateCcw,
} from 'lucide-react';

// ---------------------------------------------------------------- utilidades
type Escolha = DestinoRematricula | 'aguardando';
const ROTULO: Record<Escolha, string> = {
  sobe: 'Sobe de ano', reprovou: 'Reprovou — continua no 3º ano', concluiu: 'Concluiu o Ensino Médio',
  transferido: 'Transferido', evadido: 'Evadido / não voltou', saiu: 'Saiu do AEE', aguardando: 'Aguardando resultado final',
};
const COR: Record<Escolha, string> = {
  sobe: 'bg-emerald-50 text-emerald-700 border-emerald-200', reprovou: 'bg-sky-50 text-sky-700 border-sky-200',
  concluiu: 'bg-violet-50 text-violet-700 border-violet-200', transferido: 'bg-red-50 text-red-700 border-red-200',
  evadido: 'bg-red-50 text-red-700 border-red-200', saiu: 'bg-red-50 text-red-700 border-red-200',
  aguardando: 'bg-amber-50 text-amber-700 border-amber-200',
};
const opcoesDe = (ano: number): Escolha[] => ano >= 3
  ? ['aguardando', 'concluiu', 'reprovou', 'transferido', 'evadido', 'saiu']
  : ['sobe', 'transferido', 'evadido', 'saiu'];
const rotuloOpcao = (e: Escolha, ano: number) => e === 'sobe' ? `Sobe para o ${Math.min(3, ano + 1)}º ano` : ROTULO[e];
const destinoCurto = (e: Escolha, ano: number, paraAno: number) =>
  e === 'sobe' ? `${Math.min(3, ano + 1)}º Ano ${paraAno}` : e === 'reprovou' ? `3º Ano ${paraAno}` : e === 'concluiu' ? 'Concluiu'
    : e === 'aguardando' ? 'Aguardando resultado' : e === 'transferido' ? 'Transferido' : e === 'evadido' ? 'Evadido' : 'Saiu do AEE';

export const dataBR = (iso?: string | null) => (iso ? new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString('pt-BR') : '');
export const diasEntre = (de: string, ate: string) => Math.round((Date.parse(`${ate}T12:00:00`) - Date.parse(`${de}T12:00:00`)) / 864e5);
const somaDias = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

const anoConclusaoDe = (a: Aluno): number | null =>
  a.egresso?.ano_conclusao ?? (a.rematricula?.destino === 'concluiu' && !a.rematricula.aplicada ? Number(a.rematricula.para_ano) - 1 : null);

const Pill: React.FC<{ cor?: string; tam?: 'sm' | 'md'; children: React.ReactNode }> = ({ cor = 'bg-slate-100 text-slate-700 border-slate-200', tam = 'sm', children }) => (
  <span className={`pill ${tam === 'sm' ? 'pill-sm' : 'pill-md'} border font-bold ${cor}`}>{children}</span>
);

const Aviso: React.FC<{ tipo: 'info' | 'warn' | 'erro' | 'ok'; titulo?: string; children?: React.ReactNode }> = ({ tipo, titulo, children }) => {
  const cls = { info: 'bg-sky-50 text-sky-900 border-sky-200', warn: 'bg-amber-50 text-amber-900 border-amber-200', erro: 'bg-red-50 text-red-900 border-red-200', ok: 'bg-emerald-50 text-emerald-900 border-emerald-200' }[tipo];
  const Ic = { info: Info, warn: AlertTriangle, erro: AlertTriangle, ok: CheckCircle2 }[tipo];
  return (
    <div className={`cartao border flex gap-3 items-start text-sm ${cls}`} role={tipo === 'erro' ? 'alert' : undefined}>
      <Ic className="w-5 h-5 flex-none mt-0.5" aria-hidden="true" />
      <div className="min-w-0">{titulo && <div className="font-bold">{titulo}</div>}{children}</div>
    </div>
  );
};

const Folha: React.FC<{ titulo: string; onFechar: () => void; children: React.ReactNode }> = ({ titulo, onFechar, children }) => (
  <div className="fixed inset-0 z-[60] bg-slate-900/60 flex items-end sm:items-center justify-center" onClick={onFechar}>
    <div role="dialog" aria-modal="true" aria-label={titulo} onClick={e => e.stopPropagation()}
      className="bg-white w-full sm:max-w-lg max-h-[90vh] overflow-y-auto p-5 rounded-t-[1.75rem] sm:rounded-[1.75rem] shadow-xl"
      style={{ paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom))' }}>
      <div className="flex items-start justify-between gap-3 mb-2">
        <h2 className="text-lg font-black text-slate-900">{titulo}</h2>
        <button type="button" onClick={onFechar} className="p-2 -m-2 rounded-lg text-slate-500 hover:bg-slate-100" aria-label="Fechar"><X className="w-5 h-5" /></button>
      </div>
      {children}
    </div>
  </div>
);

// ---------------------------------------------------------------- dossiê (PDF + anexos)
function useDossie() {
  const { estudosDeCaso, peis, documentos, oficios, escolas, todasEscolas, turmas, profissionais, carregarCompleto } = useAppStore();
  return async (a: Aluno) => {
    const est = estudosDeCaso.find(e => e.aluno_id === a.id);
    const estudo = est ? await carregarCompleto('estudos_de_caso', est.id) : null;
    const peisAluno = await Promise.all(peis.filter(p => p.aluno_id === a.id).map(p => carregarCompleto('peis', p.id)));
    const anexosDoc = documentos.filter(d => d.aluno_id === a.id);
    const todas = [...todasEscolas, ...escolas];
    const escola = todas.find(e => e.id === a.escola_id);
    const oficiosAluno = oficios.filter(o => o.alunos_ids?.includes(a.id)).map(o => ({
      oficio: o, escola: o.escola_id ? todas.find(e => e.id === o.escola_id) : null, outros: (o.alunos_ids?.length || 1) - 1,
    }));
    const pdfs = await gerarPdfsDossie({
      aluno: a, estudo, peis: peisAluno, oficios: oficiosAluno,
      ctx: {
        escolaNome: escola?.nome || '', anexos: anexosDoc,
        turmaNome: turmas.find(t => t.id === a.turma_id)?.nome,
        professorNome: profissionais.find(p => p.id === a.professor_aee_id)?.nome,
      },
    });
    const anexos: { nome: string; blob: Blob }[] = []; const falhas: string[] = [];
    for (const d of anexosDoc) {
      if (!d.storage_path) continue;
      try { anexos.push({ nome: d.file_name || d.titulo, blob: await baixarAnexo(d.id) }); }
      catch { falhas.push(`${d.titulo} (${d.file_name || 'arquivo'})`); }
    }
    return { aluno: a, pdfs, anexos, falhas };
  };
}

function useDownloads(onToast: (m: string) => void) {
  const gerar = useDossie();
  const { registrarDownloadEgressos } = useAppStore();
  const [progresso, setProgresso] = useState<{ feito: number; total: number } | null>(null);
  const baixar = async (lista: Aluno[], tipo: 'dossie' | '2via', nomeZip: string) => {
    if (!lista.length || progresso) return;
    setProgresso({ feito: 0, total: lista.length });
    try {
      const itens = [];
      for (let i = 0; i < lista.length; i++) { itens.push(await gerar(lista[i])); setProgresso({ feito: i + 1, total: lista.length }); }
      baixarBlob(await montarZip(itens), `${nomeZip}.zip`);
      const r = await registrarDownloadEgressos(lista.map(a => a.id), tipo);
      const falhas = itens.reduce((n, it) => n + it.falhas.length, 0);
      onToast(r.success
        ? (falhas ? `Download pronto, mas ${falhas} anexo(s) não vieram — veja o arquivo LEIA-ME no ZIP.` : 'Download pronto.')
        : `O arquivo foi baixado, mas o registro do download falhou: ${r.error}`);
    } catch (e: any) {
      onToast(`Não foi possível gerar o dossiê: ${e?.message || 'erro desconhecido'}. Tente de novo.`);
    } finally {
      setProgresso(null);
    }
  };
  return { baixar, progresso };
}

const BarraProgresso: React.FC<{ p: { feito: number; total: number } | null }> = ({ p }) => p ? (
  <div className="cartao bg-white border border-slate-200 text-sm" role="status">
    <div className="flex items-center gap-2 font-semibold text-slate-800"><Loader2 className="w-4 h-4 animate-spin" />Gerando dossiês: {p.feito} de {p.total}</div>
    <div className="h-2 rounded-full bg-slate-200 mt-2 overflow-hidden"><div className="h-full bg-sky-600 transition-all" style={{ width: `${(p.feito / p.total) * 100}%` }} /></div>
    <div className="text-xs text-slate-500 mt-1">Não feche esta tela até o download começar.</div>
  </div>
) : null;

// ================================================================ TELA
export const RematriculaView: React.FC<{ abaInicial?: 'rem' | 'eg' }> = ({ abaInicial = 'rem' }) => {
  const { ehNucleo, currentUser } = useAppStore();
  const ehProfessor = currentUser.papel === 'professor_aee';
  const [aba, setAba] = useState<'rem' | 'eg'>(abaInicial);
  const [toast, setToast] = useState('');
  const mostrar = (m: string) => { setToast(m); window.setTimeout(() => setToast(t => (t === m ? '' : t)), 4500); };

  return (
    <div className="w-full max-w-3xl mx-auto space-y-4 pb-32">
      {(
        <>
          {!ehProfessor && (
            <div className="flex gap-1.5 bg-white border border-slate-200 p-1.5" style={{ borderRadius: '1.25rem' }} role="tablist">
              {([['rem', ehNucleo ? 'Painel' : 'Rematrícula'], ['eg', 'Egressos']] as const).map(([k, t]) => (
                <button key={k} role="tab" aria-selected={aba === k} type="button" onClick={() => setAba(k)}
                  className={`flex-1 min-h-11 font-bold text-sm ${aba === k ? 'bg-sky-50 text-sky-700' : 'text-slate-500'}`}
                  style={{ borderRadius: 'calc(1.25rem - 0.375rem)' }}>{t}</button>
              ))}
            </div>
          )}
          {aba === 'eg' && !ehProfessor ? <TelaEgressos onToast={mostrar} />
            : ehNucleo ? <PainelNucleo onToast={mostrar} irParaEgressos={() => setAba('eg')} />
            : <TelaRematricula onToast={mostrar} irParaEgressos={() => setAba('eg')} />}
        </>
      )}
      {toast && (
        <div role="status" className="fixed left-1/2 -translate-x-1/2 bottom-24 z-[70] bg-slate-900 text-white text-sm font-semibold px-4 py-3 shadow-lg max-w-[92vw]" style={{ borderRadius: '0.875rem' }}>{toast}</div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------- Rematrícula (escola e professor)
const TelaRematricula: React.FC<{ onToast: (m: string) => void; irParaEgressos: () => void }> = ({ onToast, irParaEgressos }) => {
  const { alunosEscopoTodos, anoLetivo, turmas, profissionais, currentUser, confirmarRematricula, desfazerRematricula, minhaEscolaId } = useAppStore();
  const ehProfessor = currentUser.papel === 'professor_aee';
  const atual = anoLetivo.atual;
  const ativos = useMemo(() => alunosEscopoTodos.filter(a => a.ativo).sort((a, b) => (Number(a.ciclo) || 1) - (Number(b.ciclo) || 1) || a.nome.localeCompare(b.nome)), [alunosEscopoTodos]);
  const anoDo = (a: Aluno) => Number(a.ano_letivo) || atual;
  const feito = (a: Aluno) => Boolean(a.rematricula && !a.rematricula.aplicada && Number(a.rematricula.para_ano) === anoDo(a) + 1);

  const [rasc, setRasc] = useState<Record<string, { sel: boolean; destino: Escolha; turma_id: string; turno: string; aberto: boolean }>>({});
  const [alterando, setAlterando] = useState<Set<string>>(new Set());
  const [filtro, setFiltro] = useState<'todos' | '1' | '2' | '3' | 'faltam'>('todos');
  const [conferindo, setConferindo] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');

  const r = (a: Aluno) => rasc[a.id] || { sel: true, destino: (Number(a.ciclo) || 1) >= 3 ? 'aguardando' : 'sobe', turma_id: '', turno: '', aberto: false };
  const setR = (a: Aluno, p: Partial<ReturnType<typeof r>>) => setRasc(prev => ({ ...prev, [a.id]: { ...r(a), ...p } }));

  const pendentes = ativos.filter(a => !feito(a) || alterando.has(a.id));
  const selecionados = pendentes.filter(a => r(a).sel);
  const confirmaveis = selecionados.filter(a => r(a).destino !== 'aguardando');
  const total = ativos.length; const concluidos = ativos.filter(feito).length;
  const atrasados = ativos.filter(a => anoDo(a) < atual);
  const semProf = !ehProfessor ? pendentes.filter(a => !a.professor_aee_id).length : 0;
  const turmasEscola = turmas.filter(t => t.escola_id === minhaEscolaId);

  // desfazer: última confirmação feita por mim nos últimos 3 dias, ainda não aplicada
  const ultimoLote = useMemo(() => {
    const meus = alunosEscopoTodos.filter(a => a.rematricula && !a.rematricula.aplicada && a.rematricula.por_id === currentUser.id
      && diasEntre(a.rematricula.em.slice(0, 10), anoLetivo.hoje) <= 3);
    if (!meus.length) return null;
    const ult = meus.reduce((m, a) => (a.rematricula!.em > m.rematricula!.em ? a : m));
    return { lote: ult.rematricula!.lote, ate: somaDias(ult.rematricula!.em.slice(0, 10), 3), qtd: meus.filter(a => a.rematricula!.lote === ult.rematricula!.lote).length };
  }, [alunosEscopoTodos, currentUser.id, anoLetivo.hoje]);

  const lista = ativos.filter(a => filtro === 'todos' ? true : filtro === 'faltam' ? !feito(a) : String(Number(a.ciclo) || 1) === filtro);

  const confirmar = async () => {
    setSalvando(true); setErro('');
    const res = await confirmarRematricula(confirmaveis.map(a => ({ alunoId: a.id, destino: r(a).destino as DestinoRematricula, turma_id: r(a).turma_id || null, turno: r(a).turno || undefined })));
    setSalvando(false);
    if (!res.success) { setErro(res.error || 'Não foi possível confirmar.'); return; }
    setConferindo(false); setAlterando(new Set()); setRasc({});
    onToast(`${res.total} rematrícula(s) confirmada(s).`);
  };

  const resumo = useMemo(() => {
    const g: Record<string, number> = {};
    selecionados.forEach(a => { const d = r(a).destino; const k = d === 'sobe' ? `sobe${Math.min(3, (Number(a.ciclo) || 1) + 1)}` : d; g[k] = (g[k] || 0) + 1; });
    return g;
  }, [selecionados, rasc]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <div>
        <h1 className="text-2xl font-black text-slate-900 leading-tight">Rematrícula {anoLetivo.aplicada_em && atrasados.length ? atual : atual + 1}</h1>
        <p className="text-sm text-slate-600">Confira cada estudante, ajuste o que mudou e confirme no fim.</p>
      </div>

      {ultimoLote && (
        <Aviso tipo="ok" titulo="Rematrícula registrada.">
          Errou algo? Dá para desfazer a última confirmação ({ultimoLote.qtd} aluno(s)) até {dataBR(ultimoLote.ate)}, antes da virada.{' '}
          <button type="button" className="font-bold underline inline-flex items-center gap-1" onClick={async () => {
            const res = await desfazerRematricula(ultimoLote.lote); onToast(res.success ? 'Última confirmação desfeita.' : (res.error || 'Não foi possível desfazer.'));
          }}><Undo2 className="w-4 h-4" />Desfazer</button>
        </Aviso>
      )}

      {anoLetivo.aplicada_em && atrasados.length > 0 ? (
        <Aviso tipo="warn" titulo={`O ano letivo de ${atual} já começou.`}>
          {atrasados.length} aluno(s) ainda estão em {atual - 1} porque não foram rematriculados. Ao confirmar, a mudança vale na hora.
        </Aviso>
      ) : (
        <Aviso tipo="info" titulo="Período de rematrícula: dezembro.">
          As mudanças valem a partir de {dataBR(anoLetivo.virada)} (virada do ano letivo, definida pelo Núcleo). Até lá, tudo continua contando como {atual}.
          {ehProfessor && <> Você vê só os seus alunos; os alunos sem professor(a) ficam com a secretaria ou a direção.</>}
        </Aviso>
      )}

      <div className="cartao bg-white border border-slate-200">
        <div className="flex justify-between text-sm"><b>{concluidos} de {total} rematriculados</b><span className="text-slate-500">{total ? Math.round((concluidos / total) * 100) : 0}%</span></div>
        <div className="h-2.5 rounded-full bg-slate-200 mt-2 overflow-hidden"><div className="h-full bg-emerald-500 transition-all" style={{ width: `${total ? (concluidos / total) * 100 : 0}%` }} /></div>
        {semProf > 0 && <div className="text-xs font-semibold text-amber-700 mt-2">{semProf} aluno(s) sem professor(a) de AEE — só a secretaria/direção consegue rematricular.</div>}
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Filtrar">
        {([['todos', 'Todos'], ['1', '1º ano'], ['2', '2º ano'], ['3', '3º ano'], ['faltam', 'Faltam']] as const).map(([k, t]) => (
          <button key={k} type="button" aria-pressed={filtro === k} onClick={() => setFiltro(k)}
            className={`pill pill-md flex-none border font-semibold ${filtro === k ? 'bg-sky-600 text-white border-sky-600' : 'bg-white text-slate-700 border-slate-200'}`}>{t}</button>
        ))}
      </div>

      {lista.length === 0 && <div className="cartao bg-white border border-slate-200 text-center text-sm text-slate-500">Nenhum aluno neste filtro.</div>}

      {lista.map(a => {
        const ano = Number(a.ciclo) || 1; const anoAl = anoDo(a);
        const ja = feito(a) && !alterando.has(a.id);
        const rr = r(a);
        const prof = profissionais.find(p => p.id === a.professor_aee_id)?.nome;
        if (ja) {
          const rem = a.rematricula!;
          return (
            <div key={a.id} className="cartao bg-white border border-slate-200 opacity-90">
              <div className="flex items-start gap-3">
                <div className="flex-1 min-w-0"><div className="font-bold text-slate-900">{a.nome}</div><div className="text-xs text-slate-500">{rotuloAno(ano)} {anoAl} · {prof || 'sem professor(a)'}</div></div>
                <Pill cor={COR[rem.destino]}>{destinoCurto(rem.destino, ano, rem.para_ano)}</Pill>
              </div>
              <div className="flex items-center justify-between gap-2 mt-2 text-xs">
                <span className="font-semibold text-emerald-700 inline-flex items-center gap-1"><CheckCircle2 className="w-4 h-4" />Rematriculado por {rem.por_nome} em {dataBR(rem.em)}</span>
                <button type="button" className="font-bold text-sky-700 min-h-10 px-2" onClick={() => { setAlterando(s => new Set(s).add(a.id)); setR(a, { destino: rem.destino, turma_id: rem.turma_id || '', turno: rem.turno || '' }); }}>Alterar</button>
              </div>
            </div>
          );
        }
        return (
          <div key={a.id} className="cartao bg-white border border-slate-200">
            <div className="flex items-start gap-3">
              <input id={`rm-${a.id}`} type="checkbox" checked={rr.sel} onChange={e => setR(a, { sel: e.target.checked })} className="w-6 h-6 mt-0.5 accent-sky-600 flex-none" />
              <label htmlFor={`rm-${a.id}`} className="flex-1 min-w-0">
                <div className="font-bold text-slate-900">{a.nome}</div>
                <div className="text-xs text-slate-500">{rotuloAno(ano)} {anoAl} · {prof || 'sem professor(a)'}{anoAl < atual && <span className="text-amber-700 font-semibold"> · atrasado</span>}</div>
              </label>
            </div>
            <div className="flex items-center gap-2 flex-wrap my-3">
              <Pill>{rotuloAno(ano)} {anoAl}</Pill><ArrowRight className="w-4 h-4 text-slate-400" /><Pill cor={COR[rr.destino]}>{destinoCurto(rr.destino, ano, anoAl + 1)}</Pill>
            </div>
            <label className="sr-only" htmlFor={`ds-${a.id}`}>O que acontece com {a.nome}</label>
            <select id={`ds-${a.id}`} value={rr.destino} onChange={e => setR(a, { destino: e.target.value as Escolha })}
              className="w-full min-h-12 text-base border border-slate-200 bg-slate-50 px-3 cartao-interno" style={{ borderRadius: '0.75rem' }}>
              {opcoesDe(ano).map(o => <option key={o} value={o}>{rotuloOpcao(o, ano)}</option>)}
            </select>
            {rr.destino === 'aguardando' && <p className="text-xs text-amber-700 mt-2">Quando sair o resultado final, volte e marque Concluiu ou Reprovou. Enquanto estiver aguardando, nada muda para este aluno.</p>}
            {(rr.destino === 'sobe' || rr.destino === 'reprovou') && (
              <>
                <button type="button" onClick={() => setR(a, { aberto: !rr.aberto })} aria-expanded={rr.aberto} className="mt-2 min-h-10 text-sm font-semibold text-sky-700 inline-flex items-center gap-1">
                  {rr.aberto ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}{rr.aberto ? 'Fechar ajustes' : `Ajustar turma e turno de ${anoAl + 1}`}
                </button>
                {rr.aberto && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-1">
                    <div><label htmlFor={`tm-${a.id}`} className="text-xs font-semibold text-slate-600">Turma {anoAl + 1}</label>
                      <select id={`tm-${a.id}`} value={rr.turma_id} onChange={e => setR(a, { turma_id: e.target.value })} className="w-full min-h-12 text-base border border-slate-200 bg-slate-50 px-3 mt-1" style={{ borderRadius: '0.75rem' }}>
                        <option value="">A definir</option>{turmasEscola.map(t => <option key={t.id} value={t.id}>{t.nome}</option>)}
                      </select></div>
                    <div><label htmlFor={`tn-${a.id}`} className="text-xs font-semibold text-slate-600">Turno</label>
                      <select id={`tn-${a.id}`} value={rr.turno} onChange={e => setR(a, { turno: e.target.value })} className="w-full min-h-12 text-base border border-slate-200 bg-slate-50 px-3 mt-1" style={{ borderRadius: '0.75rem' }}>
                        <option value="">Manter o atual</option>{OPCOES_TURNO.map(o => <option key={o.valor} value={o.valor}>{o.rotulo}</option>)}
                      </select></div>
                    <p className="sm:col-span-2 text-xs text-slate-500">Professor(a) de AEE, acompanhante e CID continuam sendo ajustados na ficha do aluno.</p>
                  </div>
                )}
              </>
            )}
            {alterando.has(a.id) && <button type="button" className="mt-2 text-xs font-bold text-slate-500 min-h-10" onClick={() => setAlterando(s => { const n = new Set(s); n.delete(a.id); return n; })}>Cancelar alteração</button>}
          </div>
        );
      })}

      {!ehProfessor && ativos.some(a => feito(a) && a.rematricula?.destino === 'concluiu') && (
        <div className="cartao bg-white border border-slate-200 text-sm"><b>Concluintes</b><div className="text-slate-600">Os alunos marcados como Concluiu aparecem na aba <button type="button" onClick={irParaEgressos} className="font-bold text-sky-700 underline">Egressos</button>, para baixar os documentos.</div></div>
      )}
      <div className="cartao bg-white border border-slate-200 text-sm"><b>Alunos novos de {atual + 1}</b><div className="text-slate-600">As matrículas novas começam em janeiro, pelo botão "Novo Aluno" de sempre.</div></div>

      {/* barra fixa de confirmação */}
      <div className="fixed left-0 right-0 bottom-0 z-40 bg-white border-t border-slate-200 px-4 pt-3" style={{ paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom))' }}>
        <div className="max-w-3xl mx-auto flex items-center gap-3">
          <div className="flex-1 min-w-0 text-xs text-slate-500 leading-tight">
            {pendentes.length ? <><b className="text-sm text-slate-900">{selecionados.length} selecionado(s)</b><br />{pendentes.length} faltam no total</> : <><b className="text-sm text-slate-900">Tudo rematriculado ✓</b><br />Nada pendente nesta lista.</>}
          </div>
          {pendentes.length > 0 && (
            <button type="button" disabled={!selecionados.length} onClick={() => { setErro(''); setConferindo(true); }}
              className="min-h-12 px-5 font-bold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-40" style={{ borderRadius: '0.875rem' }}>Conferir e confirmar</button>
          )}
        </div>
      </div>

      {conferindo && (
        <Folha titulo="Confira antes de confirmar" onFechar={() => !salvando && setConferindo(false)}>
          <p className="text-sm text-slate-600">{selecionados.length} estudante(s) selecionado(s):</p>
          <div className="my-3 divide-y divide-slate-100">
            {([['sobe2', 'Sobem para o 2º ano', 'bg-emerald-500'], ['sobe3', 'Sobem para o 3º ano', 'bg-emerald-500'], ['concluiu', 'Concluíram (vão para Egressos)', 'bg-violet-500'], ['reprovou', 'Reprovaram (continuam no 3º)', 'bg-sky-500'], ['aguardando', 'Aguardando resultado (não muda nada)', 'bg-amber-500'], ['transferido', 'Transferidos', 'bg-red-500'], ['evadido', 'Evadidos / não voltaram', 'bg-red-500'], ['saiu', 'Saíram do AEE', 'bg-red-500']] as const)
              .filter(([k]) => resumo[k]).map(([k, t, c]) => (
                <div key={k} className="flex items-center gap-3 py-2.5 text-sm"><span className={`w-2.5 h-2.5 rounded-full ${c}`} />{t}<b className="ml-auto text-base">{resumo[k]}</b></div>
              ))}
          </div>
          {resumo.aguardando > 0 && <Aviso tipo="warn">{resumo.aguardando} aluno(s) do 3º ano ficam como <b>aguardando resultado</b> e continuam na lista até você marcar Concluiu ou Reprovou.</Aviso>}
          <p className="text-xs text-slate-500 mt-3">Fica registrado quem confirmou e quando. Dá para desfazer por 3 dias, antes da virada.</p>
          {erro && <div className="mt-3"><Aviso tipo="erro" titulo="Não foi salvo.">{erro}</Aviso></div>}
          <div className="flex gap-2 mt-4">
            <button type="button" onClick={() => setConferindo(false)} disabled={salvando} className="flex-1 min-h-12 font-bold border border-slate-200" style={{ borderRadius: '0.875rem' }}>Voltar</button>
            <button type="button" onClick={confirmar} disabled={salvando || !confirmaveis.length} className="flex-1 min-h-12 font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 inline-flex items-center justify-center gap-2" style={{ borderRadius: '0.875rem' }}>
              {salvando && <Loader2 className="w-4 h-4 animate-spin" />}{salvando ? 'Gravando…' : `Confirmar ${confirmaveis.length}`}
            </button>
          </div>
        </Folha>
      )}
    </>
  );
};

// ---------------------------------------------------------------- Egressos (secretaria/direção)
const ehConcluinte = (a: Aluno) => Boolean((a.egresso && !a.egresso.lixeira_desde) || (a.ativo && a.rematricula?.destino === 'concluiu' && !a.rematricula.aplicada));

const TelaEgressos: React.FC<{ onToast: (m: string) => void }> = ({ onToast }) => {
  const { ehNucleo, alunosEscopoTodos, minhaEscolaId, todasEscolas, confirmacoesEgressos, anoLetivo } = useAppStore();
  const { baixar, progresso } = useDownloads(onToast);
  const relevantes = alunosEscopoTodos.filter(a => ehConcluinte(a) || a.egresso?.lixeira_desde);
  const anos = [...new Set(relevantes.map(anoConclusaoDe).filter((x): x is number => x !== null))];
  const anoTitulo = anos.length ? Math.max(...anos) : anoLetivo.atual;
  const escolasComEgressos = ehNucleo
    ? todasEscolas.filter(e => relevantes.some(a => a.escola_id === e.id))
    : [];
  const confirmadaEscola = (id: string) => {
    const conc = relevantes.filter(a => a.escola_id === id && ehConcluinte(a));
    const ys = [...new Set(conc.map(anoConclusaoDe).filter((x): x is number => x !== null))];
    return ys.length > 0 && ys.every(y => confirmacoesEgressos.some(c => c.escola_id === id && c.ano_conclusao === y));
  };
  return (
    <>
      <div>
        <h1 className="text-2xl font-black text-slate-900 leading-tight">Egressos {anoTitulo}{ehNucleo ? ' — regional' : ''}</h1>
        <p className="text-sm text-slate-600">Concluíram o Ensino Médio. Guarde os documentos antes que os dados saiam do sistema.{ehNucleo && ' O Núcleo pode baixar e confirmar no lugar de qualquer escola.'}</p>
      </div>
      <BarraProgresso p={progresso} />
      {!ehNucleo && <EgressosDaEscola escolaId={minhaEscolaId || ''} onToast={onToast} baixar={baixar} progresso={!!progresso} />}
      {ehNucleo && escolasComEgressos.length === 0 && (
        <div className="cartao bg-white border border-slate-200 text-sm text-slate-600">Nenhuma escola tem concluintes ainda. Eles aparecem aqui quando a escola marca alunos do 3º ano como <b>Concluiu</b> na rematrícula.</div>
      )}
      {ehNucleo && escolasComEgressos.map(e => {
        const n = relevantes.filter(a => a.escola_id === e.id).length;
        const lix = relevantes.some(a => a.escola_id === e.id && a.egresso?.lixeira_desde);
        const ok = confirmadaEscola(e.id);
        return (
          <details key={e.id} className="cartao bg-white border border-slate-200 group" open={escolasComEgressos.length === 1}>
            <summary className="flex items-center gap-2 cursor-pointer list-none min-h-11">
              <ChevronDown className="w-5 h-5 text-slate-400 transition-transform group-open:rotate-180 flex-none" />
              <span className="font-black text-slate-900 flex-1 min-w-0">{e.nome}</span>
              <Pill cor={lix ? COR.transferido : ok ? COR.sobe : COR.aguardando}>{lix ? 'na lixeira' : ok ? 'confirmado' : `${n} pendente(s)`}</Pill>
            </summary>
            <div className="space-y-3 mt-3">
              <EgressosDaEscola escolaId={e.id} onToast={onToast} baixar={baixar} progresso={!!progresso} />
            </div>
          </details>
        );
      })}
    </>
  );
};

const EgressosDaEscola: React.FC<{ escolaId: string; onToast: (m: string) => void; baixar: (l: Aluno[], t: 'dossie' | '2via', n: string) => Promise<void>; progresso: boolean }> = ({ escolaId, onToast, baixar, progresso }) => {
  const { ehNucleo, alunosEscopoTodos, anoLetivo, confirmacoesEgressos, confirmarDownloadEgressos, currentUser, todasEscolas } = useAppStore();
  const [marcado, setMarcado] = useState(false);
  const [confirmando, setConfirmando] = useState(false);

  const daEscola = alunosEscopoTodos.filter(a => a.escola_id === escolaId);
  const concluintes = daEscola.filter(ehConcluinte);
  const lixeira = daEscola.filter(a => a.egresso?.lixeira_desde);
  const anos = [...new Set(concluintes.map(anoConclusaoDe).filter((x): x is number => x !== null))];
  const confirmado = anos.length > 0 && anos.every(y => confirmacoesEgressos.some(c => c.escola_id === escolaId && c.ano_conclusao === y));
  const conf = confirmacoesEgressos.find(c => c.escola_id === escolaId && anos.includes(c.ano_conclusao));
  const prazo = anoLetivo.prazo_egressos; const faltam = diasEntre(anoLetivo.hoje, prazo);
  const baixados = concluintes.filter(a => a.egresso_download?.dossie || a.egresso_download?.['2via']).length;
  const todosBaixados = concluintes.length > 0 && baixados === concluintes.length;
  const anoTitulo = anos.length ? Math.max(...anos) : anoLetivo.atual;

  const confirmar = async () => {
    setConfirmando(true);
    for (const y of anos) { const r = await confirmarDownloadEgressos(y, ehNucleo ? escolaId : undefined); if (!r.success) { setConfirmando(false); onToast(r.error || 'Não foi possível confirmar.'); return; } }
    setConfirmando(false); onToast('Download confirmado. O aviso diário some.');
  };

  return (
    <>
      {concluintes.length === 0 && lixeira.length === 0 && (
        <div className="cartao bg-white border border-slate-200 text-sm text-slate-600">Ninguém aqui ainda. Na aba Rematrícula, marque os alunos do 3º ano como <b>Concluiu</b> e confirme: eles aparecem aqui.</div>
      )}

      {concluintes.length > 0 && (confirmado ? (
        <Aviso tipo="ok" titulo={`Download confirmado por ${conf?.confirmado_por || 'a escola'} em ${dataBR(conf?.em)}.`}>
          Em {dataBR(prazo)} os dados destes egressos serão apagados do sistema, junto com os anexos.
        </Aviso>
      ) : (
        <Aviso tipo={faltam <= 7 ? 'erro' : 'warn'} titulo={`Prazo: ${dataBR(prazo)} — ${faltam > 0 ? `faltam ${faltam} dia(s)` : 'é hoje'}`}>
          Este aviso aparece todo dia para a secretaria, a direção e o Núcleo até o download ser confirmado. Se ninguém confirmar, os dados vão para a lixeira por {anoLetivo.dias_lixeira} dias e depois são apagados de vez.
        </Aviso>
      ))}

      {concluintes.length > 0 && (
        <>
          <div className="cartao bg-white border border-slate-200">
            <button type="button" disabled={progresso} onClick={() => baixar(concluintes, 'dossie', `Egressos_${anoTitulo}_${nomeArquivoSeguro(todasEscolas.find(e => e.id === escolaId)?.nome || 'escola')}`)}
              className="w-full min-h-12 font-bold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 inline-flex items-center justify-center gap-2" style={{ borderRadius: 'calc(1.25rem - 1rem + 0.5rem)' }}>
              <Download className="w-5 h-5" />Baixar todos (ZIP com {concluintes.length} dossiê{concluintes.length > 1 ? 's' : ''})
            </button>
            <p className="text-xs text-slate-500 mt-2">Cada aluno ganha uma pasta com um PDF para cada documento (ficha, estudo de caso, PEIs e ofícios em que aparece) e os anexos originais (laudos, documentos assinados).</p>
          </div>
          {concluintes.map(a => (
            <div key={a.id} className="cartao bg-white border border-slate-200 flex items-center gap-3">
              <div className="flex-1 min-w-0">
                <div className="font-bold text-slate-900">{a.nome}</div>
                <div className="text-xs text-slate-500">Concluiu em {anoConclusaoDe(a)} · {a.egresso_download?.dossie ? <span className="text-emerald-700 font-semibold">dossiê baixado em {dataBR(a.egresso_download.dossie)}{a.egresso_download.por ? ` por ${a.egresso_download.por}` : ''}</span> : 'dossiê ainda não baixado'}</div>
              </div>
              <button type="button" disabled={progresso} onClick={() => baixar([a], 'dossie', `Dossie_${nomePastaAluno(a)}`)} className="pill pill-lg border border-slate-200 font-bold text-slate-700 bg-white disabled:opacity-50">
                <Download className="pill-icone" />Dossiê
              </button>
            </div>
          ))}
          {!confirmado && (
            <div className="cartao bg-white border border-slate-200">
              <label className="flex gap-3 items-start text-sm">
                <input type="checkbox" className="w-6 h-6 accent-sky-600 flex-none" disabled={!todosBaixados} checked={marcado} onChange={e => setMarcado(e.target.checked)} />
                <span><b>Confirmo que baixei e guardei os documentos de todos os egressos{ehNucleo ? ' desta escola' : ''}.</b><br />
                  <span className="text-slate-500">{todosBaixados ? 'Ao confirmar, o aviso diário some.' : `Faltam ${concluintes.length - baixados} dossiê(s) para liberar esta confirmação.`}</span></span>
              </label>
              <button type="button" disabled={!todosBaixados || !marcado || confirmando} onClick={confirmar}
                className="w-full min-h-12 mt-3 font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40" style={{ borderRadius: '0.75rem' }}>
                {confirmando ? 'Confirmando…' : 'Confirmar download'}
              </button>
              <p className="text-xs text-slate-400 mt-2">Confirmação registrada no nome de {currentUser.nome}.</p>
            </div>
          )}
        </>
      )}

      {lixeira.length > 0 && <Lixeira alunos={lixeira} onToast={onToast} baixar={baixar} progresso={progresso} />}
    </>
  );
};

// ---------------------------------------------------------------- Lixeira (escola e Núcleo)
const MOTIVOS = ['Marcado como Concluiu por engano', 'Reprovou no resultado final', 'Não era aluno do 3º ano', 'Outro'];
const Lixeira: React.FC<{ alunos: Aluno[]; onToast: (m: string) => void; baixar: (l: Aluno[], t: 'dossie' | '2via', n: string) => Promise<void>; progresso: boolean }> = ({ alunos, onToast, baixar, progresso }) => {
  const { ehNucleo, anoLetivo, restaurarEgresso, todasEscolas } = useAppStore();
  const [restaurando, setRestaurando] = useState<Aluno | null>(null);
  const [motivo, setMotivo] = useState(''); const [outro, setOutro] = useState(''); const [enviando, setEnviando] = useState(false); const [erro, setErro] = useState('');
  const fimDe = (a: Aluno) => somaDias(a.egresso!.lixeira_desde!, anoLetivo.dias_lixeira);
  const fim = alunos.map(fimDe).sort()[0];

  const restaurar = async () => {
    const m = motivo === 'Outro' ? outro.trim() : motivo;
    if (!m) { setErro('Escolha o motivo da restauração.'); return; }
    setEnviando(true); setErro('');
    const r = await restaurarEgresso(restaurando!.id, m);
    setEnviando(false);
    if (!r.success) { setErro(r.error || 'Não foi possível restaurar.'); return; }
    onToast(`${restaurando!.nome} voltou para a escola como aluno ativo (3º ano). Motivo registrado.`);
    setRestaurando(null); setMotivo(''); setOutro('');
  };

  return (
    <div className="cartao bg-white border border-red-200 space-y-3">
      <div>
        <div className="font-black text-slate-900 flex items-center gap-2"><Trash2 className="w-5 h-5 text-red-600" />Lixeira de egressos</div>
        <p className="text-sm text-slate-600">{ehNucleo ? 'Escolas que não confirmaram o download até o prazo.' : 'O prazo passou sem a confirmação do download.'} Os dados ficam aqui por {anoLetivo.dias_lixeira} dias (até {dataBR(fim)}); depois são apagados de vez. Até lá, dá para baixar a 2ª via.</p>
      </div>
      {(
        <button type="button" disabled={progresso} onClick={() => baixar(alunos, '2via', `Egressos_2a_via`)} className="w-full min-h-12 font-bold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 inline-flex items-center justify-center gap-2" style={{ borderRadius: '0.75rem' }}>
          <Download className="w-5 h-5" />Baixar 2ª via de todos (ZIP)
        </button>
      )}
      {alunos.map(a => (
        <div key={a.id} className="cartao border border-slate-200" style={{ ['--r' as any]: '0.75rem', ['--p' as any]: '0.875rem' }}>
          <div className="font-bold text-slate-900">{a.nome}</div>
          <div className="text-xs text-slate-500">{todasEscolas.find(e => e.id === a.escola_id)?.nome || ''} · apaga em {dataBR(fimDe(a))}{a.egresso_download?.['2via'] && <span className="text-emerald-700 font-semibold"> · 2ª via baixada</span>}</div>
          <div className="flex items-center gap-2 mt-2 flex-wrap">
            <button type="button" disabled={progresso} onClick={() => baixar([a], '2via', `2a_via_${nomePastaAluno(a)}`)} className="pill pill-lg font-bold text-white bg-sky-600 disabled:opacity-50"><Download className="pill-icone" />Baixar 2ª via</button>
            {ehNucleo && <button type="button" onClick={() => { setRestaurando(a); setErro(''); }} className="ml-auto min-h-10 px-2 text-sm font-semibold text-slate-500 inline-flex items-center gap-1"><RotateCcw className="w-4 h-4" />Restaurar (erro)</button>}
          </div>
        </div>
      ))}
      <p className="text-xs text-slate-500">Cada 2ª via e cada restauração ficam registradas no log (quem, quando e o motivo).</p>

      {restaurando && (
        <Folha titulo={`Restaurar ${restaurando.nome}?`} onFechar={() => !enviando && setRestaurando(null)}>
          <p className="text-sm text-slate-600">Restaurar devolve o aluno às listas como aluno ativo do 3º ano. Use só quando ele foi marcado como "Concluiu" por engano. Para entregar documentos, use a 2ª via.</p>
          <label htmlFor="motivo-rest" className="block text-sm font-semibold mt-3">Motivo (obrigatório)</label>
          <select id="motivo-rest" value={motivo} onChange={e => setMotivo(e.target.value)} className="w-full min-h-12 text-base border border-slate-200 bg-slate-50 px-3 mt-1" style={{ borderRadius: '0.75rem' }}>
            <option value="">Escolha o motivo…</option>{MOTIVOS.map(m => <option key={m}>{m}</option>)}
          </select>
          {motivo === 'Outro' && <input aria-label="Descreva o motivo" value={outro} onChange={e => setOutro(e.target.value)} placeholder="Descreva o motivo" className="w-full min-h-12 text-base border border-slate-200 px-3 mt-2" style={{ borderRadius: '0.75rem' }} />}
          {erro && <div className="mt-3"><Aviso tipo="erro">{erro}</Aviso></div>}
          <div className="flex gap-2 mt-4">
            <button type="button" onClick={() => setRestaurando(null)} disabled={enviando} className="flex-1 min-h-12 font-bold border border-slate-200" style={{ borderRadius: '0.875rem' }}>Cancelar</button>
            <button type="button" onClick={restaurar} disabled={enviando} className="flex-1 min-h-12 font-bold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50" style={{ borderRadius: '0.875rem' }}>{enviando ? 'Restaurando…' : 'Restaurar aluno'}</button>
          </div>
        </Folha>
      )}
    </div>
  );
};

// ---------------------------------------------------------------- Painel do Núcleo
const PainelNucleo: React.FC<{ onToast: (m: string) => void; irParaEgressos: () => void }> = ({ onToast, irParaEgressos }) => {
  const { todasEscolas, alunosEscopoTodos, anoLetivo, confirmacoesEgressos, salvarDatasAnoLetivo } = useAppStore();
  const { baixar, progresso } = useDownloads(onToast);
  const [virada, setVirada] = useState(anoLetivo.virada); const [prazo, setPrazo] = useState(anoLetivo.prazo_egressos);
  const [salvando, setSalvando] = useState(false); const [confirmarAgora, setConfirmarAgora] = useState('');
  const atual = anoLetivo.atual;

  const linhas = todasEscolas.filter(e => e.ativa !== false).map(e => {
    const ativos = alunosEscopoTodos.filter(a => a.escola_id === e.id && a.ativo);
    const feitos = ativos.filter(a => a.rematricula && !a.rematricula.aplicada && Number(a.rematricula.para_ano) === (Number(a.ano_letivo) || atual) + 1).length;
    const atrasados = ativos.filter(a => (Number(a.ano_letivo) || atual) < atual).length;
    const eg = alunosEscopoTodos.filter(a => a.escola_id === e.id && ((a.egresso && !a.egresso.lixeira_desde) || (a.ativo && a.rematricula?.destino === 'concluiu' && !a.rematricula.aplicada)));
    const egBaixados = eg.filter(a => a.egresso_download?.dossie || a.egresso_download?.['2via']).length;
    const confirmou = eg.length > 0 && confirmacoesEgressos.some(c => c.escola_id === e.id && eg.some(a => anoConclusaoDe(a) === c.ano_conclusao));
    return { e, total: ativos.length, feitos, atrasados, eg: eg.length, egBaixados, confirmou };
  });
  const tot = linhas.reduce((s, l) => s + l.total, 0); const fe = linhas.reduce((s, l) => s + l.feitos, 0);
  const lixeira = alunosEscopoTodos.filter(a => a.egresso?.lixeira_desde);

  const salvar = async (agora = false) => {
    setSalvando(true);
    const r = await salvarDatasAnoLetivo(virada, prazo, agora);
    setSalvando(false);
    if (r.precisaConfirmar) { setConfirmarAgora(r.error || ''); return; }
    setConfirmarAgora('');
    onToast(r.success ? 'Datas salvas.' : (r.error || 'Não foi possível salvar.'));
  };

  return (
    <>
      <div>
        <h1 className="text-2xl font-black text-slate-900 leading-tight">Rematrícula na regional</h1>
        <p className="text-sm text-slate-600">Ano letivo atual: <b>{atual}</b>. Acompanhe as escolas sem precisar ligar para cada uma.</p>
      </div>
      <BarraProgresso p={progresso} />
      <div className="cartao bg-white border border-slate-200">
        <div className="flex justify-between text-sm"><b>{fe} de {tot} estudantes rematriculados</b><span className="text-slate-500">{tot ? Math.round((fe / tot) * 100) : 0}%</span></div>
        <div className="h-2.5 rounded-full bg-slate-200 mt-2 overflow-hidden"><div className="h-full bg-emerald-500" style={{ width: `${tot ? (fe / tot) * 100 : 0}%` }} /></div>
        <div className="grid grid-cols-3 gap-2 mt-3">
          {[[linhas.filter(l => l.total && l.feitos === l.total).length, 'escolas concluíram'], [linhas.filter(l => l.total && !l.feitos).length, 'não começaram'], [linhas.reduce((s, l) => s + (l.eg - l.egBaixados), 0), 'dossiês pendentes']].map(([n, t]) => (
            <div key={String(t)} className="bg-slate-50 px-3 py-2" style={{ borderRadius: 'calc(1.25rem - 1rem + 0.25rem)' }}><div className="text-xl font-black">{n}</div><div className="text-xs text-slate-500">{t}</div></div>
          ))}
        </div>
      </div>

      <div className="cartao bg-white border border-slate-200 space-y-0">
        {linhas.length === 0 && <div className="text-sm text-slate-500">Nenhuma escola cadastrada.</div>}
        {linhas.map(l => (
          <div key={l.e.id} className="py-3 border-b border-slate-100 last:border-0">
            <div className="font-bold text-slate-900 text-sm">{l.e.nome}</div>
            <div className="flex items-center gap-2 flex-wrap mt-1 text-xs">
              <span>Rematrícula {l.feitos}/{l.total}</span>
              {l.total > 0 && l.feitos === l.total && <Pill cor="bg-emerald-50 text-emerald-700 border-emerald-200">ok</Pill>}
              {l.total > 0 && !l.feitos && <Pill cor="bg-red-50 text-red-700 border-red-200">não iniciou</Pill>}
              {l.atrasados > 0 && <Pill cor="bg-amber-50 text-amber-700 border-amber-200">{l.atrasados} atrasado(s)</Pill>}
              {l.eg > 0 && <span className="ml-auto">Egressos {l.egBaixados}/{l.eg} {l.confirmou ? <Pill cor="bg-emerald-50 text-emerald-700 border-emerald-200">confirmado</Pill> : <Pill cor="bg-amber-50 text-amber-700 border-amber-200">pendente</Pill>}</span>}
            </div>
            <div className="h-1.5 rounded-full bg-slate-200 mt-2 overflow-hidden"><div className="h-full bg-emerald-500" style={{ width: `${l.total ? (l.feitos / l.total) * 100 : 0}%` }} /></div>
          </div>
        ))}
      </div>

      <div className="cartao bg-white border border-slate-200">
        <div className="font-black text-slate-900">Datas da regional</div>
        <div className="grid gap-3 mt-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 13rem), 1fr))' }}>
          <div><label htmlFor="dt-virada" className="block text-sm font-semibold text-slate-600 mb-1">Virada do ano letivo</label>
            <input id="dt-virada" type="date" value={virada} onChange={e => setVirada(e.target.value)} className="block w-full h-12 text-base border border-slate-200 bg-slate-50 px-3 appearance-none text-left" style={{ borderRadius: '0.75rem', WebkitAppearance: 'none' }} /></div>
          <div><label htmlFor="dt-prazo" className="block text-sm font-semibold text-slate-600 mb-1">Prazo dos egressos</label>
            <input id="dt-prazo" type="date" value={prazo} onChange={e => setPrazo(e.target.value)} className="block w-full h-12 text-base border border-slate-200 bg-slate-50 px-3 appearance-none text-left" style={{ borderRadius: '0.75rem', WebkitAppearance: 'none' }} /></div>
        </div>
        <p className="text-xs text-slate-500 mt-2">Na virada, as pré-matrículas passam a valer: o sistema passa para {anoLetivo.para_ano} e os PEIs do novo ano aparecem como pendentes. No prazo, os egressos com download confirmado são apagados; os outros vão para a lixeira por {anoLetivo.dias_lixeira} dias.</p>
        <button type="button" onClick={() => salvar(false)} disabled={salvando || (virada === anoLetivo.virada && prazo === anoLetivo.prazo_egressos)} className="w-full sm:w-auto min-h-12 px-6 mt-3 font-bold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-40" style={{ borderRadius: '0.75rem' }}>{salvando ? 'Salvando…' : 'Salvar datas'}</button>
      </div>

      {(() => {
        const pend = linhas.reduce((s2, l) => s2 + (l.confirmou ? 0 : l.eg), 0);
        return (lixeira.length > 0 || pend > 0) ? (
          <Aviso tipo={lixeira.length ? 'erro' : 'warn'} titulo={lixeira.length ? `${lixeira.length} egresso(s) na lixeira` : `${pend} egresso(s) aguardando download`}>
            Veja, baixe ou confirme pelas escolas na aba <button type="button" onClick={irParaEgressos} className="font-bold underline">Egressos</button>.
          </Aviso>
        ) : <div className="cartao bg-white border border-slate-200 text-sm text-slate-500 flex gap-2 items-center"><ShieldCheck className="w-5 h-5 text-emerald-600" />Nenhum egresso pendente e lixeira vazia.</div>;
      })()}

      {confirmarAgora && (
        <Folha titulo="Virar o ano letivo agora?" onFechar={() => setConfirmarAgora('')}>
          <p className="text-sm text-slate-600">{confirmarAgora} Todas as rematrículas confirmadas passam a valer e o sistema vai para {anoLetivo.para_ano}. Isso não tem como desfazer.</p>
          <div className="flex gap-2 mt-4">
            <button type="button" onClick={() => setConfirmarAgora('')} className="flex-1 min-h-12 font-bold border border-slate-200" style={{ borderRadius: '0.875rem' }}>Cancelar</button>
            <button type="button" onClick={() => salvar(true)} disabled={salvando} className="flex-1 min-h-12 font-bold text-white bg-red-600 disabled:opacity-50" style={{ borderRadius: '0.875rem' }}>Virar agora</button>
          </div>
        </Folha>
      )}
    </>
  );
};

// ---------------------------------------------------------------- Aviso diário (topo do sistema)
export const AvisoEgressosDiario: React.FC<{ onAbrir: () => void }> = ({ onAbrir }) => {
  const { ehNucleo, currentUser, alunosEscopoTodos, confirmacoesEgressos, minhaEscolaId, anoLetivo } = useAppStore();
  const chave = `aee_aviso_egressos_${anoLetivo.hoje}`;
  const [fechado, setFechado] = useState(() => { try { return localStorage.getItem(chave) === '1'; } catch { return false; } });
  if (currentUser.papel === 'professor_aee' || fechado) return null;
  const lixeira = alunosEscopoTodos.filter(a => a.egresso?.lixeira_desde);
  // concluintes cujas escolas ainda não confirmaram o download (no Núcleo, de todas as escolas)
  const pendentes = alunosEscopoTodos.filter(a => ehConcluinte(a) && !confirmacoesEgressos.some(c => c.escola_id === a.escola_id && c.ano_conclusao === anoConclusaoDe(a)));
  const escolasPend = new Set(pendentes.map(a => a.escola_id)).size;
  void minhaEscolaId;
  if (!lixeira.length && !pendentes.length) return null;
  const fechar = () => { try { localStorage.setItem(chave, '1'); } catch { /* sem armazenamento */ } setFechado(true); };
  const faltam = diasEntre(anoLetivo.hoje, anoLetivo.prazo_egressos);
  const vermelho = lixeira.length > 0 || faltam <= 7;
  return (
    <div role="alert" className={`border-b px-4 py-2.5 text-sm flex items-center gap-3 ${vermelho ? 'bg-red-50 border-red-200 text-red-900' : 'bg-amber-50 border-amber-200 text-amber-900'}`}>
      <Download className="w-5 h-5 flex-none" />
      <div className="flex-1 min-w-0">
        {lixeira.length
          ? <><b>{lixeira.length} egresso(s) na lixeira.</b> Ainda dá para baixar a 2ª via dos documentos antes de serem apagados.</>
          : ehNucleo
            ? <><b>{pendentes.length} egresso(s) de {escolasPend} escola(s) aguardando download</b> — prazo {dataBR(anoLetivo.prazo_egressos)} ({faltam > 0 ? `faltam ${faltam} dia(s)` : 'é hoje'}).</>
            : <><b>Baixe os documentos dos concluintes até {dataBR(anoLetivo.prazo_egressos)}</b> ({faltam > 0 ? `faltam ${faltam} dia(s)` : 'é hoje'}). Depois dessa data os dados saem do sistema.</>}
      </div>
      <button type="button" onClick={onAbrir} className="font-bold underline shrink-0 min-h-10">Ir para Egressos</button>
      <button type="button" onClick={fechar} className="p-2 -m-1 shrink-0" aria-label="Fechar aviso por hoje"><X className="w-4 h-4" /></button>
    </div>
  );
};
