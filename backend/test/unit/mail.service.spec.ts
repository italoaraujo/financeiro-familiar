import { ServiceUnavailableException } from '@nestjs/common';
import { MailService, resolveMailDriver } from '../../src/modules/mail/mail.service';
import { MailModule } from '../../src/modules/mail/mail.module';
import { DEFAULT_MAIL_FROM } from '../../src/modules/mail/mail.types';
import { AppModule } from '../../src/app.module';

describe('MailService & MailModule (MAIL-01, MAIL-02, MAIL-04, MAIL-05)', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    jest.restoreAllMocks();
  });

  it('resolves driver matrix strictly according to MAIL-01 and MAIL-05', () => {
    expect(
      resolveMailDriver({ MAIL_DRIVER: 'auto', RESEND_API_KEY: 're_123', APP_ENV: 'production' }),
    ).toBe('resend');
    expect(
      resolveMailDriver({ MAIL_DRIVER: 'resend', RESEND_API_KEY: 're_123', APP_ENV: 'production' }),
    ).toBe('resend');
    expect(
      resolveMailDriver({ MAIL_DRIVER: 'auto', RESEND_API_KEY: '', APP_ENV: 'development' }),
    ).toBe('disabled');
    expect(
      resolveMailDriver({ MAIL_DRIVER: 'resend', RESEND_API_KEY: '   ', APP_ENV: 'development' }),
    ).toBe('disabled');
    expect(
      resolveMailDriver({ MAIL_DRIVER: 'console', RESEND_API_KEY: '', APP_ENV: 'development' }),
    ).toBe('console');
    expect(
      resolveMailDriver({ MAIL_DRIVER: 'console', RESEND_API_KEY: '', APP_ENV: 'production' }),
    ).toBe('disabled');
    expect(
      resolveMailDriver({ MAIL_DRIVER: 'console', RESEND_API_KEY: 're_123', APP_ENV: 'staging' }),
    ).toBe('disabled');
    expect(
      resolveMailDriver({ MAIL_DRIVER: 'disabled', RESEND_API_KEY: 're_123', APP_ENV: 'production' }),
    ).toBe('disabled');
  });

  it('throws ServiceUnavailableException when driver is disabled and uses DEFAULT_MAIL_FROM fallback', async () => {
    delete process.env.RESEND_API_KEY;
    delete process.env.MAIL_FROM;
    process.env.MAIL_DRIVER = 'auto';
    process.env.APP_ENV = 'production';

    const service = new MailService();

    expect(service.getDriver()).toBe('disabled');
    expect(service.isEnabled()).toBe(false);
    expect(service.getFrom()).toBe(DEFAULT_MAIL_FROM);
    await expect(
      service.send({
        to: 'user@example.com',
        subject: 'Teste',
        html: '<p>Oi</p>',
        text: 'Oi',
      }),
    ).rejects.toThrow(ServiceUnavailableException);
  });

  it('uses custom MAIL_FROM and enables console driver only in development', async () => {
    delete process.env.RESEND_API_KEY;
    process.env.APP_ENV = 'development';
    process.env.MAIL_DRIVER = 'console';
    process.env.MAIL_FROM = 'Finanças <custom@mail.italoaraujo.dev>';

    const service = new MailService();

    expect(service.getDriver()).toBe('console');
    expect(service.isEnabled()).toBe(true);
    expect(service.getFrom()).toBe('Finanças <custom@mail.italoaraujo.dev>');

    const result = await service.send({
      to: 'dev@example.com',
      subject: 'Teste Console',
      html: '<p>Oi</p>',
      text: 'Oi',
    });

    expect(result.driver).toBe('console');
    expect(result.id).toMatch(/^console-/);
  });

  it('delegates sendPasswordResetEmail with rendered template and idempotencyKey', async () => {
    process.env.APP_ENV = 'development';
    process.env.MAIL_DRIVER = 'console';
    delete process.env.RESEND_API_KEY;

    const service = new MailService();
    const sendSpy = jest.spyOn(service, 'send').mockResolvedValue({
      id: 're_reset_1',
      driver: 'resend',
    });

    const result = await service.sendPasswordResetEmail({
      to: 'maria@example.com',
      userName: 'Maria <Teste>',
      resetUrl: 'https://app.example.com/reset-password?token=abc',
      expiresInMinutes: 30,
      idempotencyKey: 'password-reset/token-1',
    });

    expect(result).toEqual({ id: 're_reset_1', driver: 'resend' });
    expect(sendSpy).toHaveBeenCalledTimes(1);
    const callArg = sendSpy.mock.calls[0][0];
    expect(callArg.to).toBe('maria@example.com');
    expect(callArg.subject).toBe('Redefinição de senha - Finanças Familiar');
    expect(callArg.idempotencyKey).toBe('password-reset/token-1');
    expect(callArg.html).toContain('Maria &lt;Teste&gt;');
    expect(callArg.html).toContain('30 minutos');
    expect(callArg.text).toContain('https://app.example.com/reset-password?token=abc');
    expect(callArg.tags).toEqual([{ name: 'category', value: 'password-reset' }]);
  });

  it('delegates sendPasswordChangedEmail with rendered template and idempotencyKey', async () => {
    process.env.APP_ENV = 'development';
    process.env.MAIL_DRIVER = 'console';
    delete process.env.RESEND_API_KEY;

    const service = new MailService();
    const sendSpy = jest.spyOn(service, 'send').mockResolvedValue({
      id: 're_changed_1',
      driver: 'resend',
    });

    const changedAt = new Date('2026-12-31T15:30:00.000Z');
    const result = await service.sendPasswordChangedEmail({
      to: 'maria@example.com',
      userName: 'Maria',
      changedAt,
      loginUrl: 'https://app.example.com/login',
      idempotencyKey: 'password-changed/token-1',
    });

    expect(result).toEqual({ id: 're_changed_1', driver: 'resend' });
    expect(sendSpy).toHaveBeenCalledTimes(1);
    const callArg = sendSpy.mock.calls[0][0];
    expect(callArg.to).toBe('maria@example.com');
    expect(callArg.subject).toBe('Sua senha foi alterada - Finanças Familiar');
    expect(callArg.idempotencyKey).toBe('password-changed/token-1');
    expect(callArg.html).toContain('https://app.example.com/login');
    expect(callArg.text).toContain('https://app.example.com/login');
    expect(callArg.tags).toEqual([{ name: 'category', value: 'password-changed' }]);
  });

  it('delegates sendFamilyInvitationEmail with rendered template, idempotencyKey, tag and inline logo', async () => {
    process.env.APP_ENV = 'development';
    process.env.MAIL_DRIVER = 'console';
    delete process.env.RESEND_API_KEY;

    const service = new MailService();
    const providerSendSpy = jest
      .spyOn((service as any).provider, 'send')
      .mockResolvedValue({ id: 're_invite_1', driver: 'resend' });

    const result = await service.sendFamilyInvitationEmail({
      to: 'maria@example.com',
      invitedUserName: 'Maria',
      inviterName: 'João',
      familyName: 'Família Silva',
      role: 'MEMBER',
      acceptUrl: 'https://app.example.com/family',
      idempotencyKey: 'family-invitation/inv-1',
    });

    expect(result).toEqual({ id: 're_invite_1', driver: 'resend' });
    expect(providerSendSpy).toHaveBeenCalledTimes(1);
    const callArg = providerSendSpy.mock.calls[0][0] as any;
    expect(callArg.to).toBe('maria@example.com');
    expect(callArg.subject).toBe(
      'Convite para o grupo familiar Família Silva - Finanças Familiar',
    );
    expect(callArg.idempotencyKey).toBe('family-invitation/inv-1');
    expect(callArg.html).toContain('cid:financas-familiar-logo');
    expect(callArg.html).toContain('Membro');
    expect(callArg.text).toContain('https://app.example.com/family');
    expect(callArg.tags).toEqual([{ name: 'category', value: 'family-invitation' }]);
    expect(callArg.attachments).toHaveLength(1);
    expect(callArg.attachments[0]).toMatchObject({
      filename: 'logo.png',
      contentType: 'image/png',
      contentId: 'financas-familiar-logo',
    });
  });

  it('auto-attaches cached brand logo inline when html references cid:financas-familiar-logo', async () => {
    process.env.APP_ENV = 'development';
    process.env.MAIL_DRIVER = 'console';
    delete process.env.RESEND_API_KEY;

    const service = new MailService();
    const providerSendSpy = jest
      .spyOn((service as any).provider, 'send')
      .mockResolvedValue({ id: 'console-logo', driver: 'console' });

    await service.send({
      to: 'dev@example.com',
      subject: 'Com Logo',
      html: '<img src="cid:financas-familiar-logo" alt="Finanças Familiar" />',
      text: 'Com Logo',
    });

    expect(providerSendSpy).toHaveBeenCalledTimes(1);
    const withLogo = providerSendSpy.mock.calls[0][0] as any;
    expect(withLogo.attachments).toHaveLength(1);
    expect(withLogo.attachments[0]).toMatchObject({
      filename: 'logo.png',
      contentType: 'image/png',
      contentId: 'financas-familiar-logo',
    });
    expect(Buffer.isBuffer(withLogo.attachments[0].content)).toBe(true);
    expect(withLogo.attachments[0].content.length).toBeGreaterThan(0);

    // Does not duplicate when caller already provides the same contentId
    const customBuf = Buffer.from('custom');
    await service.send({
      to: 'dev@example.com',
      subject: 'Logo Custom',
      html: '<img src="cid:financas-familiar-logo" />',
      text: 'Logo Custom',
      attachments: [
        {
          filename: 'custom.png',
          content: customBuf,
          contentType: 'image/png',
          contentId: 'financas-familiar-logo',
        },
      ],
    });
    const deduped = providerSendSpy.mock.calls[1][0] as any;
    expect(deduped.attachments).toHaveLength(1);
    expect(deduped.attachments[0].filename).toBe('custom.png');

    // Does not attach when html does not reference cid:financas-familiar-logo
    await service.send({
      to: 'dev@example.com',
      subject: 'Sem Logo',
      html: '<p>Sem imagem</p>',
      text: 'Sem imagem',
    });
    const withoutLogo = providerSendSpy.mock.calls[2][0] as any;
    expect(withoutLogo.attachments).toBeUndefined();
  });

  it('registers MailModule as @Global() and imports it in AppModule', () => {
    const isGlobal = Reflect.getMetadata('__module:global__', MailModule);
    const exportsList = Reflect.getMetadata('exports', MailModule);
    const appImports = Reflect.getMetadata('imports', AppModule);

    expect(isGlobal).toBe(true);
    expect(exportsList).toContain(MailService);
    expect(appImports).toContain(MailModule);
  });
});
