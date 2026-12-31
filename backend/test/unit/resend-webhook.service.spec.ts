import { BadRequestException, Logger, ServiceUnavailableException } from '@nestjs/common';
import { AuditAction } from '@prisma/client';
import * as crypto from 'crypto';
import { ResendWebhookController } from '../../src/modules/mail/resend-webhook.controller';
import { ResendWebhookService } from '../../src/modules/mail/resend-webhook.service';

function signSvixPayload(
  secret: string,
  svixId: string,
  timestamp: string,
  payload: string,
): string {
  const keyBase64 = secret.startsWith('whsec_') ? secret.slice(6) : secret;
  const key = Buffer.from(keyBase64, 'base64');
  const signedContent = `${svixId}.${timestamp}.${payload}`;
  const signature = crypto.createHmac('sha256', key).update(signedContent).digest('base64');
  return `v1,${signature}`;
}

describe('ResendWebhookService & ResendWebhookController', () => {
  const originalSecret = process.env.RESEND_WEBHOOK_SECRET;
  const testSecret = `whsec_${Buffer.from('test-webhook-signing-secret-32b!').toString('base64')}`;

  let auditLogsService: { createLog: jest.Mock };
  let warnSpy: jest.SpyInstance;
  let debugSpy: jest.SpyInstance;

  beforeEach(() => {
    process.env.RESEND_WEBHOOK_SECRET = testSecret;
    auditLogsService = {
      createLog: jest.fn().mockResolvedValue(undefined),
    };
    warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    debugSpy = jest.spyOn(Logger.prototype, 'debug').mockImplementation();
  });

  afterEach(() => {
    if (originalSecret !== undefined) {
      process.env.RESEND_WEBHOOK_SECRET = originalSecret;
    } else {
      delete process.env.RESEND_WEBHOOK_SECRET;
    }
    jest.restoreAllMocks();
  });

  function collectLogs(): string {
    return [...warnSpy.mock.calls, ...debugSpy.mock.calls].flat().map(String).join('\n');
  }

  function makeSignedRequest(event: Record<string, any>) {
    const rawPayload = JSON.stringify(event);
    const id = 'msg_test_svix_123';
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = signSvixPayload(testSecret, id, timestamp, rawPayload);
    return {
      rawPayload,
      headers: { id, timestamp, signature },
    };
  }

  it('fails closed with ServiceUnavailableException when RESEND_WEBHOOK_SECRET is unset', async () => {
    delete process.env.RESEND_WEBHOOK_SECRET;
    const service = new ResendWebhookService(auditLogsService as any);

    await expect(
      service.handleWebhook('{}', {
        id: 'msg_1',
        timestamp: '123',
        signature: 'v1,abc',
      }),
    ).rejects.toThrow(ServiceUnavailableException);
    expect(auditLogsService.createLog).not.toHaveBeenCalled();
  });

  it('rejects missing raw body or missing svix headers with BadRequestException', async () => {
    const service = new ResendWebhookService(auditLogsService as any);

    await expect(
      service.handleWebhook(undefined, {
        id: 'msg_1',
        timestamp: '123',
        signature: 'v1,abc',
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.handleWebhook('{}', {
        id: 'msg_1',
        timestamp: '123',
      }),
    ).rejects.toThrow(BadRequestException);

    expect(auditLogsService.createLog).not.toHaveBeenCalled();
  });

  it('rejects tampered signature or tampered payload using real Resend SDK verifier', async () => {
    const service = new ResendWebhookService(auditLogsService as any);
    const { rawPayload, headers } = makeSignedRequest({
      type: 'email.bounced',
      created_at: '2026-12-31T21:00:00.000Z',
      data: { email_id: 're_1', to: ['maria@example.com'] },
    });

    await expect(
      service.handleWebhook(rawPayload, { ...headers, signature: 'v1,invalidSignature==' }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.handleWebhook(`${rawPayload} `, headers),
    ).rejects.toThrow(BadRequestException);

    const logs = collectLogs();
    expect(logs).not.toContain(testSecret);
    expect(logs).not.toContain('maria@example.com');
    expect(auditLogsService.createLog).not.toHaveBeenCalled();
  });

  it('handles verified email.bounced event with masked logging and AuditLog persistence', async () => {
    const service = new ResendWebhookService(auditLogsService as any);
    const event = {
      type: 'email.bounced',
      created_at: '2026-12-31T21:00:00.000Z',
      data: {
        email_id: 're_bounced_1',
        to: ['maria.silva@example.com', 'joao@example.com'],
        bounce: {
          type: 'Permanent',
          subType: 'General',
          message: 'Mailbox does not exist',
        },
      },
    };
    const { rawPayload, headers } = makeSignedRequest(event);

    const result = await service.handleWebhook(rawPayload, headers, {
      ipAddress: '10.0.0.1',
      userAgent: 'Resend-Webhook/1.0',
    });

    expect(result).toEqual({ received: true, handled: true, type: 'email.bounced' });
    expect(auditLogsService.createLog).toHaveBeenCalledWith({
      action: AuditAction.OTHER,
      entityName: 'MailDeliverability',
      method: 'POST',
      endpoint: '/webhooks/resend',
      ipAddress: '10.0.0.1',
      userAgent: 'Resend-Webhook/1.0',
      statusCode: 200,
      metadata: {
        eventType: 'email.bounced',
        svixId: headers.id,
        emailId: 're_bounced_1',
        recipientsMasked: ['m***@example.com', 'j***@example.com'],
        bounceType: 'Permanent',
        bounceSubType: 'General',
        bounceMessage: 'Mailbox does not exist',
        occurredAt: '2026-12-31T21:00:00.000Z',
      },
    });

    const logs = collectLogs();
    expect(logs).toContain('email.bounced');
    expect(logs).toContain('m***@example.com');
    expect(logs).toContain('j***@example.com');
    expect(logs).not.toContain('maria.silva@example.com');
    expect(logs).not.toContain('joao@example.com');
    expect(logs).not.toContain(testSecret);
  });

  it('handles verified email.complained event with masked logging and AuditLog persistence', async () => {
    const service = new ResendWebhookService(auditLogsService as any);
    const event = {
      type: 'email.complained',
      created_at: '2026-12-31T21:05:00.000Z',
      data: {
        email_id: 're_complained_1',
        to: ['spam.reporter@example.com'],
      },
    };
    const { rawPayload, headers } = makeSignedRequest(event);

    const result = await service.handleWebhook(rawPayload, headers);

    expect(result).toEqual({ received: true, handled: true, type: 'email.complained' });
    expect(auditLogsService.createLog).toHaveBeenCalledWith({
      action: AuditAction.OTHER,
      entityName: 'MailDeliverability',
      method: 'POST',
      endpoint: '/webhooks/resend',
      ipAddress: null,
      userAgent: null,
      statusCode: 200,
      metadata: {
        eventType: 'email.complained',
        svixId: headers.id,
        emailId: 're_complained_1',
        recipientsMasked: ['s***@example.com'],
        occurredAt: '2026-12-31T21:05:00.000Z',
      },
    });

    const logs = collectLogs();
    expect(logs).toContain('email.complained');
    expect(logs).toContain('s***@example.com');
    expect(logs).not.toContain('spam.reporter@example.com');
  });

  it('returns handled: false without persisting AuditLog for unhandled verified events', async () => {
    const service = new ResendWebhookService(auditLogsService as any);
    const { rawPayload, headers } = makeSignedRequest({
      type: 'email.delivered',
      created_at: '2026-12-31T21:10:00.000Z',
      data: {
        email_id: 're_deliv_1',
        to: ['user@example.com'],
      },
    });

    const result = await service.handleWebhook(rawPayload, headers);

    expect(result).toEqual({ received: true, handled: false, type: 'email.delivered' });
    expect(auditLogsService.createLog).not.toHaveBeenCalled();
  });

  it('ResendWebhookController extracts rawBody, svix headers, truncated IP/UA and configures Throttle 60/60000', async () => {
    const limit = Reflect.getMetadata(
      'THROTTLER:LIMITdefault',
      ResendWebhookController.prototype.handleResendWebhook,
    );
    const ttl = Reflect.getMetadata(
      'THROTTLER:TTLdefault',
      ResendWebhookController.prototype.handleResendWebhook,
    );
    expect(limit).toBe(60);
    expect(ttl).toBe(60000);

    const handleWebhook = jest
      .fn()
      .mockResolvedValue({ received: true, handled: true, type: 'email.bounced' });
    const controller = new ResendWebhookController({ handleWebhook } as any);

    const rawBody = Buffer.from('{"type":"email.bounced"}', 'utf8');
    const result = await controller.handleResendWebhook({
      rawBody,
      ip: '1'.repeat(60),
      headers: {
        'svix-id': 'msg_ctrl_1',
        'svix-timestamp': '1700000000',
        'svix-signature': 'v1,sig',
        'user-agent': 'u'.repeat(300),
      },
    } as any);

    expect(result).toEqual({ received: true, handled: true, type: 'email.bounced' });
    expect(handleWebhook).toHaveBeenCalledWith(
      '{"type":"email.bounced"}',
      {
        id: 'msg_ctrl_1',
        timestamp: '1700000000',
        signature: 'v1,sig',
      },
      {
        ipAddress: '1'.repeat(45),
        userAgent: 'u'.repeat(255),
      },
    );
  });
});
