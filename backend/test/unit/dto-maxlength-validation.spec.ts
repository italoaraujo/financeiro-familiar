import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { CreateTransactionDto } from '../../src/modules/transactions/dto/create-transaction.dto';
import { UpdateTransactionDto } from '../../src/modules/transactions/dto/update-transaction.dto';
import { GetLastByDescriptionDto } from '../../src/modules/transactions/dto/get-last-by-description.dto';
import { CreateAccountDto } from '../../src/modules/accounts/dto/create-account.dto';
import { CreateCreditCardDto } from '../../src/modules/credit-cards/dto/create-credit-card.dto';
import { CreateCategoryDto } from '../../src/modules/categories/dto/create-category.dto';
import { CreateFamilyDto } from '../../src/modules/families/dto/create-family.dto';
import { ForgotPasswordDto } from '../../src/modules/auth/dto/forgot-password.dto';
import { ValidateResetTokenDto } from '../../src/modules/auth/dto/validate-reset-token.dto';
import { ResetPasswordDto } from '../../src/modules/auth/dto/reset-password.dto';
import { TransactionType, AccountType, SplitMode } from '@prisma/client';

describe('DTO MaxLength Validation (SEC-MED-06)', () => {
  it('should reject CreateTransactionDto when description exceeds 255 chars', async () => {
    const dto = plainToInstance(CreateTransactionDto, {
      type: TransactionType.EXPENSE,
      amount: 100,
      description: 'A'.repeat(256),
      transactionDate: '2026-10-03',
      categoryId: '11111111-1111-1111-1111-111111111111',
    });
    const errors = await validate(dto);
    const descError = errors.find((e) => e.property === 'description');
    expect(descError).toBeDefined();
    expect(descError?.constraints?.maxLength).toBe('Descrição não pode exceder 255 caracteres');
  });

  it('should reject CreateAccountDto when name exceeds 100 chars or currency exceeds 3 chars', async () => {
    const dto = plainToInstance(CreateAccountDto, {
      name: 'A'.repeat(101),
      type: AccountType.CHECKING,
      currency: 'TOOLONG',
    });
    const errors = await validate(dto);
    expect(errors.find((e) => e.property === 'name')).toBeDefined();
    expect(errors.find((e) => e.property === 'currency')).toBeDefined();
  });

  it('should reject CreateCreditCardDto when name exceeds 100 chars or brand exceeds 50 chars', async () => {
    const dto = plainToInstance(CreateCreditCardDto, {
      name: 'A'.repeat(101),
      brand: 'B'.repeat(51),
      creditLimit: 1000,
      closingDay: 10,
      dueDay: 20,
    });
    const errors = await validate(dto);
    expect(errors.find((e) => e.property === 'name')).toBeDefined();
    expect(errors.find((e) => e.property === 'brand')).toBeDefined();
  });

  it('should reject CreateCategoryDto when name exceeds 100 chars or icon exceeds 50 chars', async () => {
    const dto = plainToInstance(CreateCategoryDto, {
      name: 'C'.repeat(101),
      icon: 'I'.repeat(51),
      type: TransactionType.EXPENSE,
    });
    const errors = await validate(dto);
    expect(errors.find((e) => e.property === 'name')).toBeDefined();
    expect(errors.find((e) => e.property === 'icon')).toBeDefined();
  });

  it('should reject CreateFamilyDto when name exceeds 100 chars or description exceeds 500 chars', async () => {
    const dto = plainToInstance(CreateFamilyDto, {
      name: 'F'.repeat(101),
      description: 'D'.repeat(501),
    });
    const errors = await validate(dto);
    expect(errors.find((e) => e.property === 'name')).toBeDefined();
    expect(errors.find((e) => e.property === 'description')).toBeDefined();
  });
});

