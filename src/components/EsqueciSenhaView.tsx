import React, { useEffect, useState } from 'react';
import { AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, Eye, EyeOff, KeyRound, Lock, Mail, ShieldCheck } from 'lucide-react';
import { api } from '../lib/api/client';

type Etapa = 'email' | 'codigo' | 'senha' | 'pronto';

interface Props {
  emailInicial?: string;
  onVoltar: (email?: string) => void;
}

const inputClass =
  'w-full bg-slate-900/90 border border-slate-700 rounded-xl pl-10 pr-3 py-3 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500 transition-colors';
const botaoClass =
  'w-full mt-2 py-3 px-4 rounded-xl bg-gradient-to-r from-sky-500 to-emerald-600 hover:from-sky-400 hover:to-emerald-500 text-white font-bold text-sm shadow-lg shadow-sky-600/25 flex items-center justify-center gap-2 transition-all active:scale-[0.99] disabled:opacity-50 cursor-pointer';

/** "Esqueci minha senha": e-mail → código de 6 números (15 min) → nova senha. */
export const EsqueciSenhaView: React.FC<Props> = ({ emailInicial = '', onVoltar }) => {
  const [etapa, setEtapa] = useState<Etapa>('email');
  const [email, setEmail] = useState(emailInicial.includes('@') ? emailInicial : '');
  const [codigo, setCodigo] = useState('');
  const [token, setToken] = useState('');
  const [senha, setSenha] = useState('');
  const [confirmar, setConfirmar] = useState('');
  const [mostrar, setMostrar] = useState(false);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [espera, setEspera] = useState(0);

  useEffect(() => {
    if (espera <= 0) return;
    const t = setTimeout(() => setEspera(s => s - 1), 1000);
    return () => clearTimeout(t);
  }, [espera]);

  const executar = async (fn: () => Promise<void>) => {
    setErro(null);
    setCarregando(true);
    try { await fn(); }
    catch (e: any) { setErro(e?.message || 'Algo deu errado. Tente novamente.'); }
    finally { setCarregando(false); }
  };

  const pedirCodigo = (e?: React.FormEvent) => {
    e?.preventDefault();
    executar(async () => {
      await api('auth/esqueci-senha', { method: 'POST', body: { email: email.trim() } });
      setCodigo('');
      setEspera(60);
      setEtapa('codigo');
    });
  };

  const conferirCodigo = (e: React.FormEvent) => {
    e.preventDefault();
    executar(async () => {
      const r = await api<{ token: string }>('auth/verificar-codigo', { method: 'POST', body: { email: email.trim(), codigo } });
      setToken(r.token);
      setEtapa('senha');
    });
  };

  const salvarSenha = (e: React.FormEvent) => {
    e.preventDefault();
    if (senha.length < 12) { setErro('A senha deve ter no mínimo 12 caracteres.'); return; }
    if (senha !== confirmar) { setErro('As senhas não são iguais. Digite novamente.'); return; }
    executar(async () => {
      await api('auth/redefinir-senha', { method: 'POST', body: { token, senha } });
      setEtapa('pronto');
    });
  };

  const passo = etapa === 'email' ? 1 : etapa === 'codigo' ? 2 : 3;

  return (
    <div className="bg-slate-800/90 border border-slate-700/80 rounded-2xl p-6 sm:p-8 shadow-2xl backdrop-blur-xl">
      {etapa !== 'pronto' && (
        <div className="flex items-center justify-between mb-5">
          <button
            type="button"
            onClick={() => (etapa === 'codigo' ? (setErro(null), setEtapa('email')) : onVoltar(email))}
            className="flex items-center gap-1 text-xs font-semibold text-slate-300 hover:text-white py-1 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" /> Voltar
          </button>
          <div className="flex gap-1" aria-label={`Etapa ${passo} de 3`}>
            {[1, 2, 3].map(i => (
              <span key={i} className={`h-1.5 w-7 rounded-full ${i <= passo ? 'bg-sky-400' : 'bg-slate-600'}`} />
            ))}
          </div>
        </div>
      )}

      <div className="text-center mb-5">
        <div className="flex justify-center mb-3">
          {etapa === 'pronto'
            ? <CheckCircle2 className="w-12 h-12 text-emerald-400" />
            : <KeyRound className="w-12 h-12 text-sky-400" />}
        </div>
        <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight">
          {etapa === 'email' && 'Esqueceu a senha?'}
          {etapa === 'codigo' && 'Digite o código'}
          {etapa === 'senha' && 'Crie uma nova senha'}
          {etapa === 'pronto' && 'Senha redefinida!'}
        </h2>
        <p className="text-xs text-slate-400 mt-1.5 max-w-xs mx-auto leading-relaxed">
          {etapa === 'email' && 'Informe o e-mail cadastrado no sistema. Vamos enviar um código de 6 números.'}
          {etapa === 'codigo' && (
            <>Se o e-mail <strong className="text-slate-200 break-all">{email.trim()}</strong> estiver cadastrado, o código chega em instantes. Ele vale por 15 minutos. Confira também a caixa de spam.</>
          )}
          {etapa === 'senha' && 'Use no mínimo 12 caracteres. As sessões abertas em outros aparelhos serão encerradas.'}
          {etapa === 'pronto' && 'Pronto! Agora é só entrar com a sua nova senha.'}
        </p>
      </div>

      {erro && (
        <div role="alert" className="mb-4 p-3.5 rounded-xl bg-red-950/70 border border-red-800 text-red-200 text-xs flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
          <span>{erro}</span>
        </div>
      )}

      {etapa === 'email' && (
        <form onSubmit={pedirCodigo} className="space-y-4">
          <div>
            <label htmlFor="esqueci-email" className="block text-xs font-semibold text-slate-300 mb-1.5">E-mail</label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
              <input
                id="esqueci-email"
                type="email"
                inputMode="email"
                autoComplete="email"
                required
                autoFocus
                value={email}
                onChange={e => setEmail(e.target.value)}
                placeholder="seu.email@exemplo.com"
                className={inputClass}
                disabled={carregando}
              />
            </div>
          </div>
          <button type="submit" disabled={carregando} className={botaoClass}>
            {carregando ? 'Enviando...' : <>Enviar código <ArrowRight className="w-4 h-4" /></>}
          </button>
        </form>
      )}

      {etapa === 'codigo' && (
        <form onSubmit={conferirCodigo} className="space-y-4">
          <div>
            <label htmlFor="esqueci-codigo" className="flex items-center gap-1.5 text-xs font-semibold text-slate-300 mb-1.5">
              <ShieldCheck className="w-4 h-4 text-sky-400" /> Código de 6 números
            </label>
            <input
              id="esqueci-codigo"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              required
              autoFocus
              value={codigo}
              onChange={e => setCodigo(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="000000"
              className="w-full bg-slate-900/90 border border-slate-700 rounded-xl px-3 py-3.5 text-3xl text-center font-mono tracking-[0.45em] text-white placeholder-slate-600 focus:outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500"
              disabled={carregando}
            />
          </div>
          <button
            type="button"
            onClick={() => pedirCodigo()}
            disabled={espera > 0 || carregando}
            className="text-xs font-semibold text-sky-400 disabled:text-slate-500 py-1 cursor-pointer"
          >
            {espera > 0 ? `Reenviar código em ${espera}s` : 'Não chegou? Reenviar código'}
          </button>
          <button type="submit" disabled={carregando || codigo.length !== 6} className={botaoClass}>
            {carregando ? 'Conferindo...' : 'Confirmar código'}
          </button>
        </form>
      )}

      {etapa === 'senha' && (
        <form onSubmit={salvarSenha} className="space-y-4">
          <div>
            <label htmlFor="esqueci-senha" className="block text-xs font-semibold text-slate-300 mb-1.5">Nova senha</label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
              <input
                id="esqueci-senha"
                type={mostrar ? 'text' : 'password'}
                autoComplete="new-password"
                minLength={12}
                required
                autoFocus
                value={senha}
                onChange={e => setSenha(e.target.value)}
                placeholder="Mínimo de 12 caracteres"
                className={`${inputClass} pr-10 font-mono`}
                disabled={carregando}
              />
              <button
                type="button"
                onClick={() => setMostrar(!mostrar)}
                className="absolute right-3 top-3.5 text-slate-400 hover:text-slate-200"
                aria-label={mostrar ? 'Ocultar senha' : 'Mostrar senha'}
              >
                {mostrar ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <p className={`text-[11px] mt-1.5 ${senha.length >= 12 ? 'text-emerald-400' : 'text-slate-500'}`}>
              {senha.length}/12 caracteres no mínimo
            </p>
          </div>
          <div>
            <label htmlFor="esqueci-confirmar" className="block text-xs font-semibold text-slate-300 mb-1.5">Confirmar nova senha</label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
              <input
                id="esqueci-confirmar"
                type={mostrar ? 'text' : 'password'}
                autoComplete="new-password"
                required
                value={confirmar}
                onChange={e => setConfirmar(e.target.value)}
                placeholder="Digite a senha de novo"
                className={`${inputClass} font-mono`}
                disabled={carregando}
              />
            </div>
          </div>
          <button type="submit" disabled={carregando} className={botaoClass}>
            {carregando ? 'Salvando...' : 'Salvar nova senha'}
          </button>
        </form>
      )}

      {etapa === 'pronto' && (
        <button type="button" onClick={() => onVoltar(email)} className={botaoClass}>
          Ir para o login <ArrowRight className="w-4 h-4" />
        </button>
      )}
    </div>
  );
};
