# Autocomplete de Campos de Lançamentos Tasks

## Execution Protocol (MANDATORY -- do not skip)

Implement these tasks with the `tlc-spec-driven` skill: **activate it by name and follow its Execute flow and Critical Rules.** Do not search for skill files by filesystem path. The skill is the source of truth for the full flow (per-task cycle, sub-agent delegation, adequacy review, Verifier, discrimination sensor).

**If the skill cannot be activated, STOP and tell the user - do not proceed without it.**

---

**Design**: `.specs/features/autocomplete-campos/design.md`
**Status**: In Progress

---

## Test Coverage Matrix

> Generated from codebase, project guidelines, and spec - confirm before Execute. Guidelines found: `.specs/STATE.md` (AD-003, AD-010, AD-014, AD-020, AD-023, AD-029, AD-030, AD-031, AD-033), `backend/package.json` (Jest config), `frontend/package.json` (ESLint 9 + Next.js 16 build).

| Code Layer | Required Test Type | Coverage Expectation | Location Pattern | Run Command |
| ---------- | ------------------ | -------------------- | ---------------- | ----------- |
| Backend DTO | unit | Validação de `type`, `description` (obrigatório e `@MaxLength(255)`), `familyId` UUID opcional e `forbidNonWhitelisted` | `backend/test/unit/dto-maxlength-validation.spec.ts` | `cd backend && npm test -- test/unit/dto-maxlength-validation.spec.ts` |
| Backend Service | unit | 1:1 com ACs `AFILL-01` a `AFILL-06` e edge cases: EXPENSE (conta/cartão), INCOME, TRANSFER, ordenação `createdAt DESC, id DESC`, privacidade, tenancy, 403, arquivados/excluídos, not found, whitespace-only | `backend/test/unit/transactions.service.spec.ts` | `cd backend && npm test -- test/unit/transactions.service.spec.ts` |
| Backend Controller | unit | Delegação da rota `GET /transactions/last-by-description` para o service com `userId` e `dto`, guarda JWT ativa | `backend/test/unit/transactions.controller.spec.ts` | `cd backend && npm test -- test/unit/transactions.controller.spec.ts` |
| Frontend Utility / UI Components | none | - (build + lint gate; frontend não possui runner de testes unitários configurado em `frontend/package.json`) | - | `cd frontend && npm run lint && npm run build` |

## Gate Check Commands

> Generated from codebase - confirm before Execute.

| Gate Level | When to Use | Command |
| ---------- | ----------- | ------- |
| Quick | After backend unit-tested tasks | `cd backend && npm test -- test/unit/dto-maxlength-validation.spec.ts test/unit/transactions.service.spec.ts test/unit/transactions.controller.spec.ts` |
| Full | After completing backend phase | `cd backend && npm test && npm run build` |
| Build | After frontend tasks and final verification | `cd backend && npm test && npm run build && cd ../frontend && npm run lint && npm run build` |

---

## Execution Plan

Phases are ordered and run sequentially - each phase completes before the next begins, and tasks within a phase execute in order.

### Phase 1: Backend API

Criação do DTO, lógica de consulta no serviço e exposição do endpoint REST com cobertura completa de testes unitários.

```
T1 → T2 → T3
```

### Phase 2: Frontend Core & Component Extension

Módulo puro de resolução/cache de autopreenchimento e extensão do `AutocompleteInput` com `onSelect`.

```
T4 → T5
```

### Phase 3: Modal Integration & Final Verification

Integração no modal de Novo Lançamento (`/transactions`) com rastreamento de campos manuais, proteção de concorrência, aviso visual temporário e verificação build/lint completa.

```
T6
```

---

## Task Breakdown

### Phase 1: Backend API

#### T1: Criar GetLastByDescriptionDto com validação e testes unitários

**What**: Criar o DTO `GetLastByDescriptionDto` validando `type`, `description` (`@IsString`, `@IsNotEmpty`, `@MaxLength(255)`) e `familyId` opcional (`@IsUUID('4')`) com testes unitários co-localizados em `dto-maxlength-validation.spec.ts`.
**Where**: `backend/src/modules/transactions/dto/get-last-by-description.dto.ts`
**Depends on**: None
**Reuses**: `backend/src/modules/transactions/dto/get-descriptions.dto.ts`
**Requirement**: AFILL-01

