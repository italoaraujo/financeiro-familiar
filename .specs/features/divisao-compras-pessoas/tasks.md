# Divisão de Compras entre Pessoas Tasks

## Execution Protocol (MANDATORY -- do not skip)

Implement these tasks with the `tlc-spec-driven` skill: **activate it by name and follow its Execute flow and Critical Rules.** Do not search for skill files by filesystem path. The skill is the source of truth for the full flow (per-task cycle, sub-agent delegation, adequacy review, Verifier, discrimination sensor).

**If the skill cannot be activated, STOP and tell the user - do not proceed without it.**

---

**Design**: `.specs/features/divisao-compras-pessoas/design.md`
**Status**: Approved

---

## Test Coverage Matrix

> Generated from codebase and spec - confirm before Execute. Guidelines found: none - strong defaults applied (sampled `backend/package.json`, `frontend/package.json`, `backend/test/unit/transactions.service.spec.ts`, `backend/test/unit/dto-maxlength-validation.spec.ts`, `backend/test/unit/credit-cards.service.spec.ts`, `backend/test/unit/reports.service.spec.ts`).

| Code Layer | Required Test Type | Coverage Expectation | Location Pattern | Run Command |
| --- | --- | --- | --- | --- |
| Backend Schema (Prisma) | none | - (Prisma validate + generate + TypeScript build gate) | `backend/prisma/schema.prisma` | `cd backend && npx prisma validate && npx prisma generate && npm run build` |
| Backend Util / Domain | unit | All branches; 1:1 to spec ACs; all rounding and edge cases | `backend/test/unit/*.util.spec.ts` | `cd backend && npx jest test/unit/split-calculator.util.spec.ts` |
| Backend DTO Validation | unit | Valid/invalid payloads and whitelist rejection (`AD-033`) | `backend/test/unit/dto-maxlength-validation.spec.ts` | `cd backend && npx jest test/unit/dto-maxlength-validation.spec.ts` |
| Backend Service | unit | All branches; 1:1 to spec ACs; every listed edge case and error (400/403/404) | `backend/test/unit/*.service.spec.ts` | `cd backend && npx jest test/unit/transactions.service.spec.ts` |
| Frontend Components & Pages | none | - (ESLint + Next.js production build gate; `frontend/package.json` has placeholder test script) | `frontend/src/**/*.ts*` | `cd frontend && npm run lint && npm run build` |

## Gate Check Commands

> Generated from codebase - confirm before Execute.

| Gate Level | When to Use | Command |
| --- | --- | --- |
| Quick | After tasks with unit tests only | `cd backend && npx jest <spec-file>` |
| Full | After Phase 2 completion / full backend regression | `cd backend && npm test && npm run build` |
| Build | After schema, frontend tasks, or final phase completion | `cd backend && npx prisma validate && npx prisma generate && npm test && npm run build && cd ../frontend && npm run lint && npm run build` |

---

## Execution Plan

Phases are ordered and run sequentially - each phase completes before the next begins, and tasks within a phase execute in order.

### Phase 1: Foundation (Schema, Calculator & DTOs)

Cria o modelo relacional de rateio, o motor matemático exato em `Prisma.Decimal` e a validação de DTOs.

```
T1 → T2 → T3
```

### Phase 2: Backend Services & API

Integra criação, listagem/filtro com resumo, edição com propagação em parcelas, breakdown de fatura e exportação CSV.

```
T4 → T5 → T6 → T7
```

### Phase 3: Frontend UI

Entrega o componente reutilizável `PersonSplitSelector` e integra criação, edição, visualização no Extrato e nas Faturas.

```
T8 → T9 → T10
```

---

## Task Breakdown

### Phase 1: Foundation (Schema, Calculator & DTOs)

#### T1: Adicionar enum SplitMode e modelo TransactionSplit no Prisma schema

