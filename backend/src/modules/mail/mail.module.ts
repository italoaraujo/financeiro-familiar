import { Global, Module } from '@nestjs/common';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import { MailService } from './mail.service';
import { ResendWebhookController } from './resend-webhook.controller';
import { ResendWebhookService } from './resend-webhook.service';

@Global()
@Module({
  imports: [AuditLogsModule],
  controllers: [ResendWebhookController],
  providers: [MailService, ResendWebhookService],
  exports: [MailService, ResendWebhookService],
})
export class MailModule {}
