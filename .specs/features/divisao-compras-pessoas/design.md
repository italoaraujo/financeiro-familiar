# Divisão de Compras entre Pessoas Design

**Spec**: `.specs/features/divisao-compras-pessoas/spec.md`
**Status**: Approved

---

## Architecture Overview

A solução estende o modelo `Transaction` com um modo opcional `splitMode` (`EQUAL`, `FIXED`, `PERCENTAGE`) e uma tabela relacional `transaction_splits` (`TransactionSplit`), preservando `personId` legado para atribuições individuais. Toda a aritmética monetária é executada em `Prisma.Decimal` (`AD-002`) dentro de um utilitário puro (`split-calculator.util.ts`) antes de persistir atomicamente via `prisma.$transaction` (`AD-004`).

```mermaid
flowchart TD
    UI_Create["Modal Novo Lançamento (/transactions)"] --> SplitComp["PersonSplitSelector (Igual / R$ / %)"]
    UI_Edit["Modal Editar Lançamento (/transactions)"] --> SplitComp
    SplitComp --> API_Tx["TransactionsController (POST / PUT / GET)"]
    API_Tx --> TxSvc["TransactionsService"]
    TxSvc --> Calc["split-calculator.util.ts (Prisma.Decimal)"]
    TxSvc --> DB[("PostgreSQL: transactions + transaction_splits")]
    CardsSvc["CreditCardsService.getInvoiceDetails"] --> DB
    ReportsSvc["ReportsService.exportCsv"] --> DB
    CardsSvc --> UI_Cards["Modal Detalhes da Fatura (/cards)"]
    API_Tx --> UI_Table["Extrato + Resumo por Pessoa (/transactions)"]
```

---

## Code Reuse Analysis

### Existing Components to Leverage

| Component | Location | How to Use |
| --- | --- | --- |
| `TransactionsService` | `backend/src/modules/transactions/transactions.service.ts` | Estender `create`, `findAll` e `update` mantendo `verifyFamilyAccess` e `$transaction` (`AD-004`). |
| `CreditCardsService.getInvoiceDetails` | `backend/src/modules/credit-cards/credit-cards.service.ts` | Estender agregação `personBreakdown` / `personTotals` mantendo compatibilidade com `personId` único e `'unassigned'`. |
| `ReportsService.exportCsv` & `sanitizeCsvField` | `backend/src/modules/reports/reports.service.ts` | Reutilizar `sanitizeCsvField` (`AD-017`) para a nova coluna `"Pessoas / Rateio"`. |
| `Modal` & `formatCurrency` | `frontend/src/components/ui/Modal.tsx`, `frontend/src/lib/formatters.ts` | Reutilizar padrão de modais e formatação BRL nos seletores e badges. |

### Integration Points

| System | Integration Method |
| --- | --- |
| PostgreSQL / Prisma | Novo enum `SplitMode` e tabela `transaction_splits` ligando `Transaction` e `Person` com `onDelete: Cascade`. |
| API REST `/transactions` | Extensão dos DTOs de criação/edição e enriquecimento do `GET /transactions` com `splits`, `personShareAmount` e `meta.filteredPersonSummary`. |
| API REST `/credit-cards/invoices/:id` | Inclusão de `splits` nos itens da fatura e cálculo proporcional em `personBreakdown`. |
| API REST `/reports/export/csv` | Inclusão da coluna `"Pessoas / Rateio"` sem alterar endpoints existentes. |

---

## Components

### `split-calculator.util.ts`

- **Purpose**: Calcular cotas exatas em `Prisma.Decimal` para os modos `EQUAL`, `FIXED` e `PERCENTAGE`, além de distribuir cotas biproporcionalmente entre parcelas.
- **Location**: `backend/src/modules/transactions/utils/split-calculator.util.ts`
- **Interfaces**:
  - `calculateSplits(totalAmount: Prisma.Decimal, splitMode: SplitMode, items: SplitInputItem[]): CalculatedSplit[]`
  - `allocateSplitsAcrossInstallments(installmentAmounts: Prisma.Decimal[], totalSplits: CalculatedSplit[]): CalculatedSplit[][]`
- **Dependencies**: `@prisma/client` (`Prisma.Decimal`, `SplitMode`), `@nestjs/common` (`BadRequestException`)
- **Reuses**: Padrão de arredondamento `ROUND_DOWN` com ajuste de sobra usado no parcelamento em `TransactionsService`.

### `TransactionsService` & DTOs

- **Purpose**: Validar regras de negócio, autorização anti-BOLA/IDOR em lote, persistir/atualizar rateios atomicamente e calcular resumo filtrado por pessoa.
- **Location**: `backend/src/modules/transactions/`
- **Interfaces**:
  - `create(userId, dto: CreateTransactionDto)`
  - `findAll(userId, filter: FilterTransactionDto)`
  - `update(userId, id, dto: UpdateTransactionDto)`
- **Dependencies**: `PrismaService`, `CreditCardsService`, `TagsService`, `split-calculator.util.ts`
- **Reuses**: `verifyFamilyAccess`, lógica de `installmentGroupId` e `ValidationPipe` estrito (`AD-029` atualizado para `AD-033`).

### `CreditCardsService` & `ReportsService`

