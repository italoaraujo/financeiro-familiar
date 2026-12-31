import { BadRequestException, Logger, ServiceUnavailableException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import {
  INVALID_RESET_TOKEN_MESSAGE,
  PASSWORD_RESET_SUCCESS_MESSAGE,
  PasswordResetService,
  RESET_COOLDOWN_MS,
} from '../../src/modules/auth/password-reset.service';

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

describe('PasswordResetService (PWD-02, PWD-03, PWD-04, PWD-07, PWD-08, PWD-09, PWD-11)', () => {
  let prisma: any;
  let mailService: any;
  let service: PasswordResetService;
  let currentHash: string;
  const originalEnv = { ...process.env };

  const activeUser = {
    id: 'user-1',
    name: 'Maria Silva',
    email: 'maria@example.com',
    anonymizedAt: null,
    tokenVersion: 1,
    passwordHash: '',
  };

  beforeAll(async () => {
    currentHash = await bcrypt.hash('CurrentPass@123', 10);
    activeUser.passwordHash = currentHash;
  });

  beforeEach(() => {
    process.env = { ...originalEnv };
    process.env.FRONTEND_URL = 'https://app.italoaraujo.dev/';

    prisma = {
      $transaction: jest.fn((cb) => cb(prisma)),
      user: {
        findUnique: jest.fn(),
        update: jest.fn().mockResolvedValue({ ...activeUser, tokenVersion: 2 }),
      },
      passwordResetToken: {
        findFirst: jest.fn().mockResolvedValue(null),
        findUnique: jest.fn(),
        create: jest.fn().mockResolvedValue({ id: 'prt-1' }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      mcpApiKey: {
        deleteMany: jest.fn(),
        updateMany: jest.fn(),
      },
    };

    mailService = {
      isEnabled: jest.fn().mockReturnValue(true),
      sendPasswordResetEmail: jest.fn().mockResolvedValue({ id: 're_1', driver: 'resend' }),
      sendPasswordChangedEmail: jest.fn().mockResolvedValue({ id: 're_2', driver: 'resend' }),
    };

    service = new PasswordResetService(prisma, mailService);
    jest.spyOn(Logger.prototype, 'error').mockImplementation();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    jest.restoreAllMocks();
  });

  describe('feature flag disabled (PWD-04)', () => {
    it('throws ServiceUnavailableException on all methods when mailService is disabled', async () => {
      mailService.isEnabled.mockReturnValue(false);

      expect(service.isEnabled()).toBe(false);
      await expect(service.requestPasswordReset('maria@example.com')).rejects.toThrow(
        ServiceUnavailableException,
      );
      await expect(service.validateResetToken('token-1')).rejects.toThrow(
        ServiceUnavailableException,
      );
      await expect(
        service.resetPassword('token-1', 'NewStrong@Password99'),
      ).rejects.toThrow(ServiceUnavailableException);
    });
  });

  describe('resolveFrontendUrl', () => {
    it('prefers FRONTEND_URL, falls back to first ALLOWED_ORIGINS, then localhost:3000', () => {
      process.env.FRONTEND_URL = 'https://financas.example.com///';
      expect(service.resolveFrontendUrl()).toBe('https://financas.example.com');

      delete process.env.FRONTEND_URL;
      process.env.ALLOWED_ORIGINS = 'https://first.example.com/ , https://second.example.com';
      expect(service.resolveFrontendUrl()).toBe('https://first.example.com');

      delete process.env.ALLOWED_ORIGINS;
      expect(service.resolveFrontendUrl()).toBe('http://localhost:3000');
    });
  });

  describe('requestPasswordReset (PWD-02, PWD-03)', () => {
    it('returns neutral message without creating token or sending email for unknown user', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      const result = await service.requestPasswordReset('  UNKNOWN@Example.com ');

      expect(result).toEqual({
        message:
          'Se o e-mail informado estiver cadastrado, você receberá um link para redefinir sua senha em instantes.',
      });
      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { email: 'unknown@example.com' },
      });
      expect(prisma.passwordResetToken.create).not.toHaveBeenCalled();
      expect(mailService.sendPasswordResetEmail).not.toHaveBeenCalled();
    });

    it('returns neutral message for anonymized user', async () => {
      prisma.user.findUnique.mockResolvedValue({
        ...activeUser,
        anonymizedAt: new Date(),
      });

      const result = await service.requestPasswordReset('maria@example.com');

      expect(result).toEqual({
        message:
          'Se o e-mail informado estiver cadastrado, você receberá um link para redefinir sua senha em instantes.',
      });
      expect(prisma.passwordResetToken.create).not.toHaveBeenCalled();
      expect(mailService.sendPasswordResetEmail).not.toHaveBeenCalled();
    });

    it('returns neutral message when user is inside 60s cooldown', async () => {
      prisma.user.findUnique.mockResolvedValue(activeUser);
      prisma.passwordResetToken.findFirst.mockResolvedValue({
        id: 'prt-recent',
        createdAt: new Date(Date.now() - (RESET_COOLDOWN_MS - 5000)),
      });

      const result = await service.requestPasswordReset('maria@example.com');

      expect(result).toEqual({
        message:
          'Se o e-mail informado estiver cadastrado, você receberá um link para redefinir sua senha em instantes.',
      });
      expect(prisma.passwordResetToken.create).not.toHaveBeenCalled();
      expect(mailService.sendPasswordResetEmail).not.toHaveBeenCalled();
    });

    it('invalidates prior unused tokens, stores only SHA-256 hash, truncates IP, and sends email with idempotencyKey', async () => {
      prisma.user.findUnique.mockResolvedValue(activeUser);
      prisma.passwordResetToken.findFirst.mockResolvedValue({
        id: 'prt-old',
        createdAt: new Date(Date.now() - RESET_COOLDOWN_MS - 5000),
      });
      prisma.passwordResetToken.create.mockResolvedValue({ id: 'prt-new' });

      const beforeMs = Date.now();
      const result = await service.requestPasswordReset(
        '  MARIA@example.com  ',
        '2001:0db8:85a3:0000:0000:8a2e:0370:7334-extra-text',
      );
      const afterMs = Date.now();

      expect(result).toEqual({
        message:
          'Se o e-mail informado estiver cadastrado, você receberá um link para redefinir sua senha em instantes.',
      });
      expect(prisma.passwordResetToken.updateMany).toHaveBeenCalledWith({
        where: { userId: 'user-1', usedAt: null },
        data: { usedAt: expect.any(Date) },
      });

      const createArg = prisma.passwordResetToken.create.mock.calls[0][0].data;
      expect(createArg.userId).toBe('user-1');
      expect(createArg.tokenHash).toMatch(/^[0-9a-f]{64}$/);
      expect(createArg.requestedIp).toHaveLength(45);
      expect(createArg.expiresAt).toBeInstanceOf(Date);
      const expectedTtlMs = 30 * 60 * 1000;
      expect(createArg.expiresAt.getTime()).toBeGreaterThanOrEqual(beforeMs + expectedTtlMs);
      expect(createArg.expiresAt.getTime()).toBeLessThanOrEqual(afterMs + expectedTtlMs);

      const emailArg = mailService.sendPasswordResetEmail.mock.calls[0][0];
      expect(emailArg.to).toBe('maria@example.com');
      expect(emailArg.userName).toBe('Maria Silva');
      expect(emailArg.expiresInMinutes).toBe(30);
      expect(emailArg.idempotencyKey).toBe('password-reset/prt-new');

      const match = emailArg.resetUrl.match(
        /^https:\/\/app\.italoaraujo\.dev\/reset-password\?token=([0-9a-f]{64})$/,
      );
      expect(match).not.toBeNull();
      const rawToken = match![1];
      expect(createArg.tokenHash).toBe(sha256(rawToken));
      expect(createArg.tokenHash).not.toBe(rawToken);
    });

    it('returns neutral message even if mail provider fails and logs masked recipient', async () => {
      const errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation();
      prisma.user.findUnique.mockResolvedValue(activeUser);
      mailService.sendPasswordResetEmail.mockRejectedValue(new Error('Resend timeout'));

      const result = await service.requestPasswordReset('maria@example.com');

      expect(result).toEqual({
        message:
          'Se o e-mail informado estiver cadastrado, você receberá um link para redefinir sua senha em instantes.',
      });
      const logged = errorSpy.mock.calls.flat().map(String).join('\n');
      expect(logged).toContain('m***@example.com');
      expect(logged).not.toContain('maria@example.com');
    });
  });

  describe('validateResetToken (PWD-07)', () => {
    it('returns { valid: true } only for unused, unexpired token of active user', async () => {
      const rawToken = 'abc'.repeat(21) + 'a';
      prisma.passwordResetToken.findUnique.mockResolvedValue({
        id: 'prt-1',
        tokenHash: sha256(rawToken),
        usedAt: null,
        expiresAt: new Date(Date.now() + 60_000),
        user: activeUser,
      });

      const result = await service.validateResetToken(rawToken);

      expect(result).toEqual({ valid: true });
      expect(prisma.passwordResetToken.findUnique).toHaveBeenCalledWith({
        where: { tokenHash: sha256(rawToken) },
        include: { user: true },
      });
    });

    it('returns { valid: false } when token is missing, used, expired, or user is anonymized', async () => {
      prisma.passwordResetToken.findUnique.mockResolvedValueOnce(null);
      expect(await service.validateResetToken('missing')).toEqual({ valid: false });

      prisma.passwordResetToken.findUnique.mockResolvedValueOnce({
        id: 'prt-1',
        usedAt: new Date(),
        expiresAt: new Date(Date.now() + 60_000),
        user: activeUser,
      });
      expect(await service.validateResetToken('used')).toEqual({ valid: false });

      prisma.passwordResetToken.findUnique.mockResolvedValueOnce({
        id: 'prt-1',
        usedAt: null,
        expiresAt: new Date(Date.now() - 1000),
        user: activeUser,
      });
      expect(await service.validateResetToken('expired')).toEqual({ valid: false });

      prisma.passwordResetToken.findUnique.mockResolvedValueOnce({
        id: 'prt-1',
        usedAt: null,
        expiresAt: new Date(Date.now() + 60_000),
        user: { ...activeUser, anonymizedAt: new Date() },
      });
      expect(await service.validateResetToken('anon')).toEqual({ valid: false });
    });
  });

  describe('resetPassword (PWD-08, PWD-09, PWD-11)', () => {
    const rawToken = 'f'.repeat(64);
    const validRecord = () => ({
      id: 'prt-1',
      userId: 'user-1',
      tokenHash: sha256(rawToken),
      usedAt: null,
      expiresAt: new Date(Date.now() + 10 * 60_000),
      user: activeUser,
    });

    it('throws BadRequestException for invalid/expired/used token', async () => {
      prisma.passwordResetToken.findUnique.mockResolvedValue(null);

      await expect(
        service.resetPassword(rawToken, 'UltraStrong!Pass99'),
      ).rejects.toThrow(new BadRequestException(INVALID_RESET_TOKEN_MESSAGE));
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('rejects weak password without consuming token', async () => {
      prisma.passwordResetToken.findUnique.mockResolvedValue(validRecord());

      await expect(service.resetPassword(rawToken, 'weak')).rejects.toThrow(
        BadRequestException,
      );
      expect(prisma.passwordResetToken.updateMany).not.toHaveBeenCalled();
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('rejects same password as current without consuming token', async () => {
      prisma.passwordResetToken.findUnique.mockResolvedValue(validRecord());

      await expect(
        service.resetPassword(rawToken, 'CurrentPass@123'),
      ).rejects.toThrow(
        new BadRequestException('A nova senha deve ser diferente da senha atual'),
      );
      expect(prisma.passwordResetToken.updateMany).not.toHaveBeenCalled();
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('throws BadRequestException when atomic consumption loses race (count === 0)', async () => {
      prisma.passwordResetToken.findUnique.mockResolvedValue(validRecord());
      prisma.passwordResetToken.updateMany.mockResolvedValueOnce({ count: 0 });

      await expect(
        service.resetPassword(rawToken, 'UltraStrong!Pass99'),
      ).rejects.toThrow(new BadRequestException(INVALID_RESET_TOKEN_MESSAGE));
      expect(prisma.user.update).not.toHaveBeenCalled();
      expect(mailService.sendPasswordChangedEmail).not.toHaveBeenCalled();
    });

    it('consumes token atomically, invalidates sibling tokens, increments tokenVersion, leaves MCP untouched, and sends confirmation email', async () => {
      prisma.passwordResetToken.findUnique.mockResolvedValue(validRecord());

      const result = await service.resetPassword(rawToken, 'UltraStrong!Pass99');

      expect(result).toEqual({ message: PASSWORD_RESET_SUCCESS_MESSAGE });
      expect(prisma.passwordResetToken.updateMany).toHaveBeenNthCalledWith(1, {
        where: {
          id: 'prt-1',
          usedAt: null,
          expiresAt: { gt: expect.any(Date) },
        },
        data: { usedAt: expect.any(Date) },
      });
      expect(prisma.passwordResetToken.updateMany).toHaveBeenNthCalledWith(2, {
        where: {
          userId: 'user-1',
          id: { not: 'prt-1' },
          usedAt: null,
        },
        data: { usedAt: expect.any(Date) },
      });
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: {
          passwordHash: expect.any(String),
          tokenVersion: { increment: 1 },
        },
      });
      const updatedHash = prisma.user.update.mock.calls[0][0].data.passwordHash;
      expect(await bcrypt.compare('UltraStrong!Pass99', updatedHash)).toBe(true);
      expect(prisma.mcpApiKey.deleteMany).not.toHaveBeenCalled();
      expect(prisma.mcpApiKey.updateMany).not.toHaveBeenCalled();

      expect(mailService.sendPasswordChangedEmail).toHaveBeenCalledWith({
        to: 'maria@example.com',
        userName: 'Maria Silva',
        changedAt: expect.any(Date),
        loginUrl: 'https://app.italoaraujo.dev/login',
        idempotencyKey: 'password-changed/prt-1',
      });
    });

    it('does not roll back or fail when confirmation email throws after commit', async () => {
      const errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation();
      prisma.passwordResetToken.findUnique.mockResolvedValue(validRecord());
      mailService.sendPasswordChangedEmail.mockRejectedValue(new Error('Provider down'));

      const result = await service.resetPassword(rawToken, 'UltraStrong!Pass99');

      expect(result).toEqual({ message: PASSWORD_RESET_SUCCESS_MESSAGE });
      expect(prisma.user.update).toHaveBeenCalledTimes(1);
      const logged = errorSpy.mock.calls.flat().map(String).join('\n');
      expect(logged).toContain('m***@example.com');
      expect(logged).not.toContain('maria@example.com');
    });
  });
});
