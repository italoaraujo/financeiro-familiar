# Divisão de Compras entre Pessoas Specification

## Problem Statement

Usuários no contexto familiar atualmente só conseguem atribuir uma única pessoa (`personId`) a cada lançamento financeiro. Quando uma compra no cartão de crédito ou na conta bancária é compartilhada entre duas ou mais pessoas da família (com partes iguais, valores específicos ou percentuais distintos), não há como registrar o rateio sem duplicar manualmente lançamentos e quebrar a conciliação com o extrato bancário ou a fatura do cartão.

## Goals

- [ ] Permitir dividir despesas do contexto familiar (em Conta Bancária/Dinheiro ou Cartão de Crédito à vista e parcelado) entre 2 ou mais pessoas da família usando um único lançamento (ou um por parcela), mantendo conciliação exata com saldos e faturas.
- [ ] Suportar três modos de divisão com precisão decimal exata (`DECIMAL(15, 2)`): Igualitária, Personalizada por Valor (R$) e Personalizada por Percentual (%).
- [ ] Permitir editar posteriormente a pessoa ou o rateio no modal de edição do lançamento com propagação automática para todas as parcelas ativas.
- [ ] Exibir o rateio no Extrato (com filtro por pessoa e resumo total da parte filtrada), na "Divisão de Gastos por Pessoa" da Fatura do Cartão e na exportação CSV.

## Out of Scope

| Feature | Reason |
| --- | --- |
| Controle de status "pago/pendente" por pessoa ou geração automática de receitas de reembolso | O usuário definiu que o rateio é estritamente informativo, espelhando o modelo atual de atribuição única. |
| Divisão de Receitas (`INCOME`) ou Transferências (`TRANSFER`) | O caso de uso solicitado restringe-se exclusivamente a despesas (`EXPENSE`). |
| Divisão no contexto Pessoal (`familyId: null`) | O contexto Pessoal não possui cadastro de `Person` da família. |
| Múltiplos lançamentos separados por pessoa para uma mesma compra | O usuário optou por manter 1 único lançamento (ou 1 por parcela) com rateio interno para preservar conciliação bancária e de fatura. |
| Novo gráfico ou filtro dedicado por pessoa na página de Relatórios (`/reports`) | A visualização será entregue no Extrato (`/transactions`), Detalhes da Fatura (`/cards`) e exportação CSV. |

---

## Assumptions & Open Questions

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Escopo de tipos e contexto | Apenas `EXPENSE` com `familyId` preenchido (Cartão à vista/parcelado e Conta Bancária/Dinheiro) | Alinhado à decisão do usuário e à existência de `Person` exclusivamente em famílias. | y |
| Controle de reembolso por participante | Apenas rateio informativo (sem status pago/pendente nem receita automática) | Alinhado à decisão do usuário; mantém contabilidade simples e consistente. | y |
| Estrutura de registro | 1 único lançamento (ou 1 por parcela) com tabela `transaction_splits` | Preserva saldo bancário, limite do cartão e total da fatura sem duplicação. | y |
| Modos de rateio | Igualitária (`EQUAL`), Valor fixo (`FIXED`) e Percentual (`PERCENTAGE`) | Cobertura completa de compras compartilhadas iguais ou desiguais. | y |
| Base de entrada em compras parceladas no modo `FIXED` | Valores informados na criação referem-se ao valor TOTAL da compra e são alocados proporcionalmente nas parcelas | Alinhado à decisão do usuário; garante exatidão de fatura e total por pessoa. | y |
| Edição posterior de pessoa/rateio | Permitida em `PUT /transactions/:id` propagando para todas as parcelas ativas, independente do status da fatura | Rateio e atribuição não alteram saldos nem o valor total da fatura. | y |
| Distribuição de centavos residuais | No modo `EQUAL`, soma +R$ 0,01 sequencialmente a partir da 1ª pessoa; em `PERCENTAGE` e parcelas, método dos maiores restos (Hamilton) | Garante `Σ splits = valor exato` sem perda ou sobra de centavos. | y |
| Comportamento em lançamento privado (`isPrivate: true`) | Mantém descrição, categoria, tags e notas ocultas para outros membros, preservando cotas de pessoa na fatura | Espelha a regra existente de `personId` para que a soma da fatura feche 100%. | y |
| Base de edição no modo `FIXED` em compra já parcelada | Na edição de uma parcela no modal, os valores fixos referem-se ao valor da parcela editada com escala proporcional exata nas demais caso haja diferença de centavos | Mantém consistência visual com o valor exibido no modal de edição. | y |