- **Purpose**: Agregar cotas rateadas no detalhamento de faturas e formatar o rateio com sanitização CSV.
- **Location**: `backend/src/modules/credit-cards/credit-cards.service.ts`, `backend/src/modules/reports/reports.service.ts`
- **Interfaces**:
  - `getInvoiceDetails(userId, invoiceId)`
  - `exportCsv(userId, familyId?, startDate?, endDate?, tagId?)`
- **Dependencies**: `PrismaService`, `sanitizeCsvField`
- **Reuses**: `breakdownMap` em `CreditCardsService` e `Parser` de `json2csv` em `ReportsService`.

### `PersonSplitSelector.tsx` & Páginas `/transactions` e `/cards`

- **Purpose**: Oferecer UX responsiva para alternar pessoa única/dividida, validar somas em tempo real e renderizar badges/resumos no Extrato e Faturas.
- **Location**: `frontend/src/components/transactions/PersonSplitSelector.tsx`, `frontend/src/app/transactions/page.tsx`, `frontend/src/app/cards/page.tsx`
- **Interfaces**: Props controladas `{ people, totalAmount, allowSplit, value, onChange, onValidationChange?, amountHint? }`
- **Dependencies**: React 18, `lucide-react`, `formatCurrency`
- **Reuses**: Tema Tailwind dark (`slate-900`/`slate-800`/`emerald-500`/`purple-500`) e regra mobile `AD-026`.

---

## Data Models

### `SplitMode` & `TransactionSplit`

```prisma
enum SplitMode {
  EQUAL
  FIXED
  PERCENTAGE
}

model TransactionSplit {
  id            String      @id @default(uuid()) @db.Uuid
  transactionId String      @map("transaction_id") @db.Uuid
  personId      String      @map("person_id") @db.Uuid
  amount        Decimal     @db.Decimal(15, 2)
  percentage    Decimal?    @db.Decimal(5, 2)
  createdAt     DateTime    @default(now()) @map("created_at") @db.Timestamptz

  transaction   Transaction @relation(fields: [transactionId], references: [id], onDelete: Cascade)
  person        Person      @relation(fields: [personId], references: [id], onDelete: Cascade)

  @@unique([transactionId, personId])
  @@index([personId])
  @@index([transactionId])
  @@map("transaction_splits")
}
```

**Relationships**: `Transaction` possui `splitMode SplitMode?` e `splits TransactionSplit[]` (`personId` permanece opcional para estado único ou não atribuído); `Person` possui `transactionSplits TransactionSplit[]`.

---

## Error Handling Strategy

| Error Scenario | Handling | User Impact |
| --- | --- | --- |
| `< 2` ou `> 50` pessoas, duplicadas, soma inválida ou cota `< R$ 0,01` | `BadRequestException` (HTTP 400) no DTO ou `calculateSplits` | Alerta em tempo real no modal e mensagem de erro se enviado via API. |
| Pessoa informada não existe ou possui `deletedAt` | `NotFoundException` (HTTP 404) antes da criação/atualização | Mensagem clara impedindo vínculo com pessoa inexistente/removida. |
| Pessoa pertence a outra família ou perfil é `VIEWER` | `ForbiddenException` (HTTP 403) | Bloqueio seguro anti-BOLA/IDOR e RBAC. |
| Campo financeiro enviado em `PUT /transactions/:id` | `ValidationPipe` com `forbidNonWhitelisted: true` (HTTP 400) | Garante imutabilidade de valores, contas, cartões e datas. |

---

## Risks & Concerns

| Concern | Location (file:line) | Impact | Mitigation |
| --- | --- | --- | --- |
| Teste existente bloqueando `personId` no `UpdateTransactionDto` | `backend/test/unit/dto-maxlength-validation.spec.ts:128` | Falha ao liberar edição de pessoa conforme decisão do usuário | Atualizar teste alinhado à `AD-033`, mantendo todos os demais campos imutáveis bloqueados. |
| Mocks de `PrismaService` em `transactions.service.spec.ts` sem `transactionSplit` e `person.findMany` | `backend/test/unit/transactions.service.spec.ts:23-78` | Quebra de testes existentes ou novos ao acessar `tx.transactionSplit` e `findMany` extra em `findAll` | Adicionar mocks no `beforeEach` e executar a query auxiliar de resumo apenas quando `filter.personId` estiver definido. |
| Divergência de centavos em compras parceladas | `backend/src/modules/transactions/transactions.service.ts:157-246` | Soma das cotas na parcela não fechar com o valor da parcela ou total da pessoa | Implementar alocação biproporcional em centavos inteiros em `allocateSplitsAcrossInstallments` com invariantes testadas. |

---

## Tech Decisions

| Decision | Choice | Rationale |
| --- | --- | --- |
| Tabela normalizada de rateio | `TransactionSplit` com `DECIMAL(15, 2)` e `SplitMode` | Evita JSON opaco no banco, permite filtros indexados no Prisma e preserva `AD-002`. |
| Atualização da política de edição (`AD-029`) | Estender `PUT /transactions/:id` apenas com `personId`, `splitMode` e `splits` (`AD-033`) | Permite corrigir atribuições e divisões sem alterar saldos nem quebrar imutabilidade contábil. |
