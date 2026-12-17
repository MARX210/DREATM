import type { VercelRequest, VercelResponse } from '@vercel/node';
import { neon } from '@neondatabase/serverless';
import { randomBytes, randomUUID, randomInt, scryptSync, timingSafeEqual, createHmac, createHash } from 'node:crypto';
import nodemailer from 'nodemailer';
import { put, get, del } from '@vercel/blob';

// ---------- infraestrutura ----------
const sql = () => { if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL não configurada'); return neon(process.env.DATABASE_URL); };
const secret = () => { const s = process.env.SESSION_SECRET; if (!s || s.length < 32) throw new Error('Configure SESSION_SECRET com pelo menos 32 caracteres'); return s; };
const hash = (senha: string) => { const salt = randomBytes(16).toString('hex'); return `${salt}:${scryptSync(senha, salt, 64).toString('hex')}`; };
const verify = (senha: string, stored: string) => {
  try { const [salt, hex] = stored.split(':'); const a = scryptSync(senha, salt, 64); const b = Buffer.from(hex, 'hex'); return a.length === b.length && timingSafeEqual(a, b); } catch { return false; }
};
const sign = (v: string) => createHmac('sha256', secret()).update(v).digest('hex');
// "pv" = impressão digital da senha: quando a senha muda (esqueci minha senha ou troca pelo Núcleo), as sessões antigas deixam de valer.
const pvDe = (senhaHash: string) => createHash('sha256').update(String(senhaHash || '')).digest('hex').slice(0, 16);
const tokenFor = (id: string, senhaHash: string) => { const p = Buffer.from(JSON.stringify({ id, pv: pvDe(senhaHash), exp: Date.now() + 8 * 60 * 60 * 1000 })).toString('base64url'); return `${p}.${sign(p)}`; };
const safeEq = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MODULES = ['escolas', 'profissionais', 'turmas', 'alunos', 'pdis', 'estudos_de_caso', 'peis', 'documentos', 'oficios'] as const;
const PAPEIS = ['nucleo_diretor', 'nucleo_tecnico', 'diretor_escola', 'secretaria_escola', 'professor_aee'];
const json = (res: VercelResponse, status: number, data: any) => res.status(status).json(data);
const isNucleo = (u: any) => u?.papel === 'nucleo_diretor' || u?.papel === 'nucleo_tecnico';
const publicUser = (u: any) => ({ id: u.id, nome: u.nome, email: u.email, cargo: u.cargo || '', papel: u.papel, escola_id: u.escola_id ?? null, ativo: u.ativo, created_at: u.created_at, ultimo_acesso: u.ultimo_acesso || undefined });

const getSession = async (req: VercelRequest) => {
  const raw = String(req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith('dre_session='))?.slice(12);
  if (!raw) return null;
  const [payload, signature] = raw.split('.');
  if (!payload || !signature) return null;
  const expected = sign(payload);
  if (signature.length !== expected.length || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;
  try {
    const p = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (!p.id || !p.pv || p.exp < Date.now()) return null;
    const rows = await sql()`SELECT id,nome,email,cargo,papel,escola_id,ativo,created_at,ultimo_acesso,senha_hash FROM app_users WHERE id=${p.id} AND ativo=true`;
    const u: any = rows[0];
    if (!u || !safeEq(pvDe(u.senha_hash), String(p.pv))) return null;
    delete u.senha_hash;
    return u;
  } catch { return null; }
};

const audit = async (user: any, acao: string, tabela: string, registro_id?: string | null, detalhes?: any) => {
  try {
    await sql()`INSERT INTO audit_log(user_id,user_nome,acao,tabela,registro_id,detalhes) VALUES (${user?.id || null},${user?.nome || null},${String(acao).slice(0, 80)},${String(tabela).slice(0, 80)},${registro_id ? String(registro_id).slice(0, 80) : null},${detalhes ? JSON.stringify(detalhes).slice(0, 4000) : null}::jsonb)`;
  } catch (e: any) { console.error('audit', e?.message); }
};

// ---------- arquivos (Vercel Blob PRIVADO: nada é público, todo acesso passa por esta API) ----------
// Chave do Vercel Blob. Quando o armazenamento é conectado com prefixo (ex.: "drearquivos"), a Vercel cria
// a variável como drearquivos_READ_WRITE_TOKEN em vez de BLOB_READ_WRITE_TOKEN: aceita os dois jeitos.
const blobToken = (): string | undefined => {
  if (process.env.BLOB_READ_WRITE_TOKEN) return process.env.BLOB_READ_WRITE_TOKEN;
  const k = Object.keys(process.env).find(n => n.endsWith('_READ_WRITE_TOKEN') && String(process.env[n]).startsWith('vercel_blob_rw_'));
  return k ? process.env[k] : undefined;
};
const MAX_ARQUIVO = 4 * 1024 * 1024; // limite do corpo de uma Função da Vercel é 4,5 MB
// Formatos aceitos: a extensão define o tipo e o conteúdo do arquivo precisa confirmar (assinatura binária).
const PDF = (b: Buffer) => b.subarray(0, 5).toString('latin1') === '%PDF-';
const JPG = (b: Buffer) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
const PNG = (b: Buffer) => b[0] === 0x89 && b.subarray(1, 4).toString('latin1') === 'PNG';
const WEBP = (b: Buffer) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP';
const GIF = (b: Buffer) => b.subarray(0, 4).toString('latin1') === 'GIF8';
const ZIP = (b: Buffer) => b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04; // DOCX, XLSX, PPTX, ODT, ODS, ODP
const OLE = (b: Buffer) => b.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])); // DOC, XLS, PPT
const RTF = (b: Buffer) => b.subarray(0, 5).toString('latin1') === '{\\rtf';
const TEXTO = (b: Buffer) => !b.subarray(0, 8192).includes(0); // texto puro: sem bytes nulos
const FORMATOS: Record<string, { mime: string; ok: (b: Buffer) => boolean }> = {
  pdf: { mime: 'application/pdf', ok: PDF },
  jpg: { mime: 'image/jpeg', ok: JPG }, jpeg: { mime: 'image/jpeg', ok: JPG },
  png: { mime: 'image/png', ok: PNG }, webp: { mime: 'image/webp', ok: WEBP }, gif: { mime: 'image/gif', ok: GIF },
  doc: { mime: 'application/msword', ok: OLE },
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ok: ZIP },
  odt: { mime: 'application/vnd.oasis.opendocument.text', ok: ZIP },
  rtf: { mime: 'application/rtf', ok: RTF },
  txt: { mime: 'text/plain; charset=utf-8', ok: TEXTO },
  xls: { mime: 'application/vnd.ms-excel', ok: OLE },
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ok: ZIP },
  ods: { mime: 'application/vnd.oasis.opendocument.spreadsheet', ok: ZIP },
  csv: { mime: 'text/csv; charset=utf-8', ok: TEXTO },
  ppt: { mime: 'application/vnd.ms-powerpoint', ok: OLE },
  pptx: { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', ok: ZIP },
  odp: { mime: 'application/vnd.oasis.opendocument.presentation', ok: ZIP },
};
const extensao = (nome: string) => (nome.toLowerCase().match(/\.([a-z0-9]{2,5})$/)?.[1] || '');
/** Retorna o tipo do arquivo, ou uma mensagem de erro quando o formato não é aceito/não confere. */
const identificarArquivo = (b: Buffer, nome: string): { mime: string } | { erro: string } => {
  if (b.length < 4) return { erro: 'Arquivo vazio ou corrompido.' };
  const ext = extensao(nome);
  const f = FORMATOS[ext];
  if (f) return f.ok(b) ? { mime: f.mime } : { erro: `O conteúdo do arquivo não corresponde à extensão .${ext}. Abra-o no programa original e salve novamente.` };
  // sem extensão reconhecida: aceita só se o conteúdo for claramente PDF ou imagem
  if (PDF(b)) return { mime: 'application/pdf' };
  if (JPG(b)) return { mime: 'image/jpeg' };
  if (PNG(b)) return { mime: 'image/png' };
  return { erro: 'Formato não permitido. Envie PDF, Word (DOC/DOCX), ODT, RTF, TXT, planilha (XLS/XLSX/ODS/CSV), apresentação (PPT/PPTX/ODP) ou imagem (JPG/PNG/WEBP/GIF).' };
};
/** PDF e imagens abrem no navegador; os demais formatos são baixados. */
const abreNoNavegador = (mime: string) => mime === 'application/pdf' || mime.startsWith('image/');
const nomeSeguro = (n: string) => (n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^\.+/, '').slice(-80)) || 'arquivo';

