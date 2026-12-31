# Autocomplete de Campos de Lançamentos Design

**Spec**: `.specs/features/autocomplete-campos/spec.md`
**Context**: `.specs/features/autocomplete-campos/context.md`
**Status**: Approved

---

## Architecture Overview

A solução separa a listagem rápida de descrições (`GET /transactions/descriptions`, inalterada e 100% retrocompatível) da consulta sob demanda dos metadados do último lançamento criado (`GET /transactions/last-by-description`), disparada apenas quando o usuário **seleciona** explicitamente uma sugestão no modal de **Novo Lançamento**.

No backend, `TransactionsService.getLastByDescription` executa uma consulta `findFirst` indexada pelos índices compostos existentes (`[familyId, type, deletedAt, description]` e `[userId, type, deletedAt, description]`), ordenada por `createdAt DESC, id DESC`, filtrando soft deletes (`deletedAt: null`), privacidade (`isPrivate: false || userId`) e estado ativo de categoria, conta, cartão e tags.

No frontend, `AutocompleteInput` ganha o callback opcional `onSelect?: (selected: string) => void`. O modal de Edição não passa `onSelect` (permanecendo restrito à descrição). O modal de Novo Lançamento em `transactions/page.tsx` utiliza um módulo puro dedicado (`frontend/src/lib/transaction-autofill.ts`) responsável pelo cache em memória (TTL 5 min), chamada à API e resolução determinística dos campos elegíveis respeitando o ref de edições manuais (`dirtyFieldsRef`), validação contra as listas ativas do modal, prevenção de concorrência (`autofillRequestIdRef`) e geração dos rótulos para o aviso temporário.

```mermaid
sequenceDiagram
    participant U as Usuário
    participant AC as AutocompleteInput
    participant PG as TransactionsPage (Modal Novo)
    participant AF as transaction-autofill.ts
    participant API as TransactionsController/Service
    participant DB as PostgreSQL (Prisma)

    U->>AC: Clica ou pressiona Enter na sugestão
    AC->>PG: onChange(desc) + onSelect(desc)
    PG->>AF: fetchLastTransactionByDescription(type, desc, familyId)
    alt Cache Hit (TTL 5m)
        AF-->>PG: LastTransactionSuggestionResponse
    else Cache Miss
        AF->>API: GET /transactions/last-by-description
        API->>DB: transaction.findFirst(where, orderBy createdAt DESC, id DESC)
        DB-->>API: Transaction + category/account/dest/card/tags
        API-->>AF: JSON { found, categoryId, paymentMode, ... }
        AF-->>PG: LastTransactionSuggestionResponse
    end
    PG->>AF: resolveTransactionAutofill(modalType, data, dirtyFieldsRef.current, current, activeLists)
    AF-->>PG: { next, filledLabels }
    PG->>U: Atualiza apenas campos elegíveis + exibe aviso sutil (5s)
```

---

## Code Reuse Analysis

### Existing Components to Leverage

| Component | Location | How to Use |
| --------- | -------- | ---------- |
| `TransactionsController` | `backend/src/modules/transactions/transactions.controller.ts` | Registrar rota `GET /transactions/last-by-description` logo após `GET /transactions/descriptions`, reutilizando `@UseGuards(JwtAuthGuard)` e `@GetUser('id')` |
| `TransactionsService` | `backend/src/modules/transactions/transactions.service.ts` | Reutilizar `verifyFamilyAccess(userId, familyId, false)` e padrão de filtro de `getDistinctDescriptions` (tenancy, `deletedAt: null`, `OR: [{ isPrivate: false }, { userId }]`) |
| `GetDescriptionsDto` | `backend/src/modules/transactions/dto/get-descriptions.dto.ts` | Seguir exatamente as mesmas convenções de decorators (`@IsEnum`, `@IsUUID('4')`, `@ApiProperty`) e adicionar `@MaxLength(255)` conforme `AD-023` |
| `AutocompleteInput` | `frontend/src/components/ui/AutocompleteInput.tsx` | Estender props com `onSelect?: (selected: string) => void` invocada em `handleSelectSuggestion` |
| `apiRequest` | `frontend/src/lib/api.ts` | Executar `GET /transactions/last-by-description` com query params e autenticação automática |
| `TagInput` | `frontend/src/components/ui/TagInput.tsx` | Já é 100% controlado via `value`/`onChange`; nenhuma modificação necessária |

### Integration Points

| System | Integration Method |
| ------ | ------------------ |
| PostgreSQL (`transactions`) | Reutiliza índices compostos existentes `@@index([familyId, type, deletedAt, description])` e `@@index([userId, type, deletedAt, description])` — nenhuma migração de schema necessária |
| `/transactions` Create Modal | Conecta `onSelect` no `AutocompleteInput`, rastreia edições manuais nos handlers de `categoryId`, `paymentMode`, `accountId`, `destinationAccountId`, `creditCardId` e `tags`, e limpa cache em create/update/delete/unmount |
| `/transactions` Edit Modal | Não passa `onSelect` para `AutocompleteInput`, garantindo isolamento completo (`AD-029`, `AD-033`) |

