import { BadRequestException } from '@nestjs/common';
import { Prisma, SplitMode } from '@prisma/client';
import {
  allocateSplitsAcrossInstallments,
  calculateSplits,
} from '../../src/modules/transactions/utils/split-calculator.util';

describe('split-calculator.util', () => {
  const p1 = '11111111-1111-4111-8111-111111111111';
  const p2 = '22222222-2222-4222-8222-222222222222';
  const p3 = '33333333-3333-4333-8333-333333333333';

  describe('calculateSplits', () => {
    it('should split EQUAL evenly when divisible', () => {
      const result = calculateSplits(
        new Prisma.Decimal('100.00'),
        SplitMode.EQUAL,
        [{ personId: p1 }, { personId: p2 }],
      );

      expect(result).toHaveLength(2);
      expect(result[0].personId).toBe(p1);
      expect(result[0].amount.toFixed(2)).toBe('50.00');
      expect(result[0].percentage.toFixed(2)).toBe('50.00');
      expect(result[1].personId).toBe(p2);
      expect(result[1].amount.toFixed(2)).toBe('50.00');
      expect(result[1].percentage.toFixed(2)).toBe('50.00');
    });

    it('should distribute EQUAL residual cents sequentially starting from index 0', () => {
      const res1 = calculateSplits(
        new Prisma.Decimal('100.00'),
        SplitMode.EQUAL,
        [{ personId: p1 }, { personId: p2 }, { personId: p3 }],
      );
      expect(res1.map((r) => r.amount.toFixed(2))).toEqual(['33.34', '33.33', '33.33']);

      const res2 = calculateSplits(
        new Prisma.Decimal('10.01'),
        SplitMode.EQUAL,
        [{ personId: p1 }, { personId: p2 }, { personId: p3 }],
      );
      expect(res2.map((r) => r.amount.toFixed(2))).toEqual(['3.34', '3.34', '3.33']);
    });

    it('should reject EQUAL split when share is below R$ 0,01', () => {
      expect(() =>
        calculateSplits(new Prisma.Decimal('0.02'), SplitMode.EQUAL, [
          { personId: p1 },
          { personId: p2 },
          { personId: p3 },
        ]),
      ).toThrow(new BadRequestException('O valor por pessoa não pode ser inferior a R$ 0,01'));
    });

    it('should calculate FIXED splits and derive display percentages', () => {
      const result = calculateSplits(
        new Prisma.Decimal('150.00'),
        SplitMode.FIXED,
        [
          { personId: p1, amount: 100 },
          { personId: p2, amount: 50 },
        ],
      );

      expect(result.map((r) => r.amount.toFixed(2))).toEqual(['100.00', '50.00']);
      expect(result.map((r) => r.percentage.toFixed(2))).toEqual(['66.67', '33.33']);
    });

    it('should reject FIXED split when sum differs from totalAmount by 0.01', () => {
      expect(() =>
        calculateSplits(new Prisma.Decimal('100.00'), SplitMode.FIXED, [
          { personId: p1, amount: 60 },
          { personId: p2, amount: 39.99 },
        ]),
      ).toThrow(BadRequestException);

      try {
        calculateSplits(new Prisma.Decimal('100.00'), SplitMode.FIXED, [
          { personId: p1, amount: 60 },
          { personId: p2, amount: 39.99 },
        ]);
      } catch (err: any) {
        expect(err.message).toContain('99.99');
        expect(err.message).toContain('100.00');
      }
    });

    it('should reject FIXED split when an item is below 0.01 or has > 2 decimal places', () => {
      expect(() =>
        calculateSplits(new Prisma.Decimal('10.00'), SplitMode.FIXED, [
          { personId: p1, amount: 0 },
          { personId: p2, amount: 10 },
        ]),
      ).toThrow(new BadRequestException('O valor por pessoa não pode ser inferior a R$ 0,01'));

      expect(() =>
        calculateSplits(new Prisma.Decimal('10.00'), SplitMode.FIXED, [
          { personId: p1, amount: 5.555 },
          { personId: p2, amount: 4.445 },
        ]),
      ).toThrow(BadRequestException);
    });

    it('should calculate PERCENTAGE splits using Hamilton largest-remainder method', () => {
      const res1 = calculateSplits(
        new Prisma.Decimal('10.00'),
        SplitMode.PERCENTAGE,
        [
          { personId: p1, percentage: 33.33 },
          { personId: p2, percentage: 33.33 },
          { personId: p3, percentage: 33.34 },
        ],
      );
      expect(res1.map((r) => r.amount.toFixed(2))).toEqual(['3.33', '3.33', '3.34']);
      expect(res1.map((r) => r.percentage.toFixed(2))).toEqual(['33.33', '33.33', '33.34']);

      // 100.01 * 50% = 50.005 each -> tie-break gives +0.01 to index 0
      const res2 = calculateSplits(
        new Prisma.Decimal('100.01'),
        SplitMode.PERCENTAGE,
        [
          { personId: p1, percentage: 50 },
          { personId: p2, percentage: 50 },
        ],
      );
      expect(res2.map((r) => r.amount.toFixed(2))).toEqual(['50.01', '50.00']);
    });

    it('should reject PERCENTAGE split when sum differs from 100.00 by 0.01', () => {
      try {
        calculateSplits(new Prisma.Decimal('100.00'), SplitMode.PERCENTAGE, [
          { personId: p1, percentage: 50 },
          { personId: p2, percentage: 49.99 },
        ]);
        fail('Expected BadRequestException');
      } catch (err: any) {
        expect(err).toBeInstanceOf(BadRequestException);
        expect(err.message).toContain('99.99');
        expect(err.message).toContain('100.00');
      }
    });

    it('should reject PERCENTAGE split when percentage <= 0, >= 100, or > 2 decimals', () => {
      expect(() =>
        calculateSplits(new Prisma.Decimal('100.00'), SplitMode.PERCENTAGE, [
          { personId: p1, percentage: 0 },
          { personId: p2, percentage: 100 },
        ]),
      ).toThrow(BadRequestException);

      expect(() =>
        calculateSplits(new Prisma.Decimal('100.00'), SplitMode.PERCENTAGE, [
          { personId: p1, percentage: 33.333 },
          { personId: p2, percentage: 66.667 },
        ]),
      ).toThrow(BadRequestException);
    });

    it('should reject PERCENTAGE split when a calculated share is < 0.01', () => {
      expect(() =>
        calculateSplits(new Prisma.Decimal('0.10'), SplitMode.PERCENTAGE, [
          { personId: p1, percentage: 1 },
          { personId: p2, percentage: 99 },
        ]),
      ).toThrow(new BadRequestException('O valor por pessoa não pode ser inferior a R$ 0,01'));
    });

    it('should validate participant count (2-50), uniqueness, and positive totalAmount', () => {
      expect(() =>
        calculateSplits(new Prisma.Decimal('100.00'), SplitMode.EQUAL, [{ personId: p1 }]),
      ).toThrow(BadRequestException);

      expect(() =>
        calculateSplits(new Prisma.Decimal('100.00'), SplitMode.EQUAL, [
          { personId: p1 },
          { personId: p1 },
        ]),
      ).toThrow(BadRequestException);

      expect(() =>
        calculateSplits(new Prisma.Decimal('0'), SplitMode.EQUAL, [
          { personId: p1 },
          { personId: p2 },
        ]),
      ).toThrow(BadRequestException);

      const fiftyPeople = Array.from({ length: 50 }, (_, idx) => ({
        personId: `00000000-0000-4000-8000-${String(idx + 1).padStart(12, '0')}`,
      }));
      const res50 = calculateSplits(
        new Prisma.Decimal('50.00'),
        SplitMode.EQUAL,
        fiftyPeople,
      );
      expect(res50).toHaveLength(50);
      expect(res50.every((r) => r.amount.equals(new Prisma.Decimal('1.00')))).toBe(true);

      const fiftyOnePeople = [
        ...fiftyPeople,
        { personId: '00000000-0000-4000-8000-000000000051' },
      ];
      expect(() =>
        calculateSplits(new Prisma.Decimal('100.00'), SplitMode.EQUAL, fiftyOnePeople),
      ).toThrow(BadRequestException);
    });
  });

  describe('allocateSplitsAcrossInstallments', () => {
    it('should allocate 3x R$ 300.00 FIXED [180, 120] as [60, 40] per installment', () => {
      const installmentAmounts = [
        new Prisma.Decimal('100.00'),
        new Prisma.Decimal('100.00'),
        new Prisma.Decimal('100.00'),
      ];
      const totalSplits = calculateSplits(
        new Prisma.Decimal('300.00'),
        SplitMode.FIXED,
        [
          { personId: p1, amount: 180 },
          { personId: p2, amount: 120 },
        ],
      );

      const matrix = allocateSplitsAcrossInstallments(installmentAmounts, totalSplits);
      expect(matrix).toHaveLength(3);
      for (const row of matrix) {
        expect(row[0].amount.toFixed(2)).toBe('60.00');
        expect(row[1].amount.toFixed(2)).toBe('40.00');
      }
    });

    it('should preserve exact row and column sums for uneven installments and uneven splits', () => {
      const installmentAmounts = [
        new Prisma.Decimal('3.33'),
        new Prisma.Decimal('3.33'),
        new Prisma.Decimal('3.34'),
      ];
      const totalSplits = calculateSplits(
        new Prisma.Decimal('10.00'),
        SplitMode.EQUAL,
        [{ personId: p1 }, { personId: p2 }, { personId: p3 }],
      );

      const matrix = allocateSplitsAcrossInstallments(installmentAmounts, totalSplits);
      expect(matrix).toHaveLength(3);

      // Row invariant: sum_i M[j][i] == installmentAmounts[j]
      matrix.forEach((row, j) => {
        const rowSum = row.reduce((acc, s) => acc.plus(s.amount), new Prisma.Decimal(0));
        expect(rowSum.equals(installmentAmounts[j])).toBe(true);
        row.forEach((cell) => {
          expect(cell.amount.gte(new Prisma.Decimal('0.01'))).toBe(true);
        });
      });

      // Column invariant: sum_j M[j][i] == totalSplits[i].amount
      totalSplits.forEach((expectedCol, i) => {
        const colSum = matrix.reduce(
          (acc, row) => acc.plus(row[i].amount),
          new Prisma.Decimal(0),
        );
        expect(colSum.equals(expectedCol.amount)).toBe(true);
      });
    });

    it('should preserve exact row and column sums for 7 installments with 3 uneven shares', () => {
      const installmentAmounts = [
        new Prisma.Decimal('14.28'),
        new Prisma.Decimal('14.28'),
        new Prisma.Decimal('14.28'),
        new Prisma.Decimal('14.28'),
        new Prisma.Decimal('14.28'),
        new Prisma.Decimal('14.28'),
        new Prisma.Decimal('14.32'),
      ];
      const totalSplits = calculateSplits(
        new Prisma.Decimal('100.00'),
        SplitMode.PERCENTAGE,
        [
          { personId: p1, percentage: 17.35 },
          { personId: p2, percentage: 31.42 },
          { personId: p3, percentage: 51.23 },
        ],
      );

      const matrix = allocateSplitsAcrossInstallments(installmentAmounts, totalSplits);
      expect(matrix).toHaveLength(7);

      matrix.forEach((row, j) => {
        const rowSum = row.reduce((acc, s) => acc.plus(s.amount), new Prisma.Decimal(0));
        expect(rowSum.equals(installmentAmounts[j])).toBe(true);
      });

      totalSplits.forEach((expectedCol, i) => {
        const colSum = matrix.reduce(
          (acc, row) => acc.plus(row[i].amount),
          new Prisma.Decimal(0),
        );
        expect(colSum.equals(expectedCol.amount)).toBe(true);
      });
    });

    it('should reject when any installment share would be < R$ 0,01', () => {
      const installmentAmounts = [
        new Prisma.Decimal('0.01'),
        new Prisma.Decimal('0.01'),
        new Prisma.Decimal('0.01'),
      ];
      const totalSplits = calculateSplits(
        new Prisma.Decimal('0.03'),
        SplitMode.EQUAL,
        [{ personId: p1 }, { personId: p2 }],
      );

      expect(() =>
        allocateSplitsAcrossInstallments(installmentAmounts, totalSplits),
      ).toThrow(new BadRequestException('O valor por pessoa não pode ser inferior a R$ 0,01'));
    });

    it('should reject when a person total share is smaller than number of installments', () => {
      const installmentAmounts = [
        new Prisma.Decimal('3.33'),
        new Prisma.Decimal('3.33'),
        new Prisma.Decimal('3.34'),
      ];
      const totalSplits = calculateSplits(
        new Prisma.Decimal('10.00'),
        SplitMode.FIXED,
        [
          { personId: p1, amount: 0.02 },
          { personId: p2, amount: 9.98 },
        ],
      );

      expect(() =>
        allocateSplitsAcrossInstallments(installmentAmounts, totalSplits),
      ).toThrow(new BadRequestException('O valor por pessoa não pode ser inferior a R$ 0,01'));
    });
  });
});
