import React, { useState } from 'react';
import { AppStoreProvider, useAppStore } from './lib/store';
import { LogoAEEConecta } from './components/LogoAEEConecta';
import { UserSwitcher } from './components/UserSwitcher';
import { LoginView } from './components/LoginView';
import { Sidebar, TelaAtiva } from './components/Sidebar';
import { DashboardView } from './components/DashboardView';
import { AlunosView } from './components/AlunosView';
import { EscolasView } from './components/EscolasView';
import { TurmasView } from './components/TurmasView';
import { PendenciasView } from './components/PendenciasView';
import { OficiosView } from './components/OficiosView';
import { ImportarView } from './components/ImportarView';
import { UsuariosView } from './components/UsuariosView';
import { DocumentosCoeesView } from './components/DocumentosCoeesView';
import { ModalImpressaoDocumento } from './components/ModalImpressaoDocumento';
import { RematriculaView, AvisoEgressosDiario } from './components/RematriculaView';
import { StatusAtendimento } from './types';
import { Menu, Shield, School, AlertCircle, LogOut } from 'lucide-react';
import SeletorTema from './components/SeletorTema';

function AppContent() {
  const { ehNucleo, currentUser, minhaEscola, isAuthenticated, logout, carregando, syncErro, limparSyncErro } = useAppStore();

  const [telaAtiva, setTelaAtiva] = useState<TelaAtiva>('dashboard');
  const [sidebarMobileOpen, setSidebarMobileOpen] = useState(false);
  const [abaRematricula, setAbaRematricula] = useState<'rem' | 'eg'>('rem');

  // Estados de Navegação Cruzada
  const [filtroStatusAlunos, setFiltroStatusAlunos] = useState<StatusAtendimento | 'todos'>('todos');
  const [escolaSelecionada, setEscolaSelecionada] = useState<string | undefined>(undefined);
  
  // Transição de Pendências para Ofícios
  const [alunosOficioPreSelecionados, setAlunosOficioPreSelecionados] = useState<string[]>([]);
  const [demandaOficioPreSelecionada, setDemandaOficioPreSelecionada] = useState<string>('sem_professor');

  if (carregando) {
    return <div className="min-h-screen grid place-items-center bg-slate-900 text-slate-300 text-sm">Carregando o sistema…</div>;
  }

  // Se não estiver autenticado, exibe a Tela de Login oficial
  if (!isAuthenticated) {
    return <LoginView />;
  }

  // Redirecionamento se usuário tentar acessar tela restrita ao núcleo
  const telasExclusivasNucleo: TelaAtiva[] = ['usuarios'];
  const telaEfetiva: TelaAtiva = (!ehNucleo && telasExclusivasNucleo.includes(telaAtiva)) 
    ? 'dashboard' 
    : telaAtiva;

  const handleNavegarAlunosComFiltro = (filtro: StatusAtendimento | 'todos') => {
    setFiltroStatusAlunos(filtro);
    setTelaAtiva('alunos');
  };

  const handleNavegarEscola = (escolaId: string) => {
    setEscolaSelecionada(escolaId);
    setTelaAtiva('escolas');
  };

  const handleGerarOficioComAlunos = (alunosIds: string[], tipoDemanda: string) => {
    setAlunosOficioPreSelecionados(alunosIds);
    setDemandaOficioPreSelecionada(tipoDemanda);
    setTelaAtiva('oficios');
  };

  // Logo: no Dashboard volta ao topo; em outras telas, volta para o Dashboard (página inicial)
  const irParaInicio = () => {
    setSidebarMobileOpen(false);
    if (telaEfetiva !== 'dashboard') setTelaAtiva('dashboard');
    window.scrollTo({ top: 0, behavior: telaEfetiva === 'dashboard' ? 'smooth' : 'auto' });
  };

  const nomeModulo: Record<TelaAtiva, string> = {
    dashboard: 'Dashboard',
    alunos: 'Alunos & AEE',
    documentos_coees: 'Estudo de Caso & PEI',
    escolas: ehNucleo ? 'Escolas da Regional' : 'Minha Escola',
    turmas: 'Turmas',
    pendencias: 'Demandas & Pendências',
    oficios: 'Ofícios',
    importar: 'Importar Planilha',
    usuarios: 'Usuários',
    rematricula: ehNucleo ? 'Rematrícula' : 'Rematrícula & Egressos',
  } as Record<TelaAtiva, string>;

  return (
    <div className="min-h-screen bg-slate-100 flex font-sans text-slate-900 antialiased selection:bg-sky-100 selection:text-sky-900">
      {/* Menu lateral: fixo no computador, gaveta no celular/tablet */}
      <Sidebar
        telaAtiva={telaEfetiva}
        onNavegar={(tela) => { if (tela === 'rematricula') setAbaRematricula('rem'); setTelaAtiva(tela); window.scrollTo({ top: 0 }); }}
        isOpen={sidebarMobileOpen}
        onClose={() => setSidebarMobileOpen(false)}
        onLogoClick={irParaInicio}
      />

      <div className="flex-1 min-w-0 flex flex-col">
      {/* Barra superior */}
      <header className="bg-white/95 backdrop-blur border-b border-slate-200 px-3 sm:px-6 py-2.5 flex items-center justify-between gap-3 sticky top-0 z-30 shadow-2xs">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setSidebarMobileOpen(true)}
            className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-100 lg:hidden shrink-0"
            aria-label="Abrir menu"
          >
            <Menu className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={irParaInicio}
            className="lg:hidden shrink-0 rounded-lg focus-visible:outline-2 focus-visible:outline-sky-500"
            aria-label={telaEfetiva === 'dashboard' ? 'Voltar ao topo' : 'Voltar para a página inicial'}
            title={telaEfetiva === 'dashboard' ? 'Voltar ao topo' : 'Página inicial'}
          >
            <LogoAEEConecta tamanho="sm" mostrarEmpresa={false} />
          </button>

          <div className="hidden lg:flex items-center gap-2 text-xs min-w-0">
            <span className="text-base font-black text-slate-900 truncate">{nomeModulo[telaEfetiva]}</span>
            <span className={`hidden xl:inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${
              ehNucleo ? 'bg-sky-50 text-sky-700 border border-sky-200' : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
            }`}>
              {ehNucleo ? <Shield className="w-3 h-3" /> : <School className="w-3 h-3" />}
              {ehNucleo ? 'Acesso regional' : `Escola: ${minhaEscola?.nome || 'vinculada'}`}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 min-w-0">
          <UserSwitcher />
          <SeletorTema />
          <button
            id="btn-topo-logout"
            type="button"
            onClick={logout}
            className="p-2 rounded-lg border border-slate-200 text-slate-500 hover:text-red-700 hover:bg-red-50 hover:border-red-200 transition-colors shrink-0"
            title="Sair"
            aria-label="Sair da conta"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Nome da tela no celular/tablet */}
      <div className="lg:hidden bg-white border-b border-slate-200 px-4 py-2 text-sm font-black text-slate-900 truncate">
        {nomeModulo[telaEfetiva]}
      </div>

      <AvisoEgressosDiario onAbrir={() => { setAbaRematricula('eg'); setTelaAtiva('rematricula'); window.scrollTo({ top: 0 }); }} />

      {syncErro && (
        <div role="alert" className="bg-red-50 border-b border-red-200 text-red-800 text-xs px-4 py-2 flex items-center justify-between gap-3">
          <span><strong>Atenção:</strong> {syncErro} Suas últimas alterações podem não ter sido salvas no banco de dados.</span>
          <button type="button" onClick={limparSyncErro} className="font-bold underline shrink-0">Fechar</button>
        </div>
      )}

      {/* Conteúdo */}
      <main className="flex-1 min-w-0 p-3 sm:p-6 lg:p-8">
        <div className="max-w-[1600px] mx-auto w-full">
          {telaEfetiva === 'dashboard' && (
            <DashboardView
              onNavegarAlunosComFiltro={handleNavegarAlunosComFiltro}
              onNavegarEscola={handleNavegarEscola}
            />
          )}

          {telaEfetiva === 'alunos' && (
            <AlunosView
              filtroStatusInicial={filtroStatusAlunos}
              onLimparFiltroInicial={() => setFiltroStatusAlunos('todos')}
            />
          )}

          {telaEfetiva === 'documentos_coees' && <DocumentosCoeesView />}

          {telaEfetiva === 'escolas' && (
            <EscolasView
              escolaIdSelecionada={escolaSelecionada}
              onVerAluno={() => setTelaAtiva('alunos')}
            />
          )}

          {telaEfetiva === 'turmas' && <TurmasView />}

          {telaEfetiva === 'pendencias' && (
            <PendenciasView
              onGerarOficioComAlunos={handleGerarOficioComAlunos}
            />
          )}

          {telaEfetiva === 'oficios' && (
            <OficiosView
              alunosPreSelecionados={alunosOficioPreSelecionados}
              demandaPreSelecionada={demandaOficioPreSelecionada}
              onLimparPreSelecao={() => setAlunosOficioPreSelecionados([])}
            />
          )}

          {telaEfetiva === 'importar' && <ImportarView />}

          {telaEfetiva === 'usuarios' && <UsuariosView />}

          {telaEfetiva === 'rematricula' && <RematriculaView key={abaRematricula} abaInicial={abaRematricula} />}
        </div>
      </main>

      {/* Rodapé */}
      <footer className="bg-white border-t border-slate-200 py-4 px-4 sm:px-6 text-center text-xs text-slate-500">
        <div className="max-w-[1600px] mx-auto flex flex-col md:flex-row items-center justify-between gap-2">
          <div>
            <strong>AEE Conecta</strong> · Gestão do Atendimento Educacional Especializado · © {new Date().getFullYear()} MV_NEXUS
          </div>
          <div className="text-[11px] text-slate-400">
            Sistema de Gestão e Acompanhamento do AEE · Conformidade com a Lei nº 13.146/2015 e LGPD
          </div>
        </div>
      </footer>
      </div>

      {/* 5. Modal Global de Impressão e Pré-Visualização Oficial */}
      <ModalImpressaoDocumento />
    </div>
  );
}

export default function App() {
  return (
    <AppStoreProvider>
      <AppContent />
    </AppStoreProvider>
  );
}
