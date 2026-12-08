# divisao-compras-pessoas Validation

## Validation: divisao-compras-pessoas - PASS

**Date**: 2026-12-03
**Spec**: `.specs/features/divisao-compras-pessoas/spec.md`
**Diff range**: `ea531e8..e0bda35`
**Verifier**: independent sub-agent (author ≠ verifier, Re-Verification Iteration 1)

---

## Task Completion

| Task | Status | Notes |
| --- | --- | --- |
| T1 | ✅ Done | Prisma `SplitMode` enum & `TransactionSplit` model in `backend/prisma/schema.prisma:62-66, 400-415` |
| T2 | ✅ Done | `split-calculator.util.ts` + 16 unit tests in `backend/test/unit/split-calculator.util.spec.ts` |
| T3 | ✅ Done | `TransactionSplitItemDto`, `CreateTransactionDto`, `UpdateTransactionDto` + DTO tests in `backend/test/unit/dto-maxlength-validation.spec.ts:120-296` |
| T4 | ✅ Done | `TransactionsService.create` multi-person splits & installment allocation + unit tests |
| T5 | ✅ Done | `TransactionsService.findAll` splits, `personId` OR filter, `personShareAmount`, `meta.filteredPersonSummary` |
| T6 | ✅ Done | `TransactionsService.update` attribution/split propagation + Swagger summary |
| T7 | ✅ Done | `CreditCardsService.getInvoiceDetails` breakdown + `ReportsService.exportCsv` `"Pessoas / Rateio"` column |
| T8 | ✅ Done | `PersonSplitSelector.tsx` component (`frontend/src/components/transactions/PersonSplitSelector.tsx`) |
| T9 | ✅ Done | `/transactions/page.tsx` create/edit modals, table badges, summary banner & share display |
| T10 | ✅ Done | `/cards/page.tsx` colored split participant badges in invoice details modal |

---

## Spec-Anchored Acceptance Criteria

### P1: Criar Despesa Dividida em Conta ou Cartão (À Vista e Parcelada)

| Criterion (WHEN X THEN Y) | Spec-defined outcome | `file:line` + assertion | Result |
| --- | --- | --- | --- |
| WHEN user creates family `EXPENSE` with `splitMode: EQUAL` and 2–50 distinct active people THEN persist tx(s) with `personId: null`, `splitMode: EQUAL`, exact sum & `+0.01` residual from index 0 | `personId: null`, `splitMode: EQUAL`, `['33.34', '33.33', '33.33']`, up to 50 participants | `backend/test/unit/transactions.service.spec.ts:1917-1947` (`expect(prisma.transaction.create)...`, `expect(prisma.transactionSplit.createMany)...`); `backend/test/unit/split-calculator.util.spec.ts:36,43,196-197` (`toEqual(['33.34', '33.33', '33.33'])`, `toHaveLength(50)`) | ✅ PASS |
| WHEN user creates family `EXPENSE` with `splitMode: FIXED` THEN require each `amount >= 0.01` (max 2 dec) and sum == totalAmount, else HTTP 400 | Exact sum, `>= 0.01`, max 2 dec, `BadRequestException` on mismatch/invalid | `backend/test/unit/split-calculator.util.spec.ts:66,76,84-85,95,102` (`toEqual(['100.00', '50.00'])`, `toThrow(BadRequestException)`); `backend/test/unit/dto-maxlength-validation.spec.ts:268-280` (`rejects.toThrow(BadRequestException)`) | ✅ PASS |
| WHEN user creates family `EXPENSE` with `splitMode: PERCENTAGE` THEN require `0.01 <= pct <= 99.99`, sum == `100.00`, Hamilton allocation `SUM == totalAmount`, every share `>= 0.01` | `['3.33', '3.33', '3.34']`, `['50.01', '50.00']`, `['140.00', '60.00']`, `BadRequestException` on invalid sum/bounds/min share | `backend/test/unit/split-calculator.util.spec.ts:115,127,138-140,150,157,166` (`toEqual(['3.33', '3.33', '3.34'])`, `toEqual(['50.01', '50.00'])`, `toThrow(new BadRequestException(...))`); `backend/test/unit/transactions.service.spec.ts:1976-1991` | ✅ PASS |
| WHEN user creates split installment purchase (`totalInstallments > 1`) THEN biproportional cent allocation across installments, row & col sums exact, HTTP 400 if any share `< 0.01` | 3x R$300 `[180,120]` -> 3x `[60.00, 40.00]`; row/col sums exact; `BadRequestException` if `< 0.01` without persisting | `backend/test/unit/transactions.service.spec.ts:2020-2053,2181-2184` (`createMany` 3x `[60.00, 40.00]`, `not.toHaveBeenCalled()`); `backend/test/unit/split-calculator.util.spec.ts:228-230,251,263,292,300,318,338` | ✅ PASS |
| IF create specifies `personId`+`splits`, missing `familyId`, `INCOME`/`TRANSFER`, duplicate `personId`, or `<2`/`>50` people THEN HTTP 400 without persisting | `BadRequestException` + `prisma.transaction.create` not called (uniform `type !== EXPENSE` guard covers `INCOME` and `TRANSFER`) | `backend/test/unit/transactions.service.spec.ts:2058-2116` (`rejects.toThrow(BadRequestException)`, `not.toHaveBeenCalled()`); `backend/test/unit/split-calculator.util.spec.ts:172,179,205`; `backend/test/unit/dto-maxlength-validation.spec.ts:242,252` | ✅ PASS |
| IF any `personId` missing/deleted THEN HTTP 404; IF foreign family THEN HTTP 403 | `NotFoundException` (404) and `ForbiddenException` (403) without persisting | `backend/test/unit/transactions.service.spec.ts:2125-2159` (`rejects.toThrow(NotFoundException)`, `rejects.toThrow(ForbiddenException)`, `not.toHaveBeenCalled()`) | ✅ PASS |

