import { RenderedEmail } from '../mail.types';
import { escapeHtml, renderBaseEmailLayout } from './base-layout.template';

export interface PasswordResetEmailParams {
  userName: string;
  resetUrl: string;
  expiresInMinutes: number;
}

export interface PasswordChangedEmailParams {
  userName: string;
  changedAt: Date;
  loginUrl: string;
}

function formatDatePtBr(date: Date): string {
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'America/Sao_Paulo',
  }).format(date);
}

/**
 * Renderiza o e-mail de solicitação de redefinição de senha em HTML e texto puro.
 */
export function renderPasswordResetEmail(params: PasswordResetEmailParams): RenderedEmail {
  const safeName = escapeHtml(params.userName);
  const safeUrl = escapeHtml(params.resetUrl);
  const expiresLabel = `${params.expiresInMinutes} minutos`;

  const subject = 'Redefinição de senha - Finanças Familiar';
  const bodyHtml = `
              <p style="margin:0 0 16px 0;color:#e2e8f0;">Olá, <strong>${safeName}</strong>.</p>
              <p style="margin:0 0 24px 0;color:#cbd5e1;">
                Recebemos uma solicitação para redefinir a senha da sua conta no Finanças Familiar.
                Clique no botão abaixo para criar uma nova senha. Este link é de uso único e expira em
                <strong style="color:#f8fafc;">${escapeHtml(expiresLabel)}</strong>.
              </p>
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px 0;border-collapse:collapse;">
                <tr>
                  <td align="center" bgcolor="#10b981" style="background-color:#10b981;border-radius:10px;">
                    <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:14px 28px;font-size:15px;font-weight:700;color:#052e16;text-decoration:none;border-radius:10px;">
                      Redefinir minha senha
                    </a>
                  </td>
                </tr>
              </table>
              <p style="margin:0 0 8px 0;font-size:13px;color:#94a3b8;">
                Se o botão não funcionar, copie e cole este link no seu navegador:
              </p>
              <p style="margin:0 0 24px 0;font-size:13px;word-break:break-all;color:#34d399;">
                <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="color:#34d399;text-decoration:underline;">${safeUrl}</a>
              </p>
              <p style="margin:0;font-size:13px;color:#94a3b8;">
                Se você não solicitou esta redefinição, ignore este e-mail. Sua senha atual permanecerá inalterada.
              </p>`;

  const html = renderBaseEmailLayout({
    preheader: `Use este link para redefinir sua senha. Válido por ${expiresLabel}.`,
    title: 'Redefinição de senha',
    bodyHtml,
  });

  const text = [
    `Olá, ${params.userName}.`,
    '',
    'Recebemos uma solicitação para redefinir a senha da sua conta no Finanças Familiar.',
    `Acesse o link abaixo para criar uma nova senha (uso único, válido por ${expiresLabel}):`,
    '',
    params.resetUrl,
    '',
    'Se você não solicitou esta redefinição, ignore este e-mail. Sua senha atual permanecerá inalterada.',
  ].join('\n');

  return { subject, html, text };
}

/**
 * Renderiza o e-mail de confirmação de senha alterada em HTML e texto puro.
 */
export function renderPasswordChangedEmail(params: PasswordChangedEmailParams): RenderedEmail {
  const formattedDate = formatDatePtBr(params.changedAt);
  const safeName = escapeHtml(params.userName);
  const safeDate = escapeHtml(formattedDate);
  const safeLoginUrl = escapeHtml(params.loginUrl);

  const subject = 'Sua senha foi alterada - Finanças Familiar';
  const bodyHtml = `
              <p style="margin:0 0 16px 0;color:#e2e8f0;">Olá, <strong>${safeName}</strong>.</p>
              <p style="margin:0 0 16px 0;color:#cbd5e1;">
                Confirmamos que a senha da sua conta no Finanças Familiar foi redefinida em
                <strong style="color:#f8fafc;">${safeDate}</strong> (horário de Brasília).
              </p>
              <p style="margin:0 0 24px 0;color:#cbd5e1;">
                Por segurança, todas as sessões anteriores foram encerradas. Entre novamente com sua nova senha.
              </p>
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px 0;border-collapse:collapse;">
                <tr>
                  <td align="center" bgcolor="#10b981" style="background-color:#10b981;border-radius:10px;">
                    <a href="${safeLoginUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:14px 28px;font-size:15px;font-weight:700;color:#052e16;text-decoration:none;border-radius:10px;">
                      Acessar minha conta
                    </a>
                  </td>
                </tr>
              </table>
              <p style="margin:0;font-size:13px;color:#94a3b8;">
                Se você não reconhece esta alteração, entre em contato com o administrador da instância imediatamente.
              </p>`;

  const html = renderBaseEmailLayout({
    preheader: 'A senha da sua conta no Finanças Familiar foi alterada.',
    title: 'Senha alterada com sucesso',
    bodyHtml,
  });

  const text = [
    `Olá, ${params.userName}.`,
    '',
    `Confirmamos que a senha da sua conta no Finanças Familiar foi redefinida em ${formattedDate} (horário de Brasília).`,
    '',
    'Por segurança, todas as sessões anteriores foram encerradas. Acesse sua conta com a nova senha:',
    params.loginUrl,
    '',
    'Se você não reconhece esta alteração, entre em contato com o administrador da instância imediatamente.',
  ].join('\n');

  return { subject, html, text };
}
