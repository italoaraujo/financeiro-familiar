import { BadRequestException } from '@nestjs/common';
import { Prisma, SplitMode } from '@prisma/client';

export interface SplitInputItem {
  personId: string;
  amount?: number;
  percentage?: number;
}

export interface CalculatedSplit {
  personId: string;
  amount: Prisma.Decimal;
  percentage: Prisma.Decimal;
}

const MIN_PARTICIPANTS = 2;
const MAX_PARTICIPANTS = 50;
const MIN_SHARE_ERROR = 'O valor por pessoa não pode ser inferior a R$ 0,01';
const MIN_SHARE_DECIMAL = new Prisma.Decimal('0.01');
const HUNDRED = new Prisma.Decimal(100);

function validateSplitInputs(totalAmount: Prisma.Decimal, items: SplitInputItem[]): void {
  if (!totalAmount || totalAmount.lte(0)) {
    throw new BadRequestException('O valor total do lançamento deve ser maior que zero');
  }
  if (totalAmount.decimalPlaces() > 2) {
    throw new BadRequestException('O valor total do lançamento deve ter no máximo 2 casas decimais');
  }
  if (!Array.isArray(items) || items.length < MIN_PARTICIPANTS || items.length > MAX_PARTICIPANTS) {
    throw new BadRequestException(
      `O rateio deve conter entre ${MIN_PARTICIPANTS} e ${MAX_PARTICIPANTS} pessoas`,
    );
  }
  const uniqueIds = new Set(items.map((item) => item.personId));
  if (uniqueIds.size !== items.length) {
    throw new BadRequestException('Não é permitido repetir a mesma pessoa no rateio');
  }
}

function toCents(value: Prisma.Decimal): number {
  return value.times(100).toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP).toNumber();
}

function fromCents(cents: number): Prisma.Decimal {
  return new Prisma.Decimal(cents).dividedBy(100);
}

function distributeCentsHamilton(
  totalCents: number,
  exactCentsList: Prisma.Decimal[],
): number[] {
  const floors: number[] = [];
  const remainders: { idx: number; rem: Prisma.Decimal }[] = [];
  let floorSum = 0;

  exactCentsList.forEach((exactCents, idx) => {
    const floored = exactCents.floor().toNumber();
    floors.push(floored);
    floorSum += floored;
    remainders.push({ idx, rem: exactCents.minus(floored) });
  });

  const remainingCents = totalCents - floorSum;
  remainders.sort((a, b) => {
    const cmp = b.rem.comparedTo(a.rem);
    return cmp !== 0 ? cmp : a.idx - b.idx;
  });

  const centsByIdx = [...floors];
  for (let k = 0; k < remainingCents; k++) {
    centsByIdx[remainders[k].idx] += 1;
  }

  for (const cents of centsByIdx) {
    if (cents < 1) {
      throw new BadRequestException(MIN_SHARE_ERROR);
    }
  }

  return centsByIdx;
}

/**
 * Calculates exact per-person split amounts and display percentages using Prisma.Decimal.
 */