**What**: Adicionar `enum SplitMode`, campos de rateio em `Transaction` e `Person`, e o modelo `TransactionSplit` (`transaction_splits`) em `backend/prisma/schema.prisma`.
**Where**: `backend/prisma/schema.prisma`
**Depends on**: None
**Reuses**: Convenções de `TransactionTag` e `DECIMAL(15, 2)` (`AD-002`) em `backend/prisma/schema.prisma`
**Requirement**: SPLIT-01

**Tools**:

- MCP: NONE
- Skill: NONE

**Done when**:

- [x] Enum `SplitMode` (`EQUAL`, `FIXED`, `PERCENTAGE`) e `TransactionSplit` com `@@unique([transactionId, personId])` e `onDelete: Cascade` definidos
- [x] `Transaction.splitMode`, `Transaction.splits` e `Person.transactionSplits` adicionados
- [x] Gate check passes: `cd backend && npx prisma validate && npx prisma generate && npm run build`

**Tests**: none
**Gate**: build
**Commit**: `feat(prisma): add SplitMode enum and TransactionSplit model`

---

#### T2: Implementar utilitário split-calculator.util.ts com alocação exata de centavos

**What**: Criar `calculateSplits` (`EQUAL`, `FIXED`, `PERCENTAGE`) e `allocateSplitsAcrossInstallments` em `Prisma.Decimal`, com testes unitários em `backend/test/unit/split-calculator.util.spec.ts`.
**Where**: `backend/src/modules/transactions/utils/split-calculator.util.ts`
**Depends on**: T1
**Reuses**: `Prisma.Decimal` (`AD-002`) e `BadRequestException` do NestJS
**Requirement**: SPLIT-02, SPLIT-04

**Tools**:

- MCP: NONE
- Skill: NONE

**Done when**:

- [x] `calculateSplits` trata `EQUAL` (sobra a partir do índice 0), `FIXED` (soma exata) e `PERCENTAGE` (Hamilton maiores restos), exigindo 2–50 pessoas únicas e cota `>= 0.01`
- [x] `allocateSplitsAcrossInstallments` garante soma exata por parcela e por pessoa em centavos inteiros
- [x] Gate check passes: `cd backend && npx jest test/unit/split-calculator.util.spec.ts`
- [x] Test count: >= 12 novos testes unitários aprovados (sem exclusões ou skips)

**Tests**: unit
**Gate**: quick
**Commit**: `feat(transactions): add exact Decimal split calculator and installment allocator`

---

#### T3: Criar TransactionSplitItemDto e estender CreateTransactionDto e UpdateTransactionDto

**What**: Criar `transaction-split.dto.ts` e atualizar `create-transaction.dto.ts` e `update-transaction.dto.ts` conforme `AD-033`, atualizando testes em `backend/test/unit/dto-maxlength-validation.spec.ts`.
**Where**: `backend/src/modules/transactions/dto/transaction-split.dto.ts`
**Depends on**: T2
**Reuses**: Decorators `class-validator` e `class-transformer` de `backend/src/modules/transactions/dto/`
**Requirement**: SPLIT-01, SPLIT-06

**Tools**:

- MCP: NONE
- Skill: NONE

**Done when**:

- [x] `TransactionSplitItemDto`, `CreateTransactionDto` (`splitMode`, `splits`) e `UpdateTransactionDto` (`personId`, `splitMode`, `splits` anuláveis) validam formatos e limites
- [x] `dto-maxlength-validation.spec.ts` atualizado para `AD-033` mantendo todos os campos financeiros imutáveis bloqueados via `forbidNonWhitelisted`
- [x] Gate check passes: `cd backend && npx jest test/unit/dto-maxlength-validation.spec.ts`
- [x] Test count: todos os testes existentes (exceto ajuste `personId` da `AD-033`) + novos testes DTO aprovados

**Tests**: unit
**Gate**: quick
**Commit**: `feat(transactions): add split validation fields to transaction DTOs`

---

### Phase 2: Backend Services & API

#### T4: Suportar rateio multi-pessoa em TransactionsService.create

