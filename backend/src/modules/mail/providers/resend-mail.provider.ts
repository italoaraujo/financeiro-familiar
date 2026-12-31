import { Logger } from '@nestjs/common';
import { Resend } from 'resend';
import { maskEmail } from '../../../common/utils/sanitizer.util';
import { MailAttachment, MailProvider, MailSendOptions, MailSendResult } from '../mail.types';

export interface ResendEmailClientLike {
  emails: {
    send: (
      payload: {
        from: string;
        to: string;
        subject: string;
        html: string;
        text: string;
        replyTo?: string;
        tags?: Array<{ name: string; value: string }>;
        attachments?: MailAttachment[];
      },
      options?: { idempotencyKey?: string },
    ) => Promise<{
      data: { id: string } | null;
      error: { message: string; statusCode?: number | null; name?: string } | null;
      headers?: Record<string, string> | null;
    }>;
  };
}

export interface ResendMailProviderOptions {
  apiKey: string;
  from: string;
  client?: ResendEmailClientLike;
  maxAttempts?: number;
  baseDelayMs?: number;
  maxRetryAfterMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_BASE_DELAY_MS = 250;
const DEFAULT_MAX_RETRY_AFTER_MS = 10_000;

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getHeaderCaseInsensitive(
  headers: Record<string, string> | null | undefined,
  name: string,
): string | undefined {
  if (!headers) {
    return undefined;
  }
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target) {
      return value;
    }
  }
  return undefined;
}

function parseRetryAfterMs(
  headers: Record<string, string> | null | undefined,
  maxRetryAfterMs: number,
): number | null {
  const raw = getHeaderCaseInsensitive(headers, 'retry-after');
  if (!raw) {
    return null;
  }

  const trimmed = raw.trim();
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(Math.round(seconds * 1000), maxRetryAfterMs);
  }

  const dateMs = Date.parse(trimmed);
  if (!Number.isNaN(dateMs)) {
    const delta = Math.max(0, dateMs - Date.now());
    return Math.min(delta, maxRetryAfterMs);
  }

  return null;
}

function isRetryableStatus(statusCode: number | null | undefined): boolean {
  if (statusCode === 429) {
    return true;
  }
  return typeof statusCode === 'number' && statusCode >= 500;
}

export class ResendMailProvider implements MailProvider {
  private readonly logger = new Logger(ResendMailProvider.name);
  private readonly client: ResendEmailClientLike;
  private readonly from: string;
  private readonly maxAttempts: number;
  private readonly baseDelayMs: number;
  private readonly maxRetryAfterMs: number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(options: ResendMailProviderOptions) {
    this.from = options.from;
    this.client = options.client ?? (new Resend(options.apiKey) as unknown as ResendEmailClientLike);
    this.maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
    this.baseDelayMs = options.baseDelayMs ?? DEFAULT_BASE_DELAY_MS;
    this.maxRetryAfterMs = options.maxRetryAfterMs ?? DEFAULT_MAX_RETRY_AFTER_MS;
    this.sleep = options.sleep ?? defaultSleep;
  }

  async send(options: MailSendOptions): Promise<MailSendResult> {
    const maskedRecipient = maskEmail(options.to);
    const payload = {
      from: this.from,
      to: options.to,
      subject: options.subject,
      html: options.html,
      text: options.text,
      ...(options.replyTo ? { replyTo: options.replyTo } : {}),
      ...(options.tags ? { tags: options.tags } : {}),
      ...(options.attachments?.length ? { attachments: options.attachments } : {}),
    };
    const requestOptions = options.idempotencyKey
      ? { idempotencyKey: options.idempotencyKey }
      : undefined;

    for (let attempt = 1; attempt <= this.maxAttempts; attempt++) {
      try {
        const response = await this.client.emails.send(payload, requestOptions);

        if (!response.error) {
          const messageId = response.data?.id ?? '';
          this.logger.log(
            `E-mail enviado via resend para ${maskedRecipient} (id=${messageId}, driver=resend)`,
          );
          return { id: messageId, driver: 'resend' };
        }

        const statusCode = response.error.statusCode ?? null;
        const canRetry = isRetryableStatus(statusCode) && attempt < this.maxAttempts;

        if (!canRetry) {
          this.logger.error(
            `Falha ao enviar e-mail via resend para ${maskedRecipient} (status=${statusCode ?? 'unknown'}, attempt=${attempt}/${this.maxAttempts}): ${response.error.message}`,
          );
          throw new Error(
            `Resend error (status=${statusCode ?? 'unknown'}): ${response.error.message}`,
          );
        }

        const retryAfterMs =
          statusCode === 429
            ? parseRetryAfterMs(response.headers, this.maxRetryAfterMs)
            : null;
        const delayMs = retryAfterMs ?? this.baseDelayMs * Math.pow(2, attempt - 1);

        this.logger.warn(
          `Erro transitório ao enviar e-mail via resend para ${maskedRecipient} (status=${statusCode}, attempt=${attempt}/${this.maxAttempts}). Nova tentativa em ${delayMs}ms.`,
        );
        await this.sleep(delayMs);
      } catch (err: any) {
        // Erros já formatados vindos do ramo !canRetry acima não devem sofrer retry.
        if (typeof err?.message === 'string' && err.message.startsWith('Resend error (')) {
          throw err;
        }

        const canRetry = attempt < this.maxAttempts;
        if (!canRetry) {
          this.logger.error(
            `Erro de rede ao enviar e-mail via resend para ${maskedRecipient} (attempt=${attempt}/${this.maxAttempts}): ${err?.message ?? 'unknown error'}`,
          );
          throw err;
        }

        const delayMs = this.baseDelayMs * Math.pow(2, attempt - 1);
        this.logger.warn(
          `Erro de rede ao enviar e-mail via resend para ${maskedRecipient} (attempt=${attempt}/${this.maxAttempts}). Nova tentativa em ${delayMs}ms.`,
        );
        await this.sleep(delayMs);
      }
    }

    throw new Error('Falha inesperada ao enviar e-mail via resend');
  }
}
