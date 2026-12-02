# estorno-pagamento-fatura Validation

**Date**: 2026-12-02
**Spec**: `.specs/features/estorno-pagamento-fatura/spec.md`
**Diff range**: `ec35f6f~1..0ca7b74`
**Verifier**: independent sub-agent (author ≠ verifier)
**Verdict**: PASS

---

## Spec-Anchored Acceptance Criteria

| Criterion (ID & WHEN/THEN) | Spec-defined outcome | `file:line` + assertion | Result |
| --- | --- | --- | --- |
| **EST-01**: WHEN `payInvoice` cria transação de despesa para pagamento de fatura | `paidInvoiceId` persistido na transação referenciando a `CreditCardInvoice` paga | `backend/test/unit/credit-cards.service.spec.ts:440-447` - `expect(prisma.transaction.create).toHaveBeenCalledWith({ data: expect.objectContaining({ accountId: 'acc-1', paidInvoiceId: 'inv-1', type: TransactionType.EXPENSE, amount: new Prisma.Decimal(500) }) })` | ✅ PASS |
| **EST-02**: WHEN exclui transação vinculada via `paidInvoiceId` com status `COMPLETED` | Incrementa `currentBalance` da conta pelo valor e decrementa `paidAmount` da fatura na mesma transação ACID | `backend/test/unit/transactions.service.spec.ts:501-512` - `expect(prisma.account.update).toHaveBeenCalledWith({ where: { id: 'acc-1' }, data: { currentBalance: { increment: new Prisma.Decimal(500) } } })` & `expect(prisma.creditCardInvoice.update).toHaveBeenCalledWith({ where: { id: 'inv-closed' }, data: { paidAmount: new Prisma.Decimal(0), status: InvoiceStatus.CLOSED, paidAt: null } })` (executados dentro de `this.prisma.$transaction` em `transactions.service.ts:647`) | ✅ PASS |
| **EST-03**: WHEN `newPaidAmount < totalAmount` (ou `0.00`) e `closingDate <= fim do dia atual` | `status: InvoiceStatus.CLOSED` e `paidAt: null` | `backend/test/unit/transactions.service.spec.ts:505-512` - `expect(prisma.creditCardInvoice.update).toHaveBeenCalledWith({ where: { id: 'inv-closed' }, data: { paidAmount: new Prisma.Decimal(0), status: InvoiceStatus.CLOSED, paidAt: null } })` | ✅ PASS |
| **EST-04**: WHEN `newPaidAmount < totalAmount` (ou `0.00`) e `closingDate > fim do dia atual` | `status: InvoiceStatus.OPEN` e `paidAt: null` | `backend/test/unit/transactions.service.spec.ts:542-549` - `expect(prisma.creditCardInvoice.update).toHaveBeenCalledWith({ where: { id: 'inv-open' }, data: { paidAmount: new Prisma.Decimal(0), status: InvoiceStatus.OPEN, paidAt: null } })` | ✅ PASS |
| **EST-05**: WHILE múltiplos pagamentos onde `newPaidAmount >= totalAmount && newPaidAmount > 0` | Mantém `status: PAID` e preserva `paidAt`, atualizando apenas `paidAmount` | `backend/test/unit/transactions.service.spec.ts:575-580` - `expect(prisma.creditCardInvoice.update).toHaveBeenCalledWith({ where: { id: 'inv-multi' }, data: { paidAmount: new Prisma.Decimal(500) } })` | ✅ PASS |

**Status**: ✅ All ACs covered

---

## Discrimination Sensor

Executado em cópia temporária isolada (`/tmp/sensor-estorno/backend`), removida após os testes (`git status --short` mantido limpo na árvore principal).

| Mutation | File:line | Description | Killed? |
| --- | --- | --- | --- |
| 1 | `backend/src/modules/credit-cards/credit-cards.service.ts:543` | Omitido `paidInvoiceId: invoice.id` em `payInvoice` | ✅ Killed (`credit-cards.service.spec.ts`: 1 failed, 76 passed) |
| 2 | `backend/src/modules/transactions/transactions.service.ts:754` | Omitido `paidAt: null` ao reverter fatura em `remove` | ✅ Killed (`transactions.service.spec.ts`: 3 failed, 58 passed) |
| 3 | `backend/src/modules/transactions/transactions.service.ts:722` | Removido clamping `rawNewPaidAmount.lt(0)` → `false` | ✅ Killed (`transactions.service.spec.ts`: 1 failed, 60 passed) |

**Sensor depth**: lightweight
**Result**: 3/3 killed - PASS ✅

---

## Edge Cases

- [x] **Clamping de `paidAmount` negativo**: `backend/test/unit/transactions.service.spec.ts:605-612` verifica que `paidAmount` é limitado a `new Prisma.Decimal(0)`.
- [x] **Rollback ACID em erro de banco**: Garantido estruturalmente por `this.prisma.$transaction(async (tx) => ...)` em `backend/src/modules/transactions/transactions.service.ts:647`, onde `tx.account.update`, `tx.creditCardInvoice.update` e `tx.transaction.update` compartilham o mesmo cliente transacional `tx` (em testes unitários, `$transaction` é mockado em `transactions.service.spec.ts:24`).
- [x] **Bloqueio de exclusão de compra em fatura `PAID`**: `backend/test/unit/transactions.service.spec.ts:470-474` verifica `BadRequestException('Não é possível excluir lançamentos de faturas que já foram pagas')` para transação vinculada via `invoiceId`.

---

## Code Quality

| Principle | Status |
| --- | --- |
| Minimum code | ✅ |
| Surgical changes | ✅ |
| No scope creep | ✅ |
| Matches patterns | ✅ |
| Spec-anchored outcome check (asserted values match spec) | ✅ |
| Every test maps to a spec requirement | ✅ |

---

## Gate Check

- **Gate command**: `cd backend && PATH="/home/italo/.nvm/versions/node/v24.18.0/bin:$PATH" npm test -- test/unit/transactions.service.spec.ts test/unit/credit-cards.service.spec.ts`
- **Result**: 138 passed, 0 failed, 0 skipped (2 test suites: `transactions.service.spec.ts` [61] + `credit-cards.service.spec.ts` [77])

---

## Summary

**Overall**: ✅ Ready (PASS)

**Spec-anchored check**: 5/5 ACs matched spec outcome | 0 spec-precision gaps
**Sensor**: 3/3 mutations killed
**Gate**: 138 passed, 0 failed
