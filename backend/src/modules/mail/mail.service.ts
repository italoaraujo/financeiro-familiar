import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import {
  BRAND_LOGO_CONTENT_ID,
  DEFAULT_MAIL_FROM,
  MailAttachment,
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
import { renderFamilyInvitationEmail } from './templates/family-invitation.template';

export interface SendFamilyInvitationEmailParams {
  to: string;
  invitedUserName: string;
  inviterName: string;
  familyName: string;
  role: string;
  acceptUrl: string;
  idempotencyKey: string;
}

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

let cachedBrandLogoBuffer: Buffer | null | undefined;

function loadBrandLogoAttachment(): MailAttachment | null {
  if (cachedBrandLogoBuffer === undefined) {
    const candidatePaths = [
      path.join(__dirname, 'assets', 'logo.png'),
      path.join(process.cwd(), 'src', 'modules', 'mail', 'assets', 'logo.png'),
    ];
    let loaded: Buffer | null = null;
    for (const candidate of candidatePaths) {
      if (fs.existsSync(candidate)) {
        loaded = fs.readFileSync(candidate);
        break;
      }
    }
    cachedBrandLogoBuffer = loaded;
  }

  if (!cachedBrandLogoBuffer) {
    return null;
  }

  return {
    filename: 'logo.png',
    content: cachedBrandLogoBuffer,
    contentType: 'image/png',
    contentId: BRAND_LOGO_CONTENT_ID,
  };
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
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

    const usesBrandLogoCid = options.html.includes(`cid:${BRAND_LOGO_CONTENT_ID}`);
    const alreadyHasBrandLogo =
      options.attachments?.some((att) => att.contentId === BRAND_LOGO_CONTENT_ID) ?? false;

    let finalOptions = options;
    if (usesBrandLogoCid && !alreadyHasBrandLogo) {
      const logoAttachment = loadBrandLogoAttachment();
      if (logoAttachment) {
        finalOptions = {
          ...options,
          attachments: [...(options.attachments ?? []), logoAttachment],
        };
      } else {
        this.logger.warn('Arquivo de logo do e-mail não encontrado; enviando sem anexo inline.');
      }
    }

    return this.provider.send(finalOptions);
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

  async sendFamilyInvitationEmail(
    params: SendFamilyInvitationEmailParams,
  ): Promise<MailSendResult> {
    const rendered = renderFamilyInvitationEmail({
      invitedUserName: params.invitedUserName,
      inviterName: params.inviterName,
      familyName: params.familyName,
      role: params.role,
      acceptUrl: params.acceptUrl,
    });

    return this.send({
      to: params.to,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      idempotencyKey: params.idempotencyKey,
      tags: [{ name: 'category', value: 'family-invitation' }],
    });
  }
}