**Tools**:

- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:

- [x] `GetLastByDescriptionDto` criado com decorators `class-validator` e `@ApiProperty`/`@ApiPropertyOptional`
- [x] Testes unitários adicionados em `backend/test/unit/dto-maxlength-validation.spec.ts` cobrindo payload válido, descrição vazia, descrição > 255 chars, `type` inválido, `familyId` inválido e rejeição de campos extras (`forbidNonWhitelisted`)
- [x] Gate check passes: `cd backend && npm test -- test/unit/dto-maxlength-validation.spec.ts`
- [x] Test count: todos os testes existentes + ≥4 novos testes de `GetLastByDescriptionDto` passam (sem deleções)

**Tests**: unit
**Gate**: quick

**Commit**: `feat(transactions): add GetLastByDescriptionDto with validation tests`

---

#### T2: Implementar getLastByDescription no TransactionsService com testes unitários

**What**: Implementar o método `getLastByDescription(userId, dto)` e o tipo `LastTransactionSuggestionResponse` em `TransactionsService`, consultando o lançamento ativo mais recente por `createdAt DESC, id DESC`, respeitando tenancy, privacidade e filtragem de categoria/conta/cartão/tags arquivados ou excluídos, com testes unitários em `transactions.service.spec.ts`.
**Where**: `backend/src/modules/transactions/transactions.service.ts`
**Depends on**: T1
**Reuses**: `TransactionsService.getDistinctDescriptions` e `TransactionsService.verifyFamilyAccess`
**Requirement**: AFILL-01, AFILL-02, AFILL-03, AFILL-04, AFILL-05, AFILL-06

**Tools**:

- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:

- [ ] `LastTransactionSuggestionResponse` exportado e `getLastByDescription` implementado com `findFirst` ordenado por `[{ createdAt: 'desc' }, { id: 'desc' }]`
- [ ] Isolamento estrito de `type`, escopo pessoal/familiar (`verifyFamilyAccess(userId, familyId, false)`), `deletedAt: null` e privacidade (`OR: [{ isPrivate: false }, { userId }]`)
- [ ] Filtragem correta de `category.deletedAt`, `account.isArchived`/`deletedAt`, `destinationAccount.isArchived`/`deletedAt`, `creditCard.isActive`/`deletedAt` e `tag.deletedAt` (com `paymentMode: null` quando conta/cartão da despesa estiver indisponível)
- [ ] Retorno `{ found: false, categoryId: null, paymentMode: null, accountId: null, destinationAccountId: null, creditCardId: null, tags: [] }` quando não encontrado ou quando `description.trim()` estiver vazio
- [ ] Testes unitários adicionados em `backend/test/unit/transactions.service.spec.ts` cobrindo 1:1 `AFILL-01` a `AFILL-06` e edge cases (≥11 novos testes)
- [ ] Gate check passes: `cd backend && npm test -- test/unit/transactions.service.spec.ts`
- [ ] Test count: todos os testes existentes + ≥11 novos testes de `getLastByDescription` passam

**Tests**: unit
**Gate**: quick

**Commit**: `feat(transactions): implement getLastByDescription in TransactionsService`

---

#### T3: Expor endpoint GET /transactions/last-by-description no TransactionsController com testes unitários

**What**: Adicionar a rota `GET /transactions/last-by-description` em `TransactionsController` (antes de `@Get()` e rotas parametrizadas) delegando para `transactionsService.getLastByDescription`, com suite de testes unitários do controller.
**Where**: `backend/src/modules/transactions/transactions.controller.ts`
**Depends on**: T2
**Reuses**: `TransactionsController.getDescriptions` e `JwtAuthGuard`
**Requirement**: AFILL-01, AFILL-02

**Tools**:

- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:

- [ ] Rota `@Get('last-by-description')` declarada logo após `@Get('descriptions')` com `@ApiOperation`, `@ApiResponse`, `@GetUser('id')` e `@Query() dto: GetLastByDescriptionDto`
- [ ] Suite `backend/test/unit/transactions.controller.spec.ts` criada verificando delegação correta de `getLastByDescription(userId, dto)` e presença de `JwtAuthGuard`
- [ ] Gate check passes: `cd backend && npm test && npm run build`
- [ ] Test count: suite completa do backend + ≥2 novos testes do controller passam sem falhas

