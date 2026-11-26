// Envio e abertura de arquivos dos alunos (Vercel Blob privado, sempre via API autenticada).
export const LIMITE_BYTES = 4 * 1024 * 1024;

/** Extensões aceitas no envio (o servidor confere também o conteúdo de cada arquivo). */
export const EXTENSOES_ACEITAS = [
  'pdf',
  'doc', 'docx', 'odt', 'rtf', 'txt',
  'xls', 'xlsx', 'ods', 'csv',
  'ppt', 'pptx', 'odp',
  'jpg', 'jpeg', 'png', 'webp', 'gif',
] as const;
export const ACCEPT_ARQUIVOS = EXTENSOES_ACEITAS.map(e => `.${e}`).join(',');
export const DESCRICAO_FORMATOS = 'PDF, Word (DOC/DOCX), ODT, RTF, TXT, planilhas (XLS/XLSX/ODS/CSV), apresentações (PPT/PPTX/ODP) e imagens (JPG/PNG/WEBP/GIF)';
const extensaoDe = (nome: string) => (nome.toLowerCase().match(/\.([a-z0-9]{2,5})$/)?.[1] || '');

/** Fotos de celular costumam ter 3 a 10 MB: reduz para JPEG legível (lado maior 2000 px) antes de enviar. */
async function comprimirImagem(file: File): Promise<Blob> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return file;
  try {
    const bmp = await createImageBitmap(file);
    const escala = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * escala); canvas.height = Math.round(bmp.height * escala);
    const ctx = canvas.getContext('2d'); if (!ctx) return file;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const out: Blob | null = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.85));
    return out && out.size < file.size ? out : file;
  } catch { return file; }
}

export interface ArquivoEnviado { pathname: string; size: number; contentType: string; nome: string }

/**
 * Lê o arquivo inteiro para a memória ANTES de enviar. Sem isso, o navegador lê o arquivo do disco
 * durante o envio e aborta com "Failed to fetch" quando ele está numa pasta sincronizada (OneDrive,
 * Google Drive), ainda baixando, aberto em outro programa ou foi alterado depois de selecionado.
 */
async function lerParaMemoria(corpo: Blob): Promise<ArrayBuffer> {
  try {
    return await corpo.arrayBuffer();
  } catch {
    throw new Error('Não foi possível ler o arquivo no computador. Feche o arquivo se ele estiver aberto em outro programa; se estiver no OneDrive ou em pasta sincronizada, copie-o para a Área de Trabalho e selecione de novo.');
  }
}

export async function enviarArquivo(alunoId: string, file: File): Promise<ArquivoEnviado> {
  if (!file.size) throw new Error('O arquivo selecionado está vazio (0 KB). Verifique o arquivo e tente novamente.');
  const ext = extensaoDe(file.name);
  if (!(EXTENSOES_ACEITAS as readonly string[]).includes(ext)) {
    throw new Error(`Formato ${ext ? '.' + ext.toUpperCase() : 'sem extensão'} não aceito. Formatos aceitos: ${DESCRICAO_FORMATOS}.`);
  }
  const corpo = await comprimirImagem(file);
  if (corpo.size > LIMITE_BYTES) throw new Error(`Arquivo com ${(corpo.size / 1024 / 1024).toFixed(1)} MB: o limite é 4 MB. Digitalize com resolução menor ou divida o PDF em partes e tente novamente.`);
  const nome = corpo === file ? file.name : file.name.replace(/\.[^.]+$/, '') + '.jpg';
  const dados = await lerParaMemoria(corpo);
  const url = `/api/files?aluno_id=${encodeURIComponent(alunoId)}&nome=${encodeURIComponent(nome)}`;

  // Até 3 tentativas para falhas de rede (internet instável); erros do servidor não são repetidos.
  let ultimaFalha: unknown = null;
  for (let tentativa = 1; tentativa <= 3; tentativa++) {
    let res: Response;
    try {
      res = await fetch(url, {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/octet-stream', 'X-Requested-With': 'dre-app' },
        body: dados,
      });
    } catch (e) {
      ultimaFalha = e;
      if (tentativa < 3) await new Promise(r => setTimeout(r, 1500 * tentativa));
      continue;
    }
    const data = await res.json().catch(() => ({ error: res.status === 413 ? 'Arquivo grande demais para envio (limite de 4 MB).' : 'Resposta inválida do servidor.' }));
    if (!res.ok) throw new Error(data?.error || `Erro ${res.status} ao enviar o arquivo.`);
    return { ...data, nome };
  }
  console.error('Falha de rede no envio do arquivo', ultimaFalha);
  throw new Error('Não foi possível enviar o arquivo: a conexão com a internet falhou durante o envio (3 tentativas). Verifique a internet e tente novamente. Se persistir, copie o arquivo para a Área de Trabalho e selecione de novo.');
}

/** Formato do arquivo para exibição (ex.: "PDF", "DOCX"). */
export const formatoDoArquivo = (nome?: string, mime?: string): string =>
  (extensaoDe(nome || '') || (mime === 'application/pdf' ? 'pdf' : mime?.startsWith('image/') ? mime.slice(6) : '')).toUpperCase() || 'ARQUIVO';

/** PDF e imagens podem ser visualizados direto no navegador. */
export const podeVisualizar = (nome?: string, mime?: string) =>
  /^(pdf|jpe?g|png|webp|gif)$/.test(extensaoDe(nome || '')) || mime === 'application/pdf' || !!mime?.startsWith('image/');

/**
 * Busca o arquivo com a sessão do usuário.
 * modo "abrir": PDF e imagens abrem numa nova aba (os demais formatos são baixados);
 * modo "baixar": sempre salva o arquivo original no computador, com o nome e a extensão originais.
 */
export async function abrirDocumento(docId: string, nomeArquivo = 'documento', modo: 'abrir' | 'baixar' = 'abrir'): Promise<void> {
  const aba = modo === 'abrir' && podeVisualizar(nomeArquivo) ? window.open('', '_blank') : null;
  try {
    const res = await fetch(`/api/files?doc=${encodeURIComponent(docId)}`, { credentials: 'include' });
    if (!res.ok) { const d = await res.json().catch(() => ({})); throw new Error(d?.error || `Erro ${res.status}`); }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    if (aba && (blob.type === 'application/pdf' || blob.type.startsWith('image/'))) { aba.location.href = url; }
    else {
      aba?.close();
      const a = document.createElement('a'); a.href = url; a.download = nomeArquivo;
      document.body.appendChild(a); a.click(); a.remove();
    }
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (e: any) {
    aba?.close();
    alert(e?.message || 'Não foi possível abrir o documento.');
  }
}
