import React, { useState, useEffect, useRef, useCallback, useLayoutEffect } from 'react';
import { Printer, ExternalLink, X, ZoomIn, ZoomOut, FileText, Download, ChevronDown, Loader2, Maximize2 } from 'lucide-react';
import { registrarListenerImpressao, DocumentoImpressaoEvent, abrirEmNovaJanelaEImprimir, abrirEmNovaAbaParaImpressao } from '../lib/documentos/imprimirDocumento';
import { FORMATOS_DOWNLOAD, FormatoDownload, gerarDocx, gerarDocWord97, gerarHtmlParaDownload, baixarBlob, nomeArquivoSeguro } from '../lib/documentos/exportarDocumento';

const LARGURA_A4_PX = 794; // 210 mm a 96 dpi

/** Esconde, só na visualização, a barra de botões que os documentos trazem para quando são abertos sozinhos. */
const comEstiloDeVisualizacao = (html: string) => {
  const css = '<style id="aee-visualizacao">.no-print,.btn-bar{display:none!important}html,body{margin:0!important;background:#fff!important}.pagina-documento{box-shadow:none!important;margin:0 auto!important}</style>';
  return html.includes('</head>') ? html.replace('</head>', `${css}</head>`) : css + html;
};

/**
 * Tela única de visualização de documentos: Imprimir, Baixar como… (PDF, Word, HTML) e Nova aba.
 * Funciona em celular, tablet e computador (o documento é ajustado à largura disponível).
 */
