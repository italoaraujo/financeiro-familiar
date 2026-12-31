import { Prisma, PrismaClient } from '@prisma/client';

export interface LgpdPurgeOptions {
  auditRetentionDays?: number;
  softDeleteRetentionDays?: number;
  now?: Date;
}

export interface LgpdPurgeSummary {
  auditLogsAnonymized: number;
  revokedTokensDeleted: number;
  passwordResetTokensDeleted: number;
  purgedSoftDeletes: {
    transactions: number;
    goals: number;
    budgets: number;
    creditCards: number;
    accounts: number;
    tags: number;
    categories: number;
    people: number;
  };
}

/**
 * Executa a política de retenção e expurgo LGPD de forma idempotente:
 * 1. Anonimiza PII em AuditLog anteriores a auditRetentionDays.
 * 2. Remove RevokedToken expirados e PasswordResetToken expirados ou já utilizados.
 * 3. Expurga registros com soft-delete anterior a softDeleteRetentionDays sem dependências ativas.
 */
export async function runLgpdPurge(
  prisma: Pick<
    PrismaClient,
    | 'auditLog'
    | 'revokedToken'
    | 'passwordResetToken'
    | 'transaction'
    | 'goal'
    | 'budget'
    | 'creditCard'
    | 'account'
    | 'tag'
    | 'category'
    | 'person'
  >,
  options: LgpdPurgeOptions = {},
): Promise<LgpdPurgeSummary> {
  const auditRetentionDays =
    options.auditRetentionDays ?? (Number(process.env.LGPD_AUDIT_RETENTION_DAYS) || 180);
  const softDeleteRetentionDays =
    options.softDeleteRetentionDays ?? (Number(process.env.LGPD_SOFT_DELETE_RETENTION_DAYS) || 90);

  if (
    !Number.isFinite(auditRetentionDays) ||
    auditRetentionDays < 1 ||
    !Number.isFinite(softDeleteRetentionDays) ||
    softDeleteRetentionDays < 1
  ) {
    throw new Error('Os prazos de retenção devem ser maiores ou iguais a 1 dia');
  }

  const now = options.now ?? new Date();
  const auditCutoff = new Date(now.getTime() - auditRetentionDays * 24 * 60 * 60 * 1000);
  const softDeleteCutoff = new Date(now.getTime() - softDeleteRetentionDays * 24 * 60 * 60 * 1000);

  const auditResult = await prisma.auditLog.updateMany({
    where: {
      createdAt: { lt: auditCutoff },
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

  const revokedResult = await prisma.revokedToken.deleteMany({
    where: { expiresAt: { lt: now } },
  });

  const passwordResetResult = await prisma.passwordResetToken.deleteMany({
    where: {
      OR: [{ expiresAt: { lt: now } }, { usedAt: { not: null } }],
    },
  });

  const txResult = await prisma.transaction.deleteMany({
    where: { deletedAt: { lt: softDeleteCutoff } },
  });

  const goalResult = await prisma.goal.deleteMany({
    where: { deletedAt: { lt: softDeleteCutoff } },
  });

  const budgetResult = await prisma.budget.deleteMany({
    where: { deletedAt: { lt: softDeleteCutoff } },
  });

  const cardResult = await prisma.creditCard.deleteMany({
    where: {
      deletedAt: { lt: softDeleteCutoff },
      transactions: { none: {} },
    },
  });

  const accountResult = await prisma.account.deleteMany({
    where: {
      deletedAt: { lt: softDeleteCutoff },
      transactions: { none: {} },
      destTransfers: { none: {} },
      recurrences: { none: {} },
      goals: { none: {} },
    },
  });

  const tagResult = await prisma.tag.deleteMany({
    where: { deletedAt: { lt: softDeleteCutoff } },
  });

  const subCatResult = await prisma.category.deleteMany({
    where: {
      deletedAt: { lt: softDeleteCutoff },
      isSystemDefault: false,
      parentId: { not: null },
      transactions: { none: {} },
      recurrences: { none: {} },
      budgets: { none: {} },
    },
  });

  const rootCatResult = await prisma.category.deleteMany({
    where: {
      deletedAt: { lt: softDeleteCutoff },
      isSystemDefault: false,
      parentId: null,
      subcategories: { none: {} },
      transactions: { none: {} },
      recurrences: { none: {} },
      budgets: { none: {} },
    },
  });

  const personResult = await prisma.person.deleteMany({
    where: {
      deletedAt: { lt: softDeleteCutoff },
      userId: null,
      transactions: { none: {} },
      transactionSplits: { none: {} },
    },
  });

  return {
    auditLogsAnonymized: auditResult.count,
    revokedTokensDeleted: revokedResult.count,
    passwordResetTokensDeleted: passwordResetResult.count,
    purgedSoftDeletes: {
      transactions: txResult.count,
      goals: goalResult.count,
      budgets: budgetResult.count,
      creditCards: cardResult.count,
      accounts: accountResult.count,
      tags: tagResult.count,
      categories: subCatResult.count + rootCatResult.count,
      people: personResult.count,
    },
  };
}

if (require.main === module) {
  const prisma = new PrismaClient();
  runLgpdPurge(prisma)
    .then((summary) => {
      console.log('Rotina de expurgo LGPD concluída:', JSON.stringify(summary));
    })
    .catch((err) => {
      console.error('Erro ao executar rotina de expurgo LGPD:', err);
      process.exitCode = 1;
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
