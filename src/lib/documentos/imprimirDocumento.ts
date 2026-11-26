/**
 * Utilitário unificado de impressão e visualização de documentos (AEE Conecta)
 * Garante que ao clicar em "Imprimir", o documento abra imediatamente tanto
 * via nova janela de impressão quanto via modal de alta fidelidade na tela.
 */

export interface DocumentoImpressaoEvent {
  html: string;
  titulo: string;
}

export function registrarListenerImpressao(callback: (doc: DocumentoImpressaoEvent | null) => void) {
  const handler = (e: Event) => {
    const custom = e as CustomEvent<DocumentoImpressaoEvent>;
    callback(custom.detail);
  };
  window.addEventListener('seduc-abrir-impressao', handler);
  return () => window.removeEventListener('seduc-abrir-impressao', handler);
}

/**
 * Prepara o HTML com script de auto-impressão seguro
 */
function prepararHtmlComScript(htmlConteudo: string, titulo: string): string {
  const scriptAutoPrint = `
    <script>
      (function() {
        function dispararImpressao() {
          try {
            window.focus();
            window.print();
          } catch(e) {
            console.warn('Erro ao acionar window.print():', e);
          }
        }
        if (document.readyState === 'complete') {
          setTimeout(dispararImpressao, 250);
        } else {
          window.addEventListener('load', function() {
            setTimeout(dispararImpressao, 250);
          });
        }
      })();
    </script>
  `;

  if (htmlConteudo.includes('</body>')) {
    return htmlConteudo.replace('</body>', `${scriptAutoPrint}</body>`);
  }
  return htmlConteudo + scriptAutoPrint;
}

/**
 * Abre o documento em nova aba usando Blob URL com tipo MIME correto e dispara a impressão
 */
export function abrirEmNovaJanelaEImprimir(htmlConteudo: string, titulo: string = 'Documento Oficial DEEI - SEDUC-PA'): boolean {
  try {
    const htmlFinal = prepararHtmlComScript(htmlConteudo, titulo);
    const blob = new Blob([htmlFinal], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    
    const popup = window.open(url, '_blank');
    if (popup) {
      try {
        popup.focus();
      } catch {}
      return true;
    }
  } catch (err) {
    console.warn('Não foi possível abrir via Blob URL, tentando window.open direto:', err);
  }

  // Segunda tentativa: window.open direto com document.write
  try {
    const printWindow = window.open('', '_blank');
    if (printWindow) {
      const htmlFinal = prepararHtmlComScript(htmlConteudo, titulo);
      printWindow.document.open();
      printWindow.document.write(htmlFinal);
      printWindow.document.close();
      setTimeout(() => {
        try {
          printWindow.focus();
          printWindow.print();
        } catch (e) {}
      }, 250);
      return true;
    }
  } catch (e) {
    console.warn('Bloqueio estrito de popups detectado:', e);
  }

  return false;
}

/**
 * Função chamada por TODOS os botões de imprimir/baixar do sistema.
 * Abre só a tela de visualização (com Imprimir, Baixar como… e Nova aba) — nenhuma janela extra.
 */
export function imprimirHtml(htmlConteudo: string, titulo: string = 'Documento') {
  window.dispatchEvent(
    new CustomEvent<DocumentoImpressaoEvent>('seduc-abrir-impressao', {
      detail: { html: htmlConteudo, titulo },
    })
  );
}

/** Abre o documento numa nova aba do navegador, sem disparar a impressão (a aba tem o próprio botão de imprimir). */
export function abrirEmNovaAbaParaImpressao(htmlConteudo: string, _titulo: string = 'Documento') {
  try {
    const url = URL.createObjectURL(new Blob([htmlConteudo], { type: 'text/html;charset=utf-8' }));
    const aba = window.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    if (aba) return true;
  } catch {}
  // bloqueador de pop-up: usa a tela de visualização
  imprimirHtml(htmlConteudo, _titulo);
  return false;
}