// Migração automática (idempotente): bancos criados antes do perfil "Professor(a) de AEE" têm a regra
// CHECK antiga em app_users.papel. Roda uma única vez por instância, só quando esse perfil é gravado.
let papelProfessorOk = false;
const garantirPapelProfessor = async () => {
  if (papelProfessorOk) return;
  const db = sql();
  const r: any[] = await db`SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid='app_users'::regclass AND conname='app_users_papel_check'`;
  if (!r.length || !String(r[0].def).includes('professor_aee')) {
    await db.transaction([
      db`ALTER TABLE app_users DROP CONSTRAINT IF EXISTS app_users_papel_check`,
      db`ALTER TABLE app_users ADD CONSTRAINT app_users_papel_check CHECK (papel IN ('nucleo_diretor','nucleo_tecnico','diretor_escola','secretaria_escola','professor_aee'))`,
      db`ALTER TABLE app_users DROP CONSTRAINT IF EXISTS escola_ou_nucleo`,
      db`ALTER TABLE app_users ADD CONSTRAINT escola_ou_nucleo CHECK ((papel IN ('diretor_escola','secretaria_escola','professor_aee') AND escola_id IS NOT NULL) OR (papel IN ('nucleo_diretor','nucleo_tecnico') AND escola_id IS NULL))`,
    ]);
  }
  papelProfessorOk = true;
};

// Professor(a) de AEE: ids dos alunos vinculados ao cadastro dele (null = perfil sem essa restrição).
const alunosDoProfessor = async (user: any): Promise<{ profs: string[]; alunos: Set<string> } | null> => {
  if (user.papel !== 'professor_aee') return null;
  const db = sql();
  const p: any[] = await db`SELECT id FROM app_records WHERE module='profissionais' AND escola_id=${user.escola_id} AND data->>'usuario_id'=${user.id}`;
  const profs = p.map(x => String(x.id));
  const a: any[] = profs.length
    ? await db`SELECT id FROM app_records WHERE module='alunos' AND escola_id=${user.escola_id} AND data->>'professor_aee_id' = ANY(${profs}::text[])`
    : [];
  return { profs, alunos: new Set(a.map(x => String(x.id))) };
};
const DOS_ALUNOS = ['pdis', 'estudos_de_caso', 'peis', 'documentos'];
// Estudo de caso e PEI são grandes: no login vai só um RESUMO (o que listas, gráficos e pendências usam),
// montado no próprio banco. O documento completo vem de /api/registro/<módulo>/<id> quando alguém abre,
// edita ou imprime. Assim a carga inicial fica pequena (limite de 4,5 MB da Vercel e cota de tráfego do Neon).
const MODULOS_RESUMIDOS = ['estudos_de_caso', 'peis'];

// Migração automática (idempotente): a numeração de ofícios era única na regional inteira.
// Agora cada escola tem a sua sequência anual e o Núcleo tem a dele (escola_id vazio).
let indiceOficiosOk = false;
const garantirIndiceOficios = async () => {
  if (indiceOficiosOk) return;
  const db = sql();
  const r: any[] = await db`SELECT indexdef FROM pg_indexes WHERE indexname='app_records_oficio_numero_uq'`;
  if (!r.length || !String(r[0].indexdef).includes('escola_id')) {
    await db.transaction([
      db`DROP INDEX IF EXISTS app_records_oficio_numero_uq`,
      db`CREATE UNIQUE INDEX IF NOT EXISTS app_records_oficio_numero_uq ON app_records ((COALESCE(escola_id, '')), (data->>'ano'), (data->>'numero')) WHERE module = 'oficios'`,
    ]);
  }
  indiceOficiosOk = true;
};

const nucleoAtivosDiretores = async () => Number((await sql()`SELECT count(*)::int AS c FROM app_users WHERE papel='nucleo_diretor' AND ativo=true`)[0].c);

// ---------- e-mail (Gmail SMTP com "senha de app": mesmas variáveis do PULSO) ----------
// GMAIL_USER e GMAIL_APP_PASSWORD na Vercel. Limite do Gmail: ~500 e-mails/dia somando todos os apps.
const gmailUser = process.env.GMAIL_USER;
const gmailPass = process.env.GMAIL_APP_PASSWORD?.replace(/\s+/g, '');
const mailer = gmailUser && gmailPass ? nodemailer.createTransport({ service: 'gmail', auth: { user: gmailUser, pass: gmailPass } }) : null;
const escHtml = (s: string) => String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as any)[c]);
const primeiroNome = (n: string) => escHtml(String(n || '').trim().split(/\s+/)[0] || '');
const emailHtml = (titulo: string, linhas: string[], destaque?: string) => `<!DOCTYPE html><html lang="pt-BR"><body style="margin:0;background:#0f172a;padding:24px 12px;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:440px;margin:0 auto;background:#1e293b;border:1px solid #334155;border-radius:16px">
<tr><td style="padding:30px 24px;text-align:center;color:#f1f5f9">
<div style="display:inline-block;padding:9px 16px;border-radius:12px;background:linear-gradient(90deg,#0ea5e9,#059669);background-color:#0ea5e9;color:#fff;font-weight:900;font-size:18px">AEE Conecta</div>
<h1 style="font-size:20px;margin:22px 0 8px;color:#fff">${titulo}</h1>
${linhas.map(l => `<p style="font-size:14px;line-height:1.5;color:#cbd5e1;margin:6px 0">${l}</p>`).join('')}
${destaque ? `<div style="font-family:'Courier New',monospace;font-size:34px;font-weight:800;letter-spacing:8px;color:#38bdf8;background:#0f172a;border:1px solid #334155;border-radius:12px;padding:14px 6px;margin:22px 0">${destaque}</div>` : ''}
<p style="font-size:12px;color:#94a3b8;margin:16px 0 0">Se não foi você, ignore este e-mail e avise o administrador do sistema.</p>
</td></tr></table>
<p style="text-align:center;font-size:11px;color:#64748b;margin:12px 0 0">AEE Conecta · Gestão do Atendimento Educacional Especializado · MV_NEXUS</p>
</body></html>`;
const enviarEmail = async (para: string, assunto: string, html: string, texto: string) => {
  if (!mailer) {
    if (process.env.VERCEL) throw new Error('E-mail não configurado (GMAIL_USER / GMAIL_APP_PASSWORD).');
    console.log(`\n[AEE Conecta Mail - DEV] Para ${para}: ${assunto}\n${texto}\n`); return;
  }
  await mailer.sendMail({ from: `"AEE Conecta" <${gmailUser}>`, to: para, subject: assunto, html, text: texto });
};

// ---------- esqueci minha senha ----------
const RESET_MIN = 15;            // validade do código, em minutos
const RESET_TENTATIVAS = 5;      // tentativas por código
const RESET_POR_HORA = 5;        // códigos por e-mail a cada hora
const MSG_RESET = 'Se o e-mail estiver cadastrado e ativo, você vai receber um código em instantes.';
let resetTabelaOk = false;
const garantirTabelaReset = async () => {
  if (resetTabelaOk) return;
  await sql()`CREATE TABLE IF NOT EXISTS password_resets (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
    code_hash text NOT NULL,
    tentativas int NOT NULL DEFAULT 0,
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now())`;
  await sql()`CREATE INDEX IF NOT EXISTS password_resets_user_idx ON password_resets (user_id, created_at DESC)`;
  resetTabelaOk = true;
};
// Guarda só o HMAC do código: quem ler o banco não descobre o código.
const hashCodigo = (userId: string, codigo: string) => createHmac('sha256', secret()).update(`reset:${userId}:${codigo}`).digest('hex');
const tokenReset = (userId: string, resetId: string) => { const p = Buffer.from(JSON.stringify({ k: 'reset', uid: userId, rid: resetId, exp: Date.now() + RESET_MIN * 60 * 1000 })).toString('base64url'); return `${p}.${sign(p)}`; };
const lerTokenReset = (t: string): { uid: string; rid: string } | null => {
  const [p, s] = String(t || '').split('.');
  if (!p || !s || !safeEq(s, sign(p))) return null;
  try { const o = JSON.parse(Buffer.from(p, 'base64url').toString()); return o.k === 'reset' && o.exp > Date.now() && UUID.test(o.uid) && UUID.test(o.rid) ? { uid: o.uid, rid: o.rid } : null; } catch { return null; }
};

// ---------- handler ----------

