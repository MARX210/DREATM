/**
 * Preenche data-label em cada célula das tabelas com a classe "tabela-cartoes",
 * usando o título da coluna. No celular, o CSS mostra cada linha como um cartão
 * com "TÍTULO: valor" (ver index.css).
 */
function rotular(tabela: HTMLTableElement) {
  const cab = tabela.tHead?.rows[tabela.tHead.rows.length - 1];
  if (!cab) return;
  const titulos: string[] = [];
  Array.from(cab.cells).forEach(c => {
    const t = (c.textContent || '').replace(/\s+/g, ' ').trim();
    for (let i = 0; i < (c.colSpan || 1); i++) titulos.push(t);
  });
  Array.from(tabela.tBodies).forEach(tb => Array.from(tb.rows).forEach(r => {
    let col = 0;
    Array.from(r.cells).forEach(c => {
      const rotulo = titulos[col] ?? '';
      if (c.getAttribute('data-label') !== rotulo) c.setAttribute('data-label', rotulo);
      col += c.colSpan || 1;
    });
  }));
}

export function ativarRotulosDeTabelas() {
  let agendado = false;
  const varrer = () => {
    agendado = false;
    document.querySelectorAll<HTMLTableElement>('table.tabela-cartoes').forEach(rotular);
  };
  const agendar = () => { if (!agendado) { agendado = true; requestAnimationFrame(varrer); } };
  new MutationObserver(agendar).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  agendar();
}