describe('UpdateTransactionDto Validation & Whitelist (EDITTX-01, EDITTX-02)', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    transform: true,
    forbidNonWhitelisted: true,
  });

  it('should accept valid description and tags (including empty tags array)', async () => {
    const result = await pipe.transform(
      {
        description: 'Supermercado Atualizado',
        tags: ['mercado', 'casa'],
      },
      { type: 'body', metatype: UpdateTransactionDto },
    );

    expect(result).toBeInstanceOf(UpdateTransactionDto);
    expect(result.description).toBe('Supermercado Atualizado');
    expect(result.tags).toEqual(['mercado', 'casa']);

    const emptyTagsResult = await pipe.transform(
      { tags: [] },
      { type: 'body', metatype: UpdateTransactionDto },
    );
    expect(emptyTagsResult.tags).toEqual([]);
  });

  it('should reject empty description, description > 255 chars, or tag > 50 chars', async () => {
    const emptyDescDto = plainToInstance(UpdateTransactionDto, { description: '' });
    const emptyErrors = await validate(emptyDescDto);
    const emptyDescErr = emptyErrors.find((e) => e.property === 'description');
    expect(emptyDescErr).toBeDefined();
    expect(emptyDescErr?.constraints?.isNotEmpty).toBe('Descrição não pode ser vazia');

    const longDescDto = plainToInstance(UpdateTransactionDto, { description: 'A'.repeat(256) });
    const longErrors = await validate(longDescDto);
    const longDescErr = longErrors.find((e) => e.property === 'description');
    expect(longDescErr).toBeDefined();
    expect(longDescErr?.constraints?.maxLength).toBe('Descrição não pode exceder 255 caracteres');

    const longTagDto = plainToInstance(UpdateTransactionDto, { tags: ['T'.repeat(51)] });
    const tagErrors = await validate(longTagDto);
    const tagErr = tagErrors.find((e) => e.property === 'tags');
    expect(tagErr).toBeDefined();
    expect(tagErr?.constraints?.maxLength).toBe('Cada tag não pode exceder 50 caracteres');
  });

  it('should reject any immutable field with BadRequestException via forbidNonWhitelisted', async () => {
    const forbiddenPayloads = [
      { description: 'OK', amount: 999.99 },
      { description: 'OK', categoryId: '11111111-1111-1111-1111-111111111111' },
      { description: 'OK', accountId: '11111111-1111-1111-1111-111111111111' },
      { description: 'OK', creditCardId: '11111111-1111-1111-1111-111111111111' },
      { description: 'OK', transactionDate: '2026-11-17' },
      { description: 'OK', type: TransactionType.INCOME },
      { description: 'OK', isPrivate: true },
      { description: 'OK', status: 'PENDING' },
      { description: 'OK', totalInstallments: 5 },
    ];

    for (const payload of forbiddenPayloads) {
      await expect(
        pipe.transform(payload, { type: 'body', metatype: UpdateTransactionDto }),
      ).rejects.toThrow(BadRequestException);
    }
  });

  it('should accept valid personId, splitMode, splits, and explicit nulls in UpdateTransactionDto (AD-033)', async () => {
    const p1 = '11111111-1111-4111-8111-111111111111';
    const p2 = '22222222-2222-4222-8222-222222222222';

    const singlePerson = await pipe.transform(
      { personId: p1, splitMode: null, splits: null },
      { type: 'body', metatype: UpdateTransactionDto },
    );
    expect(singlePerson.personId).toBe(p1);
    expect(singlePerson.splitMode).toBeNull();
    expect(singlePerson.splits).toBeNull();

    const splitUpdate = await pipe.transform(
      {
        personId: null,
        splitMode: SplitMode.FIXED,
        splits: [
          { personId: p1, amount: 60.5 },
          { personId: p2, amount: 39.5 },
        ],
      },
      { type: 'body', metatype: UpdateTransactionDto },
    );
    expect(splitUpdate.personId).toBeNull();
    expect(splitUpdate.splitMode).toBe(SplitMode.FIXED);
    expect(splitUpdate.splits).toHaveLength(2);
  });

  it('should reject invalid personId, splitMode, or splits in UpdateTransactionDto', async () => {
    await expect(
      pipe.transform(
        { personId: 'not-a-uuid' },
        { type: 'body', metatype: UpdateTransactionDto },
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      pipe.transform(
        { splitMode: 'INVALID_MODE' },
        { type: 'body', metatype: UpdateTransactionDto },
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      pipe.transform(
        { splits: [{ personId: '11111111-1111-4111-8111-111111111111' }] },
        { type: 'body', metatype: UpdateTransactionDto },
      ),
    ).rejects.toThrow(BadRequestException);
  });
});