### P1: Filtrar e Visualizar Rateio no Extrato (`/transactions`)

| Criterion (WHEN X THEN Y) | Spec-defined outcome | `file:line` + assertion | Result |
| --- | --- | --- | --- |
| WHILE listing via `GET /transactions` include `splits` (`person: { id, name, color, avatarUrl }`, `amount`, `percentage`) | Normalized `splits` array with `person` metadata, `amount`, `percentage` | `backend/test/unit/transactions.service.spec.ts:2230-2233,2270-2272,2347-2351` (`expect((result.data[0] as any).splits).toEqual(...)`) | ✅ PASS |
| WHEN `GET /transactions` queried with `personId` THEN match single `personId` OR `splits`, attach `personShareAmount`, return unpaginated `meta.filteredPersonSummary` | `OR` query, `personShareAmount: 60`, `filteredPersonSummary: { personId, totalExpense: 100.5, totalIncome: 200, totalShare: 300.5, transactionCount: 3 }` | `backend/test/unit/transactions.service.spec.ts:2343-2361` (`expect(...).toHaveBeenNthCalledWith(1, ...)`, `toBe(60)`, `toEqual({ personId: p1, totalExpense: 100.5, totalIncome: 200, totalShare: 300.5, transactionCount: 3 })`) | ✅ PASS |
| WHEN Novo Lançamento modal opens for family `EXPENSE` with `>= 2` people THEN toggle `"Pessoa única"` / `"Dividir entre pessoas"`, modes `"Igualitária"` / `"Por Valor (R$)"` / `"Por Percentual (%)"`, disable invalid submit | UI controls & disabled submit state (no frontend test runner per `tasks.md`; verified by code inspection & `eslint`/`next build`) | `frontend/src/components/transactions/PersonSplitSelector.tsx:106,405-432,461-498`; `frontend/src/app/transactions/page.tsx:1203-1217,1235` | ✅ PASS |
| WHILE viewing `/transactions` with active `filterPersonId` display summary banner and `"Parte de [Nome]: R$ X,XX"` on split rows | Summary banner + share text beneath row amount (verified by code inspection & `eslint`/`next build`) | `frontend/src/app/transactions/page.tsx:533-592,785-790` | ✅ PASS |

### P1: Agregar Rateio na Fatura do Cartão (`/cards`)

| Criterion (WHEN X THEN Y) | Spec-defined outcome | `file:line` + assertion | Result |
| --- | --- | --- | --- |
| WHEN querying `GET /credit-cards/invoices/:id` THEN aggregate `split.amount` into `personBreakdown` and `personTotals` (with single/unassigned fallback) summing to invoice total | `ana: 240 (count 2)`, `joao: 60 (count 1)`, `unassigned: 50 (count 1)`, sum `350`, `personTotals === personBreakdown` | `backend/test/unit/credit-cards.service.spec.ts:1114-1135` (`expect(ana?.totalAmount).toBe(240)`, `expect(totalSum).toBe(350)`, `toEqual(result.personBreakdown)`) | ✅ PASS |
| WHILE viewing invoice details modal in `/cards` display colored participant badges (`Nome: R$ X,XX`) in `"Lançamentos da Fatura"` | Colored badges rendered on split rows (verified by code inspection & `eslint`/`next build`) | `frontend/src/app/cards/page.tsx:1126-1147` | ✅ PASS |

