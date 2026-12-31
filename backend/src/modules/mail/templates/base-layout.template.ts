import { BRAND_LOGO_CONTENT_ID } from '../mail.types';

const HTML_ESCAPE_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/**
 * Escapa caracteres especiais HTML para prevenir XSS em templates de e-mail.
 */
export function escapeHtml(value: string): string {
  return String(value).replace(/[&<>"']/g, (char) => HTML_ESCAPE_MAP[char] ?? char);
}

export interface BaseEmailLayoutOptions {
  preheader: string;
  title: string;
  bodyHtml: string;
  footerNote?: string;
  logoSrc?: string;
}

/**
 * Renderiza o layout base responsivo em tabelas com paleta dark-slate/esmeralda
 * e fallbacks seguros para clientes de e-mail em modo claro.
 */
export function renderBaseEmailLayout(options: BaseEmailLayoutOptions): string {
  const preheader = escapeHtml(options.preheader);
  const title = escapeHtml(options.title);
  const logoSrc = escapeHtml(options.logoSrc ?? `cid:${BRAND_LOGO_CONTENT_ID}`);
  const footerNote = escapeHtml(
    options.footerNote ??
      'Este é um e-mail automático do Finanças Familiar. Não responda a esta mensagem.',
  );

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="light dark" />
  <meta name="supported-color-schemes" content="light dark" />
  <title>${title}</title>
</head>
<body style="margin:0;padding:0;background-color:#0f172a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#e2e8f0;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${preheader}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#0f172a" style="background-color:#0f172a;width:100%;border-collapse:collapse;">
    <tr>
      <td align="center" style="padding:32px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;width:100%;border-collapse:collapse;background-color:#1e293b;border:1px solid #334155;border-radius:16px;overflow:hidden;" bgcolor="#1e293b">
          <tr>
            <td style="padding:24px 32px;background-color:#0f172a;border-bottom:1px solid #334155;" bgcolor="#0f172a">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
                <tr>
                  <td style="width:36px;height:36px;vertical-align:middle;">
                    <img src="${logoSrc}" alt="Finanças Familiar" width="36" height="36" style="display:block;width:36px;height:36px;border:0;outline:none;text-decoration:none;" />
                  </td>
                  <td style="padding-left:12px;vertical-align:middle;font-size:18px;font-weight:700;color:#f8fafc;letter-spacing:-0.01em;">
                    Finanças Familiar
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;background-color:#1e293b;color:#e2e8f0;font-size:15px;line-height:1.6;" bgcolor="#1e293b">
              <h1 style="margin:0 0 16px 0;font-size:22px;font-weight:700;line-height:1.3;color:#f8fafc;">${title}</h1>
              ${options.bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:20px 32px;background-color:#0f172a;border-top:1px solid #334155;color:#94a3b8;font-size:12px;line-height:1.5;" bgcolor="#0f172a">
              <p style="margin:0;">${footerNote}</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}
