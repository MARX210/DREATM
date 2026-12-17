// Gera src/tema-escuro.css: a versão "Azul noite" das cores claras usadas no sistema.
// Rode de novo sempre que uma tela nova usar classes de cor novas:  node scripts/gerar-tema-escuro.mjs
// Regra: o que é claro (fundos brancos/cinza-claro, textos escuros, etiquetas coloridas) ganha a versão escura;
// o que já é escuro (menu lateral, login, botões cheios) continua igual.
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const arquivos = [];
const andar = d => readdirSync(d).forEach(n => { const p = join(d, n); statSync(p).isDirectory() ? andar(p) : /\.(tsx?|jsx?)$/.test(n) && arquivos.push(p); });
andar('src');

const NEUTRAS = ['slate', 'gray', 'zinc', 'neutral', 'stone'];
const CORES = ['sky', 'blue', 'emerald', 'green', 'red', 'rose', 'amber', 'yellow', 'orange', 'violet', 'purple', 'indigo', 'teal', 'cyan', 'pink', 'fuchsia', 'lime'];
const VARIANTES = ['hover', 'focus', 'active', 'group-hover', 'disabled', 'focus-visible', 'focus-within', 'sm', 'md', 'lg', 'xl', '2xl'];
const RE = new RegExp(`(?<![\\w-])((?:(?:${VARIANTES.join('|')}):)*)(bg|text|border|divide|from|via|to|placeholder)-(white|black|${[...NEUTRAS, ...CORES].join('|')})(?:-(\\d{2,3}))?(?:\\/(\\d{1,3}))?(?![\\w-])`, 'g');

const tokens = new Set();
for (const f of arquivos) for (const m of readFileSync(f, 'utf8').matchAll(RE)) tokens.add(m[0]);

// ---- paleta "Azul noite" (h 208, s 34, fundo 12% de luz)
const P = {
  pagina: 'hsl(208 34% 12%)', cartao: 'hsl(208 34% 18%)', campo: 'hsl(208 34% 14%)',
  sub: 'hsl(208 34% 22%)', sub2: 'hsl(208 32% 26%)', borda: 'hsl(208 30% 27%)', borda2: 'hsl(208 28% 34%)',
  t950: '#f5f8fc', t900: '#eef3f9', t800: '#e3eaf3', t700: '#d3dde9', t600: '#bccada', t500: 'hsl(208 16% 68%)',
};
// tons 300 e 400 de cada cor (valores do Tailwind), escritos direto para não depender das variáveis do tema
const T = {
  sky: ['#7dd3fc', '#38bdf8'], blue: ['#93c5fd', '#60a5fa'], emerald: ['#6ee7b7', '#34d399'], green: ['#86efac', '#4ade80'],
  red: ['#fca5a5', '#f87171'], rose: ['#fda4af', '#fb7185'], amber: ['#fcd34d', '#fbbf24'], yellow: ['#fde047', '#facc15'],
  orange: ['#fdba74', '#fb923c'], violet: ['#c4b5fd', '#a78bfa'], purple: ['#d8b4fe', '#c084fc'], indigo: ['#a5b4fc', '#818cf8'],
  teal: ['#5eead4', '#2dd4bf'], cyan: ['#67e8f9', '#22d3ee'], pink: ['#f9a8d4', '#f472b6'], fuchsia: ['#f0abfc', '#e879f9'], lime: ['#bef264', '#a3e635'],
};
const tinta = (cor, pct) => `color-mix(in srgb, ${T[cor][1]} ${pct}%, transparent)`;
const comAlfa = (valor, a) => a == null ? valor : `color-mix(in srgb, ${valor} ${a}%, transparent)`;

/** valor escuro para a classe; null = fica como está */
function valor(prop, cor, tom, alfa) {
  const t = tom ? Number(tom) : null;
  const neutra = NEUTRAS.includes(cor);
  if (prop === 'bg' || prop === 'from' || prop === 'via' || prop === 'to') {
    if (cor === 'white') return alfa != null && alfa < 50 ? null : comAlfa(P.cartao, alfa);
    if (neutra) {
      const m = { 50: P.campo, 100: P.pagina, 200: P.sub2, 300: P.borda2 }[t];
      return m ? comAlfa(m, alfa) : null;
    }
    if (CORES.includes(cor)) {
      const pct = { 50: 13, 100: 18, 200: 28 }[t];
      return pct ? tinta(cor, alfa != null ? Math.round(pct * alfa / 100) : pct) : null;
    }
    return null;
  }
  if (prop === 'text' || prop === 'placeholder') {
    if (cor === 'black') return P.t900;
    if (neutra) return { 500: P.t500, 600: P.t600, 700: P.t700, 800: P.t800, 900: P.t900, 950: P.t950 }[t] || null;
    if (CORES.includes(cor)) return t >= 600 ? T[cor][0] : t === 500 ? T[cor][1] : null;
    return null;
  }
  if (prop === 'border' || prop === 'divide') {
    if (cor === 'white') return null;
    if (neutra) return { 50: P.borda, 100: P.borda, 200: P.borda, 300: P.borda2 }[t] || null;
    if (CORES.includes(cor)) return { 100: tinta(cor, 26), 200: tinta(cor, 32), 300: tinta(cor, 46) }[t] || null;
    return null;
  }
  return null;
}