---

## Components

### GetLastByDescriptionDto

- **Purpose**: Validar query params (`type`, `description`, `familyId`) de `GET /transactions/last-by-description` com proteção contra payload excessivo (`AD-023`).
- **Location**: `backend/src/modules/transactions/dto/get-last-by-description.dto.ts`
- **Interfaces**:
  - `type: TransactionType` (`@IsEnum(TransactionType)`)
  - `description: string` (`@IsString()`, `@IsNotEmpty()`, `@MaxLength(255)`)
  - `familyId?: string` (`@IsUUID('4')`, `@IsOptional()`)
- **Dependencies**: `class-validator`, `@nestjs/swagger`, `@prisma/client`
- **Reuses**: Padrão de `GetDescriptionsDto` e `UpdateTransactionDto`

### TransactionsService.getLastByDescription

- **Purpose**: Buscar o último lançamento criado correspondente à descrição, tipo e contexto, sanitizando relações arquivadas/excluídas.
- **Location**: `backend/src/modules/transactions/transactions.service.ts`
- **Interfaces**:
  - `getLastByDescription(userId: string, dto: GetLastByDescriptionDto): Promise<LastTransactionSuggestionResponse>`
- **Dependencies**: `PrismaService`, `verifyFamilyAccess`
- **Reuses**: Padrão de filtro e privacidade de `getDistinctDescriptions`

### TransactionsController.getLastByDescription

- **Purpose**: Expor o endpoint HTTP `GET /transactions/last-by-description` protegido por JWT e documentado no Swagger.
- **Location**: `backend/src/modules/transactions/transactions.controller.ts`
- **Interfaces**:
  - `GET /transactions/last-by-description?type=...&description=...&familyId=...` → `200 OK` (`LastTransactionSuggestionResponse`)
- **Dependencies**: `TransactionsService`, `GetLastByDescriptionDto`, `JwtAuthGuard`
- **Reuses**: Estrutura de `TransactionsController.getDescriptions`

### transaction-autofill (Frontend Utility & Cache)

- **Purpose**: Centralizar contrato TypeScript, cache em memória (TTL 5 min), chamada à API e função pura `resolveTransactionAutofill` com regras de dirty tracking, fallback de itens ativos e geração de rótulos de aviso.
- **Location**: `frontend/src/lib/transaction-autofill.ts`
- **Interfaces**:
  - `createInitialDirtyFields(): ManualDirtyFields`
  - `clearLastTransactionCache(): void`
  - `fetchLastTransactionByDescription(params): Promise<LastTransactionSuggestionResponse>`
  - `resolveTransactionAutofill(params): AutofillResolutionResult`
- **Dependencies**: `apiRequest` (`frontend/src/lib/api.ts`)
- **Reuses**: Padrão de cache em memória com TTL 5 minutos de `AutocompleteInput.tsx`

### AutocompleteInput (Extension)

- **Purpose**: Notificar o componente pai exclusivamente quando o usuário seleciona explicitamente uma sugestão (clique ou Enter).
- **Location**: `frontend/src/components/ui/AutocompleteInput.tsx`
- **Interfaces**:
  - Nova prop opcional: `onSelect?: (selected: string) => void`
- **Dependencies**: Nenhuma nova dependência
- **Reuses**: `handleSelectSuggestion` existente

### TransactionsPage Create Modal Integration

- **Purpose**: Conectar `onSelect`, rastrear edições manuais via `dirtyFieldsRef`, prevenir race conditions via `autofillRequestIdRef` e exibir o aviso visual temporário (5s, dispensável) no modal de Novo Lançamento.
- **Location**: `frontend/src/app/transactions/page.tsx`
- **Interfaces**: Handlers manuais para campos do formulário + `handleDescriptionSuggestionSelect(selected)` + banner de aviso sutil
- **Dependencies**: `AutocompleteInput`, `transaction-autofill.ts`
- **Reuses**: Estados existentes do modal de criação e `clearDescriptionCache()`

---

## Data Models

### LastTransactionSuggestionResponse (Backend & Frontend Contract)

```typescript
export interface LastTransactionSuggestionResponse {
  found: boolean;
  description?: string;
  type?: 'EXPENSE' | 'INCOME' | 'TRANSFER';
  categoryId: string | null;
  paymentMode: 'ACCOUNT' | 'CARD' | null;
  accountId: string | null;
  destinationAccountId: string | null;
  creditCardId: string | null;
  tags: string[];
}
```

### ManualDirtyFields & AutofillResolutionResult (Frontend)

```typescript
export interface ManualDirtyFields {
  categoryId: boolean;
  paymentMethod: boolean; // Em EXPENSE: trava paymentMode + accountId/creditCardId juntos
  accountId: boolean; // Em INCOME (destino) e TRANSFER (origem)
  destinationAccountId: boolean; // Em TRANSFER (destino)
  tags: boolean;
}

export interface AutofillResolutionResult {
  next: {
    categoryId?: string;
    paymentMode?: 'ACCOUNT' | 'CARD';
    accountId?: string;
    destinationAccountId?: string;
    creditCardId?: string;
    tags?: string[];
  };
  filledLabels: string[];
}
```