### P2: Editar Pessoa ou Rateio Posteriormente (`PUT /transactions/:id`)

| Criterion (WHEN X THEN Y) | Spec-defined outcome | `file:line` + assertion | Result |
| --- | --- | --- | --- |
| WHEN authorized non-`VIEWER` calls `PUT /transactions/:id` with `personId`/`splitMode`/`splits` on non-`TRANSFER` family tx THEN update atomically across `installmentGroupId` siblings regardless of invoice status; reject immutable fields with HTTP 400 | Atomic `deleteMany` + `updateMany` + `createMany` across `['tx-1','tx-2','tx-3']`; all 9 immutable fields rejected with `BadRequestException` | `backend/test/unit/transactions.service.spec.ts:2427-2452,2503-2514,2554-2584,1722-1747`; `backend/test/unit/dto-maxlength-validation.spec.ts:120-166` | ✅ PASS |
| IF `TRANSFER`, non-`EXPENSE`/personal `splits`, non-author `isPrivate`, or `VIEWER` THEN reject HTTP 400 or 403 | `BadRequestException` (400) for `TRANSFER`/non-`EXPENSE`/personal; `ForbiddenException` (403) for `VIEWER`/non-author `isPrivate`/foreign person; `NotFoundException` (404) for missing person | `backend/test/unit/transactions.service.spec.ts:2587-2695,1798-1850` (`rejects.toThrow(BadRequestException)`, `rejects.toThrow(ForbiddenException)`, `rejects.toThrow(NotFoundException)`) | ✅ PASS |
| WHEN Editar Lançamento modal opens for non-`TRANSFER` family tx THEN render hydrated `PersonSplitSelector` and persist via `PUT /transactions/:id` | Hydrated state & `PUT` payload (verified by code inspection & `eslint`/`next build`) | `frontend/src/app/transactions/page.tsx:1278-1284,1356-1370` | ✅ PASS |

### P2: Exportar Pessoas / Rateio no CSV de Relatórios

| Criterion (WHEN X THEN Y) | Spec-defined outcome | `file:line` + assertion | Result |
| --- | --- | --- | --- |
| WHEN exporting via `GET /reports/export/csv` THEN include `"Pessoas / Rateio"` formatted as `"Nome (R$ XX.XX); ..."`, `"Nome"`, and `""` for unassigned, sanitized with `sanitizeCsvField` | `"Pessoas / Rateio"` header, `"Ana (R$ 60.00); João (R$ 40.00)"`, `"'=Pedro"`, and `""` for unassigned row | `backend/test/unit/reports.service.spec.ts:269-272` (`expect(csv).toContain('"Pessoas / Rateio"')`, `'"Ana (R$ 60.00); João (R$ 40.00)"'`, `'"\'=Pedro"'`, `'"tx-unassigned","2026-09-03","EXPENSE","Mercado","Alimentação","","Nubank","",50,"COMPLETED","Titular",""'`) | ✅ PASS |

**Status**: ✅ All ACs covered (15/15 ACs matched spec outcome, 0 gaps)

---

## Discrimination Sensor

Executed in isolated temporary git worktree `/tmp/verify-divisao-compras-pessoas` against `HEAD` (`e0bda35`); `git status --porcelain` matched pre-sensor baseline before and after cleanup:

| Mutation | File:line | Description | Killed? |
| --- | --- | --- | --- |
| 1 | `backend/src/modules/reports/reports.service.ts:411` | Changed unassigned `peopleText` fallback `t.person?.name \|\| ''` → `t.person?.name \|\| 'N/A'` | ✅ Killed (`reports.service.spec.ts:272`) |
| 2 | `backend/src/modules/transactions/utils/split-calculator.util.ts:105` | Changed `idx < remainderCents` → `idx >= count - remainderCents` (EQUAL residual cent order) | ✅ Killed (`split-calculator.util.spec.ts:36,43`) |
| 3 | `backend/src/modules/transactions/utils/split-calculator.util.ts:404` | Dropped `+ (cellAdded[j][i] ? 1n : 0n)` in `allocateSplitsAcrossInstallments` | ✅ Killed (`split-calculator.util.spec.ts:251,292`) |
| 4 | `backend/src/modules/transactions/transactions.service.ts:636` | Changed `item.splits[0].amount` → `item.amount` in `filteredPersonSummary` | ✅ Killed (`transactions.service.spec.ts:2355`) |
| 5 | `backend/src/modules/transactions/transactions.service.ts:1049` | Bypassed `dto.splitMode === SplitMode.FIXED` branch (`if (false && ...)`) for sibling scaling | ✅ Killed (`transactions.service.spec.ts:2510`) |
| 6 | `backend/src/modules/transactions/transactions.service.ts:1125` | Disabled cross-family check `foreignPerson = undefined` in `validateFamilyPeople` | ✅ Killed (`transactions.service.spec.ts:2157,2694`) |
| 7 | `backend/src/modules/credit-cards/credit-cards.service.ts:655` | Changed `split.amount` → `tx.amount` in `getInvoiceDetails` `breakdownMap` | ✅ Killed (`credit-cards.service.spec.ts:1118`) |

