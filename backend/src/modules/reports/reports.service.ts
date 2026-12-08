import {
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { Parser } from 'json2csv';
import { InvoiceStatus, Prisma, TransactionStatus, TransactionType } from '@prisma/client';
import { sanitizeCsvField } from '../../common/utils/csv-sanitizer.util';

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  private buildTagFilter(tagId?: string) {
    if (!tagId) return {};
    return {
      tags: {
        some: {
          OR: [
            { tagId },
            { tag: { name: { equals: tagId, mode: 'insensitive' as Prisma.QueryMode } } },
          ],
        },
      },
    };
  }

  async getDashboardSummary(userId: string, familyId?: string, periodMonth?: string, tagId?: string) {
    if (familyId) {
      await this.verifyFamilyAccess(userId, familyId);
    }

    const now = new Date();
    const month = periodMonth || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const [year, m] = month.split('-').map(Number);
    const startDate = new Date(year, m - 1, 1);
    const endDate = new Date(year, m, 0, 23, 59, 59);

    const userOrFamilyFilter = familyId ? { familyId } : { userId, familyId: null };
    const tagFilter = this.buildTagFilter(tagId);

    // 1. Saldo Geral Consolidado (contas não são filtradas por tag)
    const accounts = await this.prisma.account.findMany({
      where: {
        ...userOrFamilyFilter,
        isArchived: false,
        isActive: true,
        deletedAt: null,
      },
    });

    const totalBalance = accounts.reduce(
      (acc, a) => acc.add(a.currentBalance),
      new Prisma.Decimal(0),
    );

    // 2. Receitas do Mês
    const incomeAgg = await this.prisma.transaction.aggregate({
      where: {
        ...userOrFamilyFilter,
        ...tagFilter,
        deletedAt: null,
        type: TransactionType.INCOME,
        status: TransactionStatus.COMPLETED,
        transactionDate: { gte: startDate, lte: endDate },
      },
      _sum: { amount: true },
    });
    const monthlyIncome = incomeAgg._sum.amount || new Prisma.Decimal(0);

    // 3. Despesas do Mês
    const expenseAgg = await this.prisma.transaction.aggregate({
      where: {
        ...userOrFamilyFilter,
        ...tagFilter,
        deletedAt: null,
        type: TransactionType.EXPENSE,
        status: TransactionStatus.COMPLETED,
        transactionDate: { gte: startDate, lte: endDate },
      },
      _sum: { amount: true },
    });
    const monthlyExpense = expenseAgg._sum.amount || new Prisma.Decimal(0);

    // 4. Balanço Líquido
    const netBalance = monthlyIncome.minus(monthlyExpense);

    // 5. Saldo em Metas / Cofrinhos e Patrimônio Total
    const goalsAgg = await this.prisma.goal.aggregate({
      where: {
        ...userOrFamilyFilter,
        deletedAt: null,
      },
      _sum: { currentAmount: true },
    });
    const goalsBalance = goalsAgg._sum.currentAmount || new Prisma.Decimal(0);
    const netWorth = totalBalance.add(goalsBalance);

    // 6. Faturas Abertas / Próximos Vencimentos
    const openInvoices = await this.prisma.creditCardInvoice.findMany({
      where: {
        status: { in: [InvoiceStatus.OPEN, InvoiceStatus.CLOSED, InvoiceStatus.OVERDUE] },
        creditCard: {
          ...userOrFamilyFilter,
          deletedAt: null,
        },
      },
      include: { creditCard: true },
      orderBy: { dueDate: 'asc' },
      take: 5,
    });

    // 7. Últimas Transações Recentes
    const recentTransactions = await this.prisma.transaction.findMany({
      where: {
        ...userOrFamilyFilter,
        ...tagFilter,
        deletedAt: null,
      },
      include: {
        category: true,
        account: true,
        creditCard: true,
        tags: { include: { tag: true } },
      },
      orderBy: { transactionDate: 'desc' },
      take: 5,
    });

    return {
      periodMonth: month,
      totalBalance,
      goalsBalance,
      netWorth,
      monthlyIncome,
      monthlyExpense,
      netBalance,
      openInvoices,
      recentTransactions,
    };
  }

  async getExpensesByCategory(userId: string, familyId?: string, periodMonth?: string, tagId?: string) {
    if (familyId) {
      await this.verifyFamilyAccess(userId, familyId);
    }

    const now = new Date();
    const month = periodMonth || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const [year, m] = month.split('-').map(Number);
    const startDate = new Date(year, m - 1, 1);
    const endDate = new Date(year, m, 0, 23, 59, 59);

    const userOrFamilyFilter = familyId ? { familyId } : { userId, familyId: null };
    const tagFilter = this.buildTagFilter(tagId);

    const transactions = await this.prisma.transaction.findMany({
      where: {
        ...userOrFamilyFilter,
        ...tagFilter,
        deletedAt: null,
        type: TransactionType.EXPENSE,
        status: TransactionStatus.COMPLETED,
        transactionDate: { gte: startDate, lte: endDate },
      },
      include: {
        category: true,
      },
    });

    const categoryMap = new Map<string, { id: string; name: string; color: string; total: Prisma.Decimal }>();

    for (const tx of transactions) {
      const cat = tx.category;
      const catId = cat.id;
      const catName = tx.isPrivate && tx.userId !== userId ? 'Privado' : cat.name;
      const catColor = cat.color || '#64748b';

      if (!categoryMap.has(catId)) {
        categoryMap.set(catId, {
          id: catId,
          name: catName,
          color: catColor,
          total: new Prisma.Decimal(0),
        });
      }

      const item = categoryMap.get(catId)!;
      item.total = item.total.add(tx.amount);
    }

    const totalExpense = Array.from(categoryMap.values()).reduce(
      (acc, item) => acc.add(item.total),
      new Prisma.Decimal(0),
    );

    return Array.from(categoryMap.values()).map((item) => ({
      categoryId: item.id,
      name: item.name,
      color: item.color,
      amount: item.total,
      percentage: totalExpense.gt(0)
        ? Number(item.total.dividedBy(totalExpense).times(100).toFixed(1))
        : 0,
    })).sort((a, b) => b.percentage - a.percentage);
  }

  async getExpensesByTag(userId: string, familyId?: string, periodMonth?: string) {
    if (familyId) {
      await this.verifyFamilyAccess(userId, familyId);
    }

    const now = new Date();
    const month = periodMonth || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const [year, m] = month.split('-').map(Number);
    const startDate = new Date(year, m - 1, 1);
    const endDate = new Date(year, m, 0, 23, 59, 59);

    const userOrFamilyFilter = familyId ? { familyId } : { userId, familyId: null };

    const transactions = await this.prisma.transaction.findMany({
      where: {
        ...userOrFamilyFilter,
        deletedAt: null,
        type: TransactionType.EXPENSE,
        status: TransactionStatus.COMPLETED,
        transactionDate: { gte: startDate, lte: endDate },
        tags: { some: {} },
      },
      include: {
        tags: {
          include: {
            tag: true,
          },
        },
      },
    });

    const tagMap = new Map<string, { id: string; name: string; color: string; total: Prisma.Decimal; count: number }>();

    for (const tx of transactions) {
      const isPrivateHidden = tx.isPrivate && tx.userId !== userId;
      if (isPrivateHidden) continue;

      for (const tt of tx.tags) {
        const tag = tt.tag;
        if (!tagMap.has(tag.id)) {
          tagMap.set(tag.id, {
            id: tag.id,
            name: tag.name,
            color: tag.color || '#64748b',
            total: new Prisma.Decimal(0),
            count: 0,
          });
        }
        const item = tagMap.get(tag.id)!;
        item.total = item.total.add(tx.amount);
        item.count += 1;
      }
    }

    const totalExpense = Array.from(tagMap.values()).reduce(
      (acc, item) => acc.add(item.total),
      new Prisma.Decimal(0),
    );

    return Array.from(tagMap.values())
      .map((item) => ({
        tagId: item.id,
        name: item.name,
        color: item.color,
        amount: item.total,
        count: item.count,
        percentage: totalExpense.gt(0)
          ? Number(item.total.dividedBy(totalExpense).times(100).toFixed(1))
          : 0,
      }))
      .sort((a, b) => b.percentage - a.percentage);
  }

  async getCashFlow(userId: string, familyId?: string, monthsCount: number = 6, tagId?: string) {
    if (familyId) {
      await this.verifyFamilyAccess(userId, familyId);
    }

    const result = [];
    const now = new Date();
    const tagFilter = this.buildTagFilter(tagId);

    for (let i = monthsCount - 1; i >= 0; i--) {
      const date = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const year = date.getFullYear();
      const m = date.getMonth() + 1;
      const monthStr = `${year}-${String(m).padStart(2, '0')}`;

      const startDate = new Date(year, m - 1, 1);
      const endDate = new Date(year, m, 0, 23, 59, 59);

      const userOrFamilyFilter = familyId ? { familyId } : { userId, familyId: null };

      const [incomeAgg, expenseAgg] = await Promise.all([
        this.prisma.transaction.aggregate({
          where: {
            ...userOrFamilyFilter,
            ...tagFilter,
            deletedAt: null,
            type: TransactionType.INCOME,
            status: TransactionStatus.COMPLETED,
            transactionDate: { gte: startDate, lte: endDate },
          },
          _sum: { amount: true },
        }),
        this.prisma.transaction.aggregate({
          where: {
            ...userOrFamilyFilter,
            ...tagFilter,
            deletedAt: null,
            type: TransactionType.EXPENSE,
            status: TransactionStatus.COMPLETED,
            transactionDate: { gte: startDate, lte: endDate },
          },
          _sum: { amount: true },
        }),
      ]);

      const income = incomeAgg._sum.amount || new Prisma.Decimal(0);
      const expense = expenseAgg._sum.amount || new Prisma.Decimal(0);

      result.push({
        month: monthStr,
        income,
        expense,
        net: income.minus(expense),
      });
    }

    return result;
  }

  async exportCsv(userId: string, familyId?: string, startDate?: string, endDate?: string, tagId?: string) {
    if (familyId) {
      await this.verifyFamilyAccess(userId, familyId);
    }

    const tagFilter = this.buildTagFilter(tagId);

    const where: any = {
      ...(familyId ? { familyId } : { userId, familyId: null }),
      ...tagFilter,
      deletedAt: null,
    };

    if (startDate || endDate) {
      where.transactionDate = {};
      if (startDate) where.transactionDate.gte = new Date(startDate);
      if (endDate) where.transactionDate.lte = new Date(endDate);
    }

    const transactions = await this.prisma.transaction.findMany({
      where,
      include: {
        category: true,
        account: true,
        creditCard: true,
        user: true,
        person: true,
        splits: {
          include: {
            person: true,
          },
          orderBy: { createdAt: 'asc' },
        },
        tags: {
          include: {
            tag: true,
          },
        },
      },
      orderBy: { transactionDate: 'desc' },
    });

    const fields = [
      { label: 'ID', value: 'id' },
      { label: 'Data', value: 'date' },
      { label: 'Tipo', value: 'type' },
      { label: 'Descrição', value: 'description' },
      { label: 'Categoria', value: 'category' },
      { label: 'Tags', value: 'tags' },
      { label: 'Conta/Cartão', value: 'paymentSource' },
      { label: 'Pessoas / Rateio', value: 'people' },
      { label: 'Valor (R$)', value: 'amount' },
      { label: 'Status', value: 'status' },
      { label: 'Autor', value: 'author' },
      { label: 'Observações', value: 'notes' },
    ];

    const data = transactions.map((t: any) => {
      const isPrivateHidden = t.isPrivate && t.userId !== userId;
      const tagNames = isPrivateHidden
        ? ''
        : (t.tags || []).map((tt: any) => tt.tag.name).join(', ');

      const peopleText =
        Array.isArray(t.splits) && t.splits.length > 0
          ? t.splits
              .map(
                (s: any) =>
                  `${s.person?.name || 'Pessoa removida'} (R$ ${new Prisma.Decimal(s.amount).toFixed(2)})`,
              )
              .join('; ')
          : t.person?.name || '';

      return {
        id: t.id,
        date: t.transactionDate.toISOString().split('T')[0],
        type: t.type,
        description: isPrivateHidden ? 'Lançamento Privado' : sanitizeCsvField(t.description),
        category: isPrivateHidden ? 'Privado' : sanitizeCsvField(t.category?.name || '-'),
        tags: sanitizeCsvField(tagNames),
        paymentSource: sanitizeCsvField(t.account?.name || t.creditCard?.name || '-'),
        people: sanitizeCsvField(peopleText),
        amount: Number(t.amount.toString()),
        status: t.status,
        author: sanitizeCsvField(t.user?.name || ''),
        notes: isPrivateHidden ? '' : sanitizeCsvField(t.notes || ''),
      };
    });

    const parser = new Parser({ fields });
    return parser.parse(data);
  }

  private async verifyFamilyAccess(userId: string, familyId: string) {
    const member = await this.prisma.familyMember.findUnique({
      where: {
        familyId_userId: { familyId, userId },
      },
    });

    if (!member) {
      throw new ForbiddenException('Acesso negado ao grupo familiar');
    }
  }
}
