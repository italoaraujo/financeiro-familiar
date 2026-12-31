import { Controller, HttpCode, HttpStatus, Post, RawBodyRequest, Req } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Request } from 'express';
import { ResendWebhookResult, ResendWebhookService } from './resend-webhook.service';

function readHeaderValue(value: string | string[] | undefined): string | undefined {
  if (typeof value === 'string') {
    return value.trim() || undefined;
  }
  if (Array.isArray(value) && typeof value[0] === 'string') {
    return value[0].trim() || undefined;
  }
  return undefined;
}

@ApiTags('Webhooks')
@Controller('webhooks')
export class ResendWebhookController {
  constructor(private readonly resendWebhookService: ResendWebhookService) {}

  @Post('resend')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @ApiOperation({
    summary: 'Receber eventos de entregabilidade do Resend (email.bounced, email.complained)',
  })
  @ApiResponse({ status: 200, description: 'Evento validado e processado' })
  @ApiResponse({ status: 400, description: 'Cabeçalhos ausentes ou assinatura Svix inválida' })
  @ApiResponse({ status: 503, description: 'Webhook não configurado nesta instância' })
  async handleResendWebhook(
    @Req() req: RawBodyRequest<Request>,
  ): Promise<ResendWebhookResult> {
    const rawPayload = req.rawBody ? req.rawBody.toString('utf8') : undefined;
    const rawForwarded = readHeaderValue(req.headers?.['x-forwarded-for']);
    const forwardedIp = rawForwarded ? rawForwarded.split(',')[0].trim() : null;
    const resolvedIp = req.ip || forwardedIp || req.socket?.remoteAddress || null;
    const userAgent = readHeaderValue(req.headers?.['user-agent']) ?? null;

    return this.resendWebhookService.handleWebhook(
      rawPayload,
      {
        id: readHeaderValue(req.headers?.['svix-id']),
        timestamp: readHeaderValue(req.headers?.['svix-timestamp']),
        signature: readHeaderValue(req.headers?.['svix-signature']),
      },
      {
        ipAddress: resolvedIp ? resolvedIp.slice(0, 45) : null,
        userAgent: userAgent ? userAgent.slice(0, 255) : null,
      },
    );
  }
}