**What**: Atualizar `TransactionsService.create` para validar escopo familiar, tipo `EXPENSE`, anti-BOLA em lote e persistir `transaction_splits` em despesas de conta e cartão (à vista e parcelado), com testes em `backend/test/unit/transactions.service.spec.ts`.
**Where**: `backend/src/modules/transactions/transactions.service.ts`
**Depends on**: T3
**Reuses**: `verifyFamilyAccess`, `$transaction` (`AD-004`), `calculateSplits` e `allocateSplitsAcrossInstallments`
**Requirement**: SPLIT-03, SPLIT-04

**Tools**:

- MCP: NONE
- Skill: NONE

**Done when**:

- [x] Validações rejeitam `personId` + `splits` juntos, ausência de `familyId`, tipo != `EXPENSE`, pessoa inexistente/deletada (404) e pessoa de outra família (403)
- [x] Parcelamentos usam `allocateSplitsAcrossInstallments` dentro de `prisma.$transaction` gravando `tx.transactionSplit.createMany`
- [x] Gate check passes: `cd backend && npx jest test/unit/transactions.service.spec.ts`
- [x] Test count: todos os testes anteriores preservados + novos testes de criação com rateio aprovados

**Tests**: unit
**Gate**: quick
**Commit**: `feat(transactions): support multi-person splits on expense creation`

---

#### T5: Suportar filtro por pessoa em splits e resumo agregado em TransactionsService.findAll

**What**: Atualizar `TransactionsService.findAll` para incluir `splits`, buscar por `personId` ou `splits.some.personId`, anexar `personShareAmount` e calcular `meta.filteredPersonSummary` sem corte de paginação, com testes em `backend/test/unit/transactions.service.spec.ts`.
**Where**: `backend/src/modules/transactions/transactions.service.ts`
**Depends on**: T4
**Reuses**: Filtro `where` e sanitização de privacidade em `TransactionsService.findAll`
**Requirement**: SPLIT-05

**Tools**:

- MCP: NONE
- Skill: NONE

**Done when**:

- [x] `findAll` retorna `splits` normalizados em cada transação
- [x] Quando `filter.personId` está presente, busca pessoa única ou participante em `splits`, injeta `personShareAmount` e retorna `meta.filteredPersonSummary` com soma total não paginada
- [x] Gate check passes: `cd backend && npx jest test/unit/transactions.service.spec.ts`
- [x] Test count: todos os testes anteriores preservados + novos testes de `findAll` aprovados

**Tests**: unit
**Gate**: quick
**Commit**: `feat(transactions): include splits, person filter matching, and filtered person summary`

---

#### T6: Suportar edição posterior de pessoa e rateio em TransactionsService.update e Swagger

**What**: Estender `TransactionsService.update` (e anotação Swagger em `transactions.controller.ts`) para alterar `personId`, `splitMode` e `splits` com propagação em parcelas ativas, mantendo bloqueios de `TRANSFER`, `VIEWER` e `isPrivate`, com testes em `backend/test/unit/transactions.service.spec.ts`.
**Where**: `backend/src/modules/transactions/transactions.service.ts`
**Depends on**: T5
**Reuses**: Lógica de propagação por `installmentGroupId` em `TransactionsService.update`
**Requirement**: SPLIT-06

**Tools**:

- MCP: NONE
- Skill: NONE

**Done when**:

- [x] Alterna livremente entre pessoa única, dividida (`EQUAL`/`FIXED`/`PERCENTAGE`) e não atribuída, propagando em todas as parcelas ativas (`installmentGroupId`)
- [x] Rejeita `TRANSFER` (400), `splits` em não-`EXPENSE` ou pessoal (400), não-autor em `isPrivate` (403) e pessoas inválidas/alheias (404/403)
- [x] Gate check passes: `cd backend && npx jest test/unit/transactions.service.spec.ts`
- [x] Test count: todos os testes anteriores preservados + novos testes de edição de rateio aprovados

**Tests**: unit
**Gate**: quick
**Commit**: `feat(transactions): allow editing person attribution and splits with installment propagation`

---

#### T7: Agregar splits no detalhamento de fatura e na exportação CSV