**Tests**: unit
**Gate**: full

**Commit**: `feat(transactions): expose GET /transactions/last-by-description endpoint`

---

### Phase 2: Frontend Core & Component Extension

#### T4: Criar módulo transaction-autofill com cache e resolução de campos

**What**: Criar `frontend/src/lib/transaction-autofill.ts` com os tipos do contrato, cache em memória (TTL 5 minutos) + `clearLastTransactionCache`, função `fetchLastTransactionByDescription` e função pura `resolveTransactionAutofill` cobrindo todas as regras de abas (`EXPENSE`, `INCOME`, `TRANSFER`), respeito a `ManualDirtyFields`, fallback para itens ativos, prevenção de colisão origem/destino e geração dos rótulos de aviso.
**Where**: `frontend/src/lib/transaction-autofill.ts`
**Depends on**: T3
**Reuses**: `frontend/src/lib/api.ts` (`apiRequest`) e padrão de cache de `AutocompleteInput.tsx`
**Requirement**: AFILL-07, AFILL-08, AFILL-09, AFILL-10, AFILL-14

**Tools**:

- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:

- [ ] `LastTransactionSuggestionResponse`, `ManualDirtyFields`, `createInitialDirtyFields`, `clearLastTransactionCache`, `fetchLastTransactionByDescription` e `resolveTransactionAutofill` implementados e exportados
- [ ] Regras de resolução validadas contra listas ativas (`categories`, `accounts`, `cards`), respeitando `dirty.paymentMethod`, `dirty.categoryId`, `dirty.accountId`, `dirty.destinationAccountId` e `dirty.tags`
- [ ] Prevenção de colisão `accountId === destinationAccountId` em `TRANSFER` e limpeza silenciosa de tags quando `suggestion.tags` for vazio e `!dirty.tags`
- [ ] Gate check passes: `cd frontend && npm run lint && npm run build`

**Tests**: none
**Gate**: build

**Commit**: `feat(frontend): add transaction autofill helper with cache and resolution rules`

---

#### T5: Estender AutocompleteInput com callback onSelect

**What**: Adicionar prop opcional `onSelect?: (selected: string) => void` em `AutocompleteInput` e invocá-la em `handleSelectSuggestion` logo após `onChange(selected)`, mantendo o dropdown visualmente inalterado (apenas descrição).
**Where**: `frontend/src/components/ui/AutocompleteInput.tsx`
**Depends on**: T4
**Reuses**: `AutocompleteInput.handleSelectSuggestion`
**Requirement**: AFILL-07, AFILL-12, AFILL-13

**Tools**:

- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:

- [ ] Prop opcional `onSelect?: (selected: string) => void` adicionada em `AutocompleteInputProps`
- [ ] `handleSelectSuggestion` chama `onChange(selected)` e em seguida `onSelect?.(selected)` tanto em clique (`onMouseDown`) quanto em `Enter`
- [ ] Digitação livre (`handleInputChange`) não dispara `onSelect`; visual do dropdown permanece inalterado
- [ ] Gate check passes: `cd frontend && npm run lint && npm run build`

**Tests**: none
**Gate**: build

**Commit**: `feat(frontend): add optional onSelect callback to AutocompleteInput`

---

### Phase 3: Modal Integration & Final Verification

#### T6: Integrar autopreenchimento, dirty tracking e aviso sutil no modal de Novo Lançamento

**What**: Conectar `onSelect` no `AutocompleteInput` do modal de Novo Lançamento em `/transactions`, adicionar rastreamento de campos editados manualmente (`dirtyFieldsRef`), controle de concorrência (`autofillRequestIdRef` + refs de aba/modal/família), invalidação de cache nas mutações/fechamento e aviso visual temporário (5s, dispensável), mantendo o modal de Edição sem `onSelect`.
**Where**: `frontend/src/app/transactions/page.tsx`
**Depends on**: T5
**Reuses**: `AutocompleteInput`, `TagInput`, `frontend/src/lib/transaction-autofill.ts`
**Requirement**: AFILL-07, AFILL-08, AFILL-09, AFILL-10, AFILL-11, AFILL-12, AFILL-13, AFILL-14, AFILL-15