---

## Error Handling Strategy

| Error Scenario | Handling | User Impact |
| -------------- | -------- | ----------- |
| Query params inválidos (`type` fora do enum, `description` vazia ou > 255 chars, `familyId` não-UUID) | `ValidationPipe` global rejeita com `HTTP 400` | Requisição inválida bloqueada antes do serviço |
| Usuário não membro da família informada | `verifyFamilyAccess` lança `ForbiddenException` (`HTTP 403`) | Isolamento multi-tenant preservado (`AD-003`) |
| Nenhuma transação ativa encontrada para a descrição | Serviço retorna `{ found: false, ..., tags: [] }` (`HTTP 200`) | Frontend mantém campos atuais sem erro e sem aviso |
| Falha de rede ou erro 5xx ao buscar último lançamento | `catch` no frontend registra em `console.error` e retorna sem alterar campos | Descrição selecionada permanece preenchida; formulário segue utilizável normalmente |
| Resposta lenta fora de ordem após nova digitação/seleção/troca de aba/fechamento | `autofillRequestIdRef` + checagem de escopo/aba/modal aberto descartam resposta obsoleta | Zero sobrescrita acidental ou race condition |
| Campo editado manualmente enquanto requisição está em voo | `dirtyFieldsRef.current` é lido no instante de aplicação da resposta | Edição manual do usuário é 100% preservada |

---

## Risks & Concerns

| Concern | Location (file:line) | Impact | Mitigation |
| ------- | -------------------- | ------ | ---------- |
| `apiRequest` trata corpo vazio de `return null` como `{}` via `response.json().catch(() => ({}))` | `frontend/src/lib/api.ts:66` | Retornar `null` no controller NestJS quebraria checagem `if (!data)` no frontend | Retornar sempre objeto JSON explícito `{ found: boolean, ... }` no endpoint |
| `TransactionsService.create` não aplica `.trim()` em `description` ao salvar | `backend/src/modules/transactions/transactions.service.ts:264` | Aplicar `.trim()` no DTO de consulta impediria encontrar descrições legadas com espaços | Não transformar/mutar `description` no DTO; validar apenas `@IsNotEmpty` + `@MaxLength(255)` e tratar whitespace-only no serviço retornando `{ found: false }` |
| `TransactionsPage` tem > 1500 linhas e handlers inline de estado | `frontend/src/app/transactions/page.tsx:1040-1220` | Colocar lógica de resolução de autopreenchimento inline dificultaria manutenção e aumentaria risco de regressão | Isolar cache, API e algoritmo puro `resolveTransactionAutofill` em `frontend/src/lib/transaction-autofill.ts` |
| `AutocompleteInput.handleSelectSuggestion` chama `onChange(selected)` internamente | `frontend/src/components/ui/AutocompleteInput.tsx:197` | Se `onChange` invalidar `autofillRequestIdRef`, precisa ocorrer antes de `onSelect` iniciar o novo request | Invocar `onChange(selected)` antes de `onSelect?.(selected)` em `handleSelectSuggestion` para que digitação manual cancele requests anteriores e seleção inicie um novo ID válido |
| Frontend não possui runner de testes unitários configurado (`package.json` tem placeholder) | `frontend/package.json:11` | Sem Jest/Vitest no frontend, erros de tipagem ou lógica só seriam pegos no build/manual | Tipagem estrita TypeScript + `npm run lint` + `npm run build` + verificação de casos de borda na função pura `resolveTransactionAutofill` |

---

## Tech Decisions (only non-obvious ones)

| Decision | Choice | Rationale |
| -------- | ------ | --------- |
| Novo endpoint `GET /transactions/last-by-description` vs enriquecer `GET /transactions/descriptions` | Endpoint dedicado sob demanda | Preserva 100% de retrocompatibilidade do contrato `string[]`, evita joins de 4 relações em 10 itens a cada keystroke durante digitação, e permite ordenação distinta (`createdAt DESC` vs `transactionDate DESC` da lista) |
| Dupla validação de itens ativos (backend + frontend) | Backend filtra arquivados/excluídos na resposta E frontend confirma presença nas listas `categories`/`accounts`/`cards` carregadas | Garante segurança/integridade na API para qualquer cliente e impede inconsistência caso uma conta/cartão tenha sido arquivada após o carregamento inicial da tela |
| Uso de `useRef` para `dirtyFieldsRef` e `autofillRequestIdRef` | Refs mutáveis síncronas em vez de `useState` | Evita closures desatualizadas em chamadas assíncronas em voo e elimina re-renders desnecessários a cada edição de campo |
| Sem nova migração Prisma | Reutilizar índices compostos existentes `@@index([familyId, type, deletedAt, description])` e `@@index([userId, type, deletedAt, description])` | A filtragem por `(scope, type, deletedAt, description)` já reduz drasticamente o conjunto de linhas antes da ordenação por `createdAt DESC`, mantendo zero risco de migração em produção |
