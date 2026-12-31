export type MailDriver = 'resend' | 'console' | 'disabled';

export interface MailTag {
  name: string;
  value: string;
}

export interface MailAttachment {
  filename: string;
  content?: Buffer | string;
  path?: string;
  contentType?: string;
  contentId?: string;
}

export interface MailSendOptions {
  to: string;
  subject: string;
  html: string;
  text: string;
  idempotencyKey?: string;
  replyTo?: string;
  tags?: MailTag[];
  attachments?: MailAttachment[];
}

export interface MailSendResult {
  id: string;
  driver: 'resend' | 'console';
}

export interface MailProvider {
  send(options: MailSendOptions): Promise<MailSendResult>;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

export const DEFAULT_MAIL_FROM = 'Financeiro Familiar <nao-responda@mail.italoaraujo.dev>';
export const BRAND_LOGO_CONTENT_ID = 'financas-familiar-logo';

/**
 * Resolve a URL base do frontend para links em e-mails:
 * FRONTEND_URL -> primeira origem de ALLOWED_ORIGINS -> http://localhost:3000.
 */
export function resolveFrontendUrl(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.FRONTEND_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, '');
  }

  const firstAllowedOrigin = (env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim())
    .find(Boolean);

  return (firstAllowedOrigin || 'http://localhost:3000').replace(/\/+$/, '');
}