// ---------- ano letivo, rematrícula e egressos ----------
// Configuração da regional (datas definidas pelo Núcleo). Tabela criada sozinha no primeiro uso.
const DATA_ISO_T = /^\d{4}-\d{2}-\d{2}$/;
let configOk = false;
const garantirConfig = async () => {
  if (configOk) return;
  await sql()`CREATE TABLE IF NOT EXISTS app_config (chave text PRIMARY KEY, valor jsonb NOT NULL DEFAULT '{}'::jsonb, updated_at timestamptz NOT NULL DEFAULT now())`;
  configOk = true;
};
/** Data de hoje (AAAA-MM-DD) no fuso do Pará. */
// AEE_HOJE_TESTE: só para testes locais (simular datas). Não configurar na Vercel.
const hojeBR = () => (DATA_ISO_T.test(process.env.AEE_HOJE_TESTE || '') ? process.env.AEE_HOJE_TESTE as string : null) || new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Belem', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const somaDias = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;
const DIAS_LIXEIRA = 30;
const DESTINOS = ['sobe', 'reprovou', 'concluiu', 'transferido', 'evadido', 'saiu'];
type AnoLetivo = { atual: number; para_ano: number; virada: string; prazo_egressos: string; aplicada_em: string | null };
const lerAnoLetivo = async (): Promise<AnoLetivo> => {
  await garantirConfig();
  let v: any = (await sql()`SELECT valor FROM app_config WHERE chave='ano_letivo'`)[0]?.valor;
  if (!v) {
    // primeiro uso: grava o ano letivo em andamento (o ano escolar começa em fevereiro)
    const h = hojeBR(); const y = Number(h.slice(0, 4)); const ini = h.slice(5, 7) >= '02' ? y : y - 1;
    const padrao = { atual: ini, para_ano: ini + 1, virada: `${ini + 1}-02-01`, prazo_egressos: `${ini + 1}-02-01`, aplicada_em: null };
    await sql()`INSERT INTO app_config(chave,valor) VALUES('ano_letivo',${JSON.stringify(padrao)}::jsonb) ON CONFLICT (chave) DO NOTHING`;
    v = (await sql()`SELECT valor FROM app_config WHERE chave='ano_letivo'`)[0]?.valor || padrao;
  }
  const atual = Number(v.atual) || Number(hojeBR().slice(0, 4));
  return {
    atual,
    para_ano: Number(v.para_ano) || atual + 1,
    virada: DATA_ISO.test(v.virada) ? v.virada : `${atual + 1}-02-01`,
    prazo_egressos: DATA_ISO.test(v.prazo_egressos) ? v.prazo_egressos : `${atual + 1}-02-01`,
    aplicada_em: v.aplicada_em || null,
  };
};
const gravarAnoLetivo = (c: AnoLetivo) => sql()`INSERT INTO app_config(chave,valor) VALUES('ano_letivo',${JSON.stringify(c)}::jsonb)
  ON CONFLICT (chave) DO UPDATE SET valor=EXCLUDED.valor, updated_at=now()`;
const atualizarAlunos = (itens: { id: string; data: any }[]) => itens.length ? sql()`
  UPDATE app_records a SET data=x.data, updated_at=now()
  FROM jsonb_to_recordset(${JSON.stringify(itens)}::jsonb) AS x(id text, data jsonb)
  WHERE a.module='alunos' AND a.id=x.id` : Promise.resolve([]);

/** Aplica as rematrículas confirmadas cujo ano já começou (pré-matrícula → matrícula). Idempotente. */
const aplicarRematriculas = async (anoAtual: number, prazoEgressos: string) => {
  const rows: any[] = await sql()`SELECT id,data FROM app_records WHERE module='alunos'
    AND data ? 'rematricula' AND (data#>>'{rematricula,para_ano}')::int <= ${anoAtual}
    AND coalesce(data#>>'{rematricula,aplicada}','false') <> 'true'`;
  const agora = new Date().toISOString();
  const itens = rows.map(r => {
    const d = { ...r.data }; const rem = { ...(d.rematricula || {}) };
    const para = Number(rem.para_ano);
    rem.aplicada = true; rem.aplicada_em = agora; d.rematricula = rem;
    if (rem.destino === 'sobe' || rem.destino === 'reprovou') {
      d.ciclo = rem.destino === 'sobe' ? Math.min(3, (Number(d.ciclo) || 1) + 1) : (Number(d.ciclo) || 3);
      d.ano_letivo = para;
      d.turma_id = rem.turma_id || null;
      if (rem.turno) d.turno = rem.turno;
    } else if (rem.destino === 'concluiu') {
      d.ativo = false;
      d.egresso = { ano_conclusao: para - 1, prazo: prazoEgressos, em: agora };
    } else if (DESTINOS.includes(rem.destino)) {
      d.ativo = false;
      d.saida = { motivo: rem.destino, ano: para - 1, em: agora };
    }
    d.updated_at = agora;
    return { id: r.id, data: d };
  });
  for (let i = 0; i < itens.length; i += 200) await atualizarAlunos(itens.slice(i, i + 200));
  return itens.length;
};

/** Apaga de vez alunos egressos com tudo o que é deles (estudos, PEIs, anexos) e tira o nome do log. */
const apagarEgressos = async (ids: string[], motivo: string) => {
  if (!ids.length) return;
  // ofícios: o documento continua (numeração e outros alunos), mas sem a ligação nem o nome do egresso
  const nomes: any[] = await sql()`SELECT id, data->>'nome' AS nome FROM app_records WHERE module='alunos' AND id = ANY(${ids}::text[])`;
  const ofs: any[] = await sql()`SELECT id,data FROM app_records WHERE module='oficios' AND (data->'alunos_ids') ?| ${ids}::text[]`;
  if (ofs.length) {
    const escRe = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const itens = ofs.map(r => {
      const lista: string[] = Array.isArray(r.data?.alunos_ids) ? r.data.alunos_ids.map(String) : [];
      const saem = lista.filter(x => ids.includes(x));
      let corpo = String(r.data?.corpo || '');
      for (const n of nomes) {
        const nome = String(n.nome || '').trim();
        if (saem.includes(n.id) && nome.length >= 3) corpo = corpo.replace(new RegExp(escRe(nome), 'gi'), 'estudante egresso (dados removidos)');
      }
      return { id: r.id, data: { ...r.data, corpo, alunos_ids: lista.filter(x => !ids.includes(x)), egressos_removidos: (Number(r.data?.egressos_removidos) || 0) + saem.length } };
    });
    await sql()`UPDATE app_records a SET data=x.data, updated_at=now()
      FROM jsonb_to_recordset(${JSON.stringify(itens)}::jsonb) AS x(id text, data jsonb)
      WHERE a.module='oficios' AND a.id=x.id`;
  }
  const docs: any[] = await sql()`SELECT escola_id,data FROM app_records WHERE module='documentos' AND data->>'aluno_id' = ANY(${ids}::text[])`;
  const paths = docs.map(r => String(r.data?.storage_path || '')).filter((sp, i) => sp.startsWith(`alunos/${docs[i].escola_id}/`) && !sp.includes('..'));
  try { if (paths.length) await del(paths, { token: blobToken() }); } catch (e: any) { console.error('del blob egressos', e?.message); }
  await sql()`DELETE FROM app_records WHERE module IN ('estudos_de_caso','peis','pdis','documentos') AND data->>'aluno_id' = ANY(${ids}::text[])`;
  await sql()`DELETE FROM app_records WHERE module='alunos' AND id = ANY(${ids}::text[])`;
  await sql()`UPDATE audit_log SET detalhes = (coalesce(detalhes,'{}'::jsonb) - 'nome' - 'codigo') || '{"anonimizado":true}'::jsonb
    WHERE registro_id = ANY(${ids}::text[]) OR detalhes->>'aluno_id' = ANY(${ids}::text[])`;
  await audit(null, 'EXCLUSAO_EGRESSOS', 'alunos', null, { quantidade: ids.length, motivo });
};