export function calculateSplits(
  totalAmount: Prisma.Decimal,
  splitMode: SplitMode,
  items: SplitInputItem[],
): CalculatedSplit[] {
  validateSplitInputs(totalAmount, items);

  if (splitMode === SplitMode.EQUAL) {
    const count = items.length;
    const baseAmount = totalAmount
      .dividedBy(count)
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_DOWN);

    if (baseAmount.lt(MIN_SHARE_DECIMAL)) {
      throw new BadRequestException(MIN_SHARE_ERROR);
    }

    const remainderCents = toCents(totalAmount.minus(baseAmount.times(count)));
    return items.map((item, idx) => {
      const amount = idx < remainderCents ? baseAmount.plus(MIN_SHARE_DECIMAL) : baseAmount;
      const percentage = amount
        .dividedBy(totalAmount)
        .times(100)
        .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      return { personId: item.personId, amount, percentage };
    });
  }

  if (splitMode === SplitMode.FIXED) {
    let sum = new Prisma.Decimal(0);
    const amounts = items.map((item) => {
      if (item.amount === undefined || item.amount === null || !Number.isFinite(item.amount)) {
        throw new BadRequestException('Todos os participantes devem ter um valor informado no modo FIXED');
      }
      const val = new Prisma.Decimal(item.amount);
      if (val.decimalPlaces() > 2) {
        throw new BadRequestException('Cada valor do rateio deve ter no máximo 2 casas decimais');
      }
      if (val.lt(MIN_SHARE_DECIMAL)) {
        throw new BadRequestException(MIN_SHARE_ERROR);
      }
      sum = sum.plus(val);
      return val;
    });

    if (!sum.equals(totalAmount)) {
      throw new BadRequestException(
        `A soma dos valores do rateio (R$ ${sum.toFixed(2)}) deve ser igual ao valor total (R$ ${totalAmount.toFixed(2)})`,
      );
    }

    return items.map((item, idx) => {
      const amount = amounts[idx];
      const percentage = amount
        .dividedBy(totalAmount)
        .times(100)
        .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      return { personId: item.personId, amount, percentage };
    });
  }

  if (splitMode === SplitMode.PERCENTAGE) {
    let sumPct = new Prisma.Decimal(0);
    const percentages = items.map((item) => {
      if (
        item.percentage === undefined ||
        item.percentage === null ||
        !Number.isFinite(item.percentage)
      ) {
        throw new BadRequestException(
          'Todos os participantes devem ter um percentual informado no modo PERCENTAGE',
        );
      }
      const pct = new Prisma.Decimal(item.percentage);
      if (pct.decimalPlaces() > 2) {
        throw new BadRequestException('Cada percentual do rateio deve ter no máximo 2 casas decimais');
      }
      if (pct.lte(0) || pct.gte(HUNDRED)) {
        throw new BadRequestException('Cada percentual deve ser maior que 0% e menor que 100%');
      }
      sumPct = sumPct.plus(pct);
      return pct;
    });

    if (!sumPct.equals(HUNDRED)) {
      throw new BadRequestException(
        `A soma dos percentuais do rateio (${sumPct.toFixed(2)}%) deve ser igual a 100.00%`,
      );
    }

    const totalCents = toCents(totalAmount);
    const centsByIdx = distributeCentsHamilton(
      totalCents,
      percentages.map((pct) => totalAmount.times(pct)),
    );

    return items.map((item, idx) => ({
      personId: item.personId,
      amount: fromCents(centsByIdx[idx]),
      percentage: percentages[idx].toDecimalPlaces(2),
    }));
  }

  throw new BadRequestException(`Modo de rateio inválido: ${String(splitMode)}`);
}

/**
 * Scales a validated FIXED split set from baseTotal to targetAmount using Hamilton rounding.
 */
export function scaleSplitsToAmount(
  targetAmount: Prisma.Decimal,
  baseSplits: CalculatedSplit[],
  baseTotal: Prisma.Decimal,
): CalculatedSplit[] {
  if (targetAmount.equals(baseTotal)) {
    return baseSplits;
  }
  const targetCents = toCents(targetAmount);
  const centsByIdx = distributeCentsHamilton(
    targetCents,
    baseSplits.map((split) => targetAmount.times(100).times(split.amount).dividedBy(baseTotal)),
  );

  return baseSplits.map((split, idx) => {
    const amount = fromCents(centsByIdx[idx]);
    const percentage = amount
      .dividedBy(targetAmount)
      .times(100)
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    return {
      personId: split.personId,
      amount,
      percentage,
    };
  });
}

interface FlowEdge {
  to: number;
  rev: number;
  cap: number;
  cost: bigint;
}

/**
 * Biproportionally allocates total per-person splits across installment amounts in integer cents.
 * Guarantees row sums equal installmentAmounts, column sums equal totalSplits, and every cell >= 0.01.
 */