**Open questions:** none - all resolved or logged above.

---

## Implicit-Requirement Dimensions

| Dimension | Coverage / Rationale |
| --- | --- |
| Input validation & bounds | Mínimo 2 e máximo 50 participantes distintos por compra; toda cota >= R$ 0,01; `FIXED` exige soma exata ao total; `PERCENTAGE` exige soma = 100.00%; `personId` e `splits` mutuamente exclusivos. |
| Failure / partial-failure states | Criação, edição e geração de parcelas executam atomicamente dentro de `prisma.$transaction` (`AD-004`), revertendo integralmente em caso de falha ou cota < R$ 0,01. |
| Idempotency / retry / duplicate handling | Constraint `@@unique([transactionId, personId])` impede duplicidade de uma mesma pessoa na mesma transação; validação rejeita `personId` repetido na entrada. |
| Auth boundaries & rate limits | JWT obrigatório; verificação de acesso à família; bloqueio de perfil `VIEWER` (`HTTP 403`, `AD-014`); anti-BOLA/IDOR garantindo que todas as pessoas existam, estejam ativas (`deletedAt: null`) e pertençam à `familyId` do lançamento; edição em `isPrivate` restrita ao autor. |
| Concurrency / ordering | Substituição atômica de `transaction_splits` (`deleteMany` + `createMany`) dentro de `prisma.$transaction`; ordenação estável por `createdAt ASC`. |
| Data lifecycle / expiry | Cascata `onDelete: Cascade` de `Transaction` e `Person`; exclusão lógica (`deletedAt`) de transação preserva histórico sem aparecer em listagens ou faturas. |
| Observability | Mutações em `POST /transactions` e `PUT /transactions/:id` são capturadas automaticamente pelo `AuditLogInterceptor` (`AD-011`). |
| External-dependency failure | N/A because the feature operates strictly on the internal PostgreSQL database and REST API without external services. |
| State-transition integrity | Cada transação mantém exatamente um de três estados: não atribuída (`personId: null, splitMode: null, splits: []`), pessoa única (`personId != null, splitMode: null, splits: []`) ou dividida (`personId: null, splitMode != null, splits.length >= 2`). |

---

## User Stories

### P1: Criar Despesa Dividida em Conta ou Cartão (À Vista e Parcelada) ⭐ MVP

**User Story**: As a family member with write permission, I want to split an expense across two or more family people using equal, fixed amount, or percentage shares so that shared purchases keep exact bank and card reconciliation while tracking each person's share.

**Why P1**: Core requirement delivering split calculation, atomic persistence, security boundaries, and installment allocation.

**Acceptance Criteria**:
1. WHEN a user creates a family `EXPENSE` with `splitMode: EQUAL` and 2 to 50 distinct active family people THEN the system SHALL persist one transaction (or one per installment) with `personId: null`, `splitMode: EQUAL`, and `transaction_splits` rows whose amounts sum exactly to the transaction amount, allocating any residual cents (`+0.01`) sequentially starting from the first selected person.
2. WHEN a user creates a family `EXPENSE` with `splitMode: FIXED` THEN the system SHALL require every split item to have `amount >= 0.01` (max 2 decimal places) and the sum of split amounts to equal the total purchase amount exactly, otherwise returning HTTP 400.
3. WHEN a user creates a family `EXPENSE` with `splitMode: PERCENTAGE` THEN the system SHALL require every split item to have `0.01 <= percentage <= 99.99` and the sum of percentages to equal `100.00`, allocating integer cents via Hamilton largest-remainder method so `SUM(split.amount) == totalAmount` and every share is `>= 0.01`.
4. WHEN a user creates a split credit-card installment purchase (`totalInstallments > 1`) THEN the system SHALL interpret `splits` relative to the total purchase amount and distribute integer cents biproportionally across all installments so every installment's splits sum to that installment's amount AND every person's splits across all installments sum to that person's total share, rejecting with HTTP 400 if any installment share would be `< 0.01`.
5. IF a create request specifies both `personId` and `splits`, specifies `splits` without `familyId`, specifies `splits` for `INCOME` or `TRANSFER`, contains duplicate `personId` values, or specifies fewer than 2 or more than 50 people THEN the system SHALL reject the request with HTTP 400 without persisting any record.
6. IF any `personId` in `splits` does not exist or has `deletedAt` set THEN the system SHALL reject with HTTP 404, and IF any `personId` belongs to a different family than `dto.familyId` THEN the system SHALL reject with HTTP 403.

