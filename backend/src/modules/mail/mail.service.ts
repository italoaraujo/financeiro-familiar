import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import {
  DEFAULT_MAIL_FROM,
  MailDriver,
  MailProvider,
  MailSendOptions,
  MailSendResult,
} from './mail.types';
import { ConsoleMailProvider } from './providers/console-mail.provider';
import { ResendMailProvider } from './providers/resend-mail.provider';
import {
  renderPasswordChangedEmail,
  renderPasswordResetEmail,
} from './templates/password-reset.template';

export interface SendPasswordResetEmailParams {
  to: string;
  userName: string;
  resetUrl: string;
  expiresInMinutes: number;
  idempotencyKey: string;
}

export interface SendPasswordChangedEmailParams {
  to: string;
  userName: string;
  changedAt: Date;
  loginUrl: string;
  idempotencyKey: string;
}

export function resolveMailDriver(env: NodeJS.ProcessEnv = process.env): MailDriver {
  const appEnv = (env.APP_ENV || 'development').trim().toLowerCase();
  const requestedDriver = (env.MAIL_DRIVER || 'auto').trim().toLowerCase();
  const apiKey = (env.RESEND_API_KEY || '').trim();

  if ((requestedDriver === 'auto' || requestedDriver === 'resend') && apiKey) {
    return 'resend';
  }

  if (requestedDriver === 'console' && appEnv === 'development') {
    return 'console';
  }

  return 'disabled';
}

@Injectable()
export class MailService {
  private readonly driver: MailDriver;
  private readonly from: string;
  private readonly provider: MailProvider | null;

  constructor() {
    this.driver = resolveMailDriver(process.env);
    this.from = (process.env.MAIL_FROM || '').trim() || DEFAULT_MAIL_FROM;

    if (this.driver === 'resend') {
      this.provider = new ResendMailProvider({
        apiKey: (process.env.RESEND_API_KEY || '').trim(),
        from: this.from,
      });
    } else if (this.driver === 'console') {
      this.provider = new ConsoleMailProvider();
    } else {
      this.provider = null;
    }
  }

  isEnabled(): boolean {
    return this.driver !== 'disabled';
  }

  getDriver(): MailDriver {
    return this.driver;
  }

  getFrom(): string {
    return this.from;
  }

  async send(options: MailSendOptions): Promise<MailSendResult> {
    if (!this.provider || !this.isEnabled()) {
      throw new ServiceUnavailableException('Serviço de e-mail não configurado nesta instância.');
    }

    return this.provider.send(options);
  }

  async sendPasswordResetEmail(params: SendPasswordResetEmailParams): Promise<MailSendResult> {
    const rendered = renderPasswordResetEmail({
      userName: params.userName,
      resetUrl: params.resetUrl,
      expiresInMinutes: params.expiresInMinutes,
    });

    return this.send({
      to: params.to,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      idempotencyKey: params.idempotencyKey,
      tags: [{ name: 'category', value: 'password-reset' }],
    });
  }

  async sendPasswordChangedEmail(
    params: SendPasswordChangedEmailParams,
  ): Promise<MailSendResult> {
    const rendered = renderPasswordChangedEmail({
      userName: params.userName,
      changedAt: params.changedAt,
      loginUrl: params.loginUrl,
    });

    return this.send({
      to: params.to,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      idempotencyKey: params.idempotencyKey,
      tags: [{ name: 'category', value: 'password-changed' }],
    });
  }
}