const esc = s => s.replace(/([:/.\[\]])/g, '\\$1');
const MIDIA = { sm: '40rem', md: '48rem', lg: '64rem', xl: '80rem', '2xl': '96rem' };
const regras = [];
for (const tok of [...tokens].sort()) {
  const m = new RegExp(RE.source).exec(tok); if (!m) continue;
  const [, pre, prop, cor, tom, alfa] = m;
  const vars = pre ? pre.slice(0, -1).split(':') : [];
  let v = valor(prop, cor, tom, alfa != null ? Number(alfa) : null);
  // hover/focus que não mudam no escuro (ex.: hover:bg-sky-700) são repetidos aqui com a cor original,
  // senão a cor base já trocada (que vale mais) esconderia o efeito.
  if (!v && vars.some(va => !MIDIA[va]) && ['bg', 'text', 'border'].includes(prop)) {
    const base = cor === 'white' || cor === 'black' ? `var(--color-${cor})` : `var(--color-${cor}-${tom})`;
    v = comAlfa(base, alfa != null ? Number(alfa) : null);
  }
  if (!v) continue;
  let sel = `.${esc(tok)}`; let midia = null;
  for (const va of vars) {
    if (MIDIA[va]) midia = MIDIA[va];
    else if (va === 'group-hover') sel = `.group:hover ${sel}`;
    else sel += `:${va}`;
  }
  const decl = prop === 'bg' ? `background-color:${v}`
    : prop === 'text' ? `color:${v}`
    : prop === 'placeholder' ? null
    : prop === 'border' ? `border-color:${v}`
    : prop === 'from' ? `--tw-gradient-from:${v}`
    : prop === 'via' ? `--tw-gradient-via:${v}`
    : prop === 'to' ? `--tw-gradient-to:${v}` : null;
  let linha;
  if (prop === 'placeholder') linha = `.tema-escuro ${sel}::placeholder{color:${v}}`;
  else if (prop === 'divide') linha = `.tema-escuro ${sel}>:not(:last-child){border-color:${v}}`;
  else linha = `.tema-escuro ${sel}{${decl}}`;
  regras.push({ midia, linha, ordem: vars.length });
}
regras.sort((a, b) => (a.midia ? 1 : 0) - (b.midia ? 1 : 0) || a.ordem - b.ordem);
const css = [
  '/* GERADO por scripts/gerar-tema-escuro.mjs — não editar à mão. Tema "Azul noite". */',
  `html.tema-escuro{color-scheme:dark;background:${P.pagina}}`,
  `.tema-escuro body{background:${P.pagina};color:${P.t900}}`,
  // gráficos (recharts) e campos sem classe de cor
  `.tema-escuro .recharts-cartesian-grid line{stroke:${P.borda}}`,
  `.tema-escuro .recharts-text,.tema-escuro .recharts-cartesian-axis-tick-value{fill:${P.t500}}`,
  `.tema-escuro .recharts-legend-item-text{color:${P.t700}!important}`,
  `.tema-escuro .recharts-default-tooltip{background:${P.cartao}!important;border-color:${P.borda}!important;color:${P.t900}}`,
  `.tema-escuro .recharts-tooltip-cursor{fill:${tinta('sky', 10)}}`,
  `.tema-escuro input,.tema-escuro select,.tema-escuro textarea{color-scheme:dark}`,
  // tabelas que viram cartões no celular (index.css)
  `@media (max-width:1023px){.tema-escuro table.tabela-cartoes tr{background:${P.cartao};border-color:${P.borda}!important;box-shadow:none}`
    + `.tema-escuro table.tabela-cartoes td{border-bottom-color:${P.borda}!important}.tema-escuro table.tabela-cartoes td::before{color:${P.t500}}}`,
  `.tema-escuro select:not([multiple]){background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E")}`,
  ...regras.filter(r => !r.midia).map(r => r.linha),
  ...Object.entries(MIDIA).map(([k, w]) => { const rs = regras.filter(r => r.midia === w); return rs.length ? `@media (min-width:${w}){${rs.map(r => r.linha).join('')}}` : ''; }).filter(Boolean),
].join('\n');
writeFileSync('src/tema-escuro.css', css + '\n');
console.log(`tema-escuro.css: ${regras.length} regras a partir de ${tokens.size} classes em ${arquivos.length} arquivos`);