describe('CreateTransactionDto Split Validation', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    transform: true,
    forbidNonWhitelisted: true,
  });

  const basePayload = {
    type: TransactionType.EXPENSE,
    amount: 100,
    description: 'Jantar compartilhado',
    transactionDate: '2026-10-03',
    categoryId: '11111111-1111-4111-8111-111111111111',
  };

  it('should accept valid splitMode and splits on CreateTransactionDto', async () => {
    const result = await pipe.transform(
      {
        ...basePayload,
        splitMode: SplitMode.PERCENTAGE,
        splits: [
          { personId: '11111111-1111-4111-8111-111111111111', percentage: 60 },
          { personId: '22222222-2222-4222-8222-222222222222', percentage: 40 },
        ],
      },
      { type: 'body', metatype: CreateTransactionDto },
    );

    expect(result).toBeInstanceOf(CreateTransactionDto);
    expect(result.splitMode).toBe(SplitMode.PERCENTAGE);
    expect(result.splits).toHaveLength(2);
  });

  it('should reject invalid splitMode, <2 or >50 splits, or invalid nested item bounds', async () => {
    await expect(
      pipe.transform(
        { ...basePayload, splitMode: 'INVALID' },
        { type: 'body', metatype: CreateTransactionDto },
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      pipe.transform(
        {
          ...basePayload,
          splitMode: SplitMode.EQUAL,
          splits: [{ personId: '11111111-1111-4111-8111-111111111111' }],
        },
        { type: 'body', metatype: CreateTransactionDto },
      ),
    ).rejects.toThrow(BadRequestException);

    const fiftyOneSplits = Array.from({ length: 51 }, (_, i) => ({
      personId: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
    }));
    await expect(
      pipe.transform(
        { ...basePayload, splitMode: SplitMode.EQUAL, splits: fiftyOneSplits },
        { type: 'body', metatype: CreateTransactionDto },
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      pipe.transform(
        {
          ...basePayload,
          splitMode: SplitMode.FIXED,
          splits: [
            { personId: 'not-uuid', amount: 50 },
            { personId: '22222222-2222-4222-8222-222222222222', amount: 50 },
          ],
        },
        { type: 'body', metatype: CreateTransactionDto },
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      pipe.transform(
        {
          ...basePayload,
          splitMode: SplitMode.FIXED,
          splits: [
            { personId: '11111111-1111-4111-8111-111111111111', amount: 0 },
            { personId: '22222222-2222-4222-8222-222222222222', amount: 100 },
          ],
        },
        { type: 'body', metatype: CreateTransactionDto },
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      pipe.transform(
        {
          ...basePayload,
          splitMode: SplitMode.PERCENTAGE,
          splits: [
            { personId: '11111111-1111-4111-8111-111111111111', percentage: 100 },
            { personId: '22222222-2222-4222-8222-222222222222', percentage: 0.01 },
          ],
        },
        { type: 'body', metatype: CreateTransactionDto },
      ),
    ).rejects.toThrow(BadRequestException);
  });
});

describe('Password Reset DTOs MaxLength Validation (PWD-05)', () => {
  it('should reject ForgotPasswordDto when email is invalid or exceeds 150 chars', async () => {
    const longEmailDto = plainToInstance(ForgotPasswordDto, {
      email: `${'a'.repeat(145)}@example.com`,
    });
    const errors = await validate(longEmailDto);
    const emailErr = errors.find((e) => e.property === 'email');
    expect(emailErr).toBeDefined();
    expect(emailErr?.constraints?.maxLength).toBe('E-mail não pode exceder 150 caracteres');
  });

  it('should reject ValidateResetTokenDto when token is empty or exceeds 256 chars', async () => {
    const longTokenDto = plainToInstance(ValidateResetTokenDto, {
      token: 't'.repeat(257),
    });
    const errors = await validate(longTokenDto);
    const tokenErr = errors.find((e) => e.property === 'token');
    expect(tokenErr).toBeDefined();
    expect(tokenErr?.constraints?.maxLength).toBe('Token não pode exceder 256 caracteres');
  });

  it('should reject ResetPasswordDto when token > 256 chars or newPassword > 128 chars', async () => {
    const dto = plainToInstance(ResetPasswordDto, {
      token: 't'.repeat(257),
      newPassword: 'p'.repeat(129),
    });
    const errors = await validate(dto);
    expect(errors.find((e) => e.property === 'token')?.constraints?.maxLength).toBe(
      'Token não pode exceder 256 caracteres',
    );
    expect(errors.find((e) => e.property === 'newPassword')?.constraints?.maxLength).toBe(
      'A nova senha não pode exceder 128 caracteres',
    );
  });
});

describe('GetLastByDescriptionDto Validation (AFILL-01)', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    transform: true,
    forbidNonWhitelisted: true,
  });

  it('should accept valid type, description and optional familyId UUID v4', async () => {
    const result = await pipe.transform(
      {
        type: TransactionType.EXPENSE,
        description: 'Supermercado',
        familyId: '11111111-1111-4111-8111-111111111111',
      },
      { type: 'query', metatype: GetLastByDescriptionDto },
    );

    expect(result).toBeInstanceOf(GetLastByDescriptionDto);
    expect(result.type).toBe(TransactionType.EXPENSE);
    expect(result.description).toBe('Supermercado');
    expect(result.familyId).toBe('11111111-1111-4111-8111-111111111111');
  });

  it('should reject empty description or description exceeding 255 characters', async () => {
    const emptyDto = plainToInstance(GetLastByDescriptionDto, {
      type: TransactionType.EXPENSE,
      description: '',
    });
    const emptyErrors = await validate(emptyDto);
    const emptyErr = emptyErrors.find((e) => e.property === 'description');
    expect(emptyErr).toBeDefined();
    expect(emptyErr?.constraints?.isNotEmpty).toBe('Descrição é obrigatória');

    const longDto = plainToInstance(GetLastByDescriptionDto, {
      type: TransactionType.INCOME,
      description: 'A'.repeat(256),
    });
    const longErrors = await validate(longDto);
    const longErr = longErrors.find((e) => e.property === 'description');
    expect(longErr).toBeDefined();
    expect(longErr?.constraints?.maxLength).toBe('Descrição não pode exceder 255 caracteres');
  });

  it('should reject invalid transaction type and non-UUID familyId', async () => {
    const invalidTypeDto = plainToInstance(GetLastByDescriptionDto, {
      type: 'INVALID_TYPE',
      description: 'Aluguel',
    });
    const typeErrors = await validate(invalidTypeDto);
    expect(typeErrors.find((e) => e.property === 'type')).toBeDefined();

    const invalidFamilyDto = plainToInstance(GetLastByDescriptionDto, {
      type: TransactionType.TRANSFER,
      description: 'Reserva',
      familyId: 'not-a-uuid',
    });
    const familyErrors = await validate(invalidFamilyDto);
    expect(familyErrors.find((e) => e.property === 'familyId')).toBeDefined();
  });

  it('should reject non-whitelisted extra query parameters with BadRequestException', async () => {
    await expect(
      pipe.transform(
        {
          type: TransactionType.EXPENSE,
          description: 'Mercado',
          extraField: 'unexpected',
        },
        { type: 'query', metatype: GetLastByDescriptionDto },
      ),
    ).rejects.toThrow(BadRequestException);
  });
});
