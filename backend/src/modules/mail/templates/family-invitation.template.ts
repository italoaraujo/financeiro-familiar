import { RenderedEmail } from '../mail.types';
import { escapeHtml, renderBaseEmailLayout } from './base-layout.template';

export interface FamilyInvitationEmailParams {
  invitedUserName: string;
  inviterName: string;
  familyName: string;
  role: string;
  acceptUrl: string;
}

const ROLE_LABELS_PT_BR: Record<string, string> = {
  ADMIN: 'Administrador',
  MEMBER: 'Membro',
  VIEWER: 'Visualizador (Somente Leitura)',
};

export function formatFamilyRoleLabel(role: string): string {
  return ROLE_LABELS_PT_BR[role] ?? role;
}

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

export function renderFamilyInvitationEmail(
  params: FamilyInvitationEmailParams,
): RenderedEmail {
  const safeSubjectFamily = sanitizeHeaderValue(params.familyName);
  const roleLabel = formatFamilyRoleLabel(params.role);

  const safeInvitedName = escapeHtml(params.invitedUserName);
  const safeInviterName = escapeHtml(params.inviterName);
  const safeFamilyName = escapeHtml(params.familyName);
  const safeRoleLabel = escapeHtml(roleLabel);
  const safeAcceptUrl = escapeHtml(params.acceptUrl);

  const bodyHtml = `
    <p style="margin:0 0 16px 0;color:#e2e8f0;">Olá, <strong>${safeInvitedName}</strong>.</p>
    <p style="margin:0 0 20px 0;color:#cbd5e1;">
      <strong>${safeInviterName}</strong> convidou você para participar do grupo familiar
      <strong style="color:#f8fafc;">${safeFamilyName}</strong> no Finanças Familiar.
    </p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px 0;border-collapse:collapse;background-color:#0f172a;border:1px solid #334155;border-radius:10px;" bgcolor="#0f172a">
      <tr>
        <td style="padding:14px 18px;font-size:14px;color:#cbd5e1;">
          <strong style="color:#f8fafc;">Nível de acesso:</strong> ${safeRoleLabel}
        </td>
      </tr>
    </table>
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px 0;border-collapse:collapse;">
      <tr>
        <td align="center" bgcolor="#10b981" style="background-color:#10b981;border-radius:10px;">
          <a href="${safeAcceptUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:14px 28px;font-size:15px;font-weight:700;color:#052e16;text-decoration:none;border-radius:10px;">
            Ver convite no Finanças Familiar
          </a>
        </td>
      </tr>
    </table>
    <p style="margin:0 0 8px 0;font-size:13px;color:#94a3b8;">
      Se o botão não funcionar, copie e cole este link no seu navegador:
    </p>
    <p style="margin:0 0 24px 0;font-size:13px;word-break:break-all;color:#34d399;">
      <a href="${safeAcceptUrl}" target="_blank" rel="noopener noreferrer" style="color:#34d399;text-decoration:underline;">${safeAcceptUrl}</a>
    </p>
    <p style="margin:0;font-size:13px;color:#94a3b8;">
      Você pode aceitar ou recusar este convite na página <strong>Grupo Familiar</strong>.
      Se você não reconhece este convite, basta recusá-lo ou ignorar esta mensagem.
    </p>`;

  const html = renderBaseEmailLayout({
    preheader: `${safeSubjectFamily}: ${sanitizeHeaderValue(params.inviterName)} convidou você para o grupo familiar.`,
    title: 'Convite para grupo familiar',
    bodyHtml,
  });

  const text = [
    `Olá, ${params.invitedUserName}.`,
    '',
    `${params.inviterName} convidou você para participar do grupo familiar "${params.familyName}" no Finanças Familiar.`,
    `Nível de acesso: ${roleLabel}`,
    '',
    'Acesse a página Grupo Familiar para aceitar ou recusar o convite:',
    params.acceptUrl,
    '',
    'Se você não reconhece este convite, basta recusá-lo ou ignorar esta mensagem.',
  ].join('\n');

  return {
    subject: `Convite para o grupo familiar ${safeSubjectFamily} - Finanças Familiar`,
    html,
    text,
  };
}