**What**: Atualizar `CreditCardsService.getInvoiceDetails` para somar cotas de `splits` em `personBreakdown` e `ReportsService.exportCsv` para incluir a coluna sanitizada `"Pessoas / Rateio"`, com testes unitários co-localizados.
**Where**: `backend/src/modules/credit-cards/credit-cards.service.ts`
**Depends on**: T6
**Reuses**: `breakdownMap` em `CreditCardsService` e `sanitizeCsvField` (`AD-017`) em `ReportsService`
**Requirement**: SPLIT-07, SPLIT-08

**Tools**:

- MCP: NONE
- Skill: NONE

**Done when**:

- [x] `getInvoiceDetails` inclui `splits` nas transações e agrega cada `split.amount` em `personBreakdown`/`personTotals` mantendo fallback para `personId`/`unassigned`
- [x] `ReportsService.exportCsv` inclui coluna `"Pessoas / Rateio"` sanitizada via `sanitizeCsvField`
- [x] Gate check passes: `cd backend && npm test && npm run build`
- [x] Test count: toda a suíte Jest do backend aprovada + novos testes de fatura e CSV

**Tests**: unit
**Gate**: full
**Commit**: `feat(reports): aggregate splits in invoice breakdown and CSV export`

---

### Phase 3: Frontend UI

#### T8: Criar componente reutilizável PersonSplitSelector

**What**: Criar `PersonSplitSelector.tsx` com alternador Pessoa única / Dividir entre pessoas, modos Igualitária, Valor (R$) e Percentual (%), prévia exata de centavos, botão `"Distribuir igualmente"` e validação em tempo real.
**Where**: `frontend/src/components/transactions/PersonSplitSelector.tsx`
**Depends on**: T7
**Reuses**: `formatCurrency` e classes Tailwind do tema escuro (`AD-026`)
**Requirement**: SPLIT-09

**Tools**:

- MCP: NONE
- Skill: NONE

**Done when**:

- [ ] Alterna entre pessoa única e divisão (quando `allowSplit` e `>= 2` pessoas)
- [ ] Calcula prévia exata em centavos para `EQUAL` e `PERCENTAGE` e valida somas e cota mínima `>= R$ 0,01`
- [ ] Gate check passes: `cd frontend && npm run lint && npm run build`

**Tests**: none
**Gate**: build
**Commit**: `feat(frontend): add reusable PersonSplitSelector component`

---

#### T9: Integrar rateio na criação, edição, listagem e filtro da página /transactions

**What**: Integrar `PersonSplitSelector` nos modais Criar e Editar, renderizar badges de rateio na tabela e exibir o banner de resumo filtrado + `"Parte de [Nome]: R$ X,XX"` em `frontend/src/app/transactions/page.tsx`.
**Where**: `frontend/src/app/transactions/page.tsx`
**Depends on**: T8
**Reuses**: `PersonSplitSelector`, `Modal` e `formatCurrency`
**Requirement**: SPLIT-05, SPLIT-06, SPLIT-09

**Tools**:

- MCP: NONE
- Skill: NONE

**Done when**:

- [ ] Modal Novo Lançamento envia `splitMode`/`splits` (ou `personId`) e bloqueia envio com rateio inválido
- [ ] Modal Editar Lançamento permite editar Pessoa / Divisão com aviso de propagação em parcelas
- [ ] Tabela exibe participantes/cotas e, com filtro de pessoa ativo, mostra banner resumo e `"Parte de [Nome]"` por linha
- [ ] Gate check passes: `cd frontend && npm run lint && npm run build`

**Tests**: none
**Gate**: build
**Commit**: `feat(frontend): integrate multi-person purchase splits in transactions page`

---

#### T10: Exibir cotas do rateio nos lançamentos da fatura em /cards