export const ModalImpressaoDocumento: React.FC = () => {
  const [documento, setDocumento] = useState<DocumentoImpressaoEvent | null>(null);
  const [zoom, setZoom] = useState<number>(100);
  const [zoomAuto, setZoomAuto] = useState(true);
  const [alturaDoc, setAlturaDoc] = useState(1123); // A4 em px
  const [imprimindo, setImprimindo] = useState(false);
  const [menuFormatos, setMenuFormatos] = useState(false);
  const [baixando, setBaixando] = useState<FormatoDownload | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const fechar = useCallback(() => { setDocumento(null); setMenuFormatos(false); setAviso(null); }, []);

  useEffect(() => registrarListenerImpressao((doc) => {
    setDocumento(doc);
    setZoomAuto(true);
    setAlturaDoc(1123);
  }), []);

  // ajusta o zoom para o documento caber na largura da tela (celular/tablet)
  const ajustarZoom = useCallback(() => {
    const largura = areaRef.current?.clientWidth;
    if (!largura) return;
    const cabe = Math.floor(((largura - 24) / LARGURA_A4_PX) * 100);
    setZoom(Math.max(30, Math.min(100, cabe)));
  }, []);
  useLayoutEffect(() => {
    if (!documento || !zoomAuto) return;
    ajustarZoom();
    const ro = new ResizeObserver(ajustarZoom);
    if (areaRef.current) ro.observe(areaRef.current);
    return () => ro.disconnect();
  }, [documento, zoomAuto, ajustarZoom]);

  // trava a rolagem da página de trás enquanto a visualização está aberta
  useEffect(() => {
    if (!documento) return;
    const anterior = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = anterior; };
  }, [documento]);

  // fecha o menu de formatos ao clicar fora
  useEffect(() => {
    if (!menuFormatos) return;
    const fora = (e: MouseEvent) => { if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuFormatos(false); };
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, [menuFormatos]);

  const handleImprimir = useCallback(() => {
    if (!documento) return;
    setImprimindo(true);
    try {
      const w = iframeRef.current?.contentWindow;
      if (w) { w.focus(); w.print(); setTimeout(() => setImprimindo(false), 800); return; }
    } catch (err) {
      console.warn('Impressão pelo quadro falhou, abrindo nova janela:', err);
    }
    abrirEmNovaJanelaEImprimir(documento.html, documento.titulo);
    setTimeout(() => setImprimindo(false), 800);
  }, [documento]);

  useEffect(() => {
    if (!documento) return;
    const teclas = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { if (menuFormatos) setMenuFormatos(false); else fechar(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') { e.preventDefault(); handleImprimir(); }
    };
    window.addEventListener('keydown', teclas);
    return () => window.removeEventListener('keydown', teclas);
  }, [documento, menuFormatos, fechar, handleImprimir]);

  if (!documento) return null;

  const handleBaixar = async (formato: FormatoDownload) => {
    setMenuFormatos(false);
    const base = nomeArquivoSeguro(documento.titulo);
    try {
      setBaixando(formato);
      if (formato === 'pdf') {
        setAviso('Na janela de impressão, em "Destino", escolha "Salvar como PDF" e clique em Salvar.');
        setTimeout(() => setAviso(null), 10000);
        handleImprimir();
      } else if (formato === 'docx') {
        const blob = await gerarDocx(documento.html, documento.titulo, iframeRef.current?.contentDocument);
        baixarBlob(blob, `${base}.docx`);
      } else if (formato === 'doc') {
        baixarBlob(gerarDocWord97(documento.html, documento.titulo), `${base}.doc`);
      } else {
        baixarBlob(gerarHtmlParaDownload(documento.html), `${base}.html`);
      }
    } catch (err) {
      console.error('Falha ao exportar documento', err);
      alert('Não foi possível gerar o arquivo neste formato. Tente outro formato ou use Imprimir.');
    } finally {
      setBaixando(null);
    }
  };

  const mudarZoom = (delta: number) => { setZoomAuto(false); setZoom(z => Math.max(30, Math.min(150, z + delta))); };
  const escala = zoom / 100;
  const tituloVisivel = documento.titulo.replace(/_/g, ' ');

  return (
    <div
      id="modal-impressao-documento"
      role="dialog"
      aria-modal="true"
      aria-label={`Visualização: ${tituloVisivel}`}
      className="fixed inset-0 z-[99999] bg-slate-900/90 backdrop-blur-xs flex flex-col overflow-hidden animate-in fade-in duration-150"
    >
      {/* Barra de ações */}
      <div className="bg-slate-900 text-white border-b border-slate-700 shadow-lg select-none print:hidden shrink-0">
        <div className="px-3 sm:px-4 py-2.5 flex items-center gap-2 sm:gap-3">
          <div className="hidden sm:flex w-8 h-8 rounded-lg bg-sky-500/20 text-sky-400 items-center justify-center shrink-0 border border-sky-400/30">
            <FileText className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-bold text-white truncate" title={tituloVisivel}>{tituloVisivel}</h3>
            <p className="text-[11px] text-slate-400 truncate hidden sm:block">Imprima ou baixe em PDF, Word (.docx / .doc) ou HTML</p>
          </div>
          <button
            type="button"
            onClick={fechar}
            className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors shrink-0"
            title="Fechar (Esc)"
            aria-label="Fechar visualização"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-3 sm:px-4 pb-2.5 flex flex-wrap items-center gap-2">
          {/* Baixar escolhendo o formato */}
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuFormatos(v => !v)}
              disabled={!!baixando}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-md transition-colors min-h-[38px]"
              aria-haspopup="menu"
              aria-expanded={menuFormatos}
            >
              {baixando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
              <span>{baixando ? 'Gerando…' : 'Baixar como…'}</span>
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
            {menuFormatos && (
              <div role="menu" className="absolute left-0 mt-2 w-[min(20rem,calc(100vw-1.5rem))] bg-white text-slate-800 rounded-xl shadow-2xl border border-slate-200 overflow-hidden z-10">
                {FORMATOS_DOWNLOAD.map(f => (
                  <button
                    key={f.valor}
                    type="button"
                    role="menuitem"
                    onClick={() => handleBaixar(f.valor)}
                    className="w-full text-left px-4 py-3 hover:bg-sky-50 border-b border-slate-100 last:border-0"
                  >
                    <div className="text-xs font-bold text-slate-900">{f.rotulo}</div>
                    <div className="text-[11px] text-slate-500 leading-snug">{f.descricao}</div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleImprimir}
            disabled={imprimindo}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 shadow-md transition-colors min-h-[38px]"
            title="Abrir a janela de impressão (Ctrl+P)"
          >
            <Printer className="w-4 h-4" />
            <span>{imprimindo ? 'Abrindo…' : 'Imprimir'}</span>
          </button>

          <button
            type="button"
            onClick={() => abrirEmNovaAbaParaImpressao(documento.html, documento.titulo)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white transition-colors min-h-[38px]"
            title="Abrir este documento numa nova aba do navegador"
          >
            <ExternalLink className="w-4 h-4" />
            <span className="hidden sm:inline">Nova aba</span>
          </button>

          {/* Zoom */}
          <div className="ml-auto flex items-center bg-slate-800 rounded-lg p-0.5 border border-slate-700 text-xs text-slate-300">
            <button type="button" onClick={() => mudarZoom(-10)} className="p-1.5 hover:bg-slate-700 rounded-md hover:text-white" title="Diminuir" aria-label="Diminuir zoom">
              <ZoomOut className="w-4 h-4" />
            </button>
            <span className="px-1.5 font-mono text-[11px] font-semibold w-11 text-center">{zoom}%</span>
            <button type="button" onClick={() => mudarZoom(10)} className="p-1.5 hover:bg-slate-700 rounded-md hover:text-white" title="Aumentar" aria-label="Aumentar zoom">
              <ZoomIn className="w-4 h-4" />
            </button>
            <button type="button" onClick={() => setZoomAuto(true)} className={`p-1.5 rounded-md hover:bg-slate-700 hover:text-white ${zoomAuto ? 'text-sky-400' : ''}`} title="Ajustar à tela" aria-label="Ajustar à tela">
              <Maximize2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {aviso && (
        <div className="bg-amber-50 text-amber-900 border-b border-amber-200 px-4 py-2 text-xs font-semibold text-center print:hidden shrink-0">
          {aviso}
        </div>
      )}

      {/* Documento (ajustado à largura disponível) */}
      <div ref={areaRef} className="flex-1 overflow-auto p-3 sm:p-6">
        <div className="mx-auto bg-white rounded shadow-2xl border border-slate-300 overflow-hidden" style={{ width: LARGURA_A4_PX * escala, height: alturaDoc * escala }}>
          <iframe
            ref={iframeRef}
            srcDoc={comEstiloDeVisualizacao(documento.html)}
            title={tituloVisivel}
            className="border-0 block bg-white"
            style={{ width: LARGURA_A4_PX, height: alturaDoc, transform: `scale(${escala})`, transformOrigin: 'top left' }}
            onLoad={() => {
              try {
                const d = iframeRef.current?.contentDocument;
                const h = Math.max(d?.documentElement.scrollHeight || 0, d?.body?.scrollHeight || 0);
                if (h > 200) setAlturaDoc(h + 16);
              } catch {}
            }}
          />
        </div>
      </div>
    </div>
  );
};
