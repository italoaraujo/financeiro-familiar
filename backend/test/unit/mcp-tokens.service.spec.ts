import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { McpTokenPermission, McpTokenScopeMode } from '@prisma/client';
import {
  MAX_ACTIVE_TOKENS_PER_USER,
  McpTokensService,
} from '../../src/modules/mcp/mcp-tokens.service';
import { PrismaService } from '../../src/prisma/prisma.service';

describe('McpTokensService', () => {
  let service: McpTokensService;
  let prisma: any;

  beforeEach(async () => {
    prisma = {
      mcpApiKey: {
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn(),
        update: jest.fn().mockResolvedValue({}),
      },
      familyMember: {
        findUnique: jest.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        McpTokensService,
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();

    service = module.get<McpTokensService>(McpTokensService);
  });

  describe('create', () => {
    it('creates a token with fm_<64 hex>, stores only SHA-256 hash and 11-char prefix, and returns plain token once', async () => {
      prisma.mcpApiKey.create.mockImplementation(async ({ data }: any) => ({
        id: 'tok-1',
        userId: data.userId,
        familyId: data.familyId,
        name: data.name,
        tokenPrefix: data.tokenPrefix,
        permission: data.permission,
        scopeMode: data.scopeMode,
        lastUsedAt: null,
        expiresAt: data.expiresAt,
        revokedAt: null,
        createdAt: new Date('2026-12-26T12:00:00.000Z'),
        family: null,
      }));

      const result = await service.create('user-1', {
        name: '  Cursor Local  ',
        expiresInDays: 30,
      });

      expect(result.token).toMatch(/^fm_[0-9a-f]{64}$/);
      expect(result.tokenPrefix).toBe(result.token.slice(0, 11));
      expect(result.permission).toBe(McpTokenPermission.READ);
      expect(result.scopeMode).toBe(McpTokenScopeMode.ALL);
      expect(result.name).toBe('Cursor Local');
      expect((result as any).tokenHash).toBeUndefined();

      const createArgs = prisma.mcpApiKey.create.mock.calls[0][0];
      expect(createArgs.data.tokenHash).toBe(service.hashToken(result.token));
      expect(createArgs.data.tokenHash).not.toBe(result.token);
      expect(createArgs.data.expiresAt).toBeInstanceOf(Date);
      expect(createArgs.select.tokenHash).toBeUndefined();
    });

    it('rejects creation when user already has 20 active tokens', async () => {
      prisma.mcpApiKey.count.mockResolvedValue(MAX_ACTIVE_TOKENS_PER_USER);

      await expect(
        service.create('user-1', { name: 'Token 21' }),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.mcpApiKey.create).not.toHaveBeenCalled();
    });

    it('rejects FAMILY scope without familyId', async () => {
      await expect(
        service.create('user-1', {
          name: 'Family Token',
          scopeMode: McpTokenScopeMode.FAMILY,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects FAMILY scope when user is not a member of that family', async () => {
      prisma.familyMember.findUnique.mockResolvedValue(null);

      await expect(
        service.create('user-1', {
          name: 'Family Token',
          scopeMode: McpTokenScopeMode.FAMILY,
          familyId: '11111111-1111-4111-8111-111111111111',
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('creates FAMILY-scoped token when user is a member', async () => {
      prisma.familyMember.findUnique.mockResolvedValue({ role: 'MEMBER' });
      prisma.mcpApiKey.create.mockImplementation(async ({ data }: any) => ({
        id: 'tok-fam',
        ...data,
        family: { id: data.familyId, name: 'Casa' },
      }));

      const result = await service.create('user-1', {
        name: 'Família Casa',
        scopeMode: McpTokenScopeMode.FAMILY,
        familyId: '11111111-1111-4111-8111-111111111111',
        permission: McpTokenPermission.READ_WRITE,
      });

      expect(result.scopeMode).toBe(McpTokenScopeMode.FAMILY);
      expect(result.familyId).toBe('11111111-1111-4111-8111-111111111111');
      expect(result.permission).toBe(McpTokenPermission.READ_WRITE);
    });

    it('rejects familyId when scopeMode is ALL or PERSONAL', async () => {
      await expect(
        service.create('user-1', {
          name: 'Bad ALL',
          scopeMode: McpTokenScopeMode.ALL,
          familyId: '11111111-1111-4111-8111-111111111111',
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.create('user-1', {
          name: 'Bad PERSONAL',
          scopeMode: McpTokenScopeMode.PERSONAL,
          familyId: '11111111-1111-4111-8111-111111111111',
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('findAll', () => {
    it('returns tokens ordered by createdAt DESC without tokenHash', async () => {
      const mockList = [{ id: 'tok-1', name: 'A', tokenPrefix: 'fm_12345678' }];
      prisma.mcpApiKey.findMany.mockResolvedValue(mockList);

      const list = await service.findAll('user-1');

      expect(list).toEqual(mockList);
      expect(prisma.mcpApiKey.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { userId: 'user-1' },
          orderBy: { createdAt: 'desc' },
          select: expect.not.objectContaining({ tokenHash: true }),
        }),
      );
    });
  });

  describe('revoke', () => {
    it('throws NotFoundException if token does not exist', async () => {
      prisma.mcpApiKey.findUnique.mockResolvedValue(null);

      await expect(service.revoke('user-1', 'missing')).rejects.toThrow(NotFoundException);
    });

    it('throws ForbiddenException when revoking another user token (BOLA)', async () => {
      prisma.mcpApiKey.findUnique.mockResolvedValue({
        id: 'tok-other',
        userId: 'user-2',
        revokedAt: null,
      });

      await expect(service.revoke('user-1', 'tok-other')).rejects.toThrow(ForbiddenException);
      expect(prisma.mcpApiKey.update).not.toHaveBeenCalled();
    });

    it('sets revokedAt for an active token owned by the user', async () => {
      prisma.mcpApiKey.findUnique.mockResolvedValue({
        id: 'tok-1',
        userId: 'user-1',
        revokedAt: null,
      });
      const revoked = { id: 'tok-1', userId: 'user-1', revokedAt: new Date() };
      prisma.mcpApiKey.update.mockResolvedValue(revoked);

      const result = await service.revoke('user-1', 'tok-1');

      expect(result.revokedAt).toBeInstanceOf(Date);
      expect(prisma.mcpApiKey.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'tok-1' },
          data: { revokedAt: expect.any(Date) },
        }),
      );
    });

    it('returns existing metadata idempotently if already revoked', async () => {
      const existing = { id: 'tok-1', userId: 'user-1', revokedAt: new Date('2026-12-01') };
      prisma.mcpApiKey.findUnique.mockResolvedValue(existing);

      const result = await service.revoke('user-1', 'tok-1');

      expect(result).toBe(existing);
      expect(prisma.mcpApiKey.update).not.toHaveBeenCalled();
    });
  });

  describe('validateBearerToken', () => {
    const validRaw = `fm_${'a'.repeat(64)}`;

    it('rejects missing or malformed tokens', async () => {
      await expect(service.validateBearerToken(undefined)).rejects.toThrow(UnauthorizedException);
      await expect(service.validateBearerToken('invalid-token')).rejects.toThrow(UnauthorizedException);
      await expect(service.validateBearerToken('fm_short')).rejects.toThrow(UnauthorizedException);
    });

    it('rejects unknown, revoked, expired, and anonymized-user tokens', async () => {
      prisma.mcpApiKey.findUnique.mockResolvedValueOnce(null);
      await expect(service.validateBearerToken(validRaw)).rejects.toThrow(UnauthorizedException);

      prisma.mcpApiKey.findUnique.mockResolvedValueOnce({
        id: 'tok-1',
        revokedAt: new Date(),
        user: { id: 'u1', anonymizedAt: null },
      });
      await expect(service.validateBearerToken(validRaw)).rejects.toThrow(UnauthorizedException);

      prisma.mcpApiKey.findUnique.mockResolvedValueOnce({
        id: 'tok-1',
        revokedAt: null,
        expiresAt: new Date(Date.now() - 1000),
        user: { id: 'u1', anonymizedAt: null },
      });
      await expect(service.validateBearerToken(validRaw)).rejects.toThrow(UnauthorizedException);

      // Boundary: expiresAt === now must be rejected
      const fixedNow = new Date('2026-12-26T12:00:00.000Z');
      jest.useFakeTimers().setSystemTime(fixedNow);
      try {
        prisma.mcpApiKey.findUnique.mockResolvedValueOnce({
          id: 'tok-1',
          revokedAt: null,
          expiresAt: fixedNow,
          user: { id: 'u1', anonymizedAt: null },
        });
        await expect(service.validateBearerToken(validRaw)).rejects.toThrow(UnauthorizedException);
      } finally {
        jest.useRealTimers();
      }

      prisma.mcpApiKey.findUnique.mockResolvedValueOnce({
        id: 'tok-1',
        revokedAt: null,
        expiresAt: null,
        user: { id: 'u1', anonymizedAt: new Date() },
      });
      await expect(service.validateBearerToken(validRaw)).rejects.toThrow(UnauthorizedException);
    });

    it('rejects FAMILY token when user was removed from family', async () => {
      prisma.mcpApiKey.findUnique.mockResolvedValue({
        id: 'tok-1',
        userId: 'u1',
        tokenPrefix: 'fm_aaaaaaaa',
        permission: McpTokenPermission.READ,
        scopeMode: McpTokenScopeMode.FAMILY,
        familyId: 'fam-1',
        revokedAt: null,
        expiresAt: null,
        user: { id: 'u1', anonymizedAt: null },
      });
      prisma.familyMember.findUnique.mockResolvedValue(null);

      await expect(service.validateBearerToken(validRaw)).rejects.toThrow(UnauthorizedException);
    });

    it('returns McpAuthContext and ignores transient lastUsedAt update failures', async () => {
      prisma.mcpApiKey.findUnique.mockResolvedValue({
        id: 'tok-1',
        userId: 'u1',
        tokenPrefix: 'fm_aaaaaaaa',
        permission: McpTokenPermission.READ_WRITE,
        scopeMode: McpTokenScopeMode.ALL,
        familyId: null,
        revokedAt: null,
        expiresAt: new Date(Date.now() + 60_000),
        user: { id: 'u1', anonymizedAt: null },
      });
      prisma.mcpApiKey.update.mockRejectedValue(new Error('transient db glitch'));

      const ctx = await service.validateBearerToken(validRaw);

      expect(ctx).toEqual({
        userId: 'u1',
        tokenId: 'tok-1',
        tokenPrefix: 'fm_aaaaaaaa',
        permission: McpTokenPermission.READ_WRITE,
        scopeMode: McpTokenScopeMode.ALL,
        familyId: null,
      });
      expect(prisma.mcpApiKey.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'tok-1' },
          data: { lastUsedAt: expect.any(Date) },
        }),
      );
    });
  });
});