**What**: Atualizar a listagem `"Lançamentos da Fatura"` no modal de detalhes de `frontend/src/app/cards/page.tsx` para renderizar badges com nome e cota de cada participante quando `tx.splits` estiver presente.
**Where**: `frontend/src/app/cards/page.tsx`
**Depends on**: T9
**Reuses**: Padrão de badges de `Person` em `frontend/src/app/cards/page.tsx` e `formatCurrency`
**Requirement**: SPLIT-10

**Tools**:

- MCP: NONE
- Skill: NONE

**Done when**:

- [ ] Lançamentos divididos no modal de fatura exibem badges coloridos com `Nome: R$ X,XX` mantendo fallback para `tx.person`
- [ ] Gate check passes: `cd backend && npx prisma validate && npx prisma generate && npm test && npm run build && cd ../frontend && npm run lint && npm run build`

**Tests**: none
**Gate**: build
**Commit**: `feat(frontend): display per-person split shares in credit card invoice details`

---

## Phase Execution Map

```
Phase 1 → Phase 2 → Phase 3

Phase 1:  T1 ------→ T2 ------→ T3
Phase 2:  T4 ------→ T5 ------→ T6 ------→ T7
Phase 3:  T8 ------→ T9 ------→ T10
```

Execution is strictly sequential - there is no intra-phase parallelism. Batching: Batch 1 = Phases 1 + 2 (T1–T7, 7 tasks); Batch 2 = Phase 3 (T8–T10, 3 tasks), followed automatically by the independent Verifier sub-agent.

---

## Task Granularity Check

| Task | Scope | Status |
| --- | --- | --- |
| T1 | Schema Prisma (`SplitMode`, `TransactionSplit`) | ✅ Granular |
| T2 | Utilitário `split-calculator.util.ts` + testes | ✅ Granular |
| T3 | DTOs de transação/split + testes DTO | ✅ Granular |
| T4 | `TransactionsService.create` com rateio + testes | ✅ Granular |
| T5 | `TransactionsService.findAll` com filtro e resumo + testes | ✅ Granular |
| T6 | `TransactionsService.update` + Swagger + testes | ✅ Granular |
| T7 | `CreditCardsService.getInvoiceDetails` + `ReportsService.exportCsv` + testes | ✅ Cohesive (2 read aggregations) |
| T8 | Componente `PersonSplitSelector.tsx` | ✅ Granular |
| T9 | Integração em `/transactions/page.tsx` | ✅ Granular |
| T10 | Integração em `/cards/page.tsx` | ✅ Granular |

---

## Diagram-Definition Cross-Check

| Task | Depends On (task body) | Diagram Shows | Status |
| --- | --- | --- | --- |
| T1 | None | Start of Phase 1 | ✅ Match |
| T2 | T1 | T1 → T2 | ✅ Match |
| T3 | T2 | T2 → T3 | ✅ Match |
| T4 | T3 (Phase 1) | Start of Phase 2 | ✅ Match |
| T5 | T4 | T4 → T5 | ✅ Match |
| T6 | T5 | T5 → T6 | ✅ Match |
| T7 | T6 | T6 → T7 | ✅ Match |
| T8 | T7 (Phase 2) | Start of Phase 3 | ✅ Match |
| T9 | T8 | T8 → T9 | ✅ Match |
| T10 | T9 | T9 → T10 | ✅ Match |

---

## Test Co-location Validation

| Task | Code Layer Created/Modified | Matrix Requires | Task Says | Status |
| --- | --- | --- | --- | --- |
| T1 | Backend Schema (Prisma) | none | none | ✅ OK |
| T2 | Backend Util / Domain | unit | unit | ✅ OK |
| T3 | Backend DTO Validation | unit | unit | ✅ OK |
| T4 | Backend Service | unit | unit | ✅ OK |
| T5 | Backend Service | unit | unit | ✅ OK |
| T6 | Backend Service | unit | unit | ✅ OK |
| T7 | Backend Service | unit | unit | ✅ OK |
| T8 | Frontend Components & Pages | none | none | ✅ OK |
| T9 | Frontend Components & Pages | none | none | ✅ OK |
| T10 | Frontend Components & Pages | none | none | ✅ OK |
