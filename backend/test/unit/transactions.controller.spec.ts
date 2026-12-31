import 'reflect-metadata';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { TransactionType } from '@prisma/client';
import { JwtAuthGuard } from '../../src/common/guards/jwt-auth.guard';
import { TransactionsController } from '../../src/modules/transactions/transactions.controller';
import { TransactionsService } from '../../src/modules/transactions/transactions.service';

describe('TransactionsController (AFILL-01, AFILL-02)', () => {
  let controller: TransactionsController;
  let transactionsService: {
    getLastByDescription: jest.Mock;
    getDistinctDescriptions: jest.Mock;
  };

  beforeEach(() => {
    transactionsService = {
      getLastByDescription: jest.fn(),
      getDistinctDescriptions: jest.fn(),
    };
    controller = new TransactionsController(
      transactionsService as unknown as TransactionsService,
    );
  });

  it('should protect TransactionsController with JwtAuthGuard (AFILL-02)', () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, TransactionsController);
    expect(guards).toContain(JwtAuthGuard);
  });

  it('should delegate getLastByDescription with userId and query DTO (AFILL-01)', async () => {
    const dto = {
      type: TransactionType.EXPENSE,
      description: 'Supermercado',
      familyId: '11111111-1111-4111-8111-111111111111',
    };
    const expected = {
      found: true,
      description: 'Supermercado',
      type: TransactionType.EXPENSE,
      categoryId: 'cat-1',
      paymentMode: 'CARD' as const,
      accountId: null,
      destinationAccountId: null,
      creditCardId: 'card-1',
      tags: ['mercado'],
    };
    transactionsService.getLastByDescription.mockResolvedValueOnce(expected);

    const result = await controller.getLastByDescription('user-1', dto);

    expect(transactionsService.getLastByDescription).toHaveBeenCalledWith('user-1', dto);
    expect(result).toEqual(expected);
  });
});