/** Prazo dos egressos: lixeira para quem não confirmou o download; apaga quem confirmou e quem venceu a lixeira. */
const processarEgressos = async (cfg: AnoLetivo) => {
  const hoje = hojeBR();
  const rows: any[] = await sql()`SELECT id,escola_id,data FROM app_records WHERE module='alunos'
    AND coalesce(data->>'ativo','true')='false' AND data ? 'egresso'`;
  if (!rows.length) return;
  const confs: any[] = await sql()`SELECT chave FROM app_config WHERE chave LIKE 'egressos:%'`;
  const confirmadas = new Set(confs.map(c => String(c.chave)));
  const apagar: string[] = []; const paraLixeira: { id: string; data: any }[] = [];
  for (const r of rows) {
    const e = r.data.egresso || {};
    const prazo = Number(e.ano_conclusao) === cfg.atual - 1 ? cfg.prazo_egressos : (DATA_ISO.test(e.prazo) ? e.prazo : cfg.prazo_egressos);
    if (hoje < prazo) continue;
    if (confirmadas.has(`egressos:${r.escola_id}:${e.ano_conclusao}`)) { apagar.push(r.id); continue; }
    if (!e.lixeira_desde) { paraLixeira.push({ id: r.id, data: { ...r.data, egresso: { ...e, lixeira_desde: prazo } } }); continue; }
    if (hoje >= somaDias(e.lixeira_desde, DIAS_LIXEIRA)) apagar.push(r.id);
  }
  if (paraLixeira.length) { await atualizarAlunos(paraLixeira); await audit(null, 'EGRESSOS_LIXEIRA', 'alunos', null, { quantidade: paraLixeira.length }); }
  if (apagar.length) await apagarEgressos(apagar, 'prazo dos egressos');
};