**Independent Test**: Criar no contexto familiar uma compra parcelada em 3x de R$ 300,00 no modo `FIXED` (R$ 180,00 e R$ 120,00) e verificar que cada uma das 3 parcelas tem exatamente R$ 60,00 e R$ 40,00 em `transaction_splits`.

---

### P1: Filtrar e Visualizar Rateio no Extrato (`/transactions`) ⭐ MVP

**User Story**: As a family member, I want to see split participants and filter transactions by a person so that I know the exact share belonging to that person across both single-person and split expenses.

**Why P1**: Makes split expenses visible, searchable, and actionable in the main transactions screen.

**Acceptance Criteria**:
1. WHILE listing transactions via `GET /transactions` the system SHALL include `splits` (with `person: { id, name, color, avatarUrl }`, `amount`, and `percentage`) on every returned transaction.
2. WHEN `GET /transactions` is queried with `personId` THEN the system SHALL return transactions where the person is either the single `personId` OR a participant in `splits`, attach `personShareAmount` to each item, and include `meta.filteredPersonSummary` (`personId`, `totalExpense`, `totalIncome`, `totalShare`, `transactionCount`) computed across all matching rows without pagination truncation.
3. WHEN a user opens the Novo Lançamento modal in `/transactions` for a family `EXPENSE` with 2 or more family people THEN the system SHALL provide the toggle between `"Pessoa única"` and `"Dividir entre pessoas"` with modes `"Igualitária"`, `"Por Valor (R$)"`, and `"Por Percentual (%)"`, disabling submission whenever split validation fails.
4. WHILE viewing the `/transactions` table with an active `filterPersonId` the system SHALL display a summary banner using `meta.filteredPersonSummary` and show `"Parte de [Nome]: R$ X,XX"` beneath the transaction amount on split rows.

**Independent Test**: Filtrar `/transactions` por uma pessoa participante de uma despesa de R$ 100,00 dividida 60/40 e confirmar que a linha exibe o valor total, `"Parte de [Nome]: R$ 60,00"`, e o banner soma R$ 60,00 no resumo filtrado.

---

### P1: Agregar Rateio na Fatura do Cartão (`/cards`) ⭐ MVP

**User Story**: As a family member reviewing a credit card bill, I want the invoice breakdown by person to sum each participant's split share so that everyone sees how much they owe on the monthly bill.

**Why P1**: Prevents under- or over-counting split card purchases in `"Divisão de Gastos por Pessoa"`.

**Acceptance Criteria**:
1. WHEN querying `GET /credit-cards/invoices/:id` for an invoice containing split transactions THEN the system SHALL aggregate each `split.amount` into the corresponding person's entry in `personBreakdown` and `personTotals` (falling back to `tx.personId` or `'unassigned'` for non-split transactions) so the sum across `personBreakdown` equals the sum of invoice transactions.
2. WHILE viewing the invoice details modal in `/cards` the system SHALL display colored participant badges with each person's share (`Nome: R$ X,XX`) on split items in `"Lançamentos da Fatura"`.

**Independent Test**: Abrir detalhes de uma fatura contendo uma compra de R$ 200,00 dividida 70%/30% entre duas pessoas e confirmar que `"Divisão de Gastos por Pessoa"` mostra R$ 140,00 e R$ 60,00 respectivamente.

---

### P2: Editar Pessoa ou Rateio Posteriormente (`PUT /transactions/:id`)

**User Story**: As a family member with write permission, I want to edit the person attribution or split distribution of an existing transaction so that I can fix mistakes or split a purchase after creating it without altering account balances or invoice totals.

**Why P2**: Essential operational flexibility confirmed during specification without risking financial ledger integrity.

**Acceptance Criteria**:
1. WHEN an authorized non-`VIEWER` user calls `PUT /transactions/:id` with `personId`, `splitMode`, or `splits` on a non-`TRANSFER` family transaction THEN the system SHALL update the assignment atomically across the transaction and all active siblings sharing `installmentGroupId`, regardless of credit card invoice status, while continuing to reject immutable fields (`amount`, `categoryId`, `accountId`, `creditCardId`, `transactionDate`, `type`, `isPrivate`, `status`, `totalInstallments`) with HTTP 400.
2. IF a user attempts to edit `personId` or `splits` on a `TRANSFER` transaction, attempts to assign `splits` to a non-`EXPENSE` or personal (`familyId: null`) transaction, or is not the author of an `isPrivate: true` transaction THEN the system SHALL reject the request with HTTP 400 (or HTTP 403 for `isPrivate`/unauthorized family/unauthorized `VIEWER` role).
3. WHEN a user opens the Editar Lançamento modal in `/transactions` for a non-`TRANSFER` family transaction THEN the system SHALL render `PersonSplitSelector` hydrated with the transaction's current single person or split shares and persist changes via `PUT /transactions/:id`.

