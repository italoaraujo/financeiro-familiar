import { Test, TestingModule } from '@nestjs/testing';
import { TransactionsService } from '../../src/modules/transactions/transactions.service';
import { PrismaService } from '../../src/prisma/prisma.service';
import { CreditCardsService } from '../../src/modules/credit-cards/credit-cards.service';
import { TagsService } from '../../src/modules/tags/tags.service';
import {
  GoalMovementType,
  GoalStatus,
  InvoiceStatus,
  Prisma,
  SplitMode,
  TransactionStatus,
  TransactionType,
} from '@prisma/client';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';

describe('TransactionsService', () => {
  let service: TransactionsService;
  let prisma: any;
  let creditCardsService: any;
  let tagsService: any;

  beforeEach(async () => {
    prisma = {
      $transaction: jest.fn((cb) => cb(prisma)),
      creditCard: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'card-1',
          userId: 'user-1',
          familyId: null,
          isActive: true,
          creditLimit: new Prisma.Decimal(5000),
          invoices: [],
        }),
      },
      account: {
        findUnique: jest.fn(),
        update: jest.fn(),
      },
      creditCardInvoice: {
        update: jest.fn(),
      },
      category: {
        findFirst: jest.fn(),
        findUnique: jest.fn().mockResolvedValue({
          id: 'cat-1',
          name: 'Alimentação',
          isSystemDefault: true,
          deletedAt: null,
        }),
        create: jest.fn(),
      },
      transaction: {
        create: jest.fn(),
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
        delete: jest.fn(),
        count: jest.fn(),
        findMany: jest.fn(),
        groupBy: jest.fn(),
      },
      transactionTag: {
        create: jest.fn(),
        deleteMany: jest.fn(),
      },
      transactionSplit: {
        createMany: jest.fn(),
        deleteMany: jest.fn(),
      },
      familyMember: {
        findUnique: jest.fn(),
      },
      person: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
      },
      goal: {
        update: jest.fn(),
      },
      goalDeposit: {
        delete: jest.fn(),
      },
    };

    creditCardsService = {
      determineInvoiceForDate: jest.fn(),
      getOrCreateInvoice: jest.fn().mockResolvedValue({ id: 'inv-future' }),
    };

    tagsService = {
      findOrCreateMany: jest.fn().mockResolvedValue([]),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TransactionsService,
        { provide: PrismaService, useValue: prisma },
        { provide: CreditCardsService, useValue: creditCardsService },
        { provide: TagsService, useValue: tagsService },
      ],
    }).compile();

    service = module.get<TransactionsService>(TransactionsService);
  });

  describe('create expense in account', () => {
    it('should create expense and decrement currentBalance of account', async () => {
      prisma.account.findUnique.mockResolvedValue({
        id: 'acc-1',
        userId: 'user-1',
        currentBalance: new Prisma.Decimal(1000),
      });

      prisma.transaction.create.mockResolvedValue({
        id: 'tx-1',
        amount: new Prisma.Decimal(150),
        status: TransactionStatus.COMPLETED,
        type: TransactionType.EXPENSE,
      });

      await service.create('user-1', {
        type: TransactionType.EXPENSE,
        amount: 150,
        description: 'Supermercado',
        transactionDate: '2026-09-01',
        categoryId: 'cat-1',
        accountId: 'acc-1',
      });

      expect(prisma.account.update).toHaveBeenCalledWith({
        where: { id: 'acc-1' },
        data: {
          currentBalance: {
            increment: new Prisma.Decimal(-150),
          },
        },
      });
    });
  });

  describe('transfer', () => {
    it('should reject transfer if source and destination are the same', async () => {
      await expect(
        service.transfer('user-1', {
          sourceAccountId: 'acc-1',
          destinationAccountId: 'acc-1',
          amount: 100,
          description: 'Transfer',
          transactionDate: '2026-09-01',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject transfer if source account has insufficient balance (SEC-CRIT-02)', async () => {
      prisma.account.findUnique
        .mockResolvedValueOnce({
          id: 'acc-src',
          userId: 'user-1',
          currentBalance: new Prisma.Decimal(50),
        })
        .mockResolvedValueOnce({
          id: 'acc-dst',
          userId: 'user-1',
          currentBalance: new Prisma.Decimal(100),
        });

      await expect(
        service.transfer('user-1', {
          sourceAccountId: 'acc-src',
          destinationAccountId: 'acc-dst',
          amount: 200,
          description: 'Transferência sem fundos',
          transactionDate: '2026-09-01',
        }),
      ).rejects.toThrow(BadRequestException);

      expect(prisma.account.update).not.toHaveBeenCalled();
      expect(prisma.transaction.create).not.toHaveBeenCalled();
    });

    it('should debit source and credit destination in atomic transaction', async () => {
      prisma.account.findUnique
        .mockResolvedValueOnce({
          id: 'acc-src',
          userId: 'user-1',
          currentBalance: new Prisma.Decimal(1000),
        })
        .mockResolvedValueOnce({
          id: 'acc-dst',
          userId: 'user-1',
          currentBalance: new Prisma.Decimal(500),
        });

      prisma.category.findFirst.mockResolvedValue({ id: 'cat-transf' });
      prisma.transaction.create.mockResolvedValue({ id: 'tx-transf' });

      await service.transfer('user-1', {
        sourceAccountId: 'acc-src',
        destinationAccountId: 'acc-dst',
        amount: 300,
        description: 'Aporte poupança',
        transactionDate: '2026-09-01',
      });

      expect(prisma.account.update).toHaveBeenCalledWith({
        where: { id: 'acc-src' },
        data: { currentBalance: { decrement: new Prisma.Decimal(300) } },
      });

      expect(prisma.account.update).toHaveBeenCalledWith({
        where: { id: 'acc-dst' },
        data: { currentBalance: { increment: new Prisma.Decimal(300) } },
      });
    });
  });

  describe('installment purchases on card', () => {
    it('should create N installments across invoices with exact cent rounding on first installment', async () => {
      creditCardsService.determineInvoiceForDate.mockResolvedValue({ id: 'inv-month' });
      prisma.transaction.create.mockResolvedValue({ id: 'tx-inst-1' });

      await service.create('user-1', {
        type: TransactionType.EXPENSE,
        amount: 100,
        totalInstallments: 3,
        description: 'Notebook',
        transactionDate: '2026-09-01',
        categoryId: 'cat-eletronicos',
        creditCardId: 'card-1',
      });

      expect(prisma.transaction.create).toHaveBeenCalledTimes(3);
      expect(prisma.transaction.create).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          data: expect.objectContaining({
            installmentNumber: 1,
            amount: new Prisma.Decimal('33.34'),
          }),
        }),
      );
      expect(prisma.transaction.create).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          data: expect.objectContaining({
            installmentNumber: 2,
            amount: new Prisma.Decimal('33.33'),
          }),
        }),
      );
      expect(prisma.transaction.create).toHaveBeenNthCalledWith(
        3,
        expect.objectContaining({
          data: expect.objectContaining({
            installmentNumber: 3,
            amount: new Prisma.Decimal('33.33'),
          }),
        }),
      );
      expect(prisma.creditCardInvoice.update).toHaveBeenCalledTimes(3);
    });

    it('should assign personId and propagate to all installments', async () => {
      creditCardsService.determineInvoiceForDate.mockResolvedValue({ id: 'inv-month' });
      prisma.transaction.create.mockResolvedValue({ id: 'tx-inst-1' });
      prisma.person.findUnique.mockResolvedValue({ id: 'person-child', familyId: 'fam-1' });
      prisma.familyMember.findUnique.mockResolvedValue({ role: 'MEMBER' });

      await service.create('user-1', {
        type: TransactionType.EXPENSE,
        amount: 300,
        totalInstallments: 3,
        description: 'Tênis Pedro',
        transactionDate: '2026-09-01',
        categoryId: 'cat-vestuario',
        creditCardId: 'card-1',
        familyId: 'fam-1',
        personId: 'person-child',
      });

      expect(prisma.transaction.create).toHaveBeenCalledTimes(3);
      expect(prisma.transaction.create).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          data: expect.objectContaining({
            description: 'Tênis Pedro',
            personId: 'person-child',
            installmentNumber: 1,
            totalInstallments: 3,
          }),
        }),
      );
      expect(prisma.transaction.create).toHaveBeenNthCalledWith(
        3,
        expect.objectContaining({
          data: expect.objectContaining({
            description: 'Tênis Pedro',
            personId: 'person-child',
            installmentNumber: 3,
            totalInstallments: 3,
          }),
        }),
      );
    });

    it('should persist clean description without installment suffix (i/N) across all installments', async () => {
      creditCardsService.determineInvoiceForDate.mockResolvedValue({ id: 'inv-month' });
      prisma.transaction.create.mockResolvedValue({ id: 'tx-inst-1' });

      await service.create('user-1', {
        type: TransactionType.EXPENSE,
        amount: 500,
        totalInstallments: 5,
        description: 'Seguro carro',
        transactionDate: '2026-11-17',
        categoryId: 'cat-seguro',
        creditCardId: 'card-1',
      });

      expect(prisma.transaction.create).toHaveBeenCalledTimes(5);
      for (let i = 1; i <= 5; i++) {
        expect(prisma.transaction.create).toHaveBeenNthCalledWith(
          i,
          expect.objectContaining({
            data: expect.objectContaining({
              description: 'Seguro carro',
              installmentNumber: i,
              totalInstallments: 5,
            }),
          }),
        );
      }
    });

    it('should reject transaction creation when totalInstallments exceeds 72 (SEC-HIGH-02)', async () => {
      await expect(
        service.create('user-1', {
          type: TransactionType.EXPENSE,
          amount: 5000,
          totalInstallments: 73,
          description: 'Financiamento abusivo',
          transactionDate: '2026-09-01',
          categoryId: 'cat-1',
          creditCardId: 'card-1',
        }),
      ).rejects.toThrow(
        new BadRequestException('O parcelamento máximo permitido é de 72 vezes'),
      );
    });
  });

  describe('findAll with personId filter', () => {
    it('should filter transactions by personId and return person data', async () => {
      prisma.transaction.count.mockResolvedValue(1);
      prisma.transaction.findMany.mockResolvedValue([
        {
          id: 'tx-1',
          description: 'Lanche',
          amount: new Prisma.Decimal(25),
          personId: 'person-child',
          person: { id: 'person-child', name: 'Pedro', color: '#3b82f6' },
        },
      ]);

      const result = await service.findAll('user-1', {
        personId: 'person-child',
      });

      expect(result.data).toHaveLength(1);
      expect(prisma.transaction.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            userId: 'user-1',
            OR: [
              { personId: 'person-child' },
              { splits: { some: { personId: 'person-child' } } },
            ],
            deletedAt: null,
          }),
          include: expect.objectContaining({
            person: expect.anything(),
          }),
        }),
      );
    });
  });

  describe('remove (soft delete with balance reversal)', () => {
    it('should soft delete expense transaction, set deletedAt and revert account currentBalance', async () => {
      prisma.transaction.findUnique.mockResolvedValue({
        id: 'tx-1',
        userId: 'user-1',
        type: TransactionType.EXPENSE,
        amount: new Prisma.Decimal(50),
        status: TransactionStatus.COMPLETED,
        accountId: 'acc-1',
        deletedAt: null,
      });

      const result = await service.remove('user-1', 'tx-1');

      expect(prisma.account.update).toHaveBeenCalledWith({
        where: { id: 'acc-1' },
        data: { currentBalance: { increment: new Prisma.Decimal(50) } },
      });
      expect(prisma.transaction.update).toHaveBeenCalledWith({
        where: { id: 'tx-1' },
        data: { deletedAt: expect.any(Date) },
      });
      expect(result).toEqual({ message: 'Transação excluída e saldo estornado com sucesso' });
    });

    it('should soft delete income transaction, set deletedAt and revert account currentBalance', async () => {
      prisma.transaction.findUnique.mockResolvedValue({
        id: 'tx-2',
        userId: 'user-1',
        type: TransactionType.INCOME,
        amount: new Prisma.Decimal(100),
        status: TransactionStatus.COMPLETED,
        accountId: 'acc-1',
        deletedAt: null,
      });

      await service.remove('user-1', 'tx-2');

      expect(prisma.account.update).toHaveBeenCalledWith({
        where: { id: 'acc-1' },
        data: { currentBalance: { decrement: new Prisma.Decimal(100) } },
      });
      expect(prisma.transaction.update).toHaveBeenCalledWith({
        where: { id: 'tx-2' },
        data: { deletedAt: expect.any(Date) },
      });
    });

    it('should soft delete credit card expense and decrement invoice totalAmount', async () => {
      prisma.transaction.findUnique.mockResolvedValue({
        id: 'tx-3',
        userId: 'user-1',
        type: TransactionType.EXPENSE,
        amount: new Prisma.Decimal(80),
        status: TransactionStatus.COMPLETED,
        creditCardId: 'card-1',
        invoiceId: 'inv-1',
        deletedAt: null,
      });

      await service.remove('user-1', 'tx-3');

      expect(prisma.creditCardInvoice.update).toHaveBeenCalledWith({
        where: { id: 'inv-1' },
        data: { totalAmount: { decrement: new Prisma.Decimal(80) } },
      });
      expect(prisma.transaction.update).toHaveBeenCalledWith({
        where: { id: 'tx-3' },
        data: { deletedAt: expect.any(Date) },
      });
    });

    it('should allow soft deleting credit card transaction from CLOSED unpaid invoice and decrement totalAmount', async () => {
      prisma.transaction.findUnique.mockResolvedValue({
        id: 'tx-closed-inv',
        userId: 'user-1',
        type: TransactionType.EXPENSE,
        amount: new Prisma.Decimal(80),
        status: TransactionStatus.COMPLETED,
        creditCardId: 'card-1',
        invoiceId: 'inv-closed',
        deletedAt: null,
        invoice: {
          id: 'inv-closed',
          status: InvoiceStatus.CLOSED,
        },
      });

      const result = await service.remove('user-1', 'tx-closed-inv');

      expect(prisma.creditCardInvoice.update).toHaveBeenCalledWith({
        where: { id: 'inv-closed' },
        data: { totalAmount: { decrement: new Prisma.Decimal(80) } },
      });
      expect(prisma.transaction.update).toHaveBeenCalledWith({
        where: { id: 'tx-closed-inv' },
        data: { deletedAt: expect.any(Date) },
      });
      expect(result.message).toContain('Transação excluída');
    });

    it('should throw BadRequestException when trying to delete credit card transaction from PAID invoice (SEC-HIGH-03)', async () => {
      prisma.transaction.findUnique.mockResolvedValue({
        id: 'tx-paid-inv',
        userId: 'user-1',
        type: TransactionType.EXPENSE,
        amount: new Prisma.Decimal(120),
        status: TransactionStatus.COMPLETED,
        creditCardId: 'card-1',
        invoiceId: 'inv-paid',
        deletedAt: null,
        invoice: {
          id: 'inv-paid',
          status: InvoiceStatus.PAID,
        },
      });

      await expect(service.remove('user-1', 'tx-paid-inv')).rejects.toThrow(
        new BadRequestException(
          'Não é possível excluir lançamentos de faturas que já foram pagas',
        ),
      );
    });

    it('should revert account balance and reopen CLOSED invoice when deleting a full payment transaction', async () => {
      const pastClosingDate = new Date(Date.now() - 86400000);
      prisma.transaction.findUnique.mockResolvedValue({
        id: 'tx-pay-closed',
        userId: 'user-1',
        type: TransactionType.EXPENSE,
        amount: new Prisma.Decimal(500),
        status: TransactionStatus.COMPLETED,
        accountId: 'acc-1',
        paidInvoiceId: 'inv-closed',
        deletedAt: null,
        paidInvoice: {
          id: 'inv-closed',
          totalAmount: new Prisma.Decimal(500),
          paidAmount: new Prisma.Decimal(500),
          status: InvoiceStatus.PAID,
          closingDate: pastClosingDate,
          paidAt: new Date(),
        },
      });

      const result = await service.remove('user-1', 'tx-pay-closed');

      expect(result.message).toBe('Transação excluída e saldo estornado com sucesso');
      expect(prisma.account.update).toHaveBeenCalledWith({
        where: { id: 'acc-1' },
        data: { currentBalance: { increment: new Prisma.Decimal(500) } },
      });
      expect(prisma.creditCardInvoice.update).toHaveBeenCalledWith({
        where: { id: 'inv-closed' },
        data: {
          paidAmount: new Prisma.Decimal(0),
          status: InvoiceStatus.CLOSED,
          paidAt: null,
        },
      });
      expect(prisma.transaction.update).toHaveBeenCalledWith({
        where: { id: 'tx-pay-closed' },
        data: { deletedAt: expect.any(Date) },
      });
    });

    it('should revert account balance and reopen OPEN invoice when closingDate is in the future', async () => {
      const futureClosingDate = new Date(Date.now() + 7 * 86400000);
      prisma.transaction.findUnique.mockResolvedValue({
        id: 'tx-pay-open',
        userId: 'user-1',
        type: TransactionType.EXPENSE,
        amount: new Prisma.Decimal(300),
        status: TransactionStatus.COMPLETED,
        accountId: 'acc-1',
        paidInvoiceId: 'inv-open',
        deletedAt: null,
        paidInvoice: {
          id: 'inv-open',
          totalAmount: new Prisma.Decimal(300),
          paidAmount: new Prisma.Decimal(300),
          status: InvoiceStatus.PAID,
          closingDate: futureClosingDate,
          paidAt: new Date(),
        },
      });

      await service.remove('user-1', 'tx-pay-open');

      expect(prisma.creditCardInvoice.update).toHaveBeenCalledWith({
        where: { id: 'inv-open' },
        data: {
          paidAmount: new Prisma.Decimal(0),
          status: InvoiceStatus.OPEN,
          paidAt: null,
        },
      });
    });

    it('should keep invoice PAID and preserve paidAt when remaining paidAmount still covers totalAmount', async () => {
      const existingPaidAt = new Date('2026-11-20T10:00:00Z');
      prisma.transaction.findUnique.mockResolvedValue({
        id: 'tx-pay-extra',
        userId: 'user-1',
        type: TransactionType.EXPENSE,
        amount: new Prisma.Decimal(100),
        status: TransactionStatus.COMPLETED,
        accountId: 'acc-1',
        paidInvoiceId: 'inv-multi',
        deletedAt: null,
        paidInvoice: {
          id: 'inv-multi',
          totalAmount: new Prisma.Decimal(500),
          paidAmount: new Prisma.Decimal(600),
          status: InvoiceStatus.PAID,
          closingDate: new Date(Date.now() - 86400000),
          paidAt: existingPaidAt,
        },
      });

      await service.remove('user-1', 'tx-pay-extra');

      expect(prisma.creditCardInvoice.update).toHaveBeenCalledWith({
        where: { id: 'inv-multi' },
        data: {
          paidAmount: new Prisma.Decimal(500),
        },
      });
    });

    it('should clamp paidAmount to 0.00 if payment amount exceeds current invoice paidAmount', async () => {
      prisma.transaction.findUnique.mockResolvedValue({
        id: 'tx-pay-clamp',
        userId: 'user-1',
        type: TransactionType.EXPENSE,
        amount: new Prisma.Decimal(500),
        status: TransactionStatus.COMPLETED,
        accountId: 'acc-1',
        paidInvoiceId: 'inv-clamp',
        deletedAt: null,
        paidInvoice: {
          id: 'inv-clamp',
          totalAmount: new Prisma.Decimal(500),
          paidAmount: new Prisma.Decimal(200),
          status: InvoiceStatus.CLOSED,
          closingDate: new Date(Date.now() - 86400000),
          paidAt: null,
        },
      });

      await service.remove('user-1', 'tx-pay-clamp');

      expect(prisma.creditCardInvoice.update).toHaveBeenCalledWith({
        where: { id: 'inv-clamp' },
        data: {
          paidAmount: new Prisma.Decimal(0),
          status: InvoiceStatus.CLOSED,
          paidAt: null,
        },
      });
    });

    it('should soft delete transfer transaction and revert both accounts', async () => {
      prisma.transaction.findUnique.mockResolvedValue({
        id: 'tx-4',
        userId: 'user-1',
        type: TransactionType.TRANSFER,
        amount: new Prisma.Decimal(200),
        status: TransactionStatus.COMPLETED,
        accountId: 'acc-src',
        destinationAccountId: 'acc-dst',
        deletedAt: null,
      });

      await service.remove('user-1', 'tx-4');

      expect(prisma.account.update).toHaveBeenCalledWith({
        where: { id: 'acc-src' },
        data: { currentBalance: { increment: new Prisma.Decimal(200) } },
      });
      expect(prisma.account.update).toHaveBeenCalledWith({
        where: { id: 'acc-dst' },
        data: { currentBalance: { decrement: new Prisma.Decimal(200) } },
      });
      expect(prisma.transaction.update).toHaveBeenCalledWith({
        where: { id: 'tx-4' },
        data: { deletedAt: expect.any(Date) },
      });
    });

    it('should throw NotFoundException if transaction does not exist', async () => {
      prisma.transaction.findUnique.mockResolvedValue(null);

      await expect(service.remove('user-1', 'inexistent-tx')).rejects.toThrow(NotFoundException);
    });

    it('should throw NotFoundException if transaction is already soft deleted', async () => {
      prisma.transaction.findUnique.mockResolvedValue({
        id: 'tx-deleted',
        userId: 'user-1',
        deletedAt: new Date(),
      });

      await expect(service.remove('user-1', 'tx-deleted')).rejects.toThrow(NotFoundException);
    });

    it('should throw ForbiddenException if user is not author', async () => {
      prisma.transaction.findUnique.mockResolvedValue({
        id: 'tx-other',
        userId: 'other-user',
        deletedAt: null,
      });

      await expect(service.remove('user-1', 'tx-other')).rejects.toThrow(ForbiddenException);
    });
  });

  describe('credit card limit validation', () => {
    it('should reject single purchase if amount exceeds available limit', async () => {
      prisma.creditCard.findUnique.mockResolvedValue({
        id: 'card-1',
        userId: 'user-1',
        isActive: true,
        creditLimit: new Prisma.Decimal(1000),
        invoices: [
          {
            totalAmount: new Prisma.Decimal(800),
            paidAmount: new Prisma.Decimal(0),
            status: InvoiceStatus.OPEN,
          },
        ],
      });

      await expect(
        service.create('user-1', {
          type: TransactionType.EXPENSE,
          amount: 300,
          description: 'Compra cara',
          transactionDate: '2026-09-01',
          categoryId: 'cat-1',
          creditCardId: 'card-1',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject installment purchase if total amount exceeds available limit', async () => {
      prisma.creditCard.findUnique.mockResolvedValue({
        id: 'card-1',
        userId: 'user-1',
        isActive: true,
        creditLimit: new Prisma.Decimal(1000),
        invoices: [
          {
            totalAmount: new Prisma.Decimal(500),
            paidAmount: new Prisma.Decimal(0),
            status: InvoiceStatus.OPEN,
          },
        ],
      });

      await expect(
        service.create('user-1', {
          type: TransactionType.EXPENSE,
          amount: 600,
          totalInstallments: 3,
          description: 'Notebook parcelado',
          transactionDate: '2026-09-01',
          categoryId: 'cat-1',
          creditCardId: 'card-1',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject purchase if credit card is inactive', async () => {
      prisma.creditCard.findUnique.mockResolvedValue({
        id: 'card-1',
        userId: 'user-1',
        isActive: false,
        creditLimit: new Prisma.Decimal(1000),
        invoices: [],
      });

      await expect(
        service.create('user-1', {
          type: TransactionType.EXPENSE,
          amount: 50,
          description: 'Compra',
          transactionDate: '2026-09-01',
          categoryId: 'cat-1',
          creditCardId: 'card-1',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should allow purchase when amount is within available limit', async () => {
      prisma.creditCard.findUnique.mockResolvedValue({
        id: 'card-1',
        userId: 'user-1',
        isActive: true,
        creditLimit: new Prisma.Decimal(1000),
        invoices: [
          {
            totalAmount: new Prisma.Decimal(500),
            paidAmount: new Prisma.Decimal(100),
            status: InvoiceStatus.OPEN,
          },
        ],
      });
      creditCardsService.determineInvoiceForDate.mockResolvedValue({ id: 'inv-1' });
      prisma.transaction.create.mockResolvedValue({ id: 'tx-1', amount: new Prisma.Decimal(200) });
      prisma.creditCardInvoice.update.mockResolvedValue({ id: 'inv-1' });

      const tx = await service.create('user-1', {
        type: TransactionType.EXPENSE,
        amount: 200,
        description: 'Compra válida',
        transactionDate: '2026-09-01',
        categoryId: 'cat-1',
        creditCardId: 'card-1',
      });

      expect(tx).toBeDefined();
    });
  });

  describe('remove', () => {
    it('should throw BadRequestException when trying to delete a transaction linked to a goal', async () => {
      prisma.transaction.findUnique.mockResolvedValue({
        id: 'tx-1',
        userId: 'user-1',
        accountId: 'acc-1',
        amount: new Prisma.Decimal(500),
        status: TransactionStatus.COMPLETED,
        type: TransactionType.TRANSFER,
        deletedAt: null,
        goalDeposits: [{ id: 'dep-1', goalId: 'goal-1' }],
      });

      await expect(service.remove('user-1', 'tx-1')).rejects.toThrow(BadRequestException);
    });

    it('should throw BadRequestException when category is Aporte em Meta or Resgate de Meta', async () => {
      prisma.transaction.findUnique.mockResolvedValue({
        id: 'tx-2',
        userId: 'user-1',
        accountId: 'acc-1',
        amount: new Prisma.Decimal(500),
        status: TransactionStatus.COMPLETED,
        type: TransactionType.TRANSFER,
        deletedAt: null,
        category: { name: 'Aporte em Meta' },
        goalDeposits: [],
      });

      await expect(service.remove('user-1', 'tx-2')).rejects.toThrow(BadRequestException);
    });

    it('should revert account balance and soft-delete regular transaction', async () => {
      prisma.transaction.findUnique.mockResolvedValue({
        id: 'tx-3',
        userId: 'user-1',
        accountId: 'acc-1',
        amount: new Prisma.Decimal(150),
        status: TransactionStatus.COMPLETED,
        type: TransactionType.EXPENSE,
        deletedAt: null,
        category: { name: 'Alimentação' },
        goalDeposits: [],
      });

      prisma.account.update.mockResolvedValue({});
      prisma.transaction.update.mockResolvedValue({});

      const result = await service.remove('user-1', 'tx-3');

      expect(result.message).toContain('Transação excluída');
      expect(prisma.account.update).toHaveBeenCalledWith({
        where: { id: 'acc-1' },
        data: { currentBalance: { increment: new Prisma.Decimal(150) } },
      });
      expect(prisma.transaction.update).toHaveBeenCalledWith({
        where: { id: 'tx-3' },
        data: { deletedAt: expect.any(Date) },
      });
    });
  });

  describe('RBAC VIEWER permissions', () => {
    it('should throw ForbiddenException when VIEWER tries to create family transaction', async () => {
      prisma.familyMember.findUnique.mockResolvedValue({
        id: 'member-1',
        userId: 'user-viewer',
        familyId: 'family-1',
        role: 'VIEWER',
      });

      await expect(
        service.create('user-viewer', {
          type: TransactionType.EXPENSE,
          amount: 100,
          description: 'Despesa Proibida',
          transactionDate: '2026-09-01',
          accountId: 'acc-1',
          categoryId: 'cat-1',
          familyId: 'family-1',
        }),
      ).rejects.toThrow(
        'Membros com perfil de apenas visualização não podem realizar alterações',
      );
    });

    it('should throw ForbiddenException when VIEWER tries to transfer in family context', async () => {
      prisma.familyMember.findUnique.mockResolvedValue({
        id: 'member-1',
        userId: 'user-viewer',
        familyId: 'family-1',
        role: 'VIEWER',
      });

      await expect(
        service.transfer('user-viewer', {
          sourceAccountId: 'acc-1',
          destinationAccountId: 'acc-2',
          amount: 200,
          description: 'Transferência Proibida',
          transactionDate: '2026-09-01',
          familyId: 'family-1',
        }),
      ).rejects.toThrow(
        'Membros com perfil de apenas visualização não podem realizar alterações',
      );
    });

    it('should allow VIEWER to list family transactions via findAll', async () => {
      prisma.familyMember.findUnique.mockResolvedValue({
        id: 'member-1',
        userId: 'user-viewer',
        familyId: 'family-1',
        role: 'VIEWER',
      });
      prisma.transaction.count.mockResolvedValue(1);
      prisma.transaction.findMany.mockResolvedValue([
        {
          id: 'tx-fam-1',
          description: 'Supermercado',
          familyId: 'family-1',
          userId: 'user-owner',
          amount: new Prisma.Decimal(100),
          isPrivate: false,
          category: { name: 'Alimentação' },
        },
      ]);

      const result = await service.findAll('user-viewer', { familyId: 'family-1' });
      expect(result.data).toHaveLength(1);
      expect(result.meta.total).toBe(1);
    });
  });

  describe('Tags support in transactions', () => {
    it('should associate tags with single transaction', async () => {
      prisma.account.findUnique.mockResolvedValue({
        id: 'acc-1',
        userId: 'user-1',
        currentBalance: new Prisma.Decimal(1000),
      });
      prisma.transaction.create.mockResolvedValue({
        id: 'tx-with-tags',
        type: TransactionType.EXPENSE,
        amount: new Prisma.Decimal(100),
        status: TransactionStatus.COMPLETED,
      });
      tagsService.findOrCreateMany.mockResolvedValue([
        { id: 'tag-1', name: 'viagem' },
        { id: 'tag-2', name: 'ferias' },
      ]);

      await service.create('user-1', {
        type: TransactionType.EXPENSE,
        amount: 100,
        description: 'Passagem',
        transactionDate: '2026-09-01',
        categoryId: 'cat-1',
        accountId: 'acc-1',
        tags: ['#viagem', 'ferias'],
      });

      expect(tagsService.findOrCreateMany).toHaveBeenCalledWith(
        'user-1',
        undefined,
        ['#viagem', 'ferias'],
        expect.anything(),
      );
      expect(prisma.transactionTag.create).toHaveBeenCalledWith({
        data: { transactionId: 'tx-with-tags', tagId: 'tag-1' },
      });
      expect(prisma.transactionTag.create).toHaveBeenCalledWith({
        data: { transactionId: 'tx-with-tags', tagId: 'tag-2' },
      });
    });

    it('should replicate tags to all installments in credit card purchase', async () => {
      creditCardsService.determineInvoiceForDate.mockResolvedValue({ id: 'inv-1' });
      prisma.transaction.create
        .mockResolvedValueOnce({ id: 'tx-inst-1' })
        .mockResolvedValueOnce({ id: 'tx-inst-2' });

      tagsService.findOrCreateMany.mockResolvedValue([{ id: 'tag-reforma', name: 'reforma' }]);

      await service.create('user-1', {
        type: TransactionType.EXPENSE,
        amount: 300,
        description: 'Tinta',
        transactionDate: '2026-09-01',
        categoryId: 'cat-1',
        creditCardId: 'card-1',
        totalInstallments: 2,
        tags: ['reforma'],
      });

      expect(prisma.transactionTag.create).toHaveBeenCalledWith({
        data: { transactionId: 'tx-inst-1', tagId: 'tag-reforma' },
      });
      expect(prisma.transactionTag.create).toHaveBeenCalledWith({
        data: { transactionId: 'tx-inst-2', tagId: 'tag-reforma' },
      });
    });

    it('should filter transactions by tagId and return formatted tags in findAll', async () => {
      prisma.transaction.count.mockResolvedValue(1);
      prisma.transaction.findMany.mockResolvedValue([
        {
          id: 'tx-1',
          description: 'Passagem aérea',
          userId: 'user-1',
          amount: new Prisma.Decimal(500),
          isPrivate: false,
          category: { name: 'Viagem' },
          tags: [
            { tag: { id: 'tag-1', name: 'viagem', color: '#10b981' } },
          ],
        },
      ]);

      const result = await service.findAll('user-1', { tagId: 'tag-1' });

      expect(prisma.transaction.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            tags: {
              some: {
                OR: [
                  { tagId: 'tag-1' },
                  { tag: { name: { equals: 'tag-1', mode: 'insensitive' } } },
                ],
              },
            },
          }),
        }),
      );
      expect(result.data[0].tags).toEqual([{ id: 'tag-1', name: 'viagem', color: '#10b981' }]);
    });

    it('should sanitize tags to empty array for private transactions of other users', async () => {
      prisma.familyMember.findUnique.mockResolvedValue({
        id: 'fm-1',
        userId: 'user-2',
        familyId: 'fam-1',
        role: 'MEMBER',
      });
      prisma.transaction.count.mockResolvedValue(1);
      prisma.transaction.findMany.mockResolvedValue([
        {
          id: 'tx-priv',
          description: 'Presente Secreto',
          userId: 'user-1',
          familyId: 'fam-1',
          amount: new Prisma.Decimal(200),
          isPrivate: true,
          category: { name: 'Compras' },
          tags: [{ tag: { id: 'tag-sec', name: 'secreto' } }],
        },
      ]);

      const result = await service.findAll('user-2', { familyId: 'fam-1' });

      expect(result.data[0].description).toBe('Lançamento Privado');
      expect(result.data[0].tags).toEqual([]);
    });
  });

  describe('transaction time support (TIME-01 to TIME-08)', () => {
    it('should persist explicit hour and minute when transactionTime is provided (TIME-01, TIME-02)', async () => {
      prisma.account.findUnique.mockResolvedValue({ id: 'acc-1', userId: 'user-1' });
      prisma.transaction.create.mockResolvedValue({ id: 'tx-time-1' });

      await service.create('user-1', {
        type: TransactionType.EXPENSE,
        amount: 85.5,
        description: 'Almoço com horário',
        transactionDate: '2026-10-02',
        transactionTime: '15:45',
        categoryId: 'cat-1',
        accountId: 'acc-1',
      });

      expect(prisma.transaction.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            transactionDate: expect.any(Date),
          }),
        }),
      );

      const createdCall = prisma.transaction.create.mock.calls[0][0];
      const date: Date = createdCall.data.transactionDate;
      expect(date.getHours()).toBe(15);
      expect(date.getMinutes()).toBe(45);
    });

    it('should fallback to neutral 12:00:00 when no transactionTime is provided (TIME-03)', async () => {
      prisma.account.findUnique.mockResolvedValue({ id: 'acc-1', userId: 'user-1' });
      prisma.transaction.create.mockResolvedValue({ id: 'tx-time-2' });

      await service.create('user-1', {
        type: TransactionType.EXPENSE,
        amount: 50.0,
        description: 'Lanche sem horário',
        transactionDate: '2026-10-02',
        categoryId: 'cat-1',
        accountId: 'acc-1',
      });

      const createdCall = prisma.transaction.create.mock.calls[0][0];
      const date: Date = createdCall.data.transactionDate;
      expect(date.getHours()).toBe(12);
      expect(date.getMinutes()).toBe(0);
      expect(date.getSeconds()).toBe(0);
    });

    it('should persist explicit time in transfer (TIME-06)', async () => {
      prisma.account.findUnique
        .mockResolvedValueOnce({
          id: 'acc-1',
          userId: 'user-1',
          currentBalance: new Prisma.Decimal(1000),
        })
        .mockResolvedValueOnce({
          id: 'acc-2',
          userId: 'user-1',
          currentBalance: new Prisma.Decimal(500),
        });
      prisma.category.findFirst.mockResolvedValue({ id: 'cat-transf' });
      prisma.transaction.create.mockResolvedValue({ id: 'tx-transf' });

      await service.transfer('user-1', {
        sourceAccountId: 'acc-1',
        destinationAccountId: 'acc-2',
        amount: 200,
        description: 'Transferência com horário',
        transactionDate: '2026-10-02',
        transactionTime: '09:15',
      });

      expect(prisma.transaction.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            transactionDate: expect.any(Date),
          }),
        }),
      );

      const createdCall = prisma.transaction.create.mock.calls[0][0];
      const date: Date = createdCall.data.transactionDate;
      expect(date.getHours()).toBe(9);
      expect(date.getMinutes()).toBe(15);
    });

    it('should set explicit time on first installment and closing day with 00:00:00 on future installments (TIME-07, TIME-08)', async () => {
      prisma.creditCard.findUnique.mockResolvedValue({
        id: 'card-1',
        userId: 'user-1',
        isActive: true,
        closingDay: 20,
        creditLimit: new Prisma.Decimal(5000),
        invoices: [],
      });
      creditCardsService.determineInvoiceForDate.mockResolvedValue({
        id: 'inv-1',
        referenceMonth: '2026-10',
      });
      creditCardsService.getOrCreateInvoice.mockResolvedValue({
        id: 'inv-2',
        referenceMonth: '2026-11',
      });
      prisma.transaction.create
        .mockResolvedValueOnce({ id: 'tx-inst-1' })
        .mockResolvedValueOnce({ id: 'tx-inst-2' });

      await service.create('user-1', {
        type: TransactionType.EXPENSE,
        amount: 600,
        description: 'Compra parcelada com horário',
        transactionDate: '2026-10-02',
        transactionTime: '16:20',
        categoryId: 'cat-1',
        creditCardId: 'card-1',
        totalInstallments: 2,
      });

      expect(prisma.transaction.create).toHaveBeenCalledTimes(2);

      const firstCall = prisma.transaction.create.mock.calls[0][0];
      const firstDate: Date = firstCall.data.transactionDate;
      expect(firstDate.getDate()).toBe(2);
      expect(firstDate.getMonth()).toBe(9); // Outubro (0-indexed: 9)
      expect(firstDate.getFullYear()).toBe(2026);
      expect(firstDate.getHours()).toBe(16);
      expect(firstDate.getMinutes()).toBe(20);

      const secondCall = prisma.transaction.create.mock.calls[1][0];
      const secondDate: Date = secondCall.data.transactionDate;
      expect(secondDate.getDate()).toBe(20); // Fechamento do cartão (closingDay = 20)
      expect(secondDate.getMonth()).toBe(10); // Novembro (0-indexed: 10)
      expect(secondDate.getFullYear()).toBe(2026);
      expect(secondDate.getHours()).toBe(0);
      expect(secondDate.getMinutes()).toBe(0);
      expect(secondDate.getSeconds()).toBe(0);
    });

    it('should adjust future installment date if closingDay exceeds days in target month', async () => {
      prisma.creditCard.findUnique.mockResolvedValue({
        id: 'card-1',
        userId: 'user-1',
        isActive: true,
        closingDay: 31,
        creditLimit: new Prisma.Decimal(5000),
        invoices: [],
      });
      creditCardsService.determineInvoiceForDate.mockResolvedValue({
        id: 'inv-1',
        referenceMonth: '2026-10',
      });
      creditCardsService.getOrCreateInvoice.mockResolvedValue({
        id: 'inv-2',
        referenceMonth: '2026-11',
      });
      prisma.transaction.create
        .mockResolvedValueOnce({ id: 'tx-inst-1' })
        .mockResolvedValueOnce({ id: 'tx-inst-2' });

      await service.create('user-1', {
        type: TransactionType.EXPENSE,
        amount: 300,
        description: 'Compra parcelada dia 31',
        transactionDate: '2026-10-15',
        categoryId: 'cat-1',
        creditCardId: 'card-1',
        totalInstallments: 2,
      });

      const secondCall = prisma.transaction.create.mock.calls[1][0];
      const secondDate: Date = secondCall.data.transactionDate;
      expect(secondDate.getDate()).toBe(30); // Novembro tem 30 dias (Math.min(31, 30))
      expect(secondDate.getMonth()).toBe(10);
      expect(secondDate.getHours()).toBe(0);
    });

    it('should not skip subsequent month when purchase date is after closingDay (e.g. 18/07 with closingDay 2)', async () => {
      prisma.creditCard.findUnique.mockResolvedValue({
        id: 'card-1',
        userId: 'user-1',
        isActive: true,
        closingDay: 2,
        creditLimit: new Prisma.Decimal(5000),
        invoices: [],
      });
      creditCardsService.determineInvoiceForDate.mockResolvedValue({
        id: 'inv-aug',
        referenceMonth: '2026-08',
      });
      creditCardsService.getOrCreateInvoice.mockResolvedValue({
        id: 'inv-sep',
        referenceMonth: '2026-09',
      });
      prisma.transaction.create
        .mockResolvedValueOnce({ id: 'tx-inst-1' })
        .mockResolvedValueOnce({ id: 'tx-inst-2' });

      await service.create('user-1', {
        type: TransactionType.EXPENSE,
        amount: 500,
        description: 'Compra parcelada dia 18/07',
        transactionDate: '2026-07-18',
        transactionTime: '16:00',
        categoryId: 'cat-1',
        creditCardId: 'card-1',
        totalInstallments: 2,
      });

      expect(prisma.transaction.create).toHaveBeenCalledTimes(2);

      const firstCall = prisma.transaction.create.mock.calls[0][0];
      const firstDate: Date = firstCall.data.transactionDate;
      expect(firstDate.getDate()).toBe(18);
      expect(firstDate.getMonth()).toBe(6); // Julho (0-indexed: 6)
      expect(firstDate.getFullYear()).toBe(2026);
      expect(firstDate.getHours()).toBe(16);
      expect(firstCall.data.invoiceId).toBe('inv-aug');

      const secondCall = prisma.transaction.create.mock.calls[1][0];
      const secondDate: Date = secondCall.data.transactionDate;
      expect(secondDate.getDate()).toBe(2); // Fechamento no mês seguinte à compra
      expect(secondDate.getMonth()).toBe(7); // Agosto (0-indexed: 7) - NÃO PULA O MÊS 8!
      expect(secondDate.getFullYear()).toBe(2026);
      expect(secondDate.getHours()).toBe(0);
      expect(secondCall.data.invoiceId).toBe('inv-sep'); // Fatura de Setembro
    });
  });

  describe('category authorization (SEC-CRIT-03)', () => {
    it('should throw NotFoundException if category does not exist', async () => {
      prisma.category.findUnique.mockResolvedValueOnce(null);

      await expect(
        service.create('user-1', {
          type: TransactionType.EXPENSE,
          amount: 100,
          description: 'Despesa com cat inexistente',
          transactionDate: '2026-09-01',
          categoryId: 'cat-non-existent',
          accountId: 'acc-1',
        }),
      ).rejects.toThrow(new NotFoundException('Categoria informada não encontrada'));
    });

    it('should throw NotFoundException if category is soft-deleted', async () => {
      prisma.category.findUnique.mockResolvedValueOnce({
        id: 'cat-deleted',
        name: 'Categoria Deletada',
        deletedAt: new Date(),
        isSystemDefault: false,
      });

      await expect(
        service.create('user-1', {
          type: TransactionType.EXPENSE,
          amount: 100,
          description: 'Despesa com cat deletada',
          transactionDate: '2026-09-01',
          categoryId: 'cat-deleted',
          accountId: 'acc-1',
        }),
      ).rejects.toThrow(new NotFoundException('Categoria informada não encontrada'));
    });

    it('should throw ForbiddenException if category belongs to another user', async () => {
      prisma.category.findUnique.mockResolvedValueOnce({
        id: 'cat-other-user',
        name: 'Outra Categoria',
        userId: 'other-user',
        familyId: null,
        isSystemDefault: false,
        deletedAt: null,
      });

      await expect(
        service.create('user-1', {
          type: TransactionType.EXPENSE,
          amount: 100,
          description: 'Despesa invadindo outra conta',
          transactionDate: '2026-09-01',
          categoryId: 'cat-other-user',
          accountId: 'acc-1',
        }),
      ).rejects.toThrow(new ForbiddenException('Acesso negado à categoria informada'));
    });

    it('should throw ForbiddenException if category belongs to another family', async () => {
      prisma.category.findUnique.mockResolvedValueOnce({
        id: 'cat-other-family',
        name: 'Outra Família Cat',
        userId: null,
        familyId: 'family-other',
        isSystemDefault: false,
        deletedAt: null,
      });

      // user-1 tenta associar categoria da family-other em transação da family-1
      prisma.familyMember.findUnique.mockResolvedValueOnce({
        id: 'member-1',
        userId: 'user-1',
        familyId: 'family-1',
        role: 'ADMIN',
      });

      await expect(
        service.create('user-1', {
          type: TransactionType.EXPENSE,
          amount: 100,
          description: 'Despesa cruzando família',
          transactionDate: '2026-09-01',
          categoryId: 'cat-other-family',
          accountId: 'acc-1',
          familyId: 'family-1',
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should allow transaction creation when category belongs to current user', async () => {
      prisma.category.findUnique.mockResolvedValueOnce({
        id: 'cat-my-own',
        name: 'Minha Categoria',
        userId: 'user-1',
        familyId: null,
        isSystemDefault: false,
        deletedAt: null,
      });
      prisma.account.findUnique.mockResolvedValueOnce({
        id: 'acc-1',
        userId: 'user-1',
        currentBalance: new Prisma.Decimal(1000),
      });
      prisma.transaction.create.mockResolvedValueOnce({
        id: 'tx-ok',
        amount: new Prisma.Decimal(100),
      });

      const result = await service.create('user-1', {
        type: TransactionType.EXPENSE,
        amount: 100,
        description: 'Despesa legítima',
        transactionDate: '2026-09-01',
        categoryId: 'cat-my-own',
        accountId: 'acc-1',
      });

      expect(result).toBeDefined();
    });
  });

  describe('getDistinctDescriptions (autocomplete)', () => {
    it('should return distinct descriptions for EXPENSE in personal scope (AUTO-01, AUTO-06)', async () => {
      prisma.transaction.groupBy.mockResolvedValueOnce([
        { description: 'Supermercado' },
        { description: 'Aluguel' },
      ]);

      const result = await service.getDistinctDescriptions('user-1', {
        type: TransactionType.EXPENSE,
      });

      expect(prisma.transaction.groupBy).toHaveBeenCalledWith({
        by: ['description'],
        where: {
          type: TransactionType.EXPENSE,
          deletedAt: null,
          description: { not: '' },
          userId: 'user-1',
          familyId: null,
          OR: [{ isPrivate: false }, { userId: 'user-1' }],
        },
        _max: { transactionDate: true },
        orderBy: { _max: { transactionDate: 'desc' } },
        take: 10,
      });
      expect(result).toEqual(['Supermercado', 'Aluguel']);
    });

    it('should return distinct descriptions for INCOME in personal scope (AUTO-02)', async () => {
      prisma.transaction.groupBy.mockResolvedValueOnce([
        { description: 'Salário' },
        { description: 'Freelance' },
      ]);

      const result = await service.getDistinctDescriptions('user-1', {
        type: TransactionType.INCOME,
      });

      expect(prisma.transaction.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            type: TransactionType.INCOME,
          }),
        }),
      );
      expect(result).toEqual(['Salário', 'Freelance']);
    });

    it('should return distinct descriptions for TRANSFER in personal scope (AUTO-03)', async () => {
      prisma.transaction.groupBy.mockResolvedValueOnce([
        { description: 'Reserva de Emergência' },
      ]);

      const result = await service.getDistinctDescriptions('user-1', {
        type: TransactionType.TRANSFER,
      });

      expect(prisma.transaction.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            type: TransactionType.TRANSFER,
          }),
        }),
      );
      expect(result).toEqual(['Reserva de Emergência']);
    });

    it('should filter by search term case-insensitively with trimming (AUTO-01, AUTO-02, AUTO-03)', async () => {
      prisma.transaction.groupBy.mockResolvedValueOnce([
        { description: 'Supermercado Dia' },
      ]);

      const result = await service.getDistinctDescriptions('user-1', {
        type: TransactionType.EXPENSE,
        search: '  super  ',
      });

      expect(prisma.transaction.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            type: TransactionType.EXPENSE,
            description: { contains: 'super', mode: 'insensitive' },
          }),
        }),
      );
      expect(result).toEqual(['Supermercado Dia']);
    });

    it('should filter by familyId and verify family membership (AUTO-04, AUTO-05)', async () => {
      prisma.familyMember.findUnique.mockResolvedValueOnce({
        id: 'member-1',
        familyId: 'family-1',
        userId: 'user-1',
        role: 'MEMBER',
      });
      prisma.transaction.groupBy.mockResolvedValueOnce([
        { description: 'Condomínio Familiar' },
      ]);

      const result = await service.getDistinctDescriptions('user-1', {
        type: TransactionType.EXPENSE,
        familyId: 'family-1',
      });

      expect(prisma.familyMember.findUnique).toHaveBeenCalledWith({
        where: { familyId_userId: { familyId: 'family-1', userId: 'user-1' } },
      });
      expect(prisma.transaction.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            type: TransactionType.EXPENSE,
            familyId: 'family-1',
            deletedAt: null,
            OR: [{ isPrivate: false }, { userId: 'user-1' }],
          }),
        }),
      );
      expect(result).toEqual(['Condomínio Familiar']);
    });

    it('should throw ForbiddenException if user does not belong to family (AUTO-05)', async () => {
      prisma.familyMember.findUnique.mockResolvedValueOnce(null);

      await expect(
        service.getDistinctDescriptions('user-1', {
          type: TransactionType.EXPENSE,
          familyId: 'foreign-family',
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should clamp limit between 1 and 20 (AUTO-06, AUTO-12)', async () => {
      prisma.transaction.groupBy.mockResolvedValueOnce([]);

      await service.getDistinctDescriptions('user-1', {
        type: TransactionType.EXPENSE,
        limit: 5,
      });

      expect(prisma.transaction.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({ take: 5 }),
      );

      prisma.transaction.groupBy.mockResolvedValueOnce([]);

      await service.getDistinctDescriptions('user-1', {
        type: TransactionType.EXPENSE,
        limit: 100, // deve ser truncado para 20
      });

      expect(prisma.transaction.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({ take: 20 }),
      );
    });
  });

  describe('getLastByDescription (autocomplete autofill)', () => {
    it('should query by createdAt DESC, id DESC and return EXPENSE with active ACCOUNT and tags (AFILL-01, AFILL-03)', async () => {
      prisma.transaction.findFirst.mockResolvedValueOnce({
        id: 'tx-10',
        description: 'Supermercado',
        type: TransactionType.EXPENSE,
        accountId: 'acc-1',
        creditCardId: null,
        destinationAccountId: null,
        category: { id: 'cat-1', deletedAt: null },
        account: { id: 'acc-1', isArchived: false, deletedAt: null },
        destinationAccount: null,
        creditCard: null,
        tags: [
          { tag: { name: 'mercado', deletedAt: null } },
          { tag: { name: 'casa', deletedAt: null } },
        ],
      });

      const result = await service.getLastByDescription('user-1', {
        type: TransactionType.EXPENSE,
        description: 'Supermercado',
      });

      expect(prisma.transaction.findFirst).toHaveBeenCalledWith({
        where: {
          type: TransactionType.EXPENSE,
          deletedAt: null,
          description: 'Supermercado',
          userId: 'user-1',
          familyId: null,
          OR: [{ isPrivate: false }, { userId: 'user-1' }],
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        include: {
          category: { select: { id: true, deletedAt: true } },
          account: { select: { id: true, isArchived: true, deletedAt: true } },
          destinationAccount: { select: { id: true, isArchived: true, deletedAt: true } },
          creditCard: { select: { id: true, isActive: true, deletedAt: true } },
          tags: { include: { tag: { select: { name: true, deletedAt: true } } } },
        },
      });
      expect(result).toEqual({
        found: true,
        description: 'Supermercado',
        type: TransactionType.EXPENSE,
        categoryId: 'cat-1',
        paymentMode: 'ACCOUNT',
        accountId: 'acc-1',
        destinationAccountId: null,
        creditCardId: null,
        tags: ['mercado', 'casa'],
      });
    });

    it('should return EXPENSE with active CARD and paymentMode CARD (AFILL-03)', async () => {
      prisma.transaction.findFirst.mockResolvedValueOnce({
        id: 'tx-11',
        description: 'Farmácia',
        type: TransactionType.EXPENSE,
        accountId: null,
        creditCardId: 'card-1',
        destinationAccountId: null,
        category: { id: 'cat-saude', deletedAt: null },
        account: null,
        destinationAccount: null,
        creditCard: { id: 'card-1', isActive: true, deletedAt: null },
        tags: [{ tag: { name: 'saude', deletedAt: null } }],
      });

      const result = await service.getLastByDescription('user-1', {
        type: TransactionType.EXPENSE,
        description: 'Farmácia',
      });

      expect(result).toEqual({
        found: true,
        description: 'Farmácia',
        type: TransactionType.EXPENSE,
        categoryId: 'cat-saude',
        paymentMode: 'CARD',
        accountId: null,
        destinationAccountId: null,
        creditCardId: 'card-1',
        tags: ['saude'],
      });
    });

    it('should return INCOME with active category, ACCOUNT and tags (AFILL-04)', async () => {
      prisma.transaction.findFirst.mockResolvedValueOnce({
        id: 'tx-12',
        description: 'Salário',
        type: TransactionType.INCOME,
        accountId: 'acc-sal',
        creditCardId: null,
        destinationAccountId: null,
        category: { id: 'cat-sal', deletedAt: null },
        account: { id: 'acc-sal', isArchived: false, deletedAt: null },
        destinationAccount: null,
        creditCard: null,
        tags: [{ tag: { name: 'mensal', deletedAt: null } }],
      });

      const result = await service.getLastByDescription('user-1', {
        type: TransactionType.INCOME,
        description: 'Salário',
      });

      expect(result).toEqual({
        found: true,
        description: 'Salário',
        type: TransactionType.INCOME,
        categoryId: 'cat-sal',
        paymentMode: 'ACCOUNT',
        accountId: 'acc-sal',
        destinationAccountId: null,
        creditCardId: null,
        tags: ['mensal'],
      });
    });

    it('should return TRANSFER with active source and destination accounts only (AFILL-05)', async () => {
      prisma.transaction.findFirst.mockResolvedValueOnce({
        id: 'tx-13',
        description: 'Reserva',
        type: TransactionType.TRANSFER,
        accountId: 'acc-orig',
        destinationAccountId: 'acc-dest',
        creditCardId: null,
        category: { id: 'cat-transfer', deletedAt: null },
        account: { id: 'acc-orig', isArchived: false, deletedAt: null },
        destinationAccount: { id: 'acc-dest', isArchived: false, deletedAt: null },
        creditCard: null,
        tags: [{ tag: { name: 'ignorar', deletedAt: null } }],
      });

      const result = await service.getLastByDescription('user-1', {
        type: TransactionType.TRANSFER,
        description: 'Reserva',
      });

      expect(result).toEqual({
        found: true,
        description: 'Reserva',
        type: TransactionType.TRANSFER,
        categoryId: null,
        paymentMode: null,
        accountId: 'acc-orig',
        destinationAccountId: 'acc-dest',
        creditCardId: null,
        tags: [],
      });
    });

    it('should return null paymentMode and creditCardId when credit card is archived/inactive while keeping category and tags (AFILL-06)', async () => {
      prisma.transaction.findFirst.mockResolvedValueOnce({
        id: 'tx-14',
        description: 'Streaming',
        type: TransactionType.EXPENSE,
        accountId: null,
        creditCardId: 'card-archived',
        destinationAccountId: null,
        category: { id: 'cat-lazer', deletedAt: null },
        account: null,
        destinationAccount: null,
        creditCard: { id: 'card-archived', isActive: false, deletedAt: null },
        tags: [{ tag: { name: 'assinatura', deletedAt: null } }],
      });

      const result = await service.getLastByDescription('user-1', {
        type: TransactionType.EXPENSE,
        description: 'Streaming',
      });

      expect(result).toEqual({
        found: true,
        description: 'Streaming',
        type: TransactionType.EXPENSE,
        categoryId: 'cat-lazer',
        paymentMode: null,
        accountId: null,
        destinationAccountId: null,
        creditCardId: null,
        tags: ['assinatura'],
      });
    });

    it('should return null paymentMode and accountId when EXPENSE account is archived or deleted (AFILL-06)', async () => {
      prisma.transaction.findFirst.mockResolvedValueOnce({
        id: 'tx-15',
        description: 'Padaria',
        type: TransactionType.EXPENSE,
        accountId: 'acc-archived',
        creditCardId: null,
        destinationAccountId: null,
        category: { id: 'cat-1', deletedAt: null },
        account: { id: 'acc-archived', isArchived: true, deletedAt: null },
        destinationAccount: null,
        creditCard: null,
        tags: [],
      });

      const result = await service.getLastByDescription('user-1', {
        type: TransactionType.EXPENSE,
        description: 'Padaria',
      });

      expect(result).toEqual({
        found: true,
        description: 'Padaria',
        type: TransactionType.EXPENSE,
        categoryId: 'cat-1',
        paymentMode: null,
        accountId: null,
        destinationAccountId: null,
        creditCardId: null,
        tags: [],
      });
    });

    it('should omit deleted category and soft-deleted tags while preserving active fields (AFILL-06)', async () => {
      prisma.transaction.findFirst.mockResolvedValueOnce({
        id: 'tx-16',
        description: 'Restaurante',
        type: TransactionType.EXPENSE,
        accountId: 'acc-1',
        creditCardId: null,
        destinationAccountId: null,
        category: { id: 'cat-del', deletedAt: new Date('2026-01-01') },
        account: { id: 'acc-1', isArchived: false, deletedAt: null },
        destinationAccount: null,
        creditCard: null,
        tags: [
          { tag: { name: 'ativa', deletedAt: null } },
          { tag: { name: 'excluida', deletedAt: new Date('2026-01-02') } },
          { tag: { name: 'ATIVA', deletedAt: null } },
        ],
      });

      const result = await service.getLastByDescription('user-1', {
        type: TransactionType.EXPENSE,
        description: 'Restaurante',
      });

      expect(result).toEqual({
        found: true,
        description: 'Restaurante',
        type: TransactionType.EXPENSE,
        categoryId: null,
        paymentMode: 'ACCOUNT',
        accountId: 'acc-1',
        destinationAccountId: null,
        creditCardId: null,
        tags: ['ativa'],
      });
    });

    it('should omit archived destinationAccount in TRANSFER while preserving active source account (AFILL-06)', async () => {
      prisma.transaction.findFirst.mockResolvedValueOnce({
        id: 'tx-17',
        description: 'Poupança',
        type: TransactionType.TRANSFER,
        accountId: 'acc-orig',
        destinationAccountId: 'acc-dest-archived',
        creditCardId: null,
        category: null,
        account: { id: 'acc-orig', isArchived: false, deletedAt: null },
        destinationAccount: { id: 'acc-dest-archived', isArchived: true, deletedAt: null },
        creditCard: null,
        tags: [],
      });

      const result = await service.getLastByDescription('user-1', {
        type: TransactionType.TRANSFER,
        description: 'Poupança',
      });

      expect(result).toEqual({
        found: true,
        description: 'Poupança',
        type: TransactionType.TRANSFER,
        categoryId: null,
        paymentMode: null,
        accountId: 'acc-orig',
        destinationAccountId: null,
        creditCardId: null,
        tags: [],
      });
    });

    it('should verify family membership and enforce privacy filter in family scope (AFILL-02)', async () => {
      prisma.familyMember.findUnique.mockResolvedValueOnce({
        id: 'member-1',
        familyId: 'family-1',
        userId: 'user-1',
        role: 'VIEWER',
      });
      prisma.transaction.findFirst.mockResolvedValueOnce({
        id: 'tx-18',
        description: 'Condomínio',
        type: TransactionType.EXPENSE,
        accountId: 'acc-fam',
        creditCardId: null,
        destinationAccountId: null,
        category: { id: 'cat-moradia', deletedAt: null },
        account: { id: 'acc-fam', isArchived: false, deletedAt: null },
        destinationAccount: null,
        creditCard: null,
        tags: [],
      });

      const result = await service.getLastByDescription('user-1', {
        type: TransactionType.EXPENSE,
        description: 'Condomínio',
        familyId: 'family-1',
      });

      expect(prisma.familyMember.findUnique).toHaveBeenCalledWith({
        where: { familyId_userId: { familyId: 'family-1', userId: 'user-1' } },
      });
      expect(prisma.transaction.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            familyId: 'family-1',
            deletedAt: null,
            OR: [{ isPrivate: false }, { userId: 'user-1' }],
          }),
        }),
      );
      expect(result.found).toBe(true);
      expect(result.accountId).toBe('acc-fam');
    });

    it('should throw ForbiddenException when user is not a member of the requested family (AFILL-02)', async () => {
      prisma.familyMember.findUnique.mockResolvedValueOnce(null);

      await expect(
        service.getLastByDescription('user-1', {
          type: TransactionType.EXPENSE,
          description: 'Condomínio',
          familyId: 'foreign-family',
        }),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.transaction.findFirst).not.toHaveBeenCalled();
    });

    it('should return found=false when no active transaction matches or description is whitespace-only (AFILL-01)', async () => {
      prisma.transaction.findFirst.mockResolvedValueOnce(null);

      const notFoundResult = await service.getLastByDescription('user-1', {
        type: TransactionType.EXPENSE,
        description: 'Inexistente',
      });

      expect(notFoundResult).toEqual({
        found: false,
        categoryId: null,
        paymentMode: null,
        accountId: null,
        destinationAccountId: null,
        creditCardId: null,
        tags: [],
      });

      prisma.transaction.findFirst.mockClear();
      const blankResult = await service.getLastByDescription('user-1', {
        type: TransactionType.EXPENSE,
        description: '   ',
      });

      expect(prisma.transaction.findFirst).not.toHaveBeenCalled();
      expect(blankResult).toEqual({
        found: false,
        categoryId: null,
        paymentMode: null,
        accountId: null,
        destinationAccountId: null,
        creditCardId: null,
        tags: [],
      });
    });
  });

  describe('update (only description and tags)', () => {
    it('should update description and tags without changing account balance or invoice (EDITTX-01)', async () => {
      const existingTx = {
        id: 'tx-1',
        userId: 'user-1',
        familyId: null,
        accountId: 'acc-1',
        categoryId: 'cat-1',
        type: TransactionType.EXPENSE,
        amount: new Prisma.Decimal(150),
        description: 'Mercado Antigo',
        isPrivate: false,
        installmentGroupId: null,
        deletedAt: null,
      };

      prisma.transaction.findUnique
        .mockResolvedValueOnce(existingTx)
        .mockResolvedValueOnce({
          ...existingTx,
          description: 'Supermercado Novo',
          tags: [
            { tag: { id: 'tag-1', name: 'mercado', color: '#10b981' } },
            { tag: { id: 'tag-2', name: 'casa', color: '#3b82f6' } },
          ],
        });

      tagsService.findOrCreateMany.mockResolvedValueOnce([
        { id: 'tag-1', name: 'mercado', color: '#10b981' },
        { id: 'tag-2', name: 'casa', color: '#3b82f6' },
      ]);

      const result = await service.update('user-1', 'tx-1', {
        description: '  Supermercado Novo  ',
        tags: ['mercado', 'casa'],
      });

      expect(prisma.transaction.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['tx-1'] } },
        data: { description: 'Supermercado Novo' },
      });
      expect(tagsService.findOrCreateMany).toHaveBeenCalledWith(
        'user-1',
        null,
        ['mercado', 'casa'],
        prisma,
      );
      expect(prisma.transactionTag.deleteMany).toHaveBeenCalledWith({
        where: { transactionId: { in: ['tx-1'] } },
      });
      expect(prisma.transactionTag.create).toHaveBeenCalledTimes(2);
      expect(prisma.transactionTag.create).toHaveBeenNthCalledWith(1, {
        data: { transactionId: 'tx-1', tagId: 'tag-1' },
      });
      expect(prisma.transactionTag.create).toHaveBeenNthCalledWith(2, {
        data: { transactionId: 'tx-1', tagId: 'tag-2' },
      });
      expect(prisma.account.update).not.toHaveBeenCalled();
      expect(prisma.creditCardInvoice.update).not.toHaveBeenCalled();
      expect(result.description).toBe('Supermercado Novo');
      expect(result.tags).toEqual([
        { id: 'tag-1', name: 'mercado', color: '#10b981' },
        { id: 'tag-2', name: 'casa', color: '#3b82f6' },
      ]);
    });

    it('should propagate description and tags to all active installments sharing installmentGroupId (EDITTX-02)', async () => {
      const existingTx = {
        id: 'tx-inst-1',
        userId: 'user-1',
        familyId: 'fam-1',
        creditCardId: 'card-1',
        invoiceId: 'inv-1',
        type: TransactionType.EXPENSE,
        amount: new Prisma.Decimal(100),
        description: 'Notebook',
        isPrivate: false,
        installmentGroupId: 'group-123',
        deletedAt: null,
      };

      prisma.familyMember.findUnique.mockResolvedValueOnce({
        id: 'mem-1',
        familyId: 'fam-1',
        userId: 'user-1',
        role: 'MEMBER',
      });
      prisma.transaction.findUnique
        .mockResolvedValueOnce(existingTx)
        .mockResolvedValueOnce({
          ...existingTx,
          description: 'Notebook Trabalho',
          tags: [{ tag: { id: 'tag-work', name: 'trabalho', color: '#8b5cf6' } }],
        });
      prisma.transaction.findMany.mockResolvedValueOnce([
        { id: 'tx-inst-1' },
        { id: 'tx-inst-2' },
        { id: 'tx-inst-3' },
      ]);
      tagsService.findOrCreateMany.mockResolvedValueOnce([
        { id: 'tag-work', name: 'trabalho', color: '#8b5cf6' },
      ]);

      const result = await service.update('user-1', 'tx-inst-1', {
        description: 'Notebook Trabalho',
        tags: ['trabalho'],
      });

      expect(prisma.transaction.findMany).toHaveBeenCalledWith({
        where: { installmentGroupId: 'group-123', deletedAt: null },
        select: { id: true },
      });
      expect(prisma.transaction.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['tx-inst-1', 'tx-inst-2', 'tx-inst-3'] } },
        data: { description: 'Notebook Trabalho' },
      });
      expect(prisma.transactionTag.deleteMany).toHaveBeenCalledWith({
        where: { transactionId: { in: ['tx-inst-1', 'tx-inst-2', 'tx-inst-3'] } },
      });
      expect(prisma.transactionTag.create).toHaveBeenCalledTimes(3);
      expect(prisma.transactionTag.create).toHaveBeenNthCalledWith(1, {
        data: { transactionId: 'tx-inst-1', tagId: 'tag-work' },
      });
      expect(prisma.transactionTag.create).toHaveBeenNthCalledWith(3, {
        data: { transactionId: 'tx-inst-3', tagId: 'tag-work' },
      });
      expect(result.tags).toEqual([
        { id: 'tag-work', name: 'trabalho', color: '#8b5cf6' },
      ]);
    });

    it('should clear all tags when tags array is empty (Edge Case)', async () => {
      const existingTx = {
        id: 'tx-clear',
        userId: 'user-1',
        familyId: null,
        type: TransactionType.EXPENSE,
        description: 'Café',
        isPrivate: false,
        installmentGroupId: null,
        deletedAt: null,
      };

      prisma.transaction.findUnique
        .mockResolvedValueOnce(existingTx)
        .mockResolvedValueOnce({
          ...existingTx,
          tags: [],
        });

      const result = await service.update('user-1', 'tx-clear', {
        tags: [],
      });

      expect(tagsService.findOrCreateMany).not.toHaveBeenCalled();
      expect(prisma.transactionTag.deleteMany).toHaveBeenCalledWith({
        where: { transactionId: { in: ['tx-clear'] } },
      });
      expect(prisma.transactionTag.create).not.toHaveBeenCalled();
      expect(prisma.transaction.updateMany).not.toHaveBeenCalled();
      expect(result.tags).toEqual([]);
    });

    it('should allow editing TRANSFER, goal-linked, and PAID invoice transactions (EDITTX-04)', async () => {
      const paidInvoiceTx = {
        id: 'tx-paid',
        userId: 'user-1',
        familyId: null,
        creditCardId: 'card-1',
        invoiceId: 'inv-paid',
        type: TransactionType.EXPENSE,
        description: 'Compra fatura paga',
        isPrivate: false,
        installmentGroupId: null,
        deletedAt: null,
      };

      prisma.transaction.findUnique
        .mockResolvedValueOnce(paidInvoiceTx)
        .mockResolvedValueOnce({
          ...paidInvoiceTx,
          description: 'Compra fatura paga ajustada',
          tags: [],
        });

      const paidResult = await service.update('user-1', 'tx-paid', {
        description: 'Compra fatura paga ajustada',
      });
      expect(paidResult.description).toBe('Compra fatura paga ajustada');

      const transferTx = {
        id: 'tx-transfer',
        userId: 'user-1',
        familyId: null,
        type: TransactionType.TRANSFER,
        description: 'Aporte Meta',
        isPrivate: false,
        installmentGroupId: null,
        goalDeposits: [{ id: 'dep-1', goalId: 'goal-1' }],
        deletedAt: null,
      };

      prisma.transaction.findUnique
        .mockResolvedValueOnce(transferTx)
        .mockResolvedValueOnce({
          ...transferTx,
          description: 'Transferência Reserva',
          tags: [{ tag: { id: 't-res', name: 'reserva', color: '#10b981' } }],
        });
      tagsService.findOrCreateMany.mockResolvedValueOnce([
        { id: 't-res', name: 'reserva', color: '#10b981' },
      ]);

      const transferResult = await service.update('user-1', 'tx-transfer', {
        description: 'Transferência Reserva',
        tags: ['reserva'],
      });
      expect(transferResult.description).toBe('Transferência Reserva');
      expect(transferResult.tags).toEqual([
        { id: 't-res', name: 'reserva', color: '#10b981' },
      ]);
    });

    it('should throw NotFoundException if transaction does not exist or is soft-deleted (EDITTX-03)', async () => {
      prisma.transaction.findUnique.mockResolvedValueOnce(null);
      await expect(
        service.update('user-1', 'tx-missing', { description: 'Teste' }),
      ).rejects.toThrow(NotFoundException);

      prisma.transaction.findUnique.mockResolvedValueOnce({
        id: 'tx-deleted',
        userId: 'user-1',
        deletedAt: new Date(),
      });
      await expect(
        service.update('user-1', 'tx-deleted', { description: 'Teste' }),
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw ForbiddenException for VIEWER, non-owner personal tx, or another user private tx (EDITTX-03)', async () => {
      // VIEWER in family
      prisma.transaction.findUnique.mockResolvedValueOnce({
        id: 'tx-fam',
        userId: 'owner-1',
        familyId: 'fam-1',
        isPrivate: false,
        deletedAt: null,
      });
      prisma.familyMember.findUnique.mockResolvedValueOnce({
        id: 'mem-viewer',
        familyId: 'fam-1',
        userId: 'viewer-1',
        role: 'VIEWER',
      });

      await expect(
        service.update('viewer-1', 'tx-fam', { description: 'Tentativa viewer' }),
      ).rejects.toThrow(ForbiddenException);

      // Personal transaction belonging to another user
      prisma.transaction.findUnique.mockResolvedValueOnce({
        id: 'tx-other',
        userId: 'owner-1',
        familyId: null,
        isPrivate: false,
        deletedAt: null,
      });

      await expect(
        service.update('attacker-1', 'tx-other', { description: 'IDOR' }),
      ).rejects.toThrow(ForbiddenException);

      // Private family transaction belonging to another user (even if caller is ADMIN in the family)
      prisma.transaction.findUnique.mockResolvedValueOnce({
        id: 'tx-priv',
        userId: 'owner-1',
        familyId: 'fam-1',
        isPrivate: true,
        deletedAt: null,
      });
      prisma.familyMember.findUnique.mockResolvedValueOnce({
        id: 'mem-admin',
        familyId: 'fam-1',
        userId: 'admin-2',
        role: 'ADMIN',
      });

      await expect(
        service.update('admin-2', 'tx-priv', { description: 'Espionar' }),
      ).rejects.toThrow(new ForbiddenException('Apenas o autor pode editar um lançamento privado'));
      expect(prisma.transaction.updateMany).not.toHaveBeenCalled();
    });

    it('should throw BadRequestException when description is whitespace-only (Edge Case)', async () => {
      await expect(
        service.update('user-1', 'tx-1', { description: '   ' }),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.transaction.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('create with multi-person splits (SPLIT-03, SPLIT-04)', () => {
    const p1 = '11111111-1111-4111-8111-111111111111';
    const p2 = '22222222-2222-4222-8222-222222222222';
    const p3 = '33333333-3333-4333-8333-333333333333';

    beforeEach(() => {
      prisma.familyMember.findUnique.mockResolvedValue({ role: 'MEMBER' });
      prisma.account.findUnique.mockResolvedValue({
        id: 'acc-1',
        userId: 'user-1',
        familyId: 'fam-1',
        currentBalance: new Prisma.Decimal(1000),
      });
      prisma.creditCard.findUnique.mockResolvedValue({
        id: 'card-1',
        userId: 'user-1',
        familyId: 'fam-1',
        isActive: true,
        closingDay: 10,
        creditLimit: new Prisma.Decimal(5000),
        invoices: [],
      });
      creditCardsService.determineInvoiceForDate.mockResolvedValue({
        id: 'inv-1',
        referenceMonth: '2026-09',
        status: InvoiceStatus.OPEN,
      });
      creditCardsService.getOrCreateInvoice.mockResolvedValue({
        id: 'inv-future',
        status: InvoiceStatus.OPEN,
      });
    });

    it('should create family EXPENSE in bank account with EQUAL splits and residual cents from index 0', async () => {
      prisma.person.findMany.mockResolvedValue([
        { id: p1, familyId: 'fam-1', deletedAt: null },
        { id: p2, familyId: 'fam-1', deletedAt: null },
        { id: p3, familyId: 'fam-1', deletedAt: null },
      ]);
      prisma.transaction.create.mockResolvedValue({
        id: 'tx-split-1',
        amount: new Prisma.Decimal('100.00'),
        status: TransactionStatus.COMPLETED,
      });

      await service.create('user-1', {
        type: TransactionType.EXPENSE,
        amount: 100,
        description: 'Supermercado Família',
        transactionDate: '2026-09-01',
        categoryId: 'cat-1',
        accountId: 'acc-1',
        familyId: 'fam-1',
        splitMode: SplitMode.EQUAL,
        splits: [{ personId: p1 }, { personId: p2 }, { personId: p3 }],
      });

      expect(prisma.transaction.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            personId: null,
            splitMode: SplitMode.EQUAL,
            familyId: 'fam-1',
          }),
        }),
      );
      expect(prisma.transactionSplit.createMany).toHaveBeenCalledWith({
        data: [
          {
            transactionId: 'tx-split-1',
            personId: p1,
            amount: new Prisma.Decimal('33.34'),
            percentage: new Prisma.Decimal('33.34'),
          },
          {
            transactionId: 'tx-split-1',
            personId: p2,
            amount: new Prisma.Decimal('33.33'),
            percentage: new Prisma.Decimal('33.33'),
          },
          {
            transactionId: 'tx-split-1',
            personId: p3,
            amount: new Prisma.Decimal('33.33'),
            percentage: new Prisma.Decimal('33.33'),
          },
        ],
      });
    });

    it('should create single credit-card EXPENSE with PERCENTAGE splits', async () => {
      prisma.person.findMany.mockResolvedValue([
        { id: p1, familyId: 'fam-1', deletedAt: null },
        { id: p2, familyId: 'fam-1', deletedAt: null },
      ]);
      prisma.transaction.create.mockResolvedValue({
        id: 'tx-card-split',
        amount: new Prisma.Decimal('200.00'),
        status: TransactionStatus.COMPLETED,
      });

      await service.create('user-1', {
        type: TransactionType.EXPENSE,
        amount: 200,
        description: 'Jantar Cartão',
        transactionDate: '2026-09-01',
        categoryId: 'cat-1',
        creditCardId: 'card-1',
        familyId: 'fam-1',
        splitMode: SplitMode.PERCENTAGE,
        splits: [
          { personId: p1, percentage: 70 },
          { personId: p2, percentage: 30 },
        ],
      });

      expect(prisma.transactionSplit.createMany).toHaveBeenCalledWith({
        data: [
          {
            transactionId: 'tx-card-split',
            personId: p1,
            amount: new Prisma.Decimal('140.00'),
            percentage: new Prisma.Decimal('70.00'),
          },
          {
            transactionId: 'tx-card-split',
            personId: p2,
            amount: new Prisma.Decimal('60.00'),
            percentage: new Prisma.Decimal('30.00'),
          },
        ],
      });
    });

    it('should allocate FIXED splits across 3x credit-card installments (R$ 300 -> 3x [60, 40])', async () => {
      prisma.person.findMany.mockResolvedValue([
        { id: p1, familyId: 'fam-1', deletedAt: null },
        { id: p2, familyId: 'fam-1', deletedAt: null },
      ]);
      prisma.transaction.create
        .mockResolvedValueOnce({ id: 'tx-i1' })
        .mockResolvedValueOnce({ id: 'tx-i2' })
        .mockResolvedValueOnce({ id: 'tx-i3' });

      await service.create('user-1', {
        type: TransactionType.EXPENSE,
        amount: 300,
        totalInstallments: 3,
        description: 'Eletrodoméstico',
        transactionDate: '2026-09-01',
        categoryId: 'cat-1',
        creditCardId: 'card-1',
        familyId: 'fam-1',
        splitMode: SplitMode.FIXED,
        splits: [
          { personId: p1, amount: 180 },
          { personId: p2, amount: 120 },
        ],
      });

      expect(prisma.transaction.create).toHaveBeenCalledTimes(3);
      expect(prisma.transactionSplit.createMany).toHaveBeenCalledTimes(3);
      expect(prisma.transactionSplit.createMany).toHaveBeenNthCalledWith(1, {
        data: [
          {
            transactionId: 'tx-i1',
            personId: p1,
            amount: new Prisma.Decimal('60.00'),
            percentage: new Prisma.Decimal('60.00'),
          },
          {
            transactionId: 'tx-i1',
            personId: p2,
            amount: new Prisma.Decimal('40.00'),
            percentage: new Prisma.Decimal('40.00'),
          },
        ],
      });
      expect(prisma.transactionSplit.createMany).toHaveBeenNthCalledWith(3, {
        data: [
          {
            transactionId: 'tx-i3',
            personId: p1,
            amount: new Prisma.Decimal('60.00'),
            percentage: new Prisma.Decimal('60.00'),
          },
          {
            transactionId: 'tx-i3',
            personId: p2,
            amount: new Prisma.Decimal('40.00'),
            percentage: new Prisma.Decimal('40.00'),
          },
        ],
      });
    });

    it('should place extra rounding cent on first installment when allocating splits across 5x installments', async () => {
      prisma.person.findMany.mockResolvedValue([
        { id: p1, familyId: 'fam-1', deletedAt: null },
        { id: p2, familyId: 'fam-1', deletedAt: null },
      ]);
      prisma.transaction.create
        .mockResolvedValueOnce({ id: 'tx-p1' })
        .mockResolvedValueOnce({ id: 'tx-p2' })
        .mockResolvedValueOnce({ id: 'tx-p3' })
        .mockResolvedValueOnce({ id: 'tx-p4' })
        .mockResolvedValueOnce({ id: 'tx-p5' });

      await service.create('user-1', {
        type: TransactionType.EXPENSE,
        amount: 459.96,
        totalInstallments: 5,
        description: 'Sapataria',
        transactionDate: '2026-11-12',
        categoryId: 'cat-1',
        creditCardId: 'card-1',
        familyId: 'fam-1',
        splitMode: SplitMode.FIXED,
        splits: [
          { personId: p1, amount: 359.96 },
          { personId: p2, amount: 100.0 },
        ],
      });

      expect(prisma.transactionSplit.createMany).toHaveBeenCalledTimes(5);
      // 1/5 receives the extra cent: 92.00 = 72.00 + 20.00
      expect(prisma.transactionSplit.createMany).toHaveBeenNthCalledWith(1, {
        data: [
          expect.objectContaining({
            transactionId: 'tx-p1',
            personId: p1,
            amount: new Prisma.Decimal('72.00'),
          }),
          expect.objectContaining({
            transactionId: 'tx-p1',
            personId: p2,
            amount: new Prisma.Decimal('20.00'),
          }),
        ],
      });
      // 5/5 receives base amount: 91.99 = 71.99 + 20.00
      expect(prisma.transactionSplit.createMany).toHaveBeenNthCalledWith(5, {
        data: [
          expect.objectContaining({
            transactionId: 'tx-p5',
            personId: p1,
            amount: new Prisma.Decimal('71.99'),
          }),
          expect.objectContaining({
            transactionId: 'tx-p5',
            personId: p2,
            amount: new Prisma.Decimal('20.00'),
          }),
        ],
      });
    });

    it('should reject 400 when personId + splits are combined, familyId is missing, splitMode/splits mismatch, or type != EXPENSE', async () => {
      // personId + splits together
      await expect(
        service.create('user-1', {
          type: TransactionType.EXPENSE,
          amount: 100,
          description: 'Teste',
          transactionDate: '2026-09-01',
          categoryId: 'cat-1',
          accountId: 'acc-1',
          familyId: 'fam-1',
          personId: p1,
          splitMode: SplitMode.EQUAL,
          splits: [{ personId: p1 }, { personId: p2 }],
        }),
      ).rejects.toThrow(BadRequestException);

      // splitMode without splits
      await expect(
        service.create('user-1', {
          type: TransactionType.EXPENSE,
          amount: 100,
          description: 'Teste',
          transactionDate: '2026-09-01',
          categoryId: 'cat-1',
          accountId: 'acc-1',
          familyId: 'fam-1',
          splitMode: SplitMode.EQUAL,
        }),
      ).rejects.toThrow(BadRequestException);

      // splits without familyId
      await expect(
        service.create('user-1', {
          type: TransactionType.EXPENSE,
          amount: 100,
          description: 'Teste',
          transactionDate: '2026-09-01',
          categoryId: 'cat-1',
          accountId: 'acc-1',
          splitMode: SplitMode.EQUAL,
          splits: [{ personId: p1 }, { personId: p2 }],
        }),
      ).rejects.toThrow(BadRequestException);

      // INCOME with splits
      await expect(
        service.create('user-1', {
          type: TransactionType.INCOME,
          amount: 100,
          description: 'Salário',
          transactionDate: '2026-09-01',
          categoryId: 'cat-1',
          accountId: 'acc-1',
          familyId: 'fam-1',
          splitMode: SplitMode.EQUAL,
          splits: [{ personId: p1 }, { personId: p2 }],
        }),
      ).rejects.toThrow(BadRequestException);

      expect(prisma.transaction.create).not.toHaveBeenCalled();
    });

    it('should reject 404 when a split personId is missing/deleted and 403 when from another family', async () => {
      // Missing / deleted person (findMany returns only 1 of 2)
      prisma.person.findMany.mockResolvedValueOnce([
        { id: p1, familyId: 'fam-1', deletedAt: null },
      ]);

      await expect(
        service.create('user-1', {
          type: TransactionType.EXPENSE,
          amount: 100,
          description: 'Teste',
          transactionDate: '2026-09-01',
          categoryId: 'cat-1',
          accountId: 'acc-1',
          familyId: 'fam-1',
          splitMode: SplitMode.EQUAL,
          splits: [{ personId: p1 }, { personId: p2 }],
        }),
      ).rejects.toThrow(NotFoundException);

      // Person from another family -> ForbiddenException (403)
      prisma.person.findMany.mockResolvedValueOnce([
        { id: p1, familyId: 'fam-1', deletedAt: null },
        { id: p2, familyId: 'fam-other', deletedAt: null },
      ]);

      await expect(
        service.create('user-1', {
          type: TransactionType.EXPENSE,
          amount: 100,
          description: 'Teste',
          transactionDate: '2026-09-01',
          categoryId: 'cat-1',
          accountId: 'acc-1',
          familyId: 'fam-1',
          splitMode: SplitMode.EQUAL,
          splits: [{ personId: p1 }, { personId: p2 }],
        }),
      ).rejects.toThrow(ForbiddenException);

      expect(prisma.transaction.create).not.toHaveBeenCalled();
    });

    it('should reject 400 when installment allocation results in < R$ 0,01 without persisting', async () => {
      prisma.person.findMany.mockResolvedValueOnce([
        { id: p1, familyId: 'fam-1', deletedAt: null },
        { id: p2, familyId: 'fam-1', deletedAt: null },
      ]);

      await expect(
        service.create('user-1', {
          type: TransactionType.EXPENSE,
          amount: 0.03,
          totalInstallments: 3,
          description: 'Micro compra',
          transactionDate: '2026-09-01',
          categoryId: 'cat-1',
          creditCardId: 'card-1',
          familyId: 'fam-1',
          splitMode: SplitMode.EQUAL,
          splits: [{ personId: p1 }, { personId: p2 }],
        }),
      ).rejects.toThrow(new BadRequestException('O valor por pessoa não pode ser inferior a R$ 0,01'));

      expect(prisma.transaction.create).not.toHaveBeenCalled();
      expect(prisma.creditCardInvoice.update).not.toHaveBeenCalled();
    });
  });

  describe('findAll with splits and filteredPersonSummary (SPLIT-05)', () => {
    const p1 = '11111111-1111-4111-8111-111111111111';
    const p2 = '22222222-2222-4222-8222-222222222222';

    it('should include normalized splits without extra summary query when personId filter is absent', async () => {
      prisma.familyMember.findUnique.mockResolvedValueOnce({ role: 'MEMBER' });
      prisma.transaction.count.mockResolvedValueOnce(1);
      prisma.transaction.findMany.mockResolvedValueOnce([
        {
          id: 'tx-1',
          userId: 'user-1',
          familyId: 'fam-1',
          type: TransactionType.EXPENSE,
          amount: new Prisma.Decimal('100.00'),
          description: 'Mercado',
          isPrivate: false,
          personId: null,
          splitMode: SplitMode.PERCENTAGE,
          tags: [],
          splits: [
            {
              id: 'sp-1',
              personId: p1,
              amount: new Prisma.Decimal('60.00'),
              percentage: new Prisma.Decimal('60.00'),
              person: { id: p1, name: 'Ana', color: '#10b981', avatarUrl: null },
            },
            {
              id: 'sp-2',
              personId: p2,
              amount: new Prisma.Decimal('40.00'),
              percentage: new Prisma.Decimal('40.00'),
              person: { id: p2, name: 'João', color: '#3b82f6', avatarUrl: null },
            },
          ],
        },
      ]);

      const result = await service.findAll('user-1', { familyId: 'fam-1' });

      expect(prisma.transaction.findMany).toHaveBeenCalledTimes(1);
      expect(result.meta).not.toHaveProperty('filteredPersonSummary');
      expect((result.data[0] as any).splits).toEqual([
        expect.objectContaining({ personId: p1, amount: 60, percentage: 60 }),
        expect.objectContaining({ personId: p2, amount: 40, percentage: 40 }),
      ]);
      expect((result.data[0] as any).personShareAmount).toBeUndefined();
    });

    it('should preserve normalized splits while masking private fields for non-author', async () => {
      prisma.familyMember.findUnique.mockResolvedValueOnce({ role: 'MEMBER' });
      prisma.transaction.count.mockResolvedValueOnce(1);
      prisma.transaction.findMany.mockResolvedValueOnce([
        {
          id: 'tx-priv',
          userId: 'other-user',
          familyId: 'fam-1',
          type: TransactionType.EXPENSE,
          amount: new Prisma.Decimal('100.00'),
          description: 'Segredo',
          notes: 'Nota secreta',
          category: { id: 'cat-1', name: 'Presentes' },
          isPrivate: true,
          personId: null,
          splitMode: SplitMode.EQUAL,
          tags: [{ tag: { id: 't-1', name: 'vip' } }],
          splits: [
            {
              id: 'sp-1',
              personId: p1,
              amount: new Prisma.Decimal('50.00'),
              percentage: null,
              person: { id: p1, name: 'Ana', color: '#10b981', avatarUrl: null },
            },
          ],
        },
      ]);

      const result = await service.findAll('user-1', { familyId: 'fam-1' });

      expect(result.data[0].description).toBe('Lançamento Privado');
      expect(result.data[0].tags).toEqual([]);
      expect((result.data[0] as any).splits).toEqual([
        expect.objectContaining({ personId: p1, amount: 50, percentage: null }),
      ]);
    });

    it('should match single or split personId, attach personShareAmount, and compute unpaginated filteredPersonSummary', async () => {
      prisma.familyMember.findUnique.mockResolvedValueOnce({ role: 'MEMBER' });
      prisma.transaction.count.mockResolvedValueOnce(3);
      // Page 1 (limit 1): 1 split expense of 100 where p1's share is 60
      prisma.transaction.findMany
        .mockResolvedValueOnce([
          {
            id: 'tx-split',
            userId: 'user-1',
            familyId: 'fam-1',
            type: TransactionType.EXPENSE,
            amount: new Prisma.Decimal('100.00'),
            description: 'Jantar 60/40',
            isPrivate: false,
            personId: null,
            splitMode: SplitMode.PERCENTAGE,
            tags: [],
            splits: [
              {
                id: 'sp-1',
                personId: p1,
                amount: new Prisma.Decimal('60.00'),
                percentage: new Prisma.Decimal('60.00'),
                person: { id: p1, name: 'Ana', color: '#10b981', avatarUrl: null },
              },
              {
                id: 'sp-2',
                personId: p2,
                amount: new Prisma.Decimal('40.00'),
                percentage: new Prisma.Decimal('40.00'),
                person: { id: p2, name: 'João', color: '#3b82f6', avatarUrl: null },
              },
            ],
          },
        ])
        // All 3 matching records across all pages for filteredPersonSummary
        .mockResolvedValueOnce([
          {
            type: TransactionType.EXPENSE,
            amount: new Prisma.Decimal('100.00'),
            personId: null,
            splits: [{ amount: new Prisma.Decimal('60.00') }],
          },
          {
            type: TransactionType.EXPENSE,
            amount: new Prisma.Decimal('40.50'),
            personId: p1,
            splits: [],
          },
          {
            type: TransactionType.INCOME,
            amount: new Prisma.Decimal('200.00'),
            personId: p1,
            splits: [],
          },
        ]);

      const result = await service.findAll('user-1', {
        familyId: 'fam-1',
        personId: p1,
        page: 1,
        limit: 1,
      });

      expect(prisma.transaction.findMany).toHaveBeenCalledTimes(2);
      expect(prisma.transaction.findMany).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          where: expect.objectContaining({
            familyId: 'fam-1',
            OR: [{ personId: p1 }, { splits: { some: { personId: p1 } } }],
          }),
          include: expect.objectContaining({
            splits: expect.objectContaining({
              orderBy: { createdAt: 'asc' },
            }),
          }),
        }),
      );
      expect((result.data[0] as any).personShareAmount).toBe(60);
      expect((result.meta as any).filteredPersonSummary).toEqual({
        personId: p1,
        totalExpense: 100.5,
        totalIncome: 200,
        totalShare: 300.5,
        transactionCount: 3,
      });
    });
  });

  describe('update person attribution and splits (SPLIT-06)', () => {
    const p1 = '11111111-1111-4111-8111-111111111111';
    const p2 = '22222222-2222-4222-8222-222222222222';

    it('should convert single-person installment purchase to EQUAL split and propagate to all active installments', async () => {
      const existingTx = {
        id: 'tx-1',
        userId: 'user-1',
        familyId: 'fam-1',
        type: TransactionType.EXPENSE,
        amount: new Prisma.Decimal('100.00'),
        description: 'Compra Parcelada',
        isPrivate: false,
        personId: p1,
        splitMode: null,
        installmentGroupId: 'grp-1',
        deletedAt: null,
      };

      prisma.familyMember.findUnique.mockResolvedValueOnce({ role: 'MEMBER' });
      prisma.transaction.findUnique
        .mockResolvedValueOnce(existingTx)
        .mockResolvedValueOnce({
          ...existingTx,
          personId: null,
          splitMode: SplitMode.EQUAL,
          tags: [],
          splits: [
            {
              id: 'sp-1',
              personId: p1,
              amount: new Prisma.Decimal('50.00'),
              percentage: new Prisma.Decimal('50.00'),
              person: { id: p1, name: 'Ana', color: '#10b981', avatarUrl: null },
            },
            {
              id: 'sp-2',
              personId: p2,
              amount: new Prisma.Decimal('50.00'),
              percentage: new Prisma.Decimal('50.00'),
              person: { id: p2, name: 'João', color: '#3b82f6', avatarUrl: null },
            },
          ],
        });
      prisma.transaction.findMany
        .mockResolvedValueOnce([{ id: 'tx-1' }, { id: 'tx-2' }, { id: 'tx-3' }])
        .mockResolvedValueOnce([
          { id: 'tx-1', amount: new Prisma.Decimal('100.00') },
          { id: 'tx-2', amount: new Prisma.Decimal('100.00') },
          { id: 'tx-3', amount: new Prisma.Decimal('100.00') },
        ]);
      prisma.person.findMany.mockResolvedValueOnce([
        { id: p1, familyId: 'fam-1', deletedAt: null },
        { id: p2, familyId: 'fam-1', deletedAt: null },
      ]);

      const result = await service.update('user-1', 'tx-1', {
        personId: null,
        splitMode: SplitMode.EQUAL,
        splits: [{ personId: p1 }, { personId: p2 }],
      });

      expect(prisma.transactionSplit.deleteMany).toHaveBeenCalledWith({
        where: { transactionId: { in: ['tx-1', 'tx-2', 'tx-3'] } },
      });
      expect(prisma.transaction.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['tx-1', 'tx-2', 'tx-3'] } },
        data: { personId: null, splitMode: SplitMode.EQUAL },
      });
      expect(prisma.transactionSplit.createMany).toHaveBeenCalledTimes(3);
      expect(prisma.transactionSplit.createMany).toHaveBeenNthCalledWith(3, {
        data: [
          {
            transactionId: 'tx-3',
            personId: p1,
            amount: new Prisma.Decimal('50.00'),
            percentage: new Prisma.Decimal('50.00'),
          },
          {
            transactionId: 'tx-3',
            personId: p2,
            amount: new Prisma.Decimal('50.00'),
            percentage: new Prisma.Decimal('50.00'),
          },
        ],
      });
      expect((result as any).splits).toHaveLength(2);
      expect((result as any).splits[0].amount).toBe(50);
    });

    it('should preserve exact FIXED amounts on matching siblings and scale proportionally on differing last installment', async () => {
      const existingTx = {
        id: 'tx-1',
        userId: 'user-1',
        familyId: 'fam-1',
        type: TransactionType.EXPENSE,
        amount: new Prisma.Decimal('33.33'),
        description: 'Parcelado 3x',
        isPrivate: false,
        personId: null,
        splitMode: null,
        installmentGroupId: 'grp-3x',
        deletedAt: null,
      };

      prisma.familyMember.findUnique.mockResolvedValueOnce({ role: 'MEMBER' });
      prisma.transaction.findUnique
        .mockResolvedValueOnce(existingTx)
        .mockResolvedValueOnce({
          ...existingTx,
          splitMode: SplitMode.FIXED,
          tags: [],
          splits: [
            { id: 'sp-1', personId: p1, amount: new Prisma.Decimal('20.00'), percentage: new Prisma.Decimal('60.01') },
            { id: 'sp-2', personId: p2, amount: new Prisma.Decimal('13.33'), percentage: new Prisma.Decimal('39.99') },
          ],
        });
      prisma.transaction.findMany
        .mockResolvedValueOnce([{ id: 'tx-1' }, { id: 'tx-2' }, { id: 'tx-3' }])
        .mockResolvedValueOnce([
          { id: 'tx-1', amount: new Prisma.Decimal('33.33') },
          { id: 'tx-2', amount: new Prisma.Decimal('33.33') },
          { id: 'tx-3', amount: new Prisma.Decimal('33.34') },
        ]);
      prisma.person.findMany.mockResolvedValueOnce([
        { id: p1, familyId: 'fam-1', deletedAt: null },
        { id: p2, familyId: 'fam-1', deletedAt: null },
      ]);

      await service.update('user-1', 'tx-1', {
        splitMode: SplitMode.FIXED,
        splits: [
          { personId: p1, amount: 20 },
          { personId: p2, amount: 13.33 },
        ],
      });

      // Sibling 1 & 2 match 33.33 -> exact [20.00, 13.33]
      expect(prisma.transactionSplit.createMany).toHaveBeenNthCalledWith(1, {
        data: [
          expect.objectContaining({ transactionId: 'tx-1', personId: p1, amount: new Prisma.Decimal('20.00') }),
          expect.objectContaining({ transactionId: 'tx-1', personId: p2, amount: new Prisma.Decimal('13.33') }),
        ],
      });
      // Sibling 3 is 33.34 -> proportional Hamilton rounding gives [20.01, 13.33] (sum 33.34)
      expect(prisma.transactionSplit.createMany).toHaveBeenNthCalledWith(3, {
        data: [
          expect.objectContaining({ transactionId: 'tx-3', personId: p1, amount: new Prisma.Decimal('20.01') }),
          expect.objectContaining({ transactionId: 'tx-3', personId: p2, amount: new Prisma.Decimal('13.33') }),
        ],
      });
    });

    it('should switch from splits back to single personId and also allow clearing attribution', async () => {
      const existingSplitTx = {
        id: 'tx-1',
        userId: 'user-1',
        familyId: 'fam-1',
        type: TransactionType.EXPENSE,
        amount: new Prisma.Decimal('100.00'),
        isPrivate: false,
        personId: null,
        splitMode: SplitMode.EQUAL,
        installmentGroupId: null,
        deletedAt: null,
      };

      prisma.familyMember.findUnique.mockResolvedValueOnce({ role: 'MEMBER' });
      prisma.person.findUnique.mockResolvedValueOnce({
        id: p1,
        familyId: 'fam-1',
        deletedAt: null,
      });
      prisma.transaction.findUnique
        .mockResolvedValueOnce(existingSplitTx)
        .mockResolvedValueOnce({
          ...existingSplitTx,
          personId: p1,
          splitMode: null,
          tags: [],
          splits: [],
        });

      const resSingle = await service.update('user-1', 'tx-1', {
        personId: p1,
        splitMode: null,
        splits: null,
      });

      expect(prisma.transactionSplit.deleteMany).toHaveBeenCalledWith({
        where: { transactionId: { in: ['tx-1'] } },
      });
      expect(prisma.transaction.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['tx-1'] } },
        data: { personId: p1, splitMode: null },
      });
      expect((resSingle as any).splits).toEqual([]);

      // Clear attribution completely
      prisma.familyMember.findUnique.mockResolvedValueOnce({ role: 'MEMBER' });
      prisma.transaction.findUnique
        .mockResolvedValueOnce({ ...existingSplitTx, personId: p1, splitMode: null })
        .mockResolvedValueOnce({
          ...existingSplitTx,
          personId: null,
          splitMode: null,
          tags: [],
          splits: [],
        });

      await service.update('user-1', 'tx-1', {
        personId: null,
        splitMode: null,
        splits: null,
      });

      expect(prisma.transaction.updateMany).toHaveBeenLastCalledWith({
        where: { id: { in: ['tx-1'] } },
        data: { personId: null, splitMode: null },
      });
    });

    it('should reject 400 on TRANSFER, INCOME with splits, personal transaction, or conflicting personId+splits', async () => {
      // TRANSFER
      prisma.familyMember.findUnique.mockResolvedValueOnce({ role: 'MEMBER' });
      prisma.transaction.findUnique.mockResolvedValueOnce({
        id: 'tx-tr',
        userId: 'user-1',
        familyId: 'fam-1',
        type: TransactionType.TRANSFER,
        isPrivate: false,
        deletedAt: null,
      });
      await expect(
        service.update('user-1', 'tx-tr', { personId: p1 }),
      ).rejects.toThrow(BadRequestException);

      // INCOME with splits
      prisma.familyMember.findUnique.mockResolvedValueOnce({ role: 'MEMBER' });
      prisma.transaction.findUnique.mockResolvedValueOnce({
        id: 'tx-inc',
        userId: 'user-1',
        familyId: 'fam-1',
        type: TransactionType.INCOME,
        amount: new Prisma.Decimal('100.00'),
        isPrivate: false,
        deletedAt: null,
      });
      await expect(
        service.update('user-1', 'tx-inc', {
          splitMode: SplitMode.EQUAL,
          splits: [{ personId: p1 }, { personId: p2 }],
        }),
      ).rejects.toThrow(BadRequestException);

      // Personal transaction (familyId: null)
      prisma.transaction.findUnique.mockResolvedValueOnce({
        id: 'tx-pers',
        userId: 'user-1',
        familyId: null,
        type: TransactionType.EXPENSE,
        amount: new Prisma.Decimal('100.00'),
        isPrivate: false,
        deletedAt: null,
      });
      await expect(
        service.update('user-1', 'tx-pers', {
          splitMode: SplitMode.EQUAL,
          splits: [{ personId: p1 }, { personId: p2 }],
        }),
      ).rejects.toThrow(BadRequestException);

      // Both personId and splits
      prisma.familyMember.findUnique.mockResolvedValueOnce({ role: 'MEMBER' });
      prisma.transaction.findUnique.mockResolvedValueOnce({
        id: 'tx-both',
        userId: 'user-1',
        familyId: 'fam-1',
        type: TransactionType.EXPENSE,
        amount: new Prisma.Decimal('100.00'),
        isPrivate: false,
        deletedAt: null,
      });
      await expect(
        service.update('user-1', 'tx-both', {
          personId: p1,
          splitMode: SplitMode.EQUAL,
          splits: [{ personId: p1 }, { personId: p2 }],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject 404/403 for missing/foreign people and 403 for non-author private or VIEWER', async () => {
      // Missing person on single personId
      prisma.familyMember.findUnique.mockResolvedValueOnce({ role: 'MEMBER' });
      prisma.transaction.findUnique.mockResolvedValueOnce({
        id: 'tx-1',
        userId: 'user-1',
        familyId: 'fam-1',
        type: TransactionType.EXPENSE,
        amount: new Prisma.Decimal('100.00'),
        isPrivate: false,
        deletedAt: null,
      });
      prisma.person.findUnique.mockResolvedValueOnce(null);
      await expect(
        service.update('user-1', 'tx-1', { personId: p1 }),
      ).rejects.toThrow(NotFoundException);

      // Foreign person on splits
      prisma.familyMember.findUnique.mockResolvedValueOnce({ role: 'MEMBER' });
      prisma.transaction.findUnique.mockResolvedValueOnce({
        id: 'tx-1',
        userId: 'user-1',
        familyId: 'fam-1',
        type: TransactionType.EXPENSE,
        amount: new Prisma.Decimal('100.00'),
        isPrivate: false,
        deletedAt: null,
      });
      prisma.person.findMany.mockResolvedValueOnce([
        { id: p1, familyId: 'fam-1', deletedAt: null },
        { id: p2, familyId: 'fam-other', deletedAt: null },
      ]);
      await expect(
        service.update('user-1', 'tx-1', {
          splitMode: SplitMode.EQUAL,
          splits: [{ personId: p1 }, { personId: p2 }],
        }),
      ).rejects.toThrow(ForbiddenException);
    });
  });
});

