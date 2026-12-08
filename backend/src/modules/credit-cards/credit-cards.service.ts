import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateCreditCardDto } from './dto/create-credit-card.dto';
import { UpdateCreditCardDto } from './dto/update-credit-card.dto';
import { PayInvoiceDto } from './dto/pay-invoice.dto';
import { FamilyMemberRole, InvoiceStatus, Prisma, TransactionStatus, TransactionType } from '@prisma/client';

@Injectable()
export class CreditCardsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string, dto: CreateCreditCardDto) {
    if (dto.familyId) {
      await this.verifyFamilyAccess(userId, dto.familyId, true);
    }

    if (dto.accountId) {
      await this.validateAccountAccess(userId, dto.accountId, dto.familyId);
    }

    const creditLimit = new Prisma.Decimal(dto.creditLimit);

    const card = await this.prisma.creditCard.create({
      data: {
        userId,
        familyId: dto.familyId || null,
        accountId: dto.accountId || null,
        name: dto.name,
        brand: dto.brand,
        creditLimit,
        closingDay: dto.closingDay,
        dueDay: dto.dueDay,
        color: dto.color,
      },
    });

    // Inicializa a fatura aberta do ciclo vigente
    const now = new Date();
    await this.determineInvoiceForDate(card.id, now);

    return card;
  }

  async findAll(userId: string, familyId?: string, includeArchived: boolean = false) {
    if (familyId) {
      await this.verifyFamilyAccess(userId, familyId);
    }

    await this.syncInvoiceStatuses();
    await this.cleanupOrphanZeroInvoices();

    const activeFilter = includeArchived ? {} : { isActive: true };

    const cards = await this.prisma.creditCard.findMany({
      where: familyId
        ? { familyId, ...activeFilter, deletedAt: null }
        : { userId, familyId: null, ...activeFilter, deletedAt: null },
      include: {
        invoices: {
          orderBy: { referenceMonth: 'asc' },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (cards.length === 0) {
      return [];
    }

    const favorites = await this.prisma.userFavoriteCreditCard.findMany({
      where: {
        userId,
        creditCardId: { in: cards.map((c) => c.id) },
      },
      select: { creditCardId: true },
    });
    const favoriteIds = new Set(favorites.map((f) => f.creditCardId));

    // Calcula limite disponível e injeta favorito para cada cartão
    return cards
      .map((card) => {
        const openAmount = card.invoices
          .filter((inv) => inv.status !== InvoiceStatus.PAID)
          .reduce((acc, inv) => acc.add(inv.totalAmount.minus(inv.paidAmount)), new Prisma.Decimal(0));

        const availableLimit = Prisma.Decimal.max(0, card.creditLimit.minus(openAmount));

        return {
          ...card,
          committedAmount: openAmount,
          availableLimit,
          isFavorite: favoriteIds.has(card.id),
        };
      })
      .sort((a, b) => {
        if (a.isFavorite !== b.isFavorite) {
          return a.isFavorite ? -1 : 1;
        }
        const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return bTime - aTime;
      });
  }

  async findById(userId: string, id: string) {
    await this.syncInvoiceStatuses(id);
    await this.cleanupOrphanZeroInvoices(id);

    const card = await this.prisma.creditCard.findUnique({
      where: { id },
      include: {
        invoices: {
          orderBy: { referenceMonth: 'asc' },
        },
      },
    });

    if (!card || card.deletedAt) {
      throw new NotFoundException('Cartão de crédito não encontrado');
    }

    if (card.userId !== userId && card.familyId) {
      await this.verifyFamilyAccess(userId, card.familyId);
    } else if (card.userId !== userId) {
      throw new ForbiddenException('Acesso negado ao cartão');
    }

    const openAmount = card.invoices
      .filter((inv) => inv.status !== InvoiceStatus.PAID)
      .reduce((acc, inv) => acc.add(inv.totalAmount.minus(inv.paidAmount)), new Prisma.Decimal(0));

    const availableLimit = Prisma.Decimal.max(0, card.creditLimit.minus(openAmount));

    const favorite = await this.prisma.userFavoriteCreditCard.findUnique({
      where: {
        userId_creditCardId: { userId, creditCardId: card.id },
      },
    });

    return {
      ...card,
      committedAmount: openAmount,
      availableLimit,
      isFavorite: Boolean(favorite),
    };
  }

  async update(userId: string, id: string, dto: UpdateCreditCardDto) {
    const card = await this.findById(userId, id);

    if (card.familyId) {
      await this.verifyFamilyAccess(userId, card.familyId, true);
    }

    if (dto.familyId && dto.familyId !== card.familyId) {
      await this.verifyFamilyAccess(userId, dto.familyId, true);
    }

    if (dto.accountId) {
      const targetFamilyId = dto.familyId !== undefined ? dto.familyId : card.familyId;
      await this.validateAccountAccess(userId, dto.accountId, targetFamilyId);
    }

    if (dto.creditLimit !== undefined && dto.creditLimit <= 0) {
      throw new BadRequestException('Limite de crédito deve ser maior que zero');
    }

    if (dto.closingDay !== undefined && (dto.closingDay < 1 || dto.closingDay > 31)) {
      throw new BadRequestException('Dia de fechamento deve estar entre 1 e 31');
    }

    if (dto.dueDay !== undefined && (dto.dueDay < 1 || dto.dueDay > 31)) {
      throw new BadRequestException('Dia de vencimento deve estar entre 1 e 31');
    }

    const effectiveClosingDay = dto.closingDay ?? card.closingDay;
    const effectiveDueDay = dto.dueDay ?? card.dueDay;
    const daysChanged =
      (dto.closingDay !== undefined && dto.closingDay !== card.closingDay) ||
      (dto.dueDay !== undefined && dto.dueDay !== card.dueDay);

    const updated = await this.prisma.creditCard.update({
      where: { id: card.id },
      data: {
        name: dto.name ?? card.name,
        brand: dto.brand !== undefined ? dto.brand : card.brand,
        creditLimit: dto.creditLimit !== undefined ? new Prisma.Decimal(dto.creditLimit) : card.creditLimit,
        closingDay: effectiveClosingDay,
        dueDay: effectiveDueDay,
        color: dto.color !== undefined ? dto.color : card.color,
        accountId: dto.accountId !== undefined ? dto.accountId : card.accountId,
        familyId: dto.familyId !== undefined ? dto.familyId : card.familyId,
        isActive: dto.isActive !== undefined ? dto.isActive : card.isActive,
      },
    });

    if (daysChanged) {
      const openInvoices = await this.prisma.creditCardInvoice.findMany({
        where: {
          creditCardId: card.id,
          status: InvoiceStatus.OPEN,
        },
      });

      for (const inv of openInvoices) {
        const [year, month] = inv.referenceMonth.split('-').map(Number);
        const closingDate = new Date(year, month - 1, Math.min(effectiveClosingDay, 28));
        const dueMonth = effectiveDueDay < effectiveClosingDay ? month : month - 1;
        const dueYear = effectiveDueDay < effectiveClosingDay && month === 12 ? year + 1 : year;
        const dueDate = new Date(dueYear, dueMonth, Math.min(effectiveDueDay, 28));

        await this.prisma.creditCardInvoice.update({
          where: { id: inv.id },
          data: {
            closingDate,
            dueDate,
          },
        });
      }
    }

    return this.findById(userId, id);
  }

  async favorite(userId: string, id: string) {
    const card = await this.findById(userId, id);

    if (card.familyId) {
      await this.verifyFamilyAccess(userId, card.familyId, true);
    }

    if (!card.isActive) {
      throw new BadRequestException('Não é possível favoritar um cartão arquivado');
    }

    await this.prisma.userFavoriteCreditCard.upsert({
      where: {
        userId_creditCardId: { userId, creditCardId: card.id },
      },
      create: { userId, creditCardId: card.id },
      update: {},
    });

    return {
      ...card,
      isFavorite: true,
    };
  }

  async unfavorite(userId: string, id: string) {
    const card = await this.findById(userId, id);

    if (card.familyId) {
      await this.verifyFamilyAccess(userId, card.familyId, true);
    }

    await this.prisma.userFavoriteCreditCard.deleteMany({
      where: { userId, creditCardId: card.id },
    });

    return {
      ...card,
      isFavorite: false,
    };
  }

  async archive(userId: string, id: string) {
    const card = await this.findById(userId, id);

    if (card.familyId) {
      await this.verifyFamilyAccess(userId, card.familyId, true);
    }

    if (!card.isActive) {
      throw new BadRequestException('O cartão de crédito já está arquivado');
    }

    const archived = await this.prisma.$transaction(async (tx) => {
      await tx.userFavoriteCreditCard.deleteMany({
        where: { creditCardId: card.id },
      });

      return tx.creditCard.update({
        where: { id: card.id },
        data: { isActive: false },
      });
    });

    return {
      ...archived,
      isFavorite: false,
    };
  }

  async unarchive(userId: string, id: string) {
    const card = await this.findById(userId, id);

    if (card.familyId) {
      await this.verifyFamilyAccess(userId, card.familyId, true);
    }

    if (card.isActive) {
      throw new BadRequestException('O cartão de crédito não está arquivado');
    }

    const reactivated = await this.prisma.creditCard.update({
      where: { id: card.id },
      data: { isActive: true },
    });

    return {
      ...reactivated,
      isFavorite: false,
    };
  }

  async remove(userId: string, id: string) {
    const card = await this.findById(userId, id);

    const hasTransactions = await this.prisma.transaction.findFirst({
      where: {
        creditCardId: card.id,
        deletedAt: null,
      },
    });

    if (hasTransactions) {
      throw new BadRequestException(
        'Não é possível excluir um cartão que possui lançamentos vinculados. Utilize a opção de desativar o cartão.',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.userFavoriteCreditCard.deleteMany({
        where: { creditCardId: card.id },
      });

      await tx.creditCard.update({
        where: { id: card.id },
        data: { deletedAt: new Date(), isActive: false },
      });
    });

    return { message: 'Cartão de crédito removido com sucesso' };
  }

  async getOrCreateInvoice(creditCardId: string, referenceMonth: string) {
    let invoice = await this.prisma.creditCardInvoice.findUnique({
      where: {
        creditCardId_referenceMonth: {
          creditCardId,
          referenceMonth,
        },
      },
    });

    const now = new Date();
    const todayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

    if (invoice && invoice.status === InvoiceStatus.OPEN && invoice.closingDate <= todayEnd) {
      invoice = await this.prisma.creditCardInvoice.update({
        where: { id: invoice.id },
        data: { status: InvoiceStatus.CLOSED },
      });
    }

    if (!invoice) {
      const card = await this.prisma.creditCard.findUnique({
        where: { id: creditCardId },
      });

      if (!card) {
        throw new NotFoundException('Cartão não encontrado para gerar fatura');
      }

      const [year, month] = referenceMonth.split('-').map(Number);
      const daysInMonth = new Date(year, month, 0).getDate();
      const effectiveClosingDay = Math.min(card.closingDay, daysInMonth);
      const closingDate = new Date(year, month - 1, effectiveClosingDay, 12, 0, 0);

      const dueMonth = card.dueDay < card.closingDay ? month : month - 1;
      const dueYear = card.dueDay < card.closingDay && month === 12 ? year + 1 : year;
      const daysInDueMonth = new Date(dueYear, dueMonth + 1, 0).getDate();
      const effectiveDueDay = Math.min(card.dueDay, daysInDueMonth);
      const dueDate = new Date(dueYear, dueMonth, effectiveDueDay, 12, 0, 0);

      const isPastClosing = closingDate <= todayEnd;

      invoice = await this.prisma.creditCardInvoice.create({
        data: {
          creditCardId,
          referenceMonth,
          closingDate,
          dueDate,
          status: isPastClosing ? InvoiceStatus.CLOSED : InvoiceStatus.OPEN,
          totalAmount: new Prisma.Decimal(0),
          paidAmount: new Prisma.Decimal(0),
        },
      });
    }

    return invoice;
  }

  async determineInvoiceForDate(creditCardId: string, transactionDate: Date | string) {
    await this.syncInvoiceStatuses(creditCardId);

    const card = await this.prisma.creditCard.findUnique({
      where: { id: creditCardId },
    });

    if (!card) {
      throw new NotFoundException('Cartão de crédito não encontrado');
    }

    let day: number, month: number, year: number;
    if (typeof transactionDate === 'string') {
      const parts = transactionDate.split('T')[0].split('-').map(Number);
      if (parts.length === 3 && !isNaN(parts[0]) && !isNaN(parts[1]) && !isNaN(parts[2])) {
        year = parts[0];
        month = parts[1];
        day = parts[2];
      } else {
        const tDate = new Date(transactionDate);
        day = tDate.getDate();
        month = tDate.getMonth() + 1;
        year = tDate.getFullYear();
      }
    } else {
      const tDate = new Date(transactionDate);
      day = tDate.getDate();
      month = tDate.getMonth() + 1;
      year = tDate.getFullYear();
    }

    // Se o dia da compra for igual ou após o dia de fechamento, entra na fatura do mês seguinte
    if (day >= card.closingDay) {
      month += 1;
      if (month > 12) {
        month = 1;
        year += 1;
      }
    }

    let refMonth = `${year}-${String(month).padStart(2, '0')}`;
    const invoice = await this.getOrCreateInvoice(creditCardId, refMonth);

    if (invoice.status === InvoiceStatus.PAID) {
      throw new BadRequestException(
        `Não é possível adicionar lançamentos na fatura ${refMonth} porque ela já foi totalmente paga`,
      );
    }

    return invoice;
  }

  async payInvoice(userId: string, invoiceId: string, dto: PayInvoiceDto) {
    return this.prisma.$transaction(async (tx) => {
      const invoice = await tx.creditCardInvoice.findUnique({
        where: { id: invoiceId },
        include: { creditCard: true },
      });

      if (!invoice) {
        throw new NotFoundException('Fatura não encontrada');
      }

      if (invoice.creditCard.userId !== userId && invoice.creditCard.familyId) {
        await this.verifyFamilyAccess(userId, invoice.creditCard.familyId, true);
      } else if (invoice.creditCard.userId !== userId) {
        throw new ForbiddenException('Acesso negado à fatura informada');
      }

      if (invoice.status === InvoiceStatus.PAID) {
        throw new BadRequestException('Esta fatura já foi totalmente paga');
      }

      const paymentAccount = await tx.account.findUnique({
        where: { id: dto.accountId },
      });

      if (!paymentAccount || paymentAccount.deletedAt) {
        throw new NotFoundException('Conta bancária de pagamento não encontrada');
      }

      if (paymentAccount.userId !== userId && paymentAccount.familyId) {
        await this.verifyFamilyAccess(userId, paymentAccount.familyId, true);
      } else if (paymentAccount.userId !== userId) {
        throw new ForbiddenException('Você não tem permissão para debitar desta conta bancária');
      }

      const remainingAmount = invoice.totalAmount.minus(invoice.paidAmount);

      if (remainingAmount.lte(0)) {
        throw new BadRequestException('Esta fatura já foi totalmente paga');
      }

      const amountToPay =
        dto.amount !== undefined && dto.amount !== null
          ? new Prisma.Decimal(dto.amount)
          : remainingAmount;

      if (amountToPay.lte(0)) {
        throw new BadRequestException('Valor do pagamento deve ser maior que zero');
      }

      if (amountToPay.gt(remainingAmount)) {
        throw new BadRequestException(
          `Valor do pagamento (R$ ${amountToPay.toFixed(2)}) não pode exceder o valor restante da fatura (R$ ${remainingAmount.toFixed(2)})`,
        );
      }

      const paymentDateTime = this.parsePaymentDate(dto.paymentDate, dto.paymentTime);
      const newPaidAmount = invoice.paidAmount.add(amountToPay);
      const isFullPayment = newPaidAmount.gte(invoice.totalAmount);

      const partialStatus = invoice.status === InvoiceStatus.CLOSED ? InvoiceStatus.CLOSED : InvoiceStatus.OPEN;

      // Atualiza status da fatura
      const updatedInvoice = await tx.creditCardInvoice.update({
        where: { id: invoice.id },
        data: {
          paidAmount: newPaidAmount,
          status: isFullPayment ? InvoiceStatus.PAID : partialStatus,
          paidAt: isFullPayment ? paymentDateTime : null,
        },
      });

      // Busca ou cria categoria padrão de pagamento de fatura
      let invoiceCat = await tx.category.findFirst({
        where: { name: 'Pagamento de Fatura' },
      });

      if (!invoiceCat) {
        invoiceCat = await tx.category.create({
          data: {
            name: 'Pagamento de Fatura',
            type: TransactionType.EXPENSE,
            icon: 'CreditCard',
            color: '#6366f1',
            isSystemDefault: true,
          },
        });
      }

      // Cria a despesa na conta bancária
      await tx.transaction.create({
        data: {
          userId,
          familyId: invoice.creditCard.familyId,
          accountId: paymentAccount.id,
          paidInvoiceId: invoice.id,
          categoryId: invoiceCat.id,
          type: TransactionType.EXPENSE,
          amount: amountToPay,
          description: `Pagamento de Fatura ${invoice.creditCard.name} (${invoice.referenceMonth})`,
          transactionDate: paymentDateTime,
          status: TransactionStatus.COMPLETED,
        },
      });

      // Debita do saldo da conta bancária
      await tx.account.update({
        where: { id: paymentAccount.id },
        data: {
          currentBalance: {
            decrement: amountToPay,
          },
        },
      });

      return updatedInvoice;
    });
  }

  async getInvoiceDetails(userId: string, invoiceId: string) {
    await this.syncInvoiceStatuses();

    const invoice = await this.prisma.creditCardInvoice.findUnique({
      where: { id: invoiceId },
      include: {
        creditCard: true,
        transactions: {
          where: {
            deletedAt: null,
          },
          include: {
            category: true,
            person: {
              select: { id: true, name: true, color: true, avatarUrl: true },
            },
            splits: {
              include: {
                person: {
                  select: { id: true, name: true, color: true, avatarUrl: true },
                },
              },
              orderBy: { createdAt: 'asc' },
            },
          },
          orderBy: { transactionDate: 'desc' },
        },
        paymentTransactions: {
          where: {
            deletedAt: null,
          },
          select: {
            id: true,
            amount: true,
            transactionDate: true,
            description: true,
            account: {
              select: { id: true, name: true },
            },
          },
          orderBy: { transactionDate: 'desc' },
        },
      },
    });

    if (!invoice) {
      throw new NotFoundException('Fatura não encontrada');
    }

    if (invoice.creditCard.userId !== userId && invoice.creditCard.familyId) {
      await this.verifyFamilyAccess(userId, invoice.creditCard.familyId, false);
    } else if (invoice.creditCard.userId !== userId) {
      throw new ForbiddenException('Acesso negado à fatura');
    }

    const breakdownMap = new Map<string, {
      personId: string | null;
      name: string;
      color: string;
      totalAmount: Prisma.Decimal;
      count: number;
    }>();

    for (const tx of invoice.transactions as any[]) {
      if (Array.isArray(tx.splits) && tx.splits.length > 0) {
        for (const split of tx.splits) {
          const key = split.personId;
          const current = breakdownMap.get(key) || {
            personId: split.personId,
            name: split.person?.name || 'Pessoa removida',
            color: split.person?.color || '#64748b',
            totalAmount: new Prisma.Decimal(0),
            count: 0,
          };
          current.totalAmount = current.totalAmount.add(new Prisma.Decimal(split.amount));
          current.count += 1;
          breakdownMap.set(key, current);
        }
        continue;
      }

      const key = tx.personId || 'unassigned';
      const current = breakdownMap.get(key) || {
        personId: tx.personId,
        name: tx.person?.name || 'Titular / Não atribuído',
        color: tx.person?.color || '#64748b',
        totalAmount: new Prisma.Decimal(0),
        count: 0,
      };

      current.totalAmount = current.totalAmount.add(new Prisma.Decimal(tx.amount));
      current.count += 1;
      breakdownMap.set(key, current);
    }

    const personBreakdown = Array.from(breakdownMap.values()).map((item) => ({
      ...item,
      totalAmount: item.totalAmount.toNumber(),
      total: item.totalAmount.toNumber(),
      personName: item.name,
      personColor: item.color,
    }));

    const totalAmountDecimal =
      invoice.totalAmount instanceof Prisma.Decimal
        ? invoice.totalAmount
        : new Prisma.Decimal(invoice.totalAmount || 0);
    const paidAmountDecimal =
      invoice.paidAmount instanceof Prisma.Decimal
        ? invoice.paidAmount
        : new Prisma.Decimal(invoice.paidAmount || 0);
    const rawRemaining = totalAmountDecimal.minus(paidAmountDecimal);
    const remainingAmount = rawRemaining.lt(0) ? new Prisma.Decimal(0) : rawRemaining;

    const payments = ((invoice as any).paymentTransactions || []).map((pt: any) => ({
      id: pt.id,
      amount: Number(pt.amount),
      paymentDate: pt.transactionDate,
      accountName: pt.account?.name || null,
      description: pt.description,
    }));

    const normalizedTransactions = (invoice.transactions as any[]).map((tx) => ({
      ...tx,
      splits: Array.isArray(tx.splits)
        ? tx.splits.map((s: any) => ({
            ...s,
            amount: Number(s.amount),
            percentage: s.percentage != null ? Number(s.percentage) : null,
          }))
        : [],
    }));

    return {
      ...invoice,
      transactions: normalizedTransactions,
      remainingAmount: remainingAmount.toNumber(),
      payments,
      personBreakdown,
      personTotals: personBreakdown,
    };
  }

  private async verifyFamilyAccess(userId: string, familyId: string, isMutation: boolean = false) {
    const member = await this.prisma.familyMember.findUnique({
      where: {
        familyId_userId: { familyId, userId },
      },
    });

    if (!member) {
      throw new ForbiddenException('Acesso negado à família especificada');
    }

    if (isMutation && member.role === FamilyMemberRole.VIEWER) {
      throw new ForbiddenException(
        'Membros com perfil de apenas visualização não podem realizar alterações',
      );
    }

    return member;
  }

  async syncInvoiceStatuses(creditCardId?: string): Promise<void> {
    const today = new Date();
    const endOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23, 59, 59, 999);

    await this.prisma.creditCardInvoice.updateMany({
      where: {
        ...(creditCardId ? { creditCardId } : {}),
        status: InvoiceStatus.OPEN,
        closingDate: {
          lte: endOfToday,
        },
      },
      data: {
        status: InvoiceStatus.CLOSED,
      },
    });
  }

  async cleanupOrphanZeroInvoices(creditCardId?: string): Promise<void> {
    try {
      let cardIds: string[] = [];
      if (creditCardId) {
        cardIds = [creditCardId];
      } else {
        const cards = await this.prisma.creditCard.findMany({
          where: { deletedAt: null },
          select: { id: true },
        });
        cardIds = Array.isArray(cards) ? cards.map((c) => c.id) : [];
      }

      for (const id of cardIds) {
        const card = await this.prisma.creditCard.findUnique({
          where: { id },
          select: { id: true, closingDay: true },
        });

        if (!card) {
          continue;
        }

        const now = new Date();
        const day = now.getDate();
        let month = now.getMonth() + 1;
        let year = now.getFullYear();
        if (day >= card.closingDay) {
          month += 1;
          if (month > 12) {
            month = 1;
            year += 1;
          }
        }
        const currentCycleRefMonth = `${year}-${String(month).padStart(2, '0')}`;

        const invoices = await this.prisma.creditCardInvoice.findMany({
          where: { creditCardId: id },
          include: {
            transactions: {
              where: { deletedAt: null },
              select: { id: true },
            },
          },
          orderBy: { referenceMonth: 'asc' },
        });

        if (!Array.isArray(invoices) || invoices.length === 0) {
          continue;
        }

        const validInvoices = invoices.filter(
          (inv) =>
            (inv.transactions && inv.transactions.length > 0) ||
            new Prisma.Decimal(inv.totalAmount || 0).gt(0) ||
            new Prisma.Decimal(inv.paidAmount || 0).gt(0) ||
            inv.status === InvoiceStatus.PAID,
        );

        if (validInvoices.length > 0) {
          const firstValidMonth = validInvoices[0].referenceMonth;
          const lastValidMonth = validInvoices[validInvoices.length - 1].referenceMonth;
          const maxPreserveMonth = lastValidMonth > currentCycleRefMonth ? lastValidMonth : currentCycleRefMonth;

          const orphanIds = invoices
            .filter((inv) => {
              const isZero =
                (!inv.transactions || inv.transactions.length === 0) &&
                new Prisma.Decimal(inv.totalAmount || 0).eq(0) &&
                new Prisma.Decimal(inv.paidAmount || 0).eq(0) &&
                inv.status !== InvoiceStatus.PAID;

              if (!isZero) return false;

              // Apaga faturas zeradas no passado (antes da primeira fatura válida)
              if (inv.referenceMonth < firstValidMonth) return true;

              // Apaga faturas zeradas no futuro (além do último mês com compras e além do ciclo atual)
              if (inv.referenceMonth > maxPreserveMonth) return true;

              return false;
            })
            .map((inv) => inv.id);

          if (orphanIds.length > 0) {
            await this.prisma.creditCardInvoice.deleteMany({
              where: { id: { in: orphanIds } },
            });
          }
        } else {
          // Todas as faturas do cartão estão sem movimentação/compras.
          // Garante que faturas fora do ciclo vigente atual sejam removidas.
          const orphanIds = invoices
            .filter(
              (inv) =>
                inv.referenceMonth !== currentCycleRefMonth &&
                (!inv.transactions || inv.transactions.length === 0) &&
                new Prisma.Decimal(inv.totalAmount || 0).eq(0) &&
                new Prisma.Decimal(inv.paidAmount || 0).eq(0) &&
                inv.status !== InvoiceStatus.PAID,
            )
            .map((inv) => inv.id);

          if (orphanIds.length > 0) {
            await this.prisma.creditCardInvoice.deleteMany({
              where: { id: { in: orphanIds } },
            });
          }

          // Se a fatura do ciclo ativo não existir, cria para manter o ciclo vigente
          const hasCurrentInvoice = invoices.some((inv) => inv.referenceMonth === currentCycleRefMonth);
          if (!hasCurrentInvoice) {
            await this.getOrCreateInvoice(id, currentCycleRefMonth);
          }
        }
      }
    } catch {
      // Ignora falhas defensivamente
    }
  }

  private async validateAccountAccess(userId: string, accountId: string, familyId?: string | null) {
    const account = await this.prisma.account.findUnique({
      where: { id: accountId },
    });

    if (!account || account.deletedAt) {
      throw new NotFoundException('Conta bancária informada não encontrada');
    }

    if (familyId) {
      if (account.familyId !== familyId) {
        throw new ForbiddenException('A conta bancária informada não pertence ao grupo familiar do cartão');
      }
      await this.verifyFamilyAccess(userId, familyId, true);
    } else {
      if (account.familyId !== null || account.userId !== userId) {
        throw new ForbiddenException('A conta bancária informada não pertence ao seu escopo pessoal');
      }
    }

    return account;
  }

  private parsePaymentDate(paymentDate?: string, paymentTime?: string): Date {
    if (!paymentDate && !paymentTime) {
      return new Date();
    }

    const now = new Date();
    let year = now.getFullYear();
    let month = now.getMonth();
    let day = now.getDate();
    let hour = 12;
    let minute = 0;
    let second = 0;

    if (paymentDate) {
      const parts = paymentDate.split('T');
      const dateParts = parts[0].split('-').map(Number);
      if (dateParts.length === 3 && !isNaN(dateParts[0]) && !isNaN(dateParts[1]) && !isNaN(dateParts[2])) {
        year = dateParts[0];
        month = dateParts[1] - 1;
        day = dateParts[2];
      } else {
        const d = new Date(paymentDate);
        year = d.getFullYear();
        month = d.getMonth();
        day = d.getDate();
      }

      if (parts[1]) {
        const timeParts = parts[1].split(':').map(Number);
        if (timeParts.length >= 2 && !isNaN(timeParts[0]) && !isNaN(timeParts[1])) {
          hour = timeParts[0];
          minute = timeParts[1];
          second = !isNaN(timeParts[2]) ? Math.floor(timeParts[2]) : 0;
        }
      }
    }

    if (paymentTime) {
      const timeParts = paymentTime.split(':').map(Number);
      if (timeParts.length >= 2 && !isNaN(timeParts[0]) && !isNaN(timeParts[1])) {
        hour = timeParts[0];
        minute = timeParts[1];
        second = 0;
      }
    }

    return new Date(year, month, day, hour, minute, second, 0);
  }
}