**Independent Test**: Editar uma compra parcelada existente de pessoa única para divisão igualitária entre 2 pessoas e verificar que todas as parcelas passam a exibir o rateio sem alterar saldos nem faturas.

---

### P2: Exportar Pessoas / Rateio no CSV de Relatórios

**User Story**: As a user exporting transactions to CSV, I want a column listing the assigned person or split shares so that external spreadsheets reflect how each purchase was divided.

**Why P2**: Keeps CSV exports aligned with extract and invoice views while maintaining CSV injection protection.

**Acceptance Criteria**:
1. WHEN a user exports transactions via `GET /reports/export/csv` THEN the system SHALL include a `"Pessoas / Rateio"` column formatted as `"Nome (R$ XX.XX); ..."` for split transactions, `"Nome"` for single-person transactions, and `""` for unassigned transactions, sanitized with `sanitizeCsvField` (`AD-017`).

**Independent Test**: Exportar CSV com uma compra dividida e uma compra com pessoa cujo nome inicia com `=` e verificar a coluna `"Pessoas / Rateio"` com prefixo `'` de sanitização.

---

## Edge Cases

- IF a split total amount divided equally leaves a quotient `< 0.01` for any participant (e.g., R$ 0,02 split among 3 people) THEN the system SHALL reject with HTTP 400 and message `"O valor por pessoa não pode ser inferior a R$ 0,01"`.
- IF a user submits `splits` with `FIXED` or `PERCENTAGE` values whose sum differs from `totalAmount` or `100.00` by even `0.01` THEN the system SHALL reject with HTTP 400 detailing the expected vs. provided total.
- IF `PUT /transactions/:id` updates an installment purchase to `FIXED` splits and the last installment differs by `±0.01` from the edited installment's `amount` THEN the system SHALL preserve the exact amounts on matching installments and scale the differing installment proportionally with exact cent sum preservation.
- WHEN a `Person` is removed (soft-deleted) after historical split transactions exist THEN the system SHALL preserve historical `transaction_splits` and display their names in past transactions, invoices, and CSV exports, while rejecting new assignments referencing the deleted `Person` with HTTP 404.

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| --- | --- | --- | --- |
| SPLIT-01 | P1: Criar Despesa Dividida em Conta ou Cartão | Phase 1 | Implementing |
| SPLIT-02 | P1: Criar Despesa Dividida em Conta ou Cartão | Phase 1 | Verified |
| SPLIT-03 | P1: Criar Despesa Dividida em Conta ou Cartão | Phase 2 | Pending |
| SPLIT-04 | P1: Criar Despesa Dividida em Conta ou Cartão | Phase 2 | Implementing |
| SPLIT-05 | P1: Filtrar e Visualizar Rateio no Extrato | Phase 2 | Pending |
| SPLIT-06 | P2: Editar Pessoa ou Rateio Posteriormente | Phase 2 | Pending |
| SPLIT-07 | P1: Agregar Rateio na Fatura do Cartão | Phase 2 | Pending |
| SPLIT-08 | P2: Exportar Pessoas / Rateio no CSV de Relatórios | Phase 2 | Pending |
| SPLIT-09 | P1: Filtrar e Visualizar Rateio no Extrato | Phase 3 | Pending |
| SPLIT-10 | P1: Agregar Rateio na Fatura do Cartão | Phase 3 | Pending |

**Coverage:** 10 total, 10 mapped to tasks, 0 unmapped.

---

## Success Criteria

- [ ] Todas as 10 requisições/requisitos (`SPLIT-01` a `SPLIT-10`) implementadas com testes unitários cobrindo caminhos felizes, bordas e erros (400, 403, 404).
- [ ] Conciliação garantida: soma exata de cotas por transação e por parcela (`DECIMAL(15, 2)`) sem divergência de centavos.
- [ ] `npx prisma validate`, `npx prisma generate`, `npm test` e `npm run build` no backend, mais `npm run lint` e `npm run build` no frontend passam com saída 0.
