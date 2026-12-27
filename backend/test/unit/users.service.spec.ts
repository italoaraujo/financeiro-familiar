import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { Prisma } from '@prisma/client';
import { UsersService } from '../../src/modules/users/users.service';
import { PrismaService } from '../../src/prisma/prisma.service';

describe('UsersService (LGPD Rights)', () => {
  let service: UsersService;
  let prisma: any;
  let passwordHash: string;

  const baseUser = {
    id: 'user-1',
    name: 'Maria Silva',
    email: 'maria@email.com',
    avatarUrl: null,
    privacyAcceptedAt: new Date('2026-12-01T10:00:00.000Z'),
    anonymizedAt: null,
    createdAt: new Date('2026-12-01T10:00:00.000Z'),
    updatedAt: new Date('2026-12-01T10:00:00.000Z'),
    memberships: [
      {
        role: 'MEMBER',
        joinedAt: new Date('2026-12-02T10:00:00.000Z'),
        family: { id: 'fam-shared', name: 'Família Compartilhada', description: 'Casa' },
      },
    ],
  };

  beforeAll(async () => {
    passwordHash = await bcrypt.hash('CurrentPass@123', 10);
  });

  beforeEach(async () => {
    prisma = {
      $transaction: jest.fn((cb) => cb(prisma)),
      user: {
        create: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
      },
      family: {
        findMany: jest.fn().mockResolvedValue([]),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      familyMember: {
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      familyInvitation: {
        findMany: jest.fn().mockResolvedValue([]),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      person: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      account: {
        findMany: jest.fn().mockResolvedValue([]),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      creditCard: {
        findMany: jest.fn().mockResolvedValue([]),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      category: {
        findMany: jest.fn().mockResolvedValue([]),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      transaction: {
        findMany: jest.fn().mockResolvedValue([]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      recurrence: {
        findMany: jest.fn().mockResolvedValue([]),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      budget: {
        findMany: jest.fn().mockResolvedValue([]),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      goal: {
        findMany: jest.fn().mockResolvedValue([]),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      tag: {
        findMany: jest.fn().mockResolvedValue([]),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      userFavoriteAccount: {
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      userFavoriteCreditCard: {
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      mcpApiKey: {
        findMany: jest.fn().mockResolvedValue([]),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      oAuthAuthorizationCode: {
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      oAuthConnection: {
        findMany: jest.fn().mockResolvedValue([]),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      auditLog: {
        findMany: jest.fn().mockResolvedValue([]),
        updateMany: jest.fn().mockResolvedValue({ count: 2 }),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();

    service = module.get<UsersService>(UsersService);
  });

  describe('getProfile', () => {
    it('deve retornar perfil sanitizado sem passwordHash', async () => {
      prisma.user.findUnique.mockResolvedValue({ ...baseUser, passwordHash });

      const profile = await service.getProfile('user-1');

      expect(profile.id).toBe('user-1');
      expect(profile.email).toBe('maria@email.com');
      expect((profile as any).passwordHash).toBeUndefined();
      expect(profile.memberships).toHaveLength(1);
    });

    it('deve lançar NotFoundException se usuário não existir ou estiver anonimizado', async () => {
      prisma.user.findUnique.mockResolvedValue({ ...baseUser, passwordHash, anonymizedAt: new Date() });

      await expect(service.getProfile('user-1')).rejects.toThrow(NotFoundException);
    });
  });

  describe('updateProfile', () => {
    it('deve atualizar nome e sincronizar Person vinculada sem exigir senha atual', async () => {
      prisma.user.findUnique.mockResolvedValue({ ...baseUser, passwordHash });
      prisma.user.update.mockResolvedValue({
        ...baseUser,
        name: 'Maria Oliveira',
        passwordHash,
      });

      const updated = await service.updateProfile('user-1', {
        name: 'Maria Oliveira',
        email: 'MARIA@email.com',
      });

      expect(updated.name).toBe('Maria Oliveira');
      expect((updated as any).passwordHash).toBeUndefined();
      expect(prisma.person.updateMany).toHaveBeenCalledWith({
        where: { userId: 'user-1', deletedAt: null },
        data: { name: 'Maria Oliveira' },
      });
    });

    it('deve exigir currentPassword ao alterar o e-mail', async () => {
      prisma.user.findUnique.mockResolvedValue({ ...baseUser, passwordHash });

      await expect(
        service.updateProfile('user-1', { email: 'novo@email.com' }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.updateProfile('user-1', {
          email: 'novo@email.com',
          currentPassword: 'WrongPassword@123',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('deve lançar ConflictException quando novo e-mail já pertence a outro usuário', async () => {
      prisma.user.findUnique
        .mockResolvedValueOnce({ ...baseUser, passwordHash })
        .mockResolvedValueOnce({ id: 'user-2', email: 'emuso@email.com' });

      await expect(
        service.updateProfile('user-1', {
          email: 'emuso@email.com',
          currentPassword: 'CurrentPass@123',
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('deve atualizar e-mail quando senha atual for válida e e-mail estiver disponível', async () => {
      prisma.user.findUnique
        .mockResolvedValueOnce({ ...baseUser, passwordHash })
        .mockResolvedValueOnce(null);
      prisma.user.update.mockResolvedValue({
        ...baseUser,
        email: 'novo@email.com',
        passwordHash,
      });

      const updated = await service.updateProfile('user-1', {
        email: 'NOVO@email.com',
        currentPassword: 'CurrentPass@123',
      });

      expect(updated.email).toBe('novo@email.com');
      expect(prisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ email: 'novo@email.com' }),
        }),
      );
    });
  });

  describe('changePassword', () => {
    it('deve alterar a senha quando senha atual e nova senha atenderem à política', async () => {
      prisma.user.findUnique.mockResolvedValue({ ...baseUser, passwordHash });
      prisma.user.update.mockResolvedValue({ ...baseUser, passwordHash: 'new-hash' });

      await service.changePassword('user-1', {
        currentPassword: 'CurrentPass@123',
        newPassword: 'UltraStrong!Password99',
      });

      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: { passwordHash: expect.any(String) },
      });
    });

    it('deve rejeitar com BadRequestException se currentPassword estiver incorreta', async () => {
      prisma.user.findUnique.mockResolvedValue({ ...baseUser, passwordHash });

      await expect(
        service.changePassword('user-1', {
          currentPassword: 'WrongPass@123',
          newPassword: 'UltraStrong!Password99',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('deve rejeitar se newPassword for igual ao nome ou e-mail do usuário ou igual à atual', async () => {
      prisma.user.findUnique.mockResolvedValue({ ...baseUser, passwordHash });

      await expect(
        service.changePassword('user-1', {
          currentPassword: 'CurrentPass@123',
          newPassword: 'Maria Silva',
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.changePassword('user-1', {
          currentPassword: 'CurrentPass@123',
          newPassword: 'CurrentPass@123',
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('exportUserData', () => {
    it('deve exportar pacote JSON estruturado sem passwordHash e sem transações privadas de terceiros', async () => {
      prisma.user.findUnique.mockResolvedValue({ ...baseUser, passwordHash });
      prisma.account.findMany.mockResolvedValue([{ id: 'acc-1', name: 'Nubank' }]);
      prisma.transaction.findMany
        .mockResolvedValueOnce([{ id: 'tx-personal', description: 'Mercado' }])
        .mockResolvedValueOnce([{ id: 'tx-shared', description: 'Aluguel' }]);
      prisma.auditLog.findMany.mockResolvedValue([{ id: 'log-1', action: 'CREATE' }]);
      prisma.mcpApiKey.findMany.mockResolvedValue([
        {
          id: 'key-1',
          name: 'Cursor Local',
          tokenPrefix: 'fm_12345678',
          permission: 'READ',
          scopeMode: 'ALL',
          familyId: null,
          lastUsedAt: null,
          expiresAt: null,
          revokedAt: null,
          createdAt: new Date('2026-12-01T10:00:00.000Z'),
        },
      ]);
      prisma.oAuthConnection.findMany.mockResolvedValue([
        {
          id: 'conn-1',
          clientId: 'client-1',
          permission: 'READ',
          scopeMode: 'ALL',
          scope: 'mcp:read',
          client: { clientId: 'client-1', clientName: 'Claude Web' },
        },
      ]);

      const bundle = await service.exportUserData('user-1');

      expect(bundle.formatVersion).toBe('1.0');
      expect(bundle.profile.email).toBe('maria@email.com');
      expect((bundle.profile as any).passwordHash).toBeUndefined();
      expect(bundle.personalData.accounts).toEqual([{ id: 'acc-1', name: 'Nubank' }]);
      expect(bundle.personalData.transactions).toEqual([{ id: 'tx-personal', description: 'Mercado' }]);
      expect(bundle.personalData.mcpApiKeys).toHaveLength(1);
      expect((bundle.personalData.mcpApiKeys[0] as any).tokenHash).toBeUndefined();
      expect(bundle.personalData.oauthConnections).toHaveLength(1);
      expect((bundle.personalData.oauthConnections[0] as any).tokens).toBeUndefined();
      expect(prisma.mcpApiKey.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { userId: 'user-1' },
          select: expect.not.objectContaining({ tokenHash: true }),
        }),
      );
      expect(bundle.sharedFamilyContributions).toEqual([{ id: 'tx-shared', description: 'Aluguel' }]);
      expect(bundle.auditLogs).toEqual([{ id: 'log-1', action: 'CREATE' }]);

      expect(prisma.transaction.findMany).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          where: { userId: 'user-1', familyId: { not: null } },
        }),
      );
    });
  });

  describe('anonymizeAndDeleteAccount', () => {
    it('deve bloquear com ConflictException se o usuário for OWNER de família com outros membros', async () => {
      prisma.user.findUnique.mockResolvedValue({ ...baseUser, passwordHash });
      prisma.family.findMany.mockResolvedValue([
        {
          id: 'fam-1',
          name: 'Família Principal',
          members: [{ userId: 'user-1' }, { userId: 'user-2' }],
        },
      ]);

      await expect(
        service.anonymizeAndDeleteAccount('user-1', {
          password: 'CurrentPass@123',
          confirmationText: 'EXCLUIR',
        }),
      ).rejects.toThrow(ConflictException);
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('deve rejeitar com BadRequestException quando a senha informada for inválida', async () => {
      prisma.user.findUnique.mockResolvedValue({ ...baseUser, passwordHash });

      await expect(
        service.anonymizeAndDeleteAccount('user-1', {
          password: 'WrongPassword@123',
          confirmationText: 'EXCLUIR',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('deve excluir dados pessoais e famílias solo, sanitizar privadas compartilhadas e anonimizar Person, AuditLog e User', async () => {
      prisma.user.findUnique.mockResolvedValue({ ...baseUser, passwordHash });
      prisma.family.findMany.mockResolvedValue([
        {
          id: 'fam-solo',
          name: 'Grupo Solo',
          members: [{ userId: 'user-1' }],
        },
      ]);

      await service.anonymizeAndDeleteAccount('user-1', {
        password: 'CurrentPass@123',
        confirmationText: 'EXCLUIR',
      });

      expect(prisma.family.deleteMany).toHaveBeenCalledWith({
        where: { id: { in: ['fam-solo'] } },
      });
      expect(prisma.transaction.deleteMany).toHaveBeenCalledWith({
        where: { userId: 'user-1', familyId: null },
      });
      expect(prisma.mcpApiKey.deleteMany).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
      });
      expect(prisma.oAuthAuthorizationCode.deleteMany).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
      });
      expect(prisma.oAuthConnection.deleteMany).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
      });
      expect(prisma.transaction.updateMany).toHaveBeenCalledWith({
        where: { userId: 'user-1', familyId: { not: null }, isPrivate: true },
        data: { description: 'Lançamento Privado (Usuário excluído)', notes: null },
      });
      expect(prisma.person.updateMany).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
        data: { name: 'Usuário excluído', avatarUrl: null, userId: null },
      });
      expect(prisma.auditLog.updateMany).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
        data: {
          userId: null,
          ipAddress: null,
          userAgent: null,
          oldData: Prisma.DbNull,
          newData: Prisma.DbNull,
        },
      });
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: expect.objectContaining({
          name: 'Usuário excluído',
          email: 'deleted_user-1@anonymized.local',
          avatarUrl: null,
          anonymizedAt: expect.any(Date),
        }),
      });
    });
  });
});
