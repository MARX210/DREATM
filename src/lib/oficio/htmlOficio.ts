import { Oficio, Escola } from '../../types';
import { formatarNumeroOficio, formatarDataExtenso, remetenteDoOficio } from './gerador';

const esc = (t: unknown) => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[c]!));

export interface AlunoNoOficio { codigo: string; nome: string; escola_nome?: string; cid?: string; numero_processo?: string }

/**
 * HTML oficial do ofício (o mesmo da tela de Ofícios e do dossiê do egresso).
 * outros = estudantes da solicitação que ficam fora desta cópia (dossiê de um aluno só).
 */
export function gerarHtmlOficio(oficio: Oficio & { egressos_removidos?: number }, alunosVinculados: AlunoNoOficio[], escola?: Escola | null, outros = 0): string {
  const rem = remetenteDoOficio(oficio, escola);
  const numero = formatarNumeroOficio(oficio.numero, oficio.ano, rem.sigla);
  const removidos = Number(oficio.egressos_removidos) || 0;
  return `
      <!DOCTYPE html>
      <html lang="pt-BR">
      <head>
        <meta charset="UTF-8">
        <title>Ofício ${esc(numero)}</title>
        <style>
          @page { size: A4; margin: 25mm 20mm 25mm 25mm; }
          body { font-family: 'Times New Roman', Times, serif; font-size: 12pt; line-height: 1.5; color: #000; margin: 0; padding: 20px; }
          .cabecalho { text-align: center; margin-bottom: 25px; border-bottom: 1.5px solid #000; padding-bottom: 12px; font-family: Arial, sans-serif; }
          .cabecalho h1 { font-size: 11pt; font-weight: bold; margin: 0; text-transform: uppercase; }
          .cabecalho h2 { font-size: 10pt; font-weight: bold; margin: 2px 0; }
          .cabecalho h3 { font-size: 9pt; font-weight: normal; margin: 0; }
          .meta { display: flex; justify-content: space-between; margin-bottom: 25px; font-family: Arial, sans-serif; font-size: 10pt; }
          .destinatario { margin-bottom: 25px; font-family: Arial, sans-serif; font-size: 11pt; }
          .assunto { font-weight: bold; margin-bottom: 20px; font-family: Arial, sans-serif; font-size: 11pt; }
          .corpo p { text-align: justify; text-indent: 2.5cm; margin-bottom: 14px; }
          table { width: 100%; border-collapse: collapse; margin-top: 15px; margin-bottom: 25px; font-size: 10pt; font-family: Arial, sans-serif; }
          th, td { border: 1px solid #333; padding: 6px; text-align: left; }
          th { background: #f0f0f0; }
          .assinatura { text-align: center; margin-top: 50px; page-break-inside: avoid; font-family: Arial, sans-serif; }
          .linha-assinatura { width: 260px; border-top: 1px solid #000; margin: 0 auto 6px auto; }
        </style>
      </head>
      <body>
        <div class="cabecalho">
          <h1>${esc(rem.timbre[0])}</h1>
          <h2>${esc(rem.timbre[1])}</h2>
          <h3>${esc(rem.timbre[2])} • ${esc(rem.timbre[3])}</h3>
        </div>
        <div class="meta">
          <strong>${esc(numero)}</strong>
          <span>${esc(formatarDataExtenso(oficio.emitido_em, rem.cidade))}</span>
        </div>
        <div class="destinatario">
          A Sua Senhoria<br>
          <strong>${esc(oficio.destinatario)}</strong><br>
          ${esc(rem.cidadeDestino)}
        </div>
        <div class="assunto">Assunto: ${esc(oficio.assunto)}</div>
        <div class="corpo">
          ${oficio.corpo.split('\n\n').map(p => `<p>${esc(p)}</p>`).join('')}
        </div>
        ${alunosVinculados.length > 0 || removidos > 0 ? `
          <div style="font-weight: bold; margin-top: 15px; font-family: Arial, sans-serif;">Relação de Alunos Vinculados à Solicitação:</div>
          <table>
            <thead>
              <tr>
                <th>Código</th>
                <th>Estudante</th>
                <th>Escola</th>
                <th>CID</th>
                <th>Processo SEDUC</th>
              </tr>
            </thead>
            <tbody>
              ${alunosVinculados.map(a => `
                <tr>
                  <td>${esc(a.codigo)}</td>
                  <td><strong>${esc(a.nome)}</strong></td>
                  <td>${esc(a.escola_nome)}</td>
                  <td>${esc(a.cid || 'Sem CID')}</td>
                  <td>${esc(a.numero_processo || '-')}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
          ${outros > 0 ? `<div style="font-family: Arial, sans-serif; font-size: 9pt; color: #444;">E mais ${outros} estudante(s) nesta solicitação (omitidos nesta cópia).</div>` : ''}
          ${removidos > 0 ? `<div style="font-family: Arial, sans-serif; font-size: 9pt; color: #444;">${removidos} estudante(s) egresso(s) removido(s) desta relação (LGPD).</div>` : ''}
        ` : ''}
        <div class="assinatura">
          <div class="linha-assinatura"></div>
          <strong>${esc(oficio.criado_por_nome || (rem.tipo === 'escola' ? 'Direção da Escola' : 'Diretor do Núcleo'))}</strong><br>
          ${esc(rem.assinatura[0])}<br>
          <span style="font-size: 9pt; color: #555;">${esc(rem.assinatura[1])}</span>
        </div>
      </body>
      </html>
    `;
}