export function allocateSplitsAcrossInstallments(
  installmentAmounts: Prisma.Decimal[],
  totalSplits: CalculatedSplit[],
): CalculatedSplit[][] {
  const numRows = installmentAmounts.length;
  const numCols = totalSplits.length;

  if (numRows < 1 || numCols < MIN_PARTICIPANTS) {
    throw new BadRequestException('Parcelas e participantes inválidos para alocação de rateio');
  }

  const rowTargets = installmentAmounts.map((a) => BigInt(toCents(a)));
  const colTargets = totalSplits.map((s) => BigInt(toCents(s.amount)));

  const totalRowCents = rowTargets.reduce((acc, v) => acc + v, 0n);
  const totalColCents = colTargets.reduce((acc, v) => acc + v, 0n);

  if (totalRowCents <= 0n || totalRowCents !== totalColCents) {
    throw new BadRequestException(
      'Soma das parcelas difere da soma das cotas para alocação do rateio',
    );
  }

  for (let j = 0; j < numRows; j++) {
    if (rowTargets[j] < BigInt(numCols)) {
      throw new BadRequestException(MIN_SHARE_ERROR);
    }
  }
  for (let i = 0; i < numCols; i++) {
    if (colTargets[i] < BigInt(numRows)) {
      throw new BadRequestException(MIN_SHARE_ERROR);
    }
  }

  const floorCents: bigint[][] = Array.from({ length: numRows }, () =>
    Array<bigint>(numCols).fill(0n),
  );
  const remNum: bigint[][] = Array.from({ length: numRows }, () =>
    Array<bigint>(numCols).fill(0n),
  );
  const rowDeficit: number[] = Array<number>(numRows).fill(0);
  const colDeficit: number[] = Array<number>(numCols).fill(0);

  for (let j = 0; j < numRows; j++) {
    let rowFloorSum = 0n;
    for (let i = 0; i < numCols; i++) {
      const product = rowTargets[j] * colTargets[i];
      floorCents[j][i] = product / totalRowCents;
      remNum[j][i] = product % totalRowCents;
      rowFloorSum += floorCents[j][i];
    }
    rowDeficit[j] = Number(rowTargets[j] - rowFloorSum);
  }

  for (let i = 0; i < numCols; i++) {
    let colFloorSum = 0n;
    for (let j = 0; j < numRows; j++) {
      colFloorSum += floorCents[j][i];
    }
    colDeficit[i] = Number(colTargets[i] - colFloorSum);
  }

  const totalDeficit = rowDeficit.reduce((a, b) => a + b, 0);
  const cellAdded: boolean[][] = Array.from({ length: numRows }, () =>
    Array<boolean>(numCols).fill(false),
  );

  if (totalDeficit > 0) {
    const source = 0;
    const sink = numRows + numCols + 1;
    const numNodes = sink + 1;
    const graph: FlowEdge[][] = Array.from({ length: numNodes }, () => []);

    const addEdge = (from: number, to: number, cap: number, cost: bigint) => {
      const fwd: FlowEdge = { to, rev: graph[to].length, cap, cost };
      const bwd: FlowEdge = { to: from, rev: graph[from].length, cap: 0, cost: -cost };
      graph[from].push(fwd);
      graph[to].push(bwd);
    };

    for (let j = 0; j < numRows; j++) {
      if (rowDeficit[j] > 0) {
        addEdge(source, 1 + j, rowDeficit[j], 0n);
      }
    }

    const edgeRefs: { j: number; i: number; edgeIdx: number }[] = [];
    const zeroRescueBonus = totalRowCents * 10n;

    for (let j = 0; j < numRows; j++) {
      for (let i = 0; i < numCols; i++) {
        if (remNum[j][i] > 0n) {
          const priority =
            remNum[j][i] + (floorCents[j][i] === 0n ? zeroRescueBonus : 0n);
          const edgeIdx = graph[1 + j].length;
          addEdge(1 + j, 1 + numRows + i, 1, -priority);
          edgeRefs.push({ j, i, edgeIdx });
        }
      }
    }

    for (let i = 0; i < numCols; i++) {
      if (colDeficit[i] > 0) {
        addEdge(1 + numRows + i, sink, colDeficit[i], 0n);
      }
    }

    let pushed = 0;
    while (pushed < totalDeficit) {
      const dist: (bigint | null)[] = Array(numNodes).fill(null);
      const parentNode = Array<number>(numNodes).fill(-1);
      const parentEdge = Array<number>(numNodes).fill(-1);
      const inQueue = Array<boolean>(numNodes).fill(false);

      dist[source] = 0n;
      const queue: number[] = [source];
      inQueue[source] = true;

      for (let qHead = 0; qHead < queue.length; qHead++) {
        const u = queue[qHead];
        inQueue[u] = false;
        const du = dist[u]!;
        const edges = graph[u];

        for (let eIdx = 0; eIdx < edges.length; eIdx++) {
          const edge = edges[eIdx];
          if (edge.cap <= 0) continue;
          const nextCost = du + edge.cost;
          const dv = dist[edge.to];
          if (dv === null || nextCost < dv) {
            dist[edge.to] = nextCost;
            parentNode[edge.to] = u;
            parentEdge[edge.to] = eIdx;
            if (!inQueue[edge.to]) {
              queue.push(edge.to);
              inQueue[edge.to] = true;
            }
          }
        }
      }

      if (dist[sink] === null) {
        break;
      }

      let flow = totalDeficit - pushed;
      for (let v = sink; v !== source; v = parentNode[v]) {
        const edge = graph[parentNode[v]][parentEdge[v]];
        if (edge.cap < flow) flow = edge.cap;
      }

      for (let v = sink; v !== source; v = parentNode[v]) {
        const u = parentNode[v];
        const eIdx = parentEdge[v];
        const edge = graph[u][eIdx];
        edge.cap -= flow;
        graph[v][edge.rev].cap += flow;
      }
      pushed += flow;
    }

    for (const ref of edgeRefs) {
      if (graph[1 + ref.j][ref.edgeIdx].cap === 0) {
        cellAdded[ref.j][ref.i] = true;
      }
    }
  }

  return Array.from({ length: numRows }, (_, j) =>
    totalSplits.map((split, i) => {
      const cellCents = floorCents[j][i] + (cellAdded[j][i] ? 1n : 0n);
      if (cellCents < 1n) {
        throw new BadRequestException(MIN_SHARE_ERROR);
      }
      return {
        personId: split.personId,
        amount: fromCents(Number(cellCents)),
        percentage: split.percentage,
      };
    }),
  );
}