/** Rotina anual (roda sozinha ao entrar no sistema, no máximo a cada 10 minutos por servidor). */
let ultimaManutencao = 0;
const manutencaoAnual = async (forcar = false) => {
  if (!forcar && Date.now() - ultimaManutencao < 10 * 60 * 1000) return;
  ultimaManutencao = Date.now();
  let cfg = await lerAnoLetivo();
  if (hojeBR() >= cfg.virada && cfg.atual < cfg.para_ano) {
    const antigo = cfg.atual;
    const novo: AnoLetivo = {
      atual: cfg.para_ano, para_ano: cfg.para_ano + 1,
      virada: somaDias(cfg.virada, 365), prazo_egressos: cfg.prazo_egressos, aplicada_em: new Date().toISOString(),
    };
    // só um servidor vira o ano (a troca só acontece se o ano gravado ainda for o antigo)
    const virou: any[] = await sql()`INSERT INTO app_config(chave,valor) VALUES('ano_letivo',${JSON.stringify(novo)}::jsonb)
      ON CONFLICT (chave) DO UPDATE SET valor=EXCLUDED.valor, updated_at=now()
      WHERE coalesce((app_config.valor->>'atual')::int, ${antigo}) = ${antigo} RETURNING chave`;
    if (virou.length) {
      // quem não foi rematriculado continua no ano anterior (aparece como rematrícula atrasada)
      await sql()`UPDATE app_records SET data = data || jsonb_build_object('ano_letivo', ${antigo}::int)
        WHERE module='alunos' AND coalesce(data->>'ativo','true')='true' AND NOT (data ? 'ano_letivo')`;
      await audit(null, 'VIRADA_ANO_LETIVO', 'config', null, { de: antigo, para: novo.atual });
    }
    cfg = await lerAnoLetivo();
  }
  if (cfg.aplicada_em) await aplicarRematriculas(cfg.atual, cfg.prazo_egressos);
  await processarEgressos(cfg);
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'same-origin');
  if (req.method === 'OPTIONS') return res.status(204).end();
  try {
    // o vercel.json reescreve /api/* para /api/index?p=<caminho>; sem o parâmetro, usa a própria URL
    const qp = (req.query as any)?.p;
    const rawPath = qp !== undefined ? (Array.isArray(qp) ? qp.join('/') : String(qp)) : String(req.url || '').split('?')[0].replace(/^\/api\/?/, '');
    const path = decodeURIComponent(rawPath).split('/').filter(Boolean);
    const body = (req.body && typeof req.body === 'object') ? req.body : {};

    if (path[0] === 'health' && req.method === 'GET') { await sql()`SELECT 1`; return json(res, 200, { ok: true, database: 'connected' }); }

    // defesa CSRF: toda escrita exige o cabeçalho customizado enviado pelo front-end
    if (req.method !== 'GET' && req.headers['x-requested-with'] !== 'dre-app') return json(res, 403, { error: 'Requisição não autorizada.' });

    // ----- login -----
    if (path[0] === 'auth' && path[1] === 'login' && req.method === 'POST') {
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      const senha = typeof body.senha === 'string' ? body.senha : '';
      if (!email || !senha) return json(res, 400, { error: 'Informe e-mail e senha.' });
      const falhas = Number((await sql()`SELECT count(*)::int AS c FROM audit_log WHERE acao='LOGIN_FALHA' AND detalhes->>'email'=${email} AND created_at > now() - interval '15 minutes'`)[0].c);
      if (falhas >= 8) return json(res, 429, { error: 'Muitas tentativas. Aguarde 15 minutos e tente novamente.' });
      const rows = await sql()`SELECT id,nome,email,cargo,papel,escola_id,ativo,created_at,ultimo_acesso,senha_hash FROM app_users WHERE lower(email)=${email} LIMIT 1`;
      const u: any = rows[0];
      if (!u || !verify(senha, u.senha_hash)) { await audit(null, 'LOGIN_FALHA', 'auth', null, { email }); return json(res, 401, { error: 'E-mail ou senha inválidos.' }); }
      if (!u.ativo) return json(res, 403, { error: 'Este usuário está INATIVO. Procure o Núcleo da DRE Altamira para reativação do acesso.' });
      await sql()`UPDATE app_users SET ultimo_acesso=now() WHERE id=${u.id}`;
      res.setHeader('Set-Cookie', `dre_session=${tokenFor(u.id, u.senha_hash)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=28800`);
      return json(res, 200, { user: publicUser({ ...u, ultimo_acesso: new Date().toISOString() }) });
    }
    if (path[0] === 'auth' && path[1] === 'logout' && req.method === 'POST') {
      res.setHeader('Set-Cookie', 'dre_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0'); return json(res, 200, { ok: true });
    }

    // ----- esqueci minha senha: 1) pedir código por e-mail -----
    if (path[0] === 'auth' && path[1] === 'esqueci-senha' && req.method === 'POST') {
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase().slice(0, 254) : '';
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json(res, 400, { error: 'Informe um e-mail válido.' });
      await garantirTabelaReset();
      const u: any = (await sql()`SELECT id,nome,email,ativo FROM app_users WHERE lower(email)=${email} LIMIT 1`)[0];
      // Resposta sempre igual: ninguém descobre quais e-mails estão cadastrados.
      if (!u || !u.ativo) return json(res, 200, { ok: true, message: MSG_RESET });
      const rec: any = (await sql()`SELECT count(*)::int AS hora, count(*) FILTER (WHERE created_at > now() - interval '1 minute')::int AS minuto FROM password_resets WHERE user_id=${u.id} AND created_at > now() - interval '1 hour'`)[0];
      if (rec.minuto > 0 || rec.hora >= RESET_POR_HORA) return json(res, 200, { ok: true, message: MSG_RESET });
      const codigo = randomInt(0, 1_000_000).toString().padStart(6, '0');
      const nova: any = (await sql()`INSERT INTO password_resets(user_id,code_hash,expires_at) VALUES (${u.id},${hashCodigo(u.id, codigo)},now() + make_interval(mins => ${RESET_MIN})) RETURNING id`)[0];
      try {
        await enviarEmail(u.email, 'Seu código para redefinir a senha — AEE Conecta',
          emailHtml('Redefinição de senha', [`Olá${primeiroNome(u.nome) ? ', ' + primeiroNome(u.nome) : ''}!`, `Use o código abaixo no AEE Conecta para criar uma nova senha. Ele vale por ${RESET_MIN} minutos.`], codigo),
          `Seu código para redefinir a senha do AEE Conecta é ${codigo}. Ele vale por ${RESET_MIN} minutos. Se não foi você, ignore este e-mail.`);
      } catch (e: any) {
        console.error('esqueci-senha email', e?.message);
        await sql()`DELETE FROM password_resets WHERE id=${nova.id}`;
        return json(res, 503, { error: 'Não foi possível enviar o e-mail agora. Tente novamente em alguns minutos ou procure o administrador do sistema.' });
      }
      await audit({ id: u.id, nome: u.nome }, 'SENHA_CODIGO_ENVIADO', 'auth', u.id, null);
      return json(res, 200, { ok: true, message: MSG_RESET });
    }

    // ----- esqueci minha senha: 2) conferir o código -----
    if (path[0] === 'auth' && path[1] === 'verificar-codigo' && req.method === 'POST') {
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase().slice(0, 254) : '';
      const codigo = typeof body.codigo === 'string' ? body.codigo.trim() : '';
      if (!email || !/^\d{6}$/.test(codigo)) return json(res, 400, { error: 'Digite o código de 6 números que chegou no seu e-mail.' });
      await garantirTabelaReset();
      const r: any = (await sql()`SELECT r.id,r.user_id,r.code_hash,r.tentativas,(r.expires_at < now()) AS expirado
        FROM password_resets r JOIN app_users u ON u.id=r.user_id
        WHERE lower(u.email)=${email} AND u.ativo=true ORDER BY r.created_at DESC LIMIT 1`)[0];
      if (!r || r.expirado) return json(res, 400, { error: 'Código inválido ou expirado. Peça um novo código.' });
      if (r.tentativas >= RESET_TENTATIVAS) return json(res, 400, { error: 'Muitas tentativas erradas. Peça um novo código.' });
      if (!safeEq(hashCodigo(r.user_id, codigo), r.code_hash)) {
        await sql()`UPDATE password_resets SET tentativas=tentativas+1 WHERE id=${r.id}`;
        const restam = RESET_TENTATIVAS - r.tentativas - 1;
        return json(res, 400, { error: restam > 0 ? `Código incorreto. Restam ${restam} tentativa${restam === 1 ? '' : 's'}.` : 'Muitas tentativas erradas. Peça um novo código.' });
      }
      return json(res, 200, { ok: true, token: tokenReset(r.user_id, r.id) });
    }

    // ----- esqueci minha senha: 3) gravar a nova senha -----
    if (path[0] === 'auth' && path[1] === 'redefinir-senha' && req.method === 'POST') {
      const senha = typeof body.senha === 'string' ? body.senha : '';
      if (senha.length < 12) return json(res, 400, { error: 'A senha deve ter no mínimo 12 caracteres.' });
      if (senha.length > 200) return json(res, 400, { error: 'Senha muito longa.' });
      const t = lerTokenReset(String(body.token || ''));
      if (!t) return json(res, 400, { error: 'O tempo para trocar a senha acabou. Peça um novo código.' });
      await garantirTabelaReset();
      const db = sql();
      // uso único: o pedido é apagado no mesmo instante em que a senha muda
      const [atualizado, apagado]: any[] = await db.transaction([
        db`UPDATE app_users SET senha_hash=${hash(senha)},updated_at=now() WHERE id=${t.uid} AND ativo=true AND EXISTS (SELECT 1 FROM password_resets WHERE id=${t.rid} AND user_id=${t.uid} AND expires_at > now()) RETURNING id,nome,email`,
        db`DELETE FROM password_resets WHERE id=${t.rid} AND user_id=${t.uid} RETURNING id`,
      ]);
      const u: any = atualizado?.[0];
      if (!apagado?.length || !u) return json(res, 400, { error: 'Este código já foi usado ou expirou. Peça um novo código.' });
      await sql()`DELETE FROM password_resets WHERE user_id=${u.id}`;
      await audit(u, 'SENHA_REDEFINIDA', 'auth', u.id, { via: 'esqueci-minha-senha' });
      try {
        const quando = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
        await enviarEmail(u.email, 'Sua senha foi alterada — AEE Conecta',
          emailHtml('Senha alterada', [`Olá${primeiroNome(u.nome) ? ', ' + primeiroNome(u.nome) : ''}!`, `A senha da sua conta foi alterada em ${escHtml(quando)}.`, 'Por segurança, as sessões abertas em outros aparelhos foram encerradas.']),
          `A senha da sua conta no AEE Conecta foi alterada em ${quando}. Se não foi você, avise o administrador do sistema.`);
      } catch (e: any) { console.error('aviso senha alterada', e?.message); }
      return json(res, 200, { ok: true });
    }

    const user: any = await getSession(req);
    if (!user) return json(res, 401, { error: 'Sessão expirada. Entre novamente.' });
    if (path[0] === 'auth' && path[1] === 'me' && req.method === 'GET') return json(res, 200, { user: publicUser(user) });

    // ----- carga inicial (já filtrada pelo perfil: equivale ao RLS do original) -----
    if (path[0] === 'bootstrap' && req.method === 'GET') {
      const nucleo = isNucleo(user);
      try { await manutencaoAnual(); } catch (e: any) { console.error('manutencao anual', e?.message); }
      const anoLetivo = await lerAnoLetivo();
      const confEg: any[] = nucleo
        ? await sql()`SELECT chave,valor FROM app_config WHERE chave LIKE 'egressos:%'`
        : await sql()`SELECT chave,valor FROM app_config WHERE chave LIKE ${'egressos:' + user.escola_id + ':%'}`;
      const rows: any[] = nucleo
        ? await sql()`SELECT module,id,CASE
            WHEN module='estudos_de_caso' THEN jsonb_strip_nulls(jsonb_build_object('_resumo',true,'aluno_id',data->'aluno_id','escola_id',data->'escola_id','status',data->'status','data_preenchimento',data->'data_preenchimento','updated_at',data->'updated_at','created_by',data->'created_by',
              'identificacao',jsonb_build_object('nome',data#>'{identificacao,nome}','data_nascimento',data#>'{identificacao,data_nascimento}'),
              'escola_1_matricula',jsonb_build_object('nome_escola',data#>'{escola_1_matricula,nome_escola}'),
              'apoios_saee',jsonb_build_object('acompanhante_especializado',data#>'{apoios_saee,acompanhante_especializado}','professor_aee_contraturno',data#>'{apoios_saee,professor_aee_contraturno}','tradutor_interprete_libras',data#>'{apoios_saee,tradutor_interprete_libras}')))
            WHEN module='peis' THEN jsonb_strip_nulls(jsonb_build_object('_resumo',true,'aluno_id',data->'aluno_id','escola_id',data->'escola_id','status',data->'status','ano_letivo',data->'ano_letivo','data_elaboracao',data->'data_elaboracao','periodo_execucao',data->'periodo_execucao','updated_at',data->'updated_at','created_by',data->'created_by',
              'identificacao',jsonb_build_object('nome',data#>'{identificacao,nome}','ano_etapa',data#>'{identificacao,ano_etapa}','turma',data#>'{identificacao,turma}','atendido_aee',data#>'{identificacao,atendido_aee}','local_aee',data#>'{identificacao,local_aee}'),
              'qtd_indicadores',CASE WHEN jsonb_typeof(data->'indicadores')='array' THEN jsonb_array_length(data->'indicadores') ELSE 0 END))
            ELSE data END AS data
          FROM app_records ORDER BY updated_at DESC`
        // escola recebe só os registros dela (inclusive os ofícios que ela enviou à DRE Altamira)
        : await sql()`SELECT module,id,CASE
            WHEN module='estudos_de_caso' THEN jsonb_strip_nulls(jsonb_build_object('_resumo',true,'aluno_id',data->'aluno_id','escola_id',data->'escola_id','status',data->'status','data_preenchimento',data->'data_preenchimento','updated_at',data->'updated_at','created_by',data->'created_by',
              'identificacao',jsonb_build_object('nome',data#>'{identificacao,nome}','data_nascimento',data#>'{identificacao,data_nascimento}'),
              'escola_1_matricula',jsonb_build_object('nome_escola',data#>'{escola_1_matricula,nome_escola}'),
              'apoios_saee',jsonb_build_object('acompanhante_especializado',data#>'{apoios_saee,acompanhante_especializado}','professor_aee_contraturno',data#>'{apoios_saee,professor_aee_contraturno}','tradutor_interprete_libras',data#>'{apoios_saee,tradutor_interprete_libras}')))
            WHEN module='peis' THEN jsonb_strip_nulls(jsonb_build_object('_resumo',true,'aluno_id',data->'aluno_id','escola_id',data->'escola_id','status',data->'status','ano_letivo',data->'ano_letivo','data_elaboracao',data->'data_elaboracao','periodo_execucao',data->'periodo_execucao','updated_at',data->'updated_at','created_by',data->'created_by',
              'identificacao',jsonb_build_object('nome',data#>'{identificacao,nome}','ano_etapa',data#>'{identificacao,ano_etapa}','turma',data#>'{identificacao,turma}','atendido_aee',data#>'{identificacao,atendido_aee}','local_aee',data#>'{identificacao,local_aee}'),
              'qtd_indicadores',CASE WHEN jsonb_typeof(data->'indicadores')='array' THEN jsonb_array_length(data->'indicadores') ELSE 0 END))
            ELSE data END AS data
          FROM app_records WHERE escola_id=${user.escola_id} ORDER BY updated_at DESC`;
      const out: Record<string, any[]> = {}; MODULES.forEach(m => out[m] = []);
      const meus = await alunosDoProfessor(user);
      for (const r of rows) {
        if (meus && r.module === 'alunos' && !meus.alunos.has(r.id)) continue;
        if (meus && DOS_ALUNOS.includes(r.module) && !meus.alunos.has(String(r.data?.aluno_id))) continue;
        out[r.module].push({ ...r.data, id: r.id });
      }
      const users: any[] = nucleo ? await sql()`SELECT id,nome,email,cargo,papel,escola_id,ativo,created_at,ultimo_acesso FROM app_users ORDER BY nome` : [user];
      // A trilha de auditoria (LGPD) continua sendo gravada em audit_log, mas não é exibida nem enviada ao navegador.
      const logs: any[] = [];
      return json(res, 200, {
        user: publicUser(user), profiles: users.map(publicUser), ...out,
        config: {
          ano_letivo: { ...anoLetivo, hoje: hojeBR(), dias_lixeira: DIAS_LIXEIRA },
          egressos_confirmados: confEg.map(c => { const [, escola_id, ano] = String(c.chave).split(':'); return { escola_id, ano_conclusao: Number(ano), ...c.valor }; }),
        },
        auditLogs: logs.map(l => ({ id: String(l.id), user_id: l.user_id || '', user_nome: l.user_nome || 'Sistema', acao: l.acao, tabela: l.tabela, registro_id: l.registro_id || undefined, detalhes: l.detalhes || undefined, created_at: l.created_at })),
      });
    }

    // ----- gravação de registros (upserts + exclusões em lote) -----
    if (path[0] === 'sync' && req.method === 'POST') {
      const mod = String(body.module || '');
      if (!(MODULES as readonly string[]).includes(mod)) return json(res, 400, { error: 'Módulo inválido.' });
      const nucleo = isNucleo(user);
      // ofícios: a escola grava só os dela (regra de escola_id abaixo); a numeração é separada por escola
      if (mod === 'oficios') await garantirIndiceOficios();
      const upserts: any[] = Array.isArray(body.upserts) ? body.upserts.slice(0, 300) : [];
      const deletes: string[] = Array.isArray(body.deletes) ? body.deletes.slice(0, 300).map(String) : [];
      const errors: { id: string; error: string }[] = [];

      const meus = await alunosDoProfessor(user);
      // registros que já existem no banco: o professor não pode tomar para si o que é de outro
      const donos = new Map<string, any>();
      if (meus && (mod === 'alunos' || DOS_ALUNOS.includes(mod))) {
        const ids = [...upserts.map(o => String(o?.id || '')), ...deletes];
        const ex: any[] = await sql()`SELECT id,data FROM app_records WHERE module=${mod} AND id = ANY(${ids}::text[])`;
        ex.forEach(r => donos.set(r.id, r.data));
      }
      const permitido = (id: string, o?: any) => {
        if (!meus) return true;
        const antigo = donos.get(id);
        if (mod === 'alunos') return (!antigo || meus.alunos.has(id)) && (!o || meus.profs.includes(String(o.professor_aee_id)));
        if (DOS_ALUNOS.includes(mod)) return (!antigo || meus.alunos.has(String(antigo.aluno_id))) && (!o || meus.alunos.has(String(o.aluno_id)));
        return true;
      };

      // campos que só o servidor muda (virada do ano, egressos): a cópia da tela nunca sobrescreve
      const servidor = new Map<string, any>();
      if (mod === 'alunos' && upserts.length) {
        const ids = upserts.map(o => String(o?.id || ''));
        const ex: any[] = await sql()`SELECT id, data->'rematricula' AS rem, data->'egresso' AS egresso, data->'saida' AS saida, data->'egresso_download' AS dl, data->'ano_letivo' AS ano FROM app_records WHERE module='alunos' AND id = ANY(${ids}::text[])`;
        ex.forEach(r => servidor.set(r.id, r));
      }
      const prepared: { id: string; escola_id: string | null; data: any }[] = [];
      for (let o of upserts) {
        const id = o && typeof o.id === 'string' ? o.id.slice(0, 80) : '';
        if (!id) { errors.push({ id: '?', error: 'Registro sem id.' }); continue; }
        const escola_id = mod === 'escolas' ? id : (typeof o.escola_id === 'string' && o.escola_id ? o.escola_id : null);
        if (!nucleo) {
          if (mod === 'escolas' && id !== user.escola_id) { errors.push({ id, error: 'Acesso negado: escola de outra unidade.' }); continue; }
          if (mod !== 'escolas' && escola_id !== user.escola_id) { errors.push({ id, error: 'Acesso negado: você só pode gerenciar registros da sua escola.' }); continue; }
        }
        if (!permitido(id, o)) { errors.push({ id, error: 'Acesso negado: este aluno não está vinculado a você.' }); continue; }
        // trava de segurança: um resumo nunca pode substituir o documento completo no banco
        if (MODULOS_RESUMIDOS.includes(mod) && o._resumo) { errors.push({ id, error: 'O documento ainda não terminou de carregar. Feche, abra de novo e salve.' }); continue; }
        const sv = servidor.get(id);
        if (sv) {
          const remNova = o.rematricula && Number(o.rematricula.para_ano) > Number(sv.rem?.para_ano || 0); // rematrícula do ano seguinte
          if (sv.rem?.aplicada === true && o.rematricula?.aplicada !== true && !remNova) { errors.push({ id, error: 'Os dados deste aluno mudaram (virada do ano letivo). Recarregue a página e faça a alteração de novo.' }); continue; }
          const { egresso: _e, saida: _s, egresso_download: _d, ...resto } = o;
          o = { ...resto, ...(sv.egresso ? { egresso: sv.egresso } : {}), ...(sv.saida ? { saida: sv.saida } : {}), ...(sv.dl ? { egresso_download: sv.dl } : {}) };
          if (sv.egresso) o.ativo = false;
          if (o.ano_letivo === undefined && sv.ano !== null && sv.ano !== undefined) o.ano_letivo = sv.ano;
        }
        prepared.push({ id, escola_id, data: o });
      }

      const run = async (items: typeof prepared) => sql()`
        INSERT INTO app_records(module,id,escola_id,data,created_by)
        SELECT ${mod}, x.id, x.escola_id, x.data, ${user.id}::uuid
        FROM jsonb_to_recordset(${JSON.stringify(items)}::jsonb) AS x(id text, escola_id text, data jsonb)
        ON CONFLICT (module,id) DO UPDATE SET data=EXCLUDED.data, escola_id=EXCLUDED.escola_id, updated_at=now()
        WHERE ${nucleo} OR app_records.escola_id IS NOT DISTINCT FROM EXCLUDED.escola_id`;
      if (prepared.length) {
        try { await run(prepared); }
        catch {
          // alguma linha violou regra (código duplicado, nº de ofício repetido...): grava uma a uma e informa qual falhou
          for (const it of prepared) {
            try { await run([it]); } catch (e: any) {
              const m = String(e?.message || '');
              errors.push({ id: it.id, error: m.includes('duplicate') || m.includes('unique') ? 'Código/número já existe (duplicado).' : 'Não foi possível salvar este registro.' });
            }
          }
        }
      }
      for (let i = deletes.length - 1; i >= 0; i--) {
        if (!permitido(deletes[i])) { errors.push({ id: deletes[i], error: 'Acesso negado: este aluno não está vinculado a você.' }); deletes.splice(i, 1); }
      }
      if (deletes.length && mod === 'documentos') {
        try {
          const rows: any[] = nucleo
            ? await sql()`SELECT escola_id,data FROM app_records WHERE module='documentos' AND id = ANY(${deletes}::text[])`
            : await sql()`SELECT escola_id,data FROM app_records WHERE module='documentos' AND id = ANY(${deletes}::text[]) AND escola_id=${user.escola_id}`;
          const paths = rows.map(r => String(r.data?.storage_path || '')).filter((sp, i) => sp.startsWith(`alunos/${rows[i].escola_id}/`) && !sp.includes('..'));
          if (paths.length) await del(paths, { token: blobToken() });
        } catch (e: any) { console.error('del blob', e?.message); }
      }
      if (deletes.length) {
        if (!nucleo && mod === 'escolas') errors.push({ id: deletes[0], error: 'Apenas o Núcleo exclui escolas.' });
        else if (nucleo) await sql()`DELETE FROM app_records WHERE module=${mod} AND id = ANY(${deletes}::text[])`;
        else await sql()`DELETE FROM app_records WHERE module=${mod} AND id = ANY(${deletes}::text[]) AND escola_id=${user.escola_id}`;
      }
      return json(res, errors.length ? 207 : 200, { ok: errors.length === 0, errors });
    }

    // ----- documento completo (estudo de caso / PEI), com as mesmas regras de acesso da carga inicial -----
    if (path[0] === 'registro' && req.method === 'GET') {
      const mod = String(path[1] || ''); const id = String(path[2] || '');
      if (!MODULOS_RESUMIDOS.includes(mod) || !id) return json(res, 400, { error: 'Pedido inválido.' });
      const rec: any = (await sql()`SELECT escola_id,data FROM app_records WHERE module=${mod} AND id=${id}`)[0];
      if (!rec) return json(res, 404, { error: 'Documento não encontrado. Ele pode ter sido excluído.' });
      if (!isNucleo(user) && rec.escola_id !== user.escola_id) return json(res, 403, { error: 'Acesso negado.' });
      const meus = await alunosDoProfessor(user);
      if (meus && !meus.alunos.has(String(rec.data?.aluno_id))) return json(res, 403, { error: 'Acesso negado: este aluno não está vinculado a você.' });
      return json(res, 200, { registro: { ...rec.data, id } });
    }

    // ----- ano letivo, rematrícula e egressos -----
    if (path[0] === 'ano-letivo' && path[1] === 'datas' && req.method === 'POST') {
      if (!isNucleo(user)) return json(res, 403, { error: 'Apenas o Núcleo define as datas da regional.' });
      const virada = String(body.virada || ''); const prazo = String(body.prazo_egressos || '');
      if (!DATA_ISO.test(virada) || !DATA_ISO.test(prazo)) return json(res, 400, { error: 'Datas inválidas.' });
      const cfg = await lerAnoLetivo();
      if (virada <= hojeBR() && !cfg.aplicada_em && cfg.atual < cfg.para_ano && virada < cfg.virada) {
        // antecipar a virada para hoje ou antes aplica tudo agora: pede confirmação explícita
        if (!body.confirmar_agora) return json(res, 409, { error: 'Esta data já chegou: ao salvar, a virada do ano letivo acontece imediatamente.', precisa_confirmar: true });
      }
      await gravarAnoLetivo({ ...cfg, virada, prazo_egressos: prazo });
      await audit(user, 'DATAS_ANO_LETIVO', 'config', null, { virada, prazo_egressos: prazo });
      await manutencaoAnual(true);
      return json(res, 200, { ok: true, ano_letivo: { ...(await lerAnoLetivo()), hoje: hojeBR(), dias_lixeira: DIAS_LIXEIRA } });
    }
    if (path[0] === 'rematricula' && path[1] === 'processar' && req.method === 'POST') {
      await manutencaoAnual(true);
      return json(res, 200, { ok: true });
    }
    if (path[0] === 'egressos') {
      const nucleo = isNucleo(user);
      if (user.papel === 'professor_aee') return json(res, 403, { error: 'A área de egressos é da secretaria/direção da escola.' });
      if (path[1] === 'confirmar' && req.method === 'POST') {
        const ano = Number(body.ano_conclusao); const escolaId = nucleo ? String(body.escola_id || '') : user.escola_id;
        if (!ano || !escolaId) return json(res, 400, { error: 'Pedido inválido.' });
        const valor = { confirmado_por: user.nome, confirmado_por_id: user.id, em: new Date().toISOString() };
        await garantirConfig();
        await sql()`INSERT INTO app_config(chave,valor) VALUES(${`egressos:${escolaId}:${ano}`},${JSON.stringify(valor)}::jsonb)
          ON CONFLICT (chave) DO UPDATE SET valor=EXCLUDED.valor, updated_at=now()`;
        await audit(user, 'EGRESSOS_DOWNLOAD_CONFIRMADO', 'alunos', null, { escola_id: escolaId, ano_conclusao: ano });
        return json(res, 200, { ok: true, confirmacao: { escola_id: escolaId, ano_conclusao: ano, ...valor } });
      }
      if (path[1] === 'download' && req.method === 'POST') {
        const ids: string[] = Array.isArray(body.aluno_ids) ? body.aluno_ids.slice(0, 500).map(String) : [];
        const tipo = body.tipo === '2via' ? '2via' : 'dossie';
        if (!ids.length) return json(res, 400, { error: 'Nenhum aluno informado.' });
        const rows: any[] = nucleo
          ? await sql()`SELECT id,data FROM app_records WHERE module='alunos' AND id = ANY(${ids}::text[])`
          : await sql()`SELECT id,data FROM app_records WHERE module='alunos' AND id = ANY(${ids}::text[]) AND escola_id=${user.escola_id}`;
        const agora = new Date().toISOString();
        const itens = rows.map(r => ({ id: r.id, data: { ...r.data, egresso_download: { ...(r.data.egresso_download || {}), [tipo]: agora, por: user.nome } } }));
        await atualizarAlunos(itens);
        await audit(user, tipo === '2via' ? 'EGRESSOS_2A_VIA' : 'EGRESSOS_DOSSIE', 'alunos', null, { quantidade: itens.length, aluno_ids: itens.map(i => i.id) });
        return json(res, 200, { ok: true, em: agora });
      }
      if (path[1] === 'restaurar' && req.method === 'POST') {
        if (!nucleo) return json(res, 403, { error: 'Apenas o Núcleo restaura egressos.' });
        const id = String(body.aluno_id || ''); const motivo = String(body.motivo || '').trim().slice(0, 300);
        if (!id || !motivo) return json(res, 400, { error: 'Informe o aluno e o motivo.' });
        const r: any = (await sql()`SELECT id,data FROM app_records WHERE module='alunos' AND id=${id}`)[0];
        if (!r || !r.data?.egresso) return json(res, 404, { error: 'Egresso não encontrado (pode já ter sido apagado).' });
        const cfg = await lerAnoLetivo(); const agora = new Date().toISOString();
        const { egresso, saida, ...resto } = r.data;
        const data = { ...resto, ativo: true, ciclo: 3, ano_letivo: cfg.atual,
          rematricula: { ...(r.data.rematricula || {}), destino: 'reprovou', aplicada: true, restaurado: { motivo, por: user.nome, em: agora } }, updated_at: agora };
        await atualizarAlunos([{ id, data }]);
        await audit(user, 'EGRESSO_RESTAURADO', 'alunos', id, { motivo, ano_conclusao: egresso?.ano_conclusao });
        return json(res, 200, { ok: true, aluno: { ...data, id } });
      }
    }

    // ----- auditoria enviada pelo front-end (o usuário é sempre o da sessão) -----
    if (path[0] === 'audit' && req.method === 'POST') {
      await audit(user, String(body.acao || 'ACAO'), String(body.tabela || 'app'), body.registro_id, body.detalhes);
      return json(res, 200, { ok: true });
    }

    // ----- arquivos dos alunos: envio e abertura (privado, com checagem de escola) -----
    if (path[0] === 'files') {
      const q = new URL(req.url || '', 'http://x').searchParams;
      const nucleo = isNucleo(user);
      if (req.method === 'POST') {
        const alunoId = q.get('aluno_id') || '';
        const aluno: any = (await sql()`SELECT escola_id FROM app_records WHERE module='alunos' AND id=${alunoId}`)[0];
        if (!aluno) return json(res, 404, { error: 'Aluno não encontrado no banco. Aguarde alguns segundos após o cadastro e tente de novo.' });
        if (!nucleo && aluno.escola_id !== user.escola_id) return json(res, 403, { error: 'Acesso negado: aluno de outra escola.' });
        const meus = await alunosDoProfessor(user);
        if (meus && !meus.alunos.has(alunoId)) return json(res, 403, { error: 'Acesso negado: este aluno não está vinculado a você.' });
        const buf: Buffer | null = Buffer.isBuffer(req.body) ? req.body : null;
        if (!buf || !buf.length) return json(res, 400, { error: 'Arquivo vazio ou não recebido.' });
        if (buf.length > MAX_ARQUIVO) return json(res, 413, { error: 'Arquivo acima de 4 MB. Reduza ou comprima o PDF e tente novamente.' });
        const nomeOriginal = q.get('nome') || 'arquivo';
        const tipo = identificarArquivo(buf, nomeOriginal);
        if ('erro' in tipo) return json(res, 415, { error: tipo.erro });
        const contentType = tipo.mime;
        const pathname = `alunos/${aluno.escola_id}/${alunoId}/${randomUUID()}-${nomeSeguro(nomeOriginal)}`;
        const token = blobToken();
        if (!token) {
          console.error('files: chave do Vercel Blob ausente (BLOB_READ_WRITE_TOKEN ou <prefixo>_READ_WRITE_TOKEN)');
          return json(res, 503, { error: 'O armazenamento de arquivos não está configurado no servidor (Vercel Blob). Avise o administrador do sistema.' });
        }
        try {
          await put(pathname, buf, { access: 'private', contentType, addRandomSuffix: false, token });
        } catch (e: any) {
          console.error('files put', e?.message);
          return json(res, 502, { error: 'O servidor de arquivos não aceitou o envio agora. Aguarde um minuto e tente novamente.' });
        }
        return json(res, 200, { pathname, size: buf.length, contentType });
      }
      if (req.method === 'GET') {
        const docId = q.get('doc') || '';
        const rec: any = (await sql()`SELECT escola_id,data FROM app_records WHERE module='documentos' AND id=${docId}`)[0];
        if (!rec) return json(res, 404, { error: 'Documento não encontrado.' });
        if (!nucleo && rec.escola_id !== user.escola_id) return json(res, 403, { error: 'Acesso negado.' });
        const sp = String(rec.data?.storage_path || '');
        const meus = await alunosDoProfessor(user);
        if (meus && (!meus.alunos.has(String(rec.data?.aluno_id)) || !sp.startsWith(`alunos/${rec.escola_id}/${rec.data?.aluno_id}/`))) return json(res, 403, { error: 'Acesso negado: este aluno não está vinculado a você.' });
        // o caminho só vale se estiver dentro da pasta da própria escola do registro (impede apontar para arquivo de outra escola)
        if (!sp.startsWith(`alunos/${rec.escola_id}/`) || sp.includes('..')) return json(res, 404, { error: 'Este documento não tem arquivo armazenado (foi cadastrado só com o nome).' });
        const r = await get(sp, { access: 'private', token: blobToken() });
        if (!r || r.statusCode !== 200 || !r.stream) return json(res, 404, { error: 'Arquivo não encontrado no armazenamento.' });
        const out = Buffer.from(await new Response(r.stream).arrayBuffer());
        const nome = nomeSeguro(String(rec.data?.file_name || rec.data?.titulo || 'documento'));
        const mime = r.blob.contentType || 'application/octet-stream';
        res.setHeader('Content-Type', mime);
        res.setHeader('Content-Disposition', `${abreNoNavegador(mime) ? 'inline' : 'attachment'}; filename="${nome}"; filename*=UTF-8''${encodeURIComponent(String(rec.data?.file_name || nome))}`);
        await audit(user, 'DOWNLOAD_DOCUMENTO', 'documentos_aluno', docId, { titulo: rec.data?.titulo });
        return res.status(200).send(out);
      }
    }

    // ----- usuários (somente Núcleo) -----
    if (path[0] === 'users') {
      if (!isNucleo(user)) return json(res, 403, { error: 'Apenas o Núcleo pode administrar usuários.' });
      if (path.length === 1 && req.method === 'POST') {
        const nome = String(body.nome || '').trim(); const email = String(body.email || '').trim().toLowerCase();
        const papel = String(body.papel || ''); const cargo = String(body.cargo || '').trim();
        const senha = typeof body.senha === 'string' ? body.senha : '';
        const ativo = body.ativo !== false;
        if (!nome || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json(res, 400, { error: 'Informe nome e um e-mail válido.' });
        if (!PAPEIS.includes(papel)) return json(res, 400, { error: 'Perfil inválido.' });
        let escola_id: string | null = null;
        if (papel.startsWith('nucleo')) escola_id = null;
        else {
          escola_id = typeof body.escola_id === 'string' && body.escola_id ? body.escola_id : null;
          if (!escola_id) return json(res, 400, { error: 'Usuários de escola precisam estar vinculados a uma escola.' });
          const ex = await sql()`SELECT 1 FROM app_records WHERE module='escolas' AND id=${escola_id}`;
          if (!ex.length) return json(res, 400, { error: 'Escola não encontrada.' });
        }
        if (senha && senha.length < 12) return json(res, 400, { error: 'A senha deve ter no mínimo 12 caracteres.' });
        const id = typeof body.id === 'string' && UUID.test(body.id) ? body.id.toLowerCase() : null;
        const atual: any = id ? (await sql()`SELECT id,papel,ativo FROM app_users WHERE id=${id}`)[0] : null;
        if (papel === 'professor_aee') await garantirPapelProfessor();
        try {
          if (atual) {
            if ((atual.papel === 'nucleo_diretor' && (papel !== 'nucleo_diretor' || !ativo)) && (await nucleoAtivosDiretores()) <= 1)
              return json(res, 400, { error: 'Não é possível rebaixar ou desativar o único Diretor do Núcleo.' });
            if (senha) {
              const novoHash = hash(senha);
              await sql()`UPDATE app_users SET nome=${nome},email=${email},cargo=${cargo},papel=${papel},escola_id=${escola_id},ativo=${ativo},senha_hash=${novoHash},updated_at=now() WHERE id=${id}`;
              // trocar a senha encerra as sessões antigas; se for a própria conta, renova a sessão atual
              if (id === user.id) res.setHeader('Set-Cookie', `dre_session=${tokenFor(id, novoHash)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=28800`);
            }
            else await sql()`UPDATE app_users SET nome=${nome},email=${email},cargo=${cargo},papel=${papel},escola_id=${escola_id},ativo=${ativo},updated_at=now() WHERE id=${id}`;
          } else {
            if (!senha) return json(res, 400, { error: 'Defina uma senha com no mínimo 12 caracteres.' });
            if (id) await sql()`INSERT INTO app_users(id,nome,email,cargo,papel,escola_id,ativo,senha_hash) VALUES(${id},${nome},${email},${cargo},${papel},${escola_id},${ativo},${hash(senha)})`;
            else await sql()`INSERT INTO app_users(nome,email,cargo,papel,escola_id,ativo,senha_hash) VALUES(${nome},${email},${cargo},${papel},${escola_id},${ativo},${hash(senha)})`;
          }
        } catch (e: any) {
          if (String(e?.message).includes('app_users_email_uq') || String(e?.message).includes('duplicate')) return json(res, 409, { error: 'Já existe um usuário com este e-mail.' });
          throw e;
        }
        const u: any = (await sql()`SELECT id,nome,email,cargo,papel,escola_id,ativo,created_at,ultimo_acesso FROM app_users WHERE lower(email)=${email}`)[0];
        return json(res, 200, { user: publicUser(u) });
      }
      if (path.length === 3 && path[2] === 'status' && req.method === 'POST') {
        const id = path[1]; const ativo = Boolean(body.ativo);
        if (!UUID.test(id)) return json(res, 400, { error: 'Usuário inválido.' });
        if (id === user.id) return json(res, 400, { error: 'Você não pode alterar o seu próprio acesso.' });
        const alvo: any = (await sql()`SELECT papel FROM app_users WHERE id=${id}`)[0];
        if (!alvo) return json(res, 404, { error: 'Usuário não encontrado.' });
        if (!ativo && alvo.papel === 'nucleo_diretor' && (await nucleoAtivosDiretores()) <= 1) return json(res, 400, { error: 'Não é possível desativar o único Diretor do Núcleo.' });
        await sql()`UPDATE app_users SET ativo=${ativo},updated_at=now() WHERE id=${id}`;
        return json(res, 200, { ok: true });
      }
      if (path.length === 2 && req.method === 'DELETE') {
        const id = path[1];
        if (!UUID.test(id)) return json(res, 400, { error: 'Usuário inválido.' });
        if (id === user.id) return json(res, 400, { error: 'Você não pode excluir o seu próprio usuário.' });
        const alvo: any = (await sql()`SELECT papel,ativo FROM app_users WHERE id=${id}`)[0];
        if (!alvo) return json(res, 404, { error: 'Usuário não encontrado.' });
        if (alvo.papel === 'nucleo_diretor' && (await nucleoAtivosDiretores()) <= (alvo.ativo ? 1 : 0)) return json(res, 400, { error: 'Não é possível excluir o único Diretor do Núcleo.' });
        await sql()`DELETE FROM app_users WHERE id=${id}`;
        return json(res, 200, { ok: true });
      }
    }
    return json(res, 404, { error: 'Rota não encontrada.' });
  } catch (e: any) {
    console.error('API error:', e?.message || e);
    return json(res, 500, { error: 'Erro interno do servidor.' });
  }
}
