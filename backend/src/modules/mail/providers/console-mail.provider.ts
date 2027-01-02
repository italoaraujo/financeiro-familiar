import { Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { maskEmail } from '../../../common/utils/sanitizer.util';
import { MailProvider, MailSendOptions, MailSendResult } from '../mail.types';

function buildSafeTextPreview(text: string): string {
  const redacted = text.replace(/([?&]token=)[^&\s]+/gi, '$1[REDACTED]');
  return redacted.replace(/\s+/g, ' ').trim().slice(0, 160);
}

export class ConsoleMailProvider implements MailProvider {
  private readonly logger = new Logger(ConsoleMailProvider.name);

  async send(options: MailSendOptions): Promise<MailSendResult> {
    const id = `console-${randomUUID()}`;
    const maskedRecipient = maskEmail(options.to);
    const preview = buildSafeTextPreview(options.text);

    this.logger.log(
      `E-mail simulado via console para ${maskedRecipient} (id=${id}, driver=console, subject="${options.subject}", preview="${preview}")`,
    );

    return { id, driver: 'console' };
  }
}