**Sensor depth**: P0-full (7 targeted mutations across all critical financial, security, and reporting paths)
**Sensor outcome**: 7/7 killed ✅

---

## Code Quality

| Principle | Status |
| --- | --- |
| Minimum code | ✅ |
| Surgical changes | ✅ |
| No scope creep | ✅ |
| Matches patterns | ✅ |
| Spec-anchored outcome check (asserted values match spec) | ✅ |
| Per-layer Coverage Expectation met (domain 1:1 ACs; routes happy+edge+error) | ✅ |
| Every test maps to a spec requirement - no unclaimed tests | ✅ |
| Documented guidelines followed: none - strong defaults applied | ✅ |

---

## Edge Cases

- [x] `EQUAL` quotient `< 0.01` (R$ 0,02 / 3) rejected with HTTP 400 and `"O valor por pessoa não pode ser inferior a R$ 0,01"` (`backend/test/unit/split-calculator.util.spec.ts:46-54`)
- [x] `FIXED` or `PERCENTAGE` sum differing by `0.01` rejected with HTTP 400 detailing expected vs. provided total (`backend/test/unit/split-calculator.util.spec.ts:70-87,130-142`)
- [x] `PUT /transactions/:id` with `FIXED` splits on installments where last installment differs by `±0.01` preserves exact amounts on matching siblings and scales differing sibling with exact cent sum (`backend/test/unit/transactions.service.spec.ts:2455-2516`)
- [x] Soft-deleted `Person` preserves historical `transaction_splits` (cascade is hard-delete only; read queries do not filter `person.deletedAt`) and rejects new assignments referencing `deletedAt` via `deletedAt: null` query returning HTTP 404 (`backend/src/modules/transactions/transactions.service.ts:60,1078,1116`; `backend/test/unit/transactions.service.spec.ts:2120-2137`)

---

## Gate Check

- **Gate command**: `cd backend && npx prisma validate && npx prisma generate && npm test && npm run build && cd ../frontend && npm run lint && npm run build`
- **Gate outcome**: Backend: 33 suites, 447 passed, 0 failed, 0 skipped; `prisma validate`, `prisma generate`, and `npm run build` OK. Frontend: `npm run lint` 0 errors (28 pre-existing warnings), `npm run build` OK (13 static routes).
- **Test count before feature**: 32 suites, 398 tests
- **Test count after feature**: 33 suites, 447 tests
- **Delta**: +1 suite, +49 tests (0 deletions, 0 skips)
- **Skipped tests**: none
- **Failures**: none

---

## Requirement Traceability Update

| Requirement | Previous Status | New Status |
| --- | --- | --- |
| SPLIT-01 | Verified | ✅ Verified |
| SPLIT-02 | Verified | ✅ Verified |
| SPLIT-03 | Verified | ✅ Verified |
| SPLIT-04 | Verified | ✅ Verified |
| SPLIT-05 | Verified | ✅ Verified |
| SPLIT-06 | Verified | ✅ Verified |
| SPLIT-07 | Verified | ✅ Verified |
| SPLIT-08 | Needs Fix | ✅ Verified |
| SPLIT-09 | Verified | ✅ Verified |
| SPLIT-10 | Verified | ✅ Verified |

---

## Summary

**Overall**: ✅ Ready

**Spec-anchored check**: 15/15 ACs matched spec outcome | 0 spec-precision gaps
**Sensor**: 7/7 mutations killed
**Gate**: Backend 33 suites / 447 passed, 0 failed; Frontend lint (0 errors) & build OK
**Result**: PASS

**What works**: Exact Decimal split math (`EQUAL`, `FIXED`, `PERCENTAGE`), biproportional installment allocation, atomic create/update with sibling propagation, anti-BOLA/RBAC boundaries, `findAll` filtering and unpaginated `filteredPersonSummary`, credit card invoice `personBreakdown`, CSV formula sanitization and unassigned `""` output in `"Pessoas / Rateio"`, and frontend `PersonSplitSelector`, `/transactions`, and `/cards` integrations.

**Issues found**: none

**Next steps**: Feature ready for final review / merge.
