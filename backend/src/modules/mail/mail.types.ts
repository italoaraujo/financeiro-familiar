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
