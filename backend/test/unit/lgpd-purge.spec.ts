import { Prisma } from '@prisma/client';
import { runLgpdPurge } from '../../prisma/lgpd-purge';

describe('runLgpdPurge', () => {
  let mockPrisma: any;

  beforeEach(() => {
    mockPrisma = {
      auditLog: {
        updateMany: jest.fn().mockResolvedValue({ count: 5 }),
      },
      revokedToken: {
        deleteMany: jest.fn().mockResolvedValue({ count: 2 }),
      },
      passwordResetToken: {
        deleteMany: jest.fn().mockResolvedValue({ count: 3 }),
      },
      transaction: {
        deleteMany: jest.fn().mockResolvedValue({ count: 4 }),
      },
      goal: {
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      budget: {
        deleteMany: jest.fn().mockResolvedValue({ count: 2 }),
      },
      creditCard: {
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      account: {
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      tag: {
        deleteMany: jest.fn().mockResolvedValue({ count: 3 }),
      },
      category: {
        deleteMany: jest
          .fn()
          .mockResolvedValueOnce({ count: 1 })
          .mockResolvedValueOnce({ count: 2 }),
      },
      person: {
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
  });

  it('deve anonimizar logs antigos, remover tokens expirados e expurgar soft-deletes sem dependências ativas', async () => {
    const now = new Date('2026-12-04T12:00:00.000Z');
    const summary = await runLgpdPurge(mockPrisma, {
      auditRetentionDays: 180,
      softDeleteRetentionDays: 90,
      now,
    });

    expect(summary).toEqual({
      auditLogsAnonymized: 5,
      revokedTokensDeleted: 2,
      passwordResetTokensDeleted: 3,
      purgedSoftDeletes: {
        transactions: 4,
        goals: 1,
        budgets: 2,
        creditCards: 1,
        accounts: 1,
        tags: 3,
        categories: 3,
        people: 1,
      },
    });

    const expectedAuditCutoff = new Date(now.getTime() - 180 * 86400000);
    expect(mockPrisma.auditLog.updateMany).toHaveBeenCalledWith({
      where: {
        createdAt: { lt: expectedAuditCutoff },
        OR: [
          { ipAddress: { not: null } },
          { userAgent: { not: null } },
          { oldData: { not: Prisma.DbNull } },
          { newData: { not: Prisma.DbNull } },
        ],
      },
      data: {
        ipAddress: null,
        userAgent: null,
        oldData: Prisma.DbNull,
        newData: Prisma.DbNull,
      },
    });

    expect(mockPrisma.revokedToken.deleteMany).toHaveBeenCalledWith({
      where: { expiresAt: { lt: now } },
    });

    expect(mockPrisma.passwordResetToken.deleteMany).toHaveBeenCalledWith({
      where: {
        OR: [{ expiresAt: { lt: now } }, { usedAt: { not: null } }],
      },
    });

    const expectedSoftDeleteCutoff = new Date(now.getTime() - 90 * 86400000);
    expect(mockPrisma.account.deleteMany).toHaveBeenCalledWith({
      where: {
        deletedAt: { lt: expectedSoftDeleteCutoff },
        transactions: { none: {} },
        destTransfers: { none: {} },
        recurrences: { none: {} },
        goals: { none: {} },
      },
    });

    expect(mockPrisma.person.deleteMany).toHaveBeenCalledWith({
      where: {
        deletedAt: { lt: expectedSoftDeleteCutoff },
        userId: null,
        transactions: { none: {} },
        transactionSplits: { none: {} },
      },
    });
  });

  it('deve usar prazos padrão (180 e 90 dias) e validar valores inválidos', async () => {
    const summary = await runLgpdPurge(mockPrisma);
    expect(summary.auditLogsAnonymized).toBe(5);

    await expect(
      runLgpdPurge(mockPrisma, { auditRetentionDays: 0 }),
    ).rejects.toThrow('Os prazos de retenção devem ser maiores ou iguais a 1 dia');
  });
});
