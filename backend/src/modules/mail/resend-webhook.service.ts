import {
  BadRequestException,
  Injectable,
  Logger,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { AuditAction } from '@prisma/client';
import { Resend } from 'resend';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { maskEmail } from '../../common/utils/sanitizer.util';

export interface ResendWebhookHeaders {
  id: string;
  timestamp: string;
  signature: string;
}

export interface ResendWebhookVerifierLike {
  verify(options: {
    payload: string;
    headers: ResendWebhookHeaders;
    webhookSecret: string;
  }): any;
}

export interface ResendWebhookMeta {
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface ResendWebhookResult {
  received: true;
  handled: boolean;
  type: string;
}

@Injectable()
export class ResendWebhookService {
  private readonly logger = new Logger(ResendWebhookService.name);
  private readonly verifier: ResendWebhookVerifierLike;

  constructor(
    @Optional() private readonly auditLogsService?: AuditLogsService,
    @Optional() verifier?: ResendWebhookVerifierLike,
  ) {
    this.verifier =
      verifier ??
      (new Resend(process.env.RESEND_API_KEY || 're_webhook_verifier')
        .webhooks as unknown as ResendWebhookVerifierLike);
  }

  async handleWebhook(
    rawPayload: string | undefined,
    headers: Partial<ResendWebhookHeaders>,
    meta?: ResendWebhookMeta,
  ): Promise<ResendWebhookResult> {
    const webhookSecret = (process.env.RESEND_WEBHOOK_SECRET || '').trim();
    if (!webhookSecret) {
      throw new ServiceUnavailableException(
        'Webhook do Resend não configurado nesta instância.',
      );
    }

    if (!rawPayload || !headers.id || !headers.timestamp || !headers.signature) {
      throw new BadRequestException('Cabeçalhos ou corpo do webhook ausentes.');
    }

    let event: any;
    try {
      event = this.verifier.verify({
        payload: rawPayload,
        headers: {
          id: headers.id,
          timestamp: headers.timestamp,
          signature: headers.signature,
        },
        webhookSecret,
      });
    } catch {
      this.logger.warn(
        `Assinatura inválida recebida em /webhooks/resend (svixId=${headers.id})`,
      );
      throw new BadRequestException('Assinatura de webhook inválida.');
    }

    const type = typeof event?.type === 'string' ? event.type : 'unknown';
    const data = event?.data ?? {};
    const recipientsRaw = Array.isArray(data?.to) ? data.to : [];
    const recipientsMasked = recipientsRaw
      .filter((item: unknown): item is string => typeof item === 'string')
      .map((email: string) => maskEmail(email));
    const emailId = typeof data?.email_id === 'string' ? data.email_id : null;
    const occurredAt = typeof event?.created_at === 'string' ? event.created_at : null;

    if (type === 'email.bounced') {
      const bounceType = typeof data?.bounce?.type === 'string' ? data.bounce.type : null;
      const bounceSubType =
        typeof data?.bounce?.subType === 'string' ? data.bounce.subType : null;
      const bounceMessage =
        typeof data?.bounce?.message === 'string' ? data.bounce.message : null;

      this.logger.warn(
        `Alerta de entregabilidade Resend: event=email.bounced emailId=${emailId ?? 'unknown'} recipients=[${recipientsMasked.join(',')}] bounceType=${bounceType ?? 'unknown'} bounceSubType=${bounceSubType ?? 'unknown'} svixId=${headers.id}`,
      );

      await this.auditLogsService?.createLog({
        action: AuditAction.OTHER,
        entityName: 'MailDeliverability',
        method: 'POST',
        endpoint: '/webhooks/resend',
        ipAddress: meta?.ipAddress ?? null,
        userAgent: meta?.userAgent ?? null,
        statusCode: 200,
        metadata: {
          eventType: 'email.bounced',
          svixId: headers.id,
          emailId,
          recipientsMasked,
          bounceType,
          bounceSubType,
          bounceMessage,
          occurredAt,
        },
      });

      return { received: true, handled: true, type: 'email.bounced' };
    }

    if (type === 'email.complained') {
      this.logger.warn(
        `Alerta de entregabilidade Resend: event=email.complained emailId=${emailId ?? 'unknown'} recipients=[${recipientsMasked.join(',')}] svixId=${headers.id}`,
      );

      await this.auditLogsService?.createLog({
        action: AuditAction.OTHER,
        entityName: 'MailDeliverability',
        method: 'POST',
        endpoint: '/webhooks/resend',
        ipAddress: meta?.ipAddress ?? null,
        userAgent: meta?.userAgent ?? null,
        statusCode: 200,
        metadata: {
          eventType: 'email.complained',
          svixId: headers.id,
          emailId,
          recipientsMasked,
          occurredAt,
        },
      });

      return { received: true, handled: true, type: 'email.complained' };
    }

    this.logger.debug(
      `Evento Resend ignorado: event=${type} emailId=${emailId ?? 'unknown'} svixId=${headers.id}`,
    );

    return { received: true, handled: false, type };
  }
}
