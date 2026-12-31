import { Logger } from '@nestjs/common';
import { ConsoleMailProvider } from '../../src/modules/mail/providers/console-mail.provider';
import {
  ResendEmailClientLike,
  ResendMailProvider,
} from '../../src/modules/mail/providers/resend-mail.provider';

describe('ResendMailProvider & ConsoleMailProvider (MAIL-02, MAIL-03, MAIL-04)', () => {
  const apiKey = 're_test_secret_api_key_value';
  const from = 'Financeiro Familiar <nao-responda@mail.italoaraujo.dev>';
  const baseOptions = {
    to: 'maria.silva@example.com',
    subject: 'Redefinição de senha',
    html: '<p>HTML_BODY_SECRET_TOKEN_123456</p>',
    text: 'Acesse https://app.example.com/reset-password?token=raw_secret_token_abc',
    idempotencyKey: 'password-reset/token-1',
    replyTo: 'suporte@mail.italoaraujo.dev',
    tags: [{ name: 'category', value: 'password-reset' }],
  };

  let logSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  function collectLogs(): string {
    return [...logSpy.mock.calls, ...warnSpy.mock.calls, ...errorSpy.mock.calls]
      .flat()
      .map(String)
      .join('\n');
  }

  it('sends exact SDK payload with idempotencyKey and logs masked recipient and id without secrets', async () => {
    const sendMock = jest.fn().mockResolvedValue({
      data: { id: 're_msg_123' },
      error: null,
      headers: null,
    });
    const client: ResendEmailClientLike = { emails: { send: sendMock } };
    const provider = new ResendMailProvider({ apiKey, from, client });

    const result = await provider.send(baseOptions);

    expect(result).toEqual({ id: 're_msg_123', driver: 'resend' });
    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(sendMock).toHaveBeenCalledWith(
      {
        from,
        to: baseOptions.to,
        subject: baseOptions.subject,
        html: baseOptions.html,
        text: baseOptions.text,
        replyTo: baseOptions.replyTo,
        tags: baseOptions.tags,
      },
      { idempotencyKey: 'password-reset/token-1' },
    );

    const logs = collectLogs();
    expect(logs).toContain('m***@example.com');
    expect(logs).toContain('re_msg_123');
    expect(logs).not.toContain(baseOptions.to);
    expect(logs).not.toContain(apiKey);
    expect(logs).not.toContain('HTML_BODY_SECRET_TOKEN_123456');
  });

  it('omits optional fields and request options when not provided', async () => {
    const sendMock = jest.fn().mockResolvedValue({
      data: { id: 're_msg_456' },
      error: null,
      headers: null,
    });
    const provider = new ResendMailProvider({
      apiKey,
      from,
      client: { emails: { send: sendMock } },
    });

    await provider.send({
      to: 'joao@example.com',
      subject: 'Teste',
      html: '<p>Oi</p>',
      text: 'Oi',
    });

    expect(sendMock).toHaveBeenCalledWith(
      {
        from,
        to: 'joao@example.com',
        subject: 'Teste',
        html: '<p>Oi</p>',
        text: 'Oi',
      },
      undefined,
    );
  });

  it('forwards inline CID attachments to the Resend SDK payload', async () => {
    const sendMock = jest.fn().mockResolvedValue({
      data: { id: 're_with_logo' },
      error: null,
      headers: null,
    });
    const provider = new ResendMailProvider({
      apiKey,
      from,
      client: { emails: { send: sendMock } },
    });
    const logoBuffer = Buffer.from('fake-png-bytes');

    const result = await provider.send({
      to: 'joao@example.com',
      subject: 'Com logo',
      html: '<img src="cid:financas-familiar-logo" />',
      text: 'Com logo',
      attachments: [
        {
          filename: 'logo.png',
          content: logoBuffer,
          contentType: 'image/png',
          contentId: 'financas-familiar-logo',
        },
      ],
    });

    expect(result).toEqual({ id: 're_with_logo', driver: 'resend' });
    expect(sendMock).toHaveBeenCalledWith(
      expect.objectContaining({
        attachments: [
          {
            filename: 'logo.png',
            content: logoBuffer,
            contentType: 'image/png',
            contentId: 'financas-familiar-logo',
          },
        ],
      }),
      undefined,
    );
  });

  it('retries on 429 honoring numeric retry-after header (capped) and succeeds', async () => {
    const sleep = jest.fn().mockResolvedValue(undefined);
    const sendMock = jest
      .fn()
      .mockResolvedValueOnce({
        data: null,
        error: { statusCode: 429, message: 'Too many requests', name: 'rate_limit_exceeded' },
        headers: { 'Retry-After': '2' },
      })
      .mockResolvedValueOnce({
        data: { id: 're_after_429' },
        error: null,
        headers: null,
      });

    const provider = new ResendMailProvider({
      apiKey,
      from,
      client: { emails: { send: sendMock } },
      baseDelayMs: 100,
      sleep,
    });

    const result = await provider.send(baseOptions);

    expect(result).toEqual({ id: 're_after_429', driver: 'resend' });
    expect(sendMock).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(2000);
  });

  it('retries on 500 with exponential backoff and succeeds on attempt 2', async () => {
    const sleep = jest.fn().mockResolvedValue(undefined);
    const sendMock = jest
      .fn()
      .mockResolvedValueOnce({
        data: null,
        error: { statusCode: 500, message: 'Internal error', name: 'internal_server_error' },
        headers: null,
      })
      .mockResolvedValueOnce({
        data: { id: 're_after_500' },
        error: null,
        headers: null,
      });

    const provider = new ResendMailProvider({
      apiKey,
      from,
      client: { emails: { send: sendMock } },
      baseDelayMs: 250,
      sleep,
    });

    const result = await provider.send(baseOptions);

    expect(result).toEqual({ id: 're_after_500', driver: 'resend' });
    expect(sendMock).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(250);
  });

  it('retries on thrown network errors up to 3 total attempts then throws', async () => {
    const sleep = jest.fn().mockResolvedValue(undefined);
    const networkErr = new Error('ECONNRESET');
    const sendMock = jest.fn().mockRejectedValue(networkErr);

    const provider = new ResendMailProvider({
      apiKey,
      from,
      client: { emails: { send: sendMock } },
      baseDelayMs: 100,
      sleep,
    });

    await expect(provider.send(baseOptions)).rejects.toThrow('ECONNRESET');
    expect(sendMock).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenNthCalledWith(1, 100);
    expect(sleep).toHaveBeenNthCalledWith(2, 200);
  });

  it.each([400, 401, 403, 422])(
    'aborts immediately without retrying on non-429 4xx status %i',
    async (statusCode) => {
      const sleep = jest.fn().mockResolvedValue(undefined);
      const sendMock = jest.fn().mockResolvedValue({
        data: null,
        error: { statusCode, message: 'Bad request', name: 'validation_error' },
        headers: null,
      });

      const provider = new ResendMailProvider({
        apiKey,
        from,
        client: { emails: { send: sendMock } },
        sleep,
      });

      await expect(provider.send(baseOptions)).rejects.toThrow(
        `Resend error (status=${statusCode}): Bad request`,
      );
      expect(sendMock).toHaveBeenCalledTimes(1);
      expect(sleep).not.toHaveBeenCalled();

      const logs = collectLogs();
      expect(logs).toContain('m***@example.com');
      expect(logs).not.toContain(baseOptions.to);
      expect(logs).not.toContain(apiKey);
    },
  );

  it('ConsoleMailProvider logs masked recipient and redacted preview and returns console id', async () => {
    const provider = new ConsoleMailProvider();
    const result = await provider.send(baseOptions);

    expect(result.driver).toBe('console');
    expect(result.id).toMatch(/^console-[0-9a-f-]{36}$/);

    const logs = collectLogs();
    expect(logs).toContain('m***@example.com');
    expect(logs).toContain(baseOptions.subject);
    expect(logs).toContain('token=[REDACTED]');
    expect(logs).not.toContain(baseOptions.to);
    expect(logs).not.toContain('raw_secret_token_abc');
    expect(logs).not.toContain('HTML_BODY_SECRET_TOKEN_123456');
  });
});