**Tools**:

- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:

- [ ] `AutocompleteInput` do modal de Novo Lançamento conectado a `handleDescriptionSuggestionSelect` via `onSelect`, enquanto modal de Edição permanece sem `onSelect`
- [ ] Handlers manuais de `categoryId`, `paymentMode`, `accountId` (Despesa/Receita/Transferência), `creditCardId`, `destinationAccountId` e `tags` atualizam `dirtyFieldsRef.current` (com `paymentMethod` travado ao alterar `paymentMode`, `accountId` ou `creditCardId` em Despesa)
- [ ] Troca de aba, fechamento/abertura do modal e mudança de família resetam `dirtyFieldsRef`, limpam o aviso e incrementam `autofillRequestIdRef` para descartar respostas obsoletas
- [ ] `clearLastTransactionCache()` chamado em `handleCreateTransaction`, `handleUpdateTransaction`, `handleDelete`, fechamento do modal e unmount
- [ ] Aviso visual sutil temporário (5s, com botão de fechar) exibido somente quando `filledLabels.length > 0`, listando os campos preenchidos
- [ ] Gate check passes: `cd backend && npm test && npm run build && cd ../frontend && npm run lint && npm run build`

**Tests**: none
**Gate**: build

**Commit**: `feat(frontend): auto-fill transaction fields on description autocomplete selection`

---

## Phase Execution Map

Visual representation of task ordering. Phases run in sequence, and tasks within a phase run in order:

```
Phase 1 → Phase 2 → Phase 3

Phase 1:  T1 → T2 → T3
Phase 2:  T4 → T5
Phase 3:  T6
```

---

## Task Granularity Check

| Task | Scope | Status |
| ---- | ----- | ------ |
| T1: Criar GetLastByDescriptionDto | 1 DTO + testes unitários | ✅ Granular |
| T2: Implementar getLastByDescription no TransactionsService | 1 método de serviço + testes unitários | ✅ Granular |
| T3: Expor endpoint GET /transactions/last-by-description | 1 rota de controller + testes unitários | ✅ Granular |
| T4: Criar módulo transaction-autofill | 1 módulo utilitário/cache frontend | ✅ Granular |
| T5: Estender AutocompleteInput com callback onSelect | 1 prop/callback em componente existente | ✅ Granular |
| T6: Integrar autopreenchimento no modal de Novo Lançamento | 1 integração de página (`transactions/page.tsx`) | ✅ Granular |

---

## Diagram-Definition Cross-Check

| Task | Depends On (task body) | Diagram Shows | Status |
| ---- | ---------------------- | ------------- | ------ |
| T1 | None | Phase 1 root (`T1`) | ✅ Match |
| T2 | T1 | `T1 → T2` | ✅ Match |
| T3 | T2 | `T2 → T3` | ✅ Match |
| T4 | T3 | Phase 2 root (`Phase 1 → Phase 2`, `T4`) | ✅ Match |
| T5 | T4 | `T4 → T5` | ✅ Match |
| T6 | T5 | Phase 3 root (`Phase 2 → Phase 3`, `T6`) | ✅ Match |

---

## Test Co-location Validation

| Task | Code Layer Created/Modified | Matrix Requires | Task Says | Status |
| ---- | --------------------------- | --------------- | --------- | ------ |
| T1: Criar GetLastByDescriptionDto | Backend DTO | unit | unit | ✅ OK |
| T2: Implementar getLastByDescription | Backend Service | unit | unit | ✅ OK |
| T3: Expor endpoint GET /transactions/last-by-description | Backend Controller | unit | unit | ✅ OK |
| T4: Criar módulo transaction-autofill | Frontend Utility | none (lint + build) | none | ✅ OK |
| T5: Estender AutocompleteInput | Frontend UI Component | none (lint + build) | none | ✅ OK |
| T6: Integrar no modal de Novo Lançamento | Frontend UI Page | none (lint + build) | none | ✅ OK |
