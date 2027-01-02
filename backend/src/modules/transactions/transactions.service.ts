import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CreditCardsService } from '../credit-cards/credit-cards.service';
import { TagsService } from '../tags/tags.service';
import { CreateTransactionDto } from './dto/create-transaction.dto';
import { UpdateTransactionDto } from './dto/update-transaction.dto';
import { TransferDto } from './dto/transfer.dto';
import { FilterTransactionDto } from './dto/filter-transaction.dto';
import { GetDescriptionsDto } from './dto/get-descriptions.dto';
import { GetLastByDescriptionDto } from './dto/get-last-by-description.dto';
import {
  GoalMovementType,
  GoalStatus,
  InvoiceStatus,
  Prisma,
  SplitMode,
  TransactionStatus,
  TransactionType,
  FamilyMemberRole,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import {
  allocateSplitsAcrossInstallments,
  CalculatedSplit,
  calculateSplits,
  scaleSplitsToAmount,
} from './utils/split-calculator.util';

process.env.TZ = process.env.TZ || 'America/Sao_Paulo';

export interface LastTransactionSuggestionResponse {
  found: boolean;
  description?: string;
  type?: TransactionType;
  categoryId: string | null;
  paymentMode: 'ACCOUNT' | 'CARD' | null;
  accountId: string | null;
  destinationAccountId: string | null;
  creditCardId: string | null;
  tags: string[];
}

@Injectable()
export class TransactionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly creditCardsService: CreditCardsService,
    private readonly tagsService: TagsService,
  ) {}

  async create(userId: string, dto: CreateTransactionDto) {
    if (dto.familyId) {
      await this.verifyFamilyAccess(userId, dto.familyId, true);
    }

    const hasSplitsPayload = dto.splits !== undefined || dto.splitMode !== undefined;
    if (dto.personId && hasSplitsPayload) {
      throw new BadRequestException('Informe personId ou splitMode/splits, nunca ambos');
    }
    if (hasSplitsPayload && (!dto.splitMode || !dto.splits)) {
      throw new BadRequestException('splitMode e splits devem ser informados juntos');
    }

    if (dto.personId) {
      const person = await this.prisma.person.findUnique({
        where: { id: dto.personId },
      });
      if (!person || person.deletedAt) {
        throw new NotFoundException('Pessoa informada não encontrada');
      }
      if (dto.familyId && person.familyId !== dto.familyId) {
        throw new ForbiddenException('A pessoa selecionada não pertence a este grupo familiar');
      }
    }

    const totalAmount = new Prisma.Decimal(dto.amount);
    let calculatedSplits: CalculatedSplit[] | null = null;
    if (dto.splits && dto.splitMode) {
      if (!dto.familyId) {
        throw new BadRequestException(
          'Divisão entre pessoas só é permitida em lançamentos familiares',
        );
      }
      if (dto.type !== TransactionType.EXPENSE) {
        throw new BadRequestException('Divisão entre pessoas só é permitida para despesas');
      }
      calculatedSplits = calculateSplits(totalAmount, dto.splitMode, dto.splits);
      await this.validateFamilyPeople(
        this.prisma,
        dto.familyId,
        calculatedSplits.map((s) => s.personId),
      );
    }

    if (dto.categoryId) {
      const category = await this.prisma.category.findUnique({
        where: { id: dto.categoryId },
      });

      if (!category || category.deletedAt) {
        throw new NotFoundException('Categoria informada não encontrada');
      }

      if (!category.isSystemDefault) {
        if (category.familyId) {
          await this.verifyFamilyAccess(userId, category.familyId, true);
          if (dto.familyId && category.familyId !== dto.familyId) {
            throw new ForbiddenException('Acesso negado à categoria informada');
          }
        } else if (category.userId !== userId) {
          throw new ForbiddenException('Acesso negado à categoria informada');
        }
      }
    }

    if (dto.type === TransactionType.TRANSFER) {
      throw new BadRequestException('Para transferências, utilize o endpoint específico /transactions/transfer');
    }

    // Validação de conta vs cartão
    if (!dto.accountId && !dto.creditCardId) {
      throw new BadRequestException('É necessário informar uma conta bancária ou um cartão de crédito');
    }

    const totalInstallments = dto.totalInstallments || 1;
    if (totalInstallments > 72) {
      throw new BadRequestException('O parcelamento máximo permitido é de 72 vezes');
    }
    const isInstallment = totalInstallments > 1 && !!dto.creditCardId;
    const baseDate = this.parseTransactionDate(dto.transactionDate, dto.transactionTime);

    return this.prisma.$transaction(async (tx) => {
      let resolvedTags: any[] = [];
      if (dto.tags && dto.tags.length > 0) {
        resolvedTags = await this.tagsService.findOrCreateMany(
          userId,
          dto.familyId,
          dto.tags,
          tx,
        );
      }

      const linkTags = async (transactionId: string) => {
        if (resolvedTags.length > 0) {
          for (const tag of resolvedTags) {
            await tx.transactionTag.create({
              data: {
                transactionId,
                tagId: tag.id,
              },
            });
          }
        }
      };

      // Validação de limite e status do cartão de crédito
      let card: any = null;
      if (dto.creditCardId) {
        card = await tx.creditCard.findUnique({
          where: { id: dto.creditCardId },
          include: {
            invoices: {
              where: { status: { not: InvoiceStatus.PAID } },
            },
          },
        });

        if (!card) {
          throw new NotFoundException('Cartão de crédito não encontrado');
        }

        if (card.userId !== userId && card.familyId) {
          await this.verifyFamilyAccess(userId, card.familyId, true);
        } else if (card.userId !== userId) {
          throw new ForbiddenException('Acesso negado ao cartão de crédito');
        }

        if (!card.isActive) {
          throw new BadRequestException('Não é possível realizar lançamentos em um cartão de crédito inativo');
        }

        const committedAmount = card.invoices.reduce(
          (acc, inv) => acc.add(inv.totalAmount.minus(inv.paidAmount)),
          new Prisma.Decimal(0),
        );

        const availableLimit = Prisma.Decimal.max(0, card.creditLimit.minus(committedAmount));

        if (totalAmount.gt(availableLimit)) {
          throw new BadRequestException(
            `O valor da despesa (R$ ${totalAmount.toFixed(2)}) excede o limite disponível do cartão (R$ ${availableLimit.toFixed(2)})`,
          );
        }
      }

      // Caso 1: Compra parcelada no cartão de crédito
      if (isInstallment) {
        const installmentGroupId = randomUUID();
        const baseInstallmentValue = totalAmount.dividedBy(totalInstallments).toDecimalPlaces(2, Prisma.Decimal.ROUND_DOWN);
        const accumulated = baseInstallmentValue.times(totalInstallments - 1);
        const firstInstallmentValue = totalAmount.minus(accumulated);

        const installmentAmounts = Array.from({ length: totalInstallments }, (_, idx) =>
          idx === 0 ? firstInstallmentValue : baseInstallmentValue,
        );
        const perInstallmentSplits = calculatedSplits
          ? allocateSplitsAcrossInstallments(installmentAmounts, calculatedSplits)
          : null;

        const createdTransactions = [];

        const firstInvoice = await this.creditCardsService.determineInvoiceForDate(
          dto.creditCardId!,
          baseDate,
        );
        const refMonthBase =
          firstInvoice?.referenceMonth ||
          `${baseDate.getFullYear()}-${String(baseDate.getMonth() + 1).padStart(2, '0')}`;
        const [firstYear, firstMonth] = refMonthBase.split('-').map(Number);
        const closingDay = card?.closingDay || 1;

        const baseYear = baseDate.getFullYear();
        const baseMonth = baseDate.getMonth();

        for (let i = 1; i <= totalInstallments; i++) {
          let installmentDate: Date;
          let invoice = firstInvoice;

          if (i === 1) {
            installmentDate = baseDate;
          } else {
            // Data da parcela futura: dia de fechamento do cartão no mês civil subsequente à compra
            const targetDateMonthIndex = baseMonth + (i - 1);
            const dateYear = baseYear + Math.floor(targetDateMonthIndex / 12);
            const normalizedDateMonthIndex = ((targetDateMonthIndex % 12) + 12) % 12;
            const maxDaysInMonth = new Date(dateYear, normalizedDateMonthIndex + 1, 0).getDate();
            const targetDay = Math.min(closingDay, maxDaysInMonth);
            installmentDate = new Date(dateYear, normalizedDateMonthIndex, targetDay, 0, 0, 0, 0);

            // Fatura de destino: sequencial a partir da primeira fatura calculada
            const targetInvoiceMonth = firstMonth + (i - 1);
            const invoiceYear = firstYear + Math.floor((targetInvoiceMonth - 1) / 12);
            const normalizedInvoiceMonth = ((targetInvoiceMonth - 1) % 12) + 1;
            const refMonth = `${invoiceYear}-${String(normalizedInvoiceMonth).padStart(2, '0')}`;

            if (this.creditCardsService.getOrCreateInvoice) {
              invoice = await this.creditCardsService.getOrCreateInvoice(dto.creditCardId!, refMonth);
            } else {
              invoice = await this.creditCardsService.determineInvoiceForDate(dto.creditCardId!, installmentDate);
            }

            if (invoice.status === InvoiceStatus.PAID) {
              throw new BadRequestException(
                `Não é possível gerar a parcela ${i}/${totalInstallments} na fatura ${refMonth} porque ela já foi totalmente paga`,
              );
            }
          }

          const instAmount = installmentAmounts[i - 1];

          const transaction = await tx.transaction.create({
            data: {
              userId,
              familyId: dto.familyId || null,
              personId: calculatedSplits ? null : (dto.personId || null),
              splitMode: calculatedSplits ? dto.splitMode : null,
              creditCardId: dto.creditCardId,
              invoiceId: invoice.id,
              categoryId: dto.categoryId,
              type: TransactionType.EXPENSE,
              amount: instAmount,
              description: dto.description,
              notes: dto.notes,
              transactionDate: installmentDate,
              status: dto.status || TransactionStatus.COMPLETED,
              isPrivate: !!dto.isPrivate,
              installmentNumber: i,
              totalInstallments,
              installmentGroupId,
            },
          });

          // Atualiza total da fatura
          await tx.creditCardInvoice.update({
            where: { id: invoice.id },
            data: { totalAmount: { increment: instAmount } },
          });

          if (perInstallmentSplits) {
            await this.persistTransactionSplits(tx, transaction.id, perInstallmentSplits[i - 1]);
          }

          await linkTags(transaction.id);

          createdTransactions.push(transaction);
        }

        return createdTransactions[0];
      }

      // Caso 2: Transação única no cartão de crédito
      if (dto.creditCardId) {
        const invoice = await this.creditCardsService.determineInvoiceForDate(
          dto.creditCardId,
          baseDate,
        );

        const transaction = await tx.transaction.create({
          data: {
            userId,
            familyId: dto.familyId || null,
            personId: calculatedSplits ? null : (dto.personId || null),
            splitMode: calculatedSplits ? dto.splitMode : null,
            creditCardId: dto.creditCardId,
            invoiceId: invoice.id,
            categoryId: dto.categoryId,
            type: TransactionType.EXPENSE,
            amount: totalAmount,
            description: dto.description,
            notes: dto.notes,
            transactionDate: baseDate,
            status: dto.status || TransactionStatus.COMPLETED,
            isPrivate: !!dto.isPrivate,
          },
        });

        // Incrementa fatura
        await tx.creditCardInvoice.update({
          where: { id: invoice.id },
          data: { totalAmount: { increment: totalAmount } },
        });

        if (calculatedSplits) {
          await this.persistTransactionSplits(tx, transaction.id, calculatedSplits);
        }

        await linkTags(transaction.id);

        return transaction;
      }

      // Caso 3: Lançamento em conta bancária (Receita ou Despesa)
      const account = await tx.account.findUnique({
        where: { id: dto.accountId },
      });

      if (!account) {
        throw new NotFoundException('Conta bancária não encontrada');
      }

      if (account.userId !== userId && account.familyId) {
        await this.verifyFamilyAccess(userId, account.familyId, true);
      } else if (account.userId !== userId) {
        throw new ForbiddenException('Acesso negado à conta bancária');
      }

      const transaction = await tx.transaction.create({
        data: {
          userId,
          familyId: dto.familyId || null,
          personId: calculatedSplits ? null : (dto.personId || null),
          splitMode: calculatedSplits ? dto.splitMode : null,
          accountId: dto.accountId,
          categoryId: dto.categoryId,
          type: dto.type,
          amount: totalAmount,
          description: dto.description,
          notes: dto.notes,
          transactionDate: baseDate,
          status: dto.status || TransactionStatus.COMPLETED,
          isPrivate: !!dto.isPrivate,
        },
      });

      // Atualiza saldo da conta se status = COMPLETED
      if (transaction.status === TransactionStatus.COMPLETED) {
        const balanceChange = dto.type === TransactionType.INCOME ? totalAmount : totalAmount.negated();

        await tx.account.update({
          where: { id: account.id },
          data: {
            currentBalance: {
              increment: balanceChange,
            },
          },
        });
      }

      if (calculatedSplits) {
        await this.persistTransactionSplits(tx, transaction.id, calculatedSplits);
      }

      await linkTags(transaction.id);

      return transaction;
    });
  }

  async transfer(userId: string, dto: TransferDto) {
    if (dto.sourceAccountId === dto.destinationAccountId) {
      throw new BadRequestException('A conta de origem e destino não podem ser iguais');
    }

    if (dto.familyId) {
      await this.verifyFamilyAccess(userId, dto.familyId, true);
    }

    const amount = new Prisma.Decimal(dto.amount);
    const date = this.parseTransactionDate(dto.transactionDate, dto.transactionTime);

    return this.prisma.$transaction(async (tx) => {
      const source = await tx.account.findUnique({ where: { id: dto.sourceAccountId } });
      const dest = await tx.account.findUnique({ where: { id: dto.destinationAccountId } });

      if (!source || !dest) {
        throw new NotFoundException('Conta de origem ou destino não encontrada');
      }

      if (source.userId !== userId && source.familyId) {
        await this.verifyFamilyAccess(userId, source.familyId, true);
      } else if (source.userId !== userId) {
        throw new ForbiddenException('Acesso negado à conta bancária de origem');
      }

      if (dest.userId !== userId && dest.familyId) {
        await this.verifyFamilyAccess(userId, dest.familyId, true);
      } else if (dest.userId !== userId) {
        throw new ForbiddenException('Acesso negado à conta bancária de destino');
      }

      const sourceBalance =
        source.currentBalance instanceof Prisma.Decimal
          ? source.currentBalance
          : new Prisma.Decimal(source.currentBalance || 0);

      if (sourceBalance.lt(amount)) {
        throw new BadRequestException(
          `Saldo insuficiente na conta de origem para realizar a transferência. Saldo disponível: R$ ${sourceBalance.toFixed(2)}`,
        );
      }

      // Busca ou cria categoria padrão para Transferência
      let transferCategory = await tx.category.findFirst({
        where: { name: 'Transferência' },
      });

      if (!transferCategory) {
        transferCategory = await tx.category.create({
          data: {
            name: 'Transferência',
            type: TransactionType.TRANSFER,
            icon: 'ArrowLeftRight',
            color: '#3b82f6',
            isSystemDefault: true,
          },
        });
      }

      const transaction = await tx.transaction.create({
        data: {
          userId,
          familyId: dto.familyId || null,
          accountId: source.id,
          destinationAccountId: dest.id,
          categoryId: transferCategory.id,
          type: TransactionType.TRANSFER,
          amount,
          description: dto.description,
          transactionDate: date,
          status: TransactionStatus.COMPLETED,
        },
      });

      // Debita da origem e credita no destino atomicamente
      await tx.account.update({
        where: { id: source.id },
        data: { currentBalance: { decrement: amount } },
      });

      await tx.account.update({
        where: { id: dest.id },
        data: { currentBalance: { increment: amount } },
      });

      return transaction;
    });
  }

  async findAll(userId: string, filter: FilterTransactionDto) {
    const page = filter.page || 1;
    const limit = filter.limit || 20;
    const skip = (page - 1) * limit;

    const where: any = {
      deletedAt: null,
    };

    if (filter.familyId) {
      await this.verifyFamilyAccess(userId, filter.familyId, false);
      where.familyId = filter.familyId;
    } else {
      where.userId = userId;
      where.familyId = null;
    }

    if (filter.startDate || filter.endDate) {
      where.transactionDate = {};
      if (filter.startDate) where.transactionDate.gte = this.parseFilterStartDate(filter.startDate);
      if (filter.endDate) where.transactionDate.lte = this.parseFilterEndDate(filter.endDate);
    }

    if (filter.accountId) where.accountId = filter.accountId;
    if (filter.creditCardId) where.creditCardId = filter.creditCardId;
    if (filter.categoryId) where.categoryId = filter.categoryId;
    if (filter.personId) {
      where.OR = [
        { personId: filter.personId },
        { splits: { some: { personId: filter.personId } } },
      ];
    }
    if (filter.type) where.type = filter.type;
    if (filter.status) where.status = filter.status;

    if (filter.search) {
      where.description = { contains: filter.search, mode: 'insensitive' };
    }

    if (filter.tagId) {
      where.tags = {
        some: {
          OR: [
            { tagId: filter.tagId },
            { tag: { name: { equals: filter.tagId, mode: 'insensitive' } } },
          ],
        },
      };
    }

    const [total, transactions] = await Promise.all([
      this.prisma.transaction.count({ where }),
      this.prisma.transaction.findMany({
        where,
        include: {
          category: true,
          account: true,
          destinationAccount: true,
          creditCard: true,
          goalDeposits: {
            select: { id: true, goalId: true },
          },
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
          user: {
            select: { id: true, name: true, email: true },
          },
          tags: {
            include: {
              tag: true,
            },
          },
        },
        orderBy: [{ transactionDate: 'desc' }, { createdAt: 'desc' }],
        skip,
        take: limit,
      }),
    ]);

    // Aplica regra de privacidade familiar (RN06):
    // Se isPrivate = true e usuário não é o autor, omite descrição e detalhes
    const sanitized = transactions.map((tx: any) => {
      const flatTags = tx.tags ? tx.tags.map((tt: any) => tt.tag) : [];
      const normalizedSplits = this.normalizeSplits(tx.splits);
      const personShareExtra = filter.personId
        ? {
            personShareAmount: this.resolvePersonShareAmount(
              tx,
              normalizedSplits,
              filter.personId,
            ),
          }
        : {};

      if (tx.isPrivate && tx.userId !== userId) {
        return {
          ...tx,
          description: 'Lançamento Privado',
          notes: null,
          category: { ...tx.category, name: 'Privado' },
          tags: [],
          splits: normalizedSplits,
          ...personShareExtra,
        };
      }
      return {
        ...tx,
        tags: flatTags,
        splits: normalizedSplits,
        ...personShareExtra,
      };
    });

    let filteredPersonSummary:
      | {
          personId: string;
          totalExpense: number;
          totalIncome: number;
          totalShare: number;
          transactionCount: number;
        }
      | undefined;

    if (filter.personId) {
      const allMatching = await this.prisma.transaction.findMany({
        where,
        select: {
          type: true,
          amount: true,
          personId: true,
          splits: {
            where: { personId: filter.personId },
            select: { amount: true },
          },
        },
      });

      let totalExpense = new Prisma.Decimal(0);
      let totalIncome = new Prisma.Decimal(0);
      let totalShare = new Prisma.Decimal(0);

      for (const item of allMatching as any[]) {
        const share =
          item.personId === filter.personId
            ? new Prisma.Decimal(item.amount)
            : item.splits?.[0]
              ? new Prisma.Decimal(item.splits[0].amount)
              : new Prisma.Decimal(0);

        totalShare = totalShare.plus(share);
        if (item.type === TransactionType.EXPENSE) {
          totalExpense = totalExpense.plus(share);
        } else if (item.type === TransactionType.INCOME) {
          totalIncome = totalIncome.plus(share);
        }
      }

      filteredPersonSummary = {
        personId: filter.personId,
        totalExpense: Number(totalExpense.toFixed(2)),
        totalIncome: Number(totalIncome.toFixed(2)),
        totalShare: Number(totalShare.toFixed(2)),
        transactionCount: allMatching.length,
      };
    }

    return {
      data: sanitized,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
        ...(filteredPersonSummary ? { filteredPersonSummary } : {}),
      },
    };
  }

  async update(userId: string, id: string, dto: UpdateTransactionDto) {
    if (dto.description !== undefined && dto.description.trim().length === 0) {
      throw new BadRequestException('Descrição é obrigatória');
    }

    return this.prisma.$transaction(async (tx) => {
      const transaction = await tx.transaction.findUnique({
        where: { id },
      });

      if (!transaction || transaction.deletedAt) {
        throw new NotFoundException('Transação não encontrada');
      }

      if (transaction.isPrivate && transaction.userId !== userId) {
        throw new ForbiddenException('Apenas o autor pode editar um lançamento privado');
      }

      if (transaction.familyId) {
        await this.verifyFamilyAccess(userId, transaction.familyId, true);
      } else if (transaction.userId !== userId) {
        throw new ForbiddenException('Apenas o autor pode editar este lançamento');
      }

      let targetIds = [transaction.id];
      if (transaction.installmentGroupId) {
        const groupTransactions = await tx.transaction.findMany({
          where: {
            installmentGroupId: transaction.installmentGroupId,
            deletedAt: null,
          },
          select: { id: true },
        });
        if (groupTransactions.length > 0) {
          targetIds = groupTransactions.map((item) => item.id);
        }
      }

      if (dto.description !== undefined) {
        await tx.transaction.updateMany({
          where: { id: { in: targetIds } },
          data: { description: dto.description.trim() },
        });
      }

      if (dto.tags !== undefined) {
        const resolvedTags =
          dto.tags.length > 0
            ? await this.tagsService.findOrCreateMany(
                userId,
                transaction.familyId,
                dto.tags,
                tx,
              )
            : [];

        const uniqueTags = Array.from(
          new Map(resolvedTags.map((tag: any) => [tag.id, tag])).values(),
        );

        await tx.transactionTag.deleteMany({
          where: { transactionId: { in: targetIds } },
        });

        for (const targetId of targetIds) {
          for (const tag of uniqueTags) {
            await tx.transactionTag.create({
              data: {
                transactionId: targetId,
                tagId: tag.id,
              },
            });
          }
        }
      }

      const hasAttributionUpdate =
        dto.personId !== undefined ||
        dto.splitMode !== undefined ||
        dto.splits !== undefined;

      if (hasAttributionUpdate) {
        await this.applyTransactionAttributionUpdate(tx, transaction, targetIds, dto);
      }

      const updated = await tx.transaction.findUnique({
        where: { id },
        include: {
          category: true,
          account: true,
          destinationAccount: true,
          creditCard: true,
          goalDeposits: {
            select: { id: true, goalId: true },
          },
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
          user: {
            select: { id: true, name: true, email: true },
          },
          tags: {
            include: {
              tag: true,
            },
          },
        },
      });

      if (!updated) {
        throw new NotFoundException('Transação não encontrada');
      }

      const flatTags = (updated as any).tags
        ? (updated as any).tags.map((tt: any) => tt.tag)
        : [];

      return {
        ...updated,
        tags: flatTags,
        splits: this.normalizeSplits((updated as any).splits),
      };
    });
  }

  async remove(userId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const transaction = await tx.transaction.findUnique({
        where: { id },
        include: {
          category: true,
          goalDeposits: true,
          invoice: true,
          paidInvoice: true,
        },
      });

      if (!transaction || transaction.deletedAt) {
        throw new NotFoundException('Transação não encontrada');
      }

      if (transaction.userId !== userId) {
        throw new ForbiddenException('Apenas o autor pode excluir o lançamento');
      }

      if (transaction.familyId) {
        await this.verifyFamilyAccess(userId, transaction.familyId, true);
      }

      // Bloqueio de exclusão em faturas de cartão já pagas
      if (transaction.invoice && transaction.invoice.status === InvoiceStatus.PAID) {
        throw new BadRequestException(
          'Não é possível excluir lançamentos de faturas que já foram pagas',
        );
      }

      // Bloqueio de exclusão avulsa de movimentações de Metas e Cofrinhos
      if (
        (transaction.goalDeposits && transaction.goalDeposits.length > 0) ||
        transaction.category?.name === 'Aporte em Meta' ||
        transaction.category?.name === 'Resgate de Meta'
      ) {
        throw new BadRequestException(
          'Lançamentos vinculados a Metas e Cofrinhos não podem ser excluídos diretamente pelo extrato. Para movimentar ou retirar valores da sua meta, utilize a operação de Resgate na tela de Metas.'
        );
      }

      // Estorno de saldos se estiver efetivada
      if (transaction.status === TransactionStatus.COMPLETED) {
        if (transaction.type === TransactionType.INCOME && transaction.accountId) {
          await tx.account.update({
            where: { id: transaction.accountId },
            data: { currentBalance: { decrement: transaction.amount } },
          });
        } else if (transaction.type === TransactionType.EXPENSE && transaction.accountId) {
          await tx.account.update({
            where: { id: transaction.accountId },
            data: { currentBalance: { increment: transaction.amount } },
          });
        } else if (transaction.creditCardId && transaction.invoiceId) {
          await tx.creditCardInvoice.update({
            where: { id: transaction.invoiceId },
            data: { totalAmount: { decrement: transaction.amount } },
          });
        } else if (transaction.type === TransactionType.TRANSFER) {
          if (transaction.accountId) {
            await tx.account.update({
              where: { id: transaction.accountId },
              data: { currentBalance: { increment: transaction.amount } },
            });
          }
          if (transaction.destinationAccountId) {
            await tx.account.update({
              where: { id: transaction.destinationAccountId },
              data: { currentBalance: { decrement: transaction.amount } },
            });
          }
        }

        if (transaction.paidInvoiceId && transaction.paidInvoice) {
          const rawNewPaidAmount = transaction.paidInvoice.paidAmount.minus(transaction.amount);
          const newPaidAmount = rawNewPaidAmount.lt(0)
            ? new Prisma.Decimal(0)
            : rawNewPaidAmount;
          const isStillPaid =
            newPaidAmount.gte(transaction.paidInvoice.totalAmount) && newPaidAmount.gt(0);

          if (isStillPaid) {
            await tx.creditCardInvoice.update({
              where: { id: transaction.paidInvoice.id },
              data: { paidAmount: newPaidAmount },
            });
          } else {
            const today = new Date();
            const endOfToday = new Date(
              today.getFullYear(),
              today.getMonth(),
              today.getDate(),
              23,
              59,
              59,
              999,
            );
            const targetStatus =
              transaction.paidInvoice.closingDate <= endOfToday
                ? InvoiceStatus.CLOSED
                : InvoiceStatus.OPEN;

            await tx.creditCardInvoice.update({
              where: { id: transaction.paidInvoice.id },
              data: {
                paidAmount: newPaidAmount,
                status: targetStatus,
                paidAt: null,
              },
            });
          }
        }
      }

      await tx.transaction.update({
        where: { id },
        data: { deletedAt: new Date() },
      });

      return { message: 'Transação excluída e saldo estornado com sucesso' };
    });
  }

  async getDistinctDescriptions(userId: string, dto: GetDescriptionsDto): Promise<string[]> {
    if (dto.familyId) {
      await this.verifyFamilyAccess(userId, dto.familyId, false);
    }

    const where: Prisma.TransactionWhereInput = {
      type: dto.type,
      deletedAt: null,
      description: { not: '' },
      ...(dto.familyId ? { familyId: dto.familyId } : { userId, familyId: null }),
      OR: [
        { isPrivate: false },
        { userId },
      ],
    };

    if (dto.search && dto.search.trim()) {
      where.description = {
        contains: dto.search.trim(),
        mode: 'insensitive',
      };
    }

    const limit = Math.min(Math.max(dto.limit || 10, 1), 20);

    const grouped = await this.prisma.transaction.groupBy({
      by: ['description'],
      where,
      _max: {
        transactionDate: true,
      },
      orderBy: {
        _max: {
          transactionDate: 'desc',
        },
      },
      take: limit,
    });

    return grouped.map((item: any) => item.description);
  }

  async getLastByDescription(
    userId: string,
    dto: GetLastByDescriptionDto,
  ): Promise<LastTransactionSuggestionResponse> {
    if (dto.familyId) {
      await this.verifyFamilyAccess(userId, dto.familyId, false);
    }

    const emptyResponse: LastTransactionSuggestionResponse = {
      found: false,
      categoryId: null,
      paymentMode: null,
      accountId: null,
      destinationAccountId: null,
      creditCardId: null,
      tags: [],
    };

    if (!dto.description || !dto.description.trim()) {
      return emptyResponse;
    }

    const tx = await this.prisma.transaction.findFirst({
      where: {
        type: dto.type,
        deletedAt: null,
        description: dto.description,
        ...(dto.familyId ? { familyId: dto.familyId } : { userId, familyId: null }),
        OR: [{ isPrivate: false }, { userId }],
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      include: {
        category: {
          select: { id: true, deletedAt: true },
        },
        account: {
          select: { id: true, isArchived: true, deletedAt: true },
        },
        destinationAccount: {
          select: { id: true, isArchived: true, deletedAt: true },
        },
        creditCard: {
          select: { id: true, isActive: true, deletedAt: true },
        },
        tags: {
          include: {
            tag: {
              select: { name: true, deletedAt: true },
            },
          },
        },
      },
    });

    if (!tx) {
      return emptyResponse;
    }

    const activeCategoryId =
      tx.type !== TransactionType.TRANSFER && tx.category && !tx.category.deletedAt
        ? tx.category.id
        : null;

    const activeAccountId =
      tx.account && !tx.account.isArchived && !tx.account.deletedAt
        ? tx.account.id
        : null;

    const activeDestinationAccountId =
      tx.destinationAccount &&
      !tx.destinationAccount.isArchived &&
      !tx.destinationAccount.deletedAt
        ? tx.destinationAccount.id
        : null;

    const activeCreditCardId =
      tx.creditCard && tx.creditCard.isActive && !tx.creditCard.deletedAt
        ? tx.creditCard.id
        : null;

    const activeTags: string[] = [];
    if (tx.type !== TransactionType.TRANSFER && Array.isArray(tx.tags)) {
      const seen = new Set<string>();
      for (const item of tx.tags as any[]) {
        const tagObj = item?.tag;
        if (
          tagObj &&
          !tagObj.deletedAt &&
          typeof tagObj.name === 'string' &&
          tagObj.name.trim()
        ) {
          const key = tagObj.name.toLowerCase();
          if (!seen.has(key)) {
            seen.add(key);
            activeTags.push(tagObj.name);
          }
        }
      }
    }

    if (tx.type === TransactionType.TRANSFER) {
      return {
        found: true,
        description: tx.description,
        type: tx.type,
        categoryId: null,
        paymentMode: null,
        accountId: activeAccountId,
        destinationAccountId: activeDestinationAccountId,
        creditCardId: null,
        tags: [],
      };
    }

    if (tx.type === TransactionType.INCOME) {
      return {
        found: true,
        description: tx.description,
        type: tx.type,
        categoryId: activeCategoryId,
        paymentMode: activeAccountId ? 'ACCOUNT' : null,
        accountId: activeAccountId,
        destinationAccountId: null,
        creditCardId: null,
        tags: activeTags,
      };
    }

    let paymentMode: 'ACCOUNT' | 'CARD' | null = null;
    let accountId: string | null = null;
    let creditCardId: string | null = null;

    if (tx.creditCardId) {
      if (activeCreditCardId) {
        paymentMode = 'CARD';
        creditCardId = activeCreditCardId;
      }
    } else if (tx.accountId) {
      if (activeAccountId) {
        paymentMode = 'ACCOUNT';
        accountId = activeAccountId;
      }
    }

    return {
      found: true,
      description: tx.description,
      type: tx.type,
      categoryId: activeCategoryId,
      paymentMode,
      accountId,
      destinationAccountId: null,
      creditCardId,
      tags: activeTags,
    };
  }

  private normalizeSplits(splits: any[] | undefined): any[] {
    if (!Array.isArray(splits)) {
      return [];
    }
    return splits.map((split) => ({
      ...split,
      amount: Number(split.amount),
      percentage: split.percentage != null ? Number(split.percentage) : null,
    }));
  }

  private resolvePersonShareAmount(
    tx: any,
    normalizedSplits: any[],
    personId: string,
  ): number {
    if (tx.personId === personId) {
      return Number(tx.amount);
    }
    const matched = normalizedSplits.find((split) => split.personId === personId);
    return matched ? Number(matched.amount) : 0;
  }

  private async applyTransactionAttributionUpdate(
    tx: Prisma.TransactionClient,
    transaction: any,
    targetIds: string[],
    dto: UpdateTransactionDto,
  ): Promise<void> {
    if (transaction.type === TransactionType.TRANSFER) {
      throw new BadRequestException(
        'Não é possível atribuir pessoas ou rateio a transferências',
      );
    }

    if (!transaction.familyId) {
      throw new BadRequestException(
        'Atribuição de pessoa ou rateio só é permitida em lançamentos familiares',
      );
    }

    const hasNonNullSplitFields =
      (dto.splitMode !== undefined && dto.splitMode !== null) ||
      (dto.splits !== undefined && dto.splits !== null);
    const hasNonNullPersonId = dto.personId !== undefined && dto.personId !== null;

    if (hasNonNullPersonId && hasNonNullSplitFields) {
      throw new BadRequestException('Informe personId ou splitMode/splits, nunca ambos');
    }

    if (hasNonNullSplitFields) {
      if (!dto.splitMode || !dto.splits) {
        throw new BadRequestException('splitMode e splits devem ser informados juntos');
      }
      if (transaction.type !== TransactionType.EXPENSE) {
        throw new BadRequestException('Divisão entre pessoas só é permitida para despesas');
      }

      const editedAmount = new Prisma.Decimal(transaction.amount);
      const baseSplits = calculateSplits(editedAmount, dto.splitMode, dto.splits);
      await this.validateFamilyPeople(
        tx,
        transaction.familyId,
        baseSplits.map((s) => s.personId),
      );

      let siblings: { id: string; amount: Prisma.Decimal }[] = [
        { id: transaction.id, amount: editedAmount },
      ];
      if (targetIds.length > 1) {
        const fetched = await tx.transaction.findMany({
          where: { id: { in: targetIds } },
          select: { id: true, amount: true },
          orderBy: [{ installmentNumber: 'asc' }, { createdAt: 'asc' }],
        });
        if (fetched.length > 0) {
          siblings = fetched;
        }
      }

      const perSiblingSplits = siblings.map((sib) => {
        const sibAmount = new Prisma.Decimal(sib.amount ?? editedAmount);
        if (dto.splitMode === SplitMode.FIXED) {
          return {
            id: sib.id,
            splits: scaleSplitsToAmount(sibAmount, baseSplits, editedAmount),
          };
        }
        return {
          id: sib.id,
          splits: calculateSplits(sibAmount, dto.splitMode!, dto.splits!),
        };
      });

      await tx.transactionSplit.deleteMany({
        where: { transactionId: { in: targetIds } },
      });
      await tx.transaction.updateMany({
        where: { id: { in: targetIds } },
        data: { personId: null, splitMode: dto.splitMode },
      });
      for (const entry of perSiblingSplits) {
        await this.persistTransactionSplits(tx, entry.id, entry.splits);
      }
      return;
    }

    if (hasNonNullPersonId) {
      const person = await tx.person.findUnique({
        where: { id: dto.personId! },
      });
      if (!person || person.deletedAt) {
        throw new NotFoundException('Pessoa informada não encontrada');
      }
      if (person.familyId !== transaction.familyId) {
        throw new ForbiddenException(
          'A pessoa selecionada não pertence a este grupo familiar',
        );
      }

      await tx.transactionSplit.deleteMany({
        where: { transactionId: { in: targetIds } },
      });
      await tx.transaction.updateMany({
        where: { id: { in: targetIds } },
        data: { personId: dto.personId!, splitMode: null },
      });
      return;
    }

    // Clear attribution (nulls)
    await tx.transactionSplit.deleteMany({
      where: { transactionId: { in: targetIds } },
    });
    await tx.transaction.updateMany({
      where: { id: { in: targetIds } },
      data: { personId: null, splitMode: null },
    });
  }

  private async validateFamilyPeople(
    client: Prisma.TransactionClient | PrismaService,
    familyId: string,
    personIds: string[],
  ): Promise<void> {
    const uniqueIds = Array.from(new Set(personIds));
    const foundPeople = await client.person.findMany({
      where: {
        id: { in: uniqueIds },
        deletedAt: null,
      },
      select: { id: true, familyId: true },
    });

    if (foundPeople.length !== uniqueIds.length) {
      throw new NotFoundException('Uma ou mais pessoas informadas não foram encontradas');
    }

    const foreignPerson = foundPeople.find((p) => p.familyId !== familyId);
    if (foreignPerson) {
      throw new ForbiddenException(
        'Uma ou mais pessoas selecionadas não pertencem a este grupo familiar',
      );
    }
  }

  private async persistTransactionSplits(
    tx: Prisma.TransactionClient,
    transactionId: string,
    splits: CalculatedSplit[],
  ): Promise<void> {
    await tx.transactionSplit.createMany({
      data: splits.map((split) => ({
        transactionId,
        personId: split.personId,
        amount: split.amount,
        percentage: split.percentage,
      })),
    });
  }

  private async verifyFamilyAccess(userId: string, familyId: string, isMutation: boolean = false) {
    const member = await this.prisma.familyMember.findUnique({
      where: {
        familyId_userId: { familyId, userId },
      },
    });

    if (!member) {
      throw new ForbiddenException('Acesso negado ao grupo familiar');
    }

    if (isMutation && member.role === FamilyMemberRole.VIEWER) {
      throw new ForbiddenException(
        'Membros com perfil de apenas visualização não podem realizar alterações',
      );
    }

    return member;
  }

  private parseTransactionDate(
    dateInput: string | Date,
    timeInput?: string,
    defaultHour: number = 12,
  ): Date {
    let year: number;
    let month: number;
    let day: number;
    let hour = defaultHour;
    let minute = 0;
    let second = 0;

    if (typeof dateInput === 'string') {
      const parts = dateInput.split('T');
      const dateParts = parts[0].split('-').map(Number);
      if (dateParts.length === 3 && !isNaN(dateParts[0]) && !isNaN(dateParts[1]) && !isNaN(dateParts[2])) {
        year = dateParts[0];
        month = dateParts[1] - 1;
        day = dateParts[2];
      } else {
        const d = new Date(dateInput);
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
    } else {
      year = dateInput.getFullYear();
      month = dateInput.getMonth();
      day = dateInput.getDate();
      hour = dateInput.getHours();
      minute = dateInput.getMinutes();
      second = dateInput.getSeconds();
    }

    if (timeInput && typeof timeInput === 'string') {
      const timeParts = timeInput.split(':').map(Number);
      if (timeParts.length >= 2 && !isNaN(timeParts[0]) && !isNaN(timeParts[1])) {
        hour = timeParts[0];
        minute = timeParts[1];
        second = 0;
      }
    }

    return new Date(year, month, day, hour, minute, second, 0);
  }

  private parseFilterStartDate(dateStr: string): Date {
    const parts = dateStr.split('T')[0].split('-').map(Number);
    if (parts.length === 3 && !isNaN(parts[0]) && !isNaN(parts[1]) && !isNaN(parts[2])) {
      return new Date(parts[0], parts[1] - 1, parts[2], 0, 0, 0, 0);
    }
    const d = new Date(dateStr);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
  }

  private parseFilterEndDate(dateStr: string): Date {
    const parts = dateStr.split('T')[0].split('-').map(Number);
    if (parts.length === 3 && !isNaN(parts[0]) && !isNaN(parts[1]) && !isNaN(parts[2])) {
      return new Date(parts[0], parts[1] - 1, parts[2], 23, 59, 59, 999);
    }
    const d = new Date(dateStr);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
  }
}
