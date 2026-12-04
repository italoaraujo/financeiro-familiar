# Adequação à LGPD Tasks

## Execution Protocol (MANDATORY -- do not skip)

Implement these tasks with the `tlc-spec-driven` skill: **activate it by name and follow its Execute flow and Critical Rules.** Do not search for skill files by filesystem path. The skill is the source of truth for the full flow (per-task cycle, sub-agent delegation, adequacy review, Verifier, discrimination sensor).

**If the skill cannot be activated, STOP and tell the user - do not proceed without it.**

---

**Design**: `.specs/features/adequacao-lgpd/design.md`
**Status**: Approved

---

## Test Coverage Matrix

> Generated from codebase, project guidelines, and spec - confirm before Execute. Guidelines found: none - strong defaults applied (matched to existing NestJS Jest unit specs in `backend/test/unit/*.spec.ts` and Next.js lint/build gates).

| Code Layer | Required Test Type | Coverage Expectation | Location Pattern | Run Command |
| ---------- | ------------------ | -------------------- | ---------------- | ----------- |
| Service / Util / Interceptor | unit | All branches; 1:1 to spec ACs; all listed edge cases | `backend/test/unit/*.spec.ts` | `cd backend && npm test` |
| Controller / DTO | unit | All routes and DTO constraints: happy + edge + error | `backend/test/unit/*.spec.ts` | `cd backend && npm test` |
| Prisma Schema / CLI | none | Build + Prisma validate/generate gate | - | `cd backend && npx prisma validate && npx prisma generate` |
| Frontend Pages / Components | none | ESLint + Next.js production build gate | `frontend/src/**` | `cd frontend && npm run lint && npm run build` |

## Gate Check Commands

> Generated from codebase - confirm before Execute.

| Gate Level | When to Use | Command |
| ---------- | ----------- | ------- |
| Quick | After tasks with unit tests only | `cd backend && npm test` |
| Full | After controller/module tasks or phase end | `cd backend && npm test && npm run build` |
| Build | After schema, frontend, or final phase completion | `cd backend && npx prisma validate && npx prisma generate && npm test && npm run build && cd ../frontend && npm run lint && npm run build` |

---

## Execution Plan

Phases are ordered and run sequentially - each phase completes before the next begins, and tasks within a phase execute in order.

### Phase 1: Schema Prisma e Privacidade nos Logs

```
T1 → T2 → T3 → T4
```

### Phase 2: Autenticação, Aceite e Bloqueio de Contas Anonimizadas

```
T5
```

### Phase 3: Direitos do Titular (UsersModule)

```
T6 → T7 → T8
```

### Phase 4: Convites Familiares, Saída Voluntária e Titularidade

```
T9 → T10
```

### Phase 5: Frontend, Documentação de Governança e Verificação

```
T11 → T12 → T13 → T14
```

---

## Task Breakdown

### T1: Atualizar schema Prisma com campos LGPD e modelo FamilyInvitation

**What**: Adicionar `privacyAcceptedAt` e `anonymizedAt` em `User`, enum `FamilyInvitationStatus` e model `FamilyInvitation` em `schema.prisma`.
**Where**: `backend/prisma/schema.prisma`
**Depends on**: None
**Reuses**: Modelos `User` e `Family` existentes em `backend/prisma/schema.prisma`
**Requirement**: LGPD-05, LGPD-10, LGPD-12

**Tools**:

- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:

- [x] `User` possui `privacyAcceptedAt` (`DateTime?`), `anonymizedAt` (`DateTime?`) e relações de convites
- [x] Enum `FamilyInvitationStatus` e model `FamilyInvitation` (`family_invitations`) definidos com índices e cascades
- [x] Gate check passes: `cd backend && npx prisma validate && npx prisma generate && npm test && npm run build`
- [x] Test count: 447 tests pass (no silent deletions)

**Tests**: none
**Gate**: build

---

### T2: Corrigir brecha de acesso em logs sem userId em AuditLogsController

**What**: Alterar `AuditLogsController.findById` para bloquear acesso a logs com `familyId === null` e `userId === null` retornando `ForbiddenException` e adicionar teste unitário.
**Where**: `backend/src/modules/audit-logs/audit-logs.controller.ts`
**Depends on**: T1
**Reuses**: `backend/test/unit/audit-logs.controller.spec.ts`
**Requirement**: LGPD-01

**Tools**:

- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:

- [x] `findById` rejeita com `ForbiddenException` quando `log.familyId === null` e `log.userId !== userId` (incluindo `userId === null`)
- [x] Teste unitário cobrindo log com `userId: null` adicionado em `audit-logs.controller.spec.ts`
- [x] Gate check passes: `cd backend && npm test`
- [x] Test count: 448+ tests pass

**Tests**: unit
**Gate**: quick

---

### T3: Mascarar PII e notas nos payloads de auditoria

**What**: Atualizar `sanitizePayload` (`maskEmail`, `notes`, senhas de troca e `redactPersonalFields`) e acioná-lo no `AuditLogInterceptor` para endpoints `/auth` e `/users`, com testes unitários.
**Where**: `backend/src/common/utils/sanitizer.util.ts`
**Depends on**: T2
**Reuses**: `backend/src/common/interceptors/audit-log.interceptor.ts`
**Requirement**: LGPD-02

**Tools**:

- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:

- [x] `maskEmail` mascara e-mails (`j***@domain`), `notes` vira `[REDACTED_NOTE]` e `currentPassword`/`newPassword`/`confirmPassword` viram `[REDACTED]`
- [x] `AuditLogInterceptor` passa `{ redactPersonalFields: true }` para `/auth/*` e `/users/*` preservando nomes financeiros em `/accounts`
- [x] Testes atualizados em `sanitizer.util.spec.ts` e `audit-log.interceptor.spec.ts`
- [x] Gate check passes: `cd backend && npm test`
- [x] Test count: 453+ tests pass

**Tests**: unit
**Gate**: quick

---

### T4: Implementar retenção de logs e rotina CLI de expurgo LGPD

**What**: Adicionar `anonymizeExpiredLogs` em `AuditLogsService`, criar script `lgpd-purge.ts` (`runLgpdPurge`) e registrar `lgpd:purge` em `backend/package.json` com testes unitários.
**Where**: `backend/prisma/lgpd-purge.ts`
**Depends on**: T3
**Reuses**: `backend/src/modules/audit-logs/audit-logs.service.ts`
**Requirement**: LGPD-03

**Tools**:

- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:

- [x] `AuditLogsService.anonymizeExpiredLogs` limpa `ipAddress`, `userAgent`, `oldData` e `newData` de logs expirados
- [x] `runLgpdPurge` remove `RevokedToken` expirados e expurga registros soft-deleted antigos respeitando dependências ativas
- [x] Scripts `lgpd:purge`, `lgpd:purge:prod` e compilação no `build` configurados em `backend/package.json`
- [x] Testes unitários adicionados em `audit-logs.service.spec.ts` e `lgpd-purge.spec.ts`
- [x] Gate check passes: `cd backend && npm test && npm run build`
- [x] Test count: 457+ tests pass

**Tests**: unit
**Gate**: full

---

### T5: Exigir aceite de privacidade no cadastro, expor privacy-info e bloquear anonimizados

**What**: Atualizar `RegisterDto`, `AuthService`, `AuthController`, `JwtStrategy` e `AuthModule` para exigir `acceptedPrivacyPolicy: true`, gravar `privacyAcceptedAt`, expor `GET /auth/privacy-info` e bloquear contas com `anonymizedAt`.
**Where**: `backend/src/modules/auth/auth.service.ts`
**Depends on**: None (Phase 2)
**Reuses**: `backend/src/modules/auth/dto/register.dto.ts`, `backend/src/modules/auth/jwt.strategy.ts`
**Requirement**: LGPD-04, LGPD-05, LGPD-11

**Tools**:

- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:

- [x] `RegisterDto` exige `acceptedPrivacyPolicy === true` e `AuthService.register` persiste `privacyAcceptedAt`
- [x] `GET /auth/privacy-info` retorna metadados de controlador/DPO e prazos de retenção configurados via `.env`
- [x] `AuthService.login` e `JwtStrategy.validate` rejeitam usuários com `anonymizedAt !== null` (`HTTP 401`)
- [x] `AuthModule` utiliza `forwardRef(() => UsersModule)` e testes em `register-dto.spec.ts`, `auth.service.spec.ts` e `auth-security.spec.ts` passam
- [x] Gate check passes: `cd backend && npm test && npm run build`
- [x] Test count: 462+ tests pass

**Tests**: unit
**Gate**: full

---

### T6: Criar DTOs de atualização de perfil, troca de senha e encerramento de conta

**What**: Criar `UpdateProfileDto`, `ChangePasswordDto` (reutilizando regras de `password-rules.util.ts`) e `DeleteAccountDto` com `@MaxLength` e testes unitários.
**Where**: `backend/src/modules/users/dto/update-profile.dto.ts`
**Depends on**: None (Phase 3)
**Reuses**: `backend/src/common/utils/password-rules.util.ts`
**Requirement**: LGPD-07, LGPD-08, LGPD-10

**Tools**:

- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:

- [x] `UpdateProfileDto`, `ChangePasswordDto` e `DeleteAccountDto` validam tamanhos máximos (`AD-023`), política de 8 regras (`AD-025`) e `confirmationText === 'EXCLUIR'`
- [x] Testes unitários criados em `backend/test/unit/users-dto.spec.ts`
- [x] Gate check passes: `cd backend && npm test`
- [x] Test count: 472+ tests pass

**Tests**: unit
**Gate**: quick

---

### T7: Implementar direitos do titular no UsersService

**What**: Implementar `getProfile`, `updateProfile`, `changePassword`, `exportUserData` e `anonymizeAndDeleteAccount` transacional em `UsersService` com cobertura unitária completa.
**Where**: `backend/src/modules/users/users.service.ts`
**Depends on**: T6
**Reuses**: `backend/src/common/utils/password-rules.util.ts`
**Requirement**: LGPD-06, LGPD-07, LGPD-08, LGPD-09, LGPD-10, LGPD-11

**Tools**:

- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:

- [x] `getProfile` e `exportUserData` nunca retornam `passwordHash` nem transações privadas de terceiros
- [x] `updateProfile` exige `currentPassword` ao trocar e-mail, verifica unicidade (`409`) e sincroniza `Person`
- [x] `changePassword` valida senha atual e política forte contra nome/e-mail atual
- [x] `anonymizeAndDeleteAccount` bloqueia `OWNER` com membros (`409`), apaga famílias solo e dados pessoais (`familyId: null`), sanitiza `isPrivate` compartilhado, anonimiza `Person`, `AuditLog` e `User`
- [x] Suíte unitária `backend/test/unit/users.service.spec.ts` criada e passando
- [x] Gate check passes: `cd backend && npm test`
- [x] Test count: 485+ tests pass

**Tests**: unit
**Gate**: quick

---

### T8: Criar UsersController e integrar UsersModule com TokenBlacklistService

**What**: Criar `UsersController` com rotas `/users/me`, `/users/me/password`, `/users/me/export` e `DELETE /users/me` (com throttle e revogação de JWT) e conectar `UsersModule`, com testes unitários.
**Where**: `backend/src/modules/users/users.controller.ts`
**Depends on**: T7
**Reuses**: `backend/src/modules/auth/token-blacklist.service.ts`
**Requirement**: LGPD-06, LGPD-07, LGPD-08, LGPD-09, LGPD-10

**Tools**:

- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:

- [ ] `UsersController` expõe os 5 endpoints protegidos por `JwtAuthGuard` e revoga o token atual em `PATCH /users/me/password` e `DELETE /users/me`
- [ ] `UsersModule` importa `forwardRef(() => AuthModule)` sem dependência circular no build/teste
- [ ] Suíte `backend/test/unit/users.controller.spec.ts` criada e passando
- [ ] Gate check passes: `cd backend && npm test && npm run build`
- [ ] Test count: 488+ tests pass

**Tests**: unit
**Gate**: full

---

### T9: Implementar convites com aceite, saída voluntária, transferência e exclusão em FamiliesService

**What**: Estender `FamiliesService` com `inviteMember` (delegado por `addMember`), `listFamilyInvitations`, `cancelInvitation`, `listPendingInvitations`, `acceptInvitation`, `declineInvitation`, `leaveFamily`, `transferOwnership` e `deleteFamily`, com testes unitários.
**Where**: `backend/src/modules/families/families.service.ts`
**Depends on**: None (Phase 4)
**Reuses**: `backend/src/modules/families/dto/add-member.dto.ts`
**Requirement**: LGPD-12, LGPD-13, LGPD-14, LGPD-15

**Tools**:

- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:

- [ ] `inviteMember` e `addMember` criam `FamilyInvitation` `PENDING` com mensagem neutra anti-enumeração (`AD-018`) e bloqueio de papel `OWNER`
- [ ] `acceptInvitation` cria `FamilyMember` e sincroniza `Person` em transação; `declineInvitation` e `cancelInvitation` atualizam status corretamente
- [ ] `leaveFamily` remove membro não-`OWNER` desvinculando `Person.userId`; `transferOwnership` promove destino e rebaixa antigo dono; `deleteFamily` remove grupo solo
- [ ] `backend/test/unit/families.service.spec.ts` atualizado e expandido
- [ ] Gate check passes: `cd backend && npm test`
- [ ] Test count: 500+ tests pass

**Tests**: unit
**Gate**: quick

---

### T10: Expor rotas de convites, saída, transferência e exclusão em FamiliesController

**What**: Criar `TransferOwnershipDto` e expor os novos endpoints em `FamiliesController` com rotas estáticas `invitations/*` declaradas antes de `:id`, mais testes unitários do controller.
**Where**: `backend/src/modules/families/families.controller.ts`
**Depends on**: T9
**Reuses**: `backend/src/modules/families/families.service.ts`
**Requirement**: LGPD-12, LGPD-13, LGPD-14, LGPD-15

**Tools**:

- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:

- [ ] Rotas `GET /families/invitations/pending`, `POST /families/invitations/:invitationId/accept|decline` declaradas antes de `@Get(':id')`
- [ ] Rotas `POST/GET/DELETE /families/:id/invitations`, `POST /families/:id/leave`, `PATCH /families/:id/transfer-ownership` e `DELETE /families/:id` implementadas
- [ ] Suíte `backend/test/unit/families.controller.spec.ts` criada e passando
- [ ] Gate check passes: `cd backend && npm test && npm run build`
- [ ] Test count: 508+ tests pass

**Tests**: unit
**Gate**: full

---

### T11: Criar página pública /privacy e exigir aceite no cadastro do frontend

**What**: Criar `frontend/src/app/privacy/page.tsx`, adicionar exceção de redirecionamento em `api.ts`, atualizar `AuthContext.register` e adicionar checkbox de aceite em `/register` e link em `/login`.
**Where**: `frontend/src/app/privacy/page.tsx`
**Depends on**: None (Phase 5)
**Reuses**: `frontend/src/lib/api.ts`, `frontend/src/context/AuthContext.tsx`
**Requirement**: LGPD-04, LGPD-05

**Tools**:

- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:

- [ ] `/privacy` renderiza sem autenticação exibindo controlador/DPO e prazos de retenção obtidos de `/auth/privacy-info`
- [ ] `/register` bloqueia submissão sem checkbox marcado e envia `acceptedPrivacyPolicy: true`
- [ ] `/login` exibe link para `/privacy` no rodapé e `api.ts` não redireciona `/privacy` em `401`
- [ ] Gate check passes: `cd frontend && npm run lint && npm run build`

**Tests**: none
**Gate**: build

---

### T12: Criar página Minha Conta e Privacidade (/account) e integrar AppShell

**What**: Criar `frontend/src/app/account/page.tsx` com edição de perfil, alteração de senha (`evaluatePasswordRules`), download JSON de portabilidade, histórico de auditoria e encerramento de conta, e adicionar link no `AppShell`.
**Where**: `frontend/src/app/account/page.tsx`
**Depends on**: T11
**Reuses**: `frontend/src/components/ui/Modal.tsx`, `frontend/src/lib/password-rules.ts`
**Requirement**: LGPD-06, LGPD-07, LGPD-08, LGPD-09, LGPD-10

**Tools**:

- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:

- [ ] `/account` permite editar nome/e-mail (solicitando senha atual ao trocar e-mail), trocar senha com logout após sucesso, baixar JSON (`GET /users/me/export`) e paginar `GET /audit-logs`
- [ ] Zona de Perigo bloqueia com orientação quando usuário é `OWNER` de grupo com membros e permite encerrar conta com senha + `EXCLUIR`
- [ ] `AppShell.tsx` inclui acesso a `/account` na sidebar e link para `/privacy` no rodapé
- [ ] Gate check passes: `cd frontend && npm run lint && npm run build`

**Tests**: none
**Gate**: build

---

### T13: Atualizar interface de Grupo Familiar (/family) e badge de convites no AppShell

**What**: Atualizar `frontend/src/app/family/page.tsx` para listar convites recebidos (Aceitar/Recusar), convites enviados (Cancelar), botão "Sair do Grupo", modal "Transferir Titularidade", botão "Excluir Grupo" e aviso Art. 14, além de badge no `AppShell`.
**Where**: `frontend/src/app/family/page.tsx`
**Depends on**: T12
**Reuses**: `frontend/src/components/layout/AppShell.tsx`, `frontend/src/components/ui/Modal.tsx`
**Requirement**: LGPD-12, LGPD-13, LGPD-14, LGPD-15

**Tools**:

- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:

- [ ] Convites recebidos aparecem em `/family` mesmo sem família vinculada e atualizam contexto ao aceitar/recusar
- [ ] `OWNER`/`ADMIN` visualizam e cancelam convites enviados; não-`OWNER` podem sair; `OWNER` pode transferir titularidade ou excluir grupo solo
- [ ] Modal de pessoa sem login exibe aviso de minimização (Art. 14) e `AppShell` exibe contador de convites pendentes
- [ ] Gate check passes: `cd frontend && npm run lint && npm run build`

**Tests**: none
**Gate**: build

---

### T14: Documentar governança LGPD, atualizar .env.example e registrar AD-034

**What**: Criar `docs/LGPD_GOVERNANCA.md` (ROPA simplificado Art. 37, agendamento `lgpd:purge` e resposta a incidentes Art. 48), atualizar `.env.example` com variáveis LGPD e registrar `AD-034` em `.specs/STATE.md`.
**Where**: `docs/LGPD_GOVERNANCA.md`
**Depends on**: T13
**Reuses**: `.env.example`, `.specs/STATE.md`
**Requirement**: LGPD-16

**Tools**:

- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:

- [ ] `docs/LGPD_GOVERNANCA.md` documenta ROPA, política de retenção/cron e plano de incidentes
- [ ] `.env.example` documenta variáveis opcionais `LGPD_*` e `.specs/STATE.md` contém `AD-034` preservando `AD-001`..`AD-033`
- [ ] Gate check passes: `cd backend && npx prisma validate && npx prisma generate && npm test && npm run build && cd ../frontend && npm run lint && npm run build`

**Tests**: none
**Gate**: build

---

## Phase Execution Map

```
Phase 1 → Phase 2 → Phase 3 → Phase 4 → Phase 5

Phase 1:  T1 ------→ T2 ------→ T3 ------→ T4
Phase 2:  T5
Phase 3:  T6 ------→ T7 ------→ T8
Phase 4:  T9 ------→ T10
Phase 5:  T11 -----→ T12 -----→ T13 -----→ T14
```

---

## Task Granularity Check

| Task | Scope | Status |
| ---- | ----- | ------ |
| T1 | 1 schema file (`schema.prisma`) | ✅ Granular |
| T2 | 1 controller check + test | ✅ Granular |
| T3 | 1 sanitizer + interceptor wiring + tests | ✅ Granular |
| T4 | 1 purge script + service method + tests | ✅ Granular |
| T5 | Auth module privacy acceptance & block | ✅ Granular |
| T6 | Users DTOs + unit tests | ✅ Granular |
| T7 | `UsersService` LGPD methods + tests | ✅ Granular |
| T8 | `UsersController` + module wiring + tests | ✅ Granular |
| T9 | `FamiliesService` consent/leave/transfer/delete + tests | ✅ Granular |
| T10 | `FamiliesController` routes + tests | ✅ Granular |
| T11 | Public `/privacy` + `/register` + `/login` | ✅ Granular |
| T12 | `/account` page + `AppShell` nav | ✅ Granular |
| T13 | `/family` invitations/leave/transfer + badge | ✅ Granular |
| T14 | Governance docs, `.env.example`, `STATE.md` | ✅ Granular |

---

## Diagram-Definition Cross-Check

| Task | Depends On (task body) | Diagram Shows | Status |
| ---- | ---------------------- | ------------- | ------ |
| T1 | None | Phase 1 start | ✅ Match |
| T2 | T1 | T1 → T2 | ✅ Match |
| T3 | T2 | T2 → T3 | ✅ Match |
| T4 | T3 | T3 → T4 | ✅ Match |
| T5 | None (Phase 2) | Phase 2 start (after Phase 1) | ✅ Match |
| T6 | None (Phase 3) | Phase 3 start (after Phase 2) | ✅ Match |
| T7 | T6 | T6 → T7 | ✅ Match |
| T8 | T7 | T7 → T8 | ✅ Match |
| T9 | None (Phase 4) | Phase 4 start (after Phase 3) | ✅ Match |
| T10 | T9 | T9 → T10 | ✅ Match |
| T11 | None (Phase 5) | Phase 5 start (after Phase 4) | ✅ Match |
| T12 | T11 | T11 → T12 | ✅ Match |
| T13 | T12 | T12 → T13 | ✅ Match |
| T14 | T13 | T13 → T14 | ✅ Match |

---

## Test Co-location Validation

| Task | Code Layer Created/Modified | Matrix Requires | Task Says | Status |
| ---- | --------------------------- | --------------- | --------- | ------ |
| T1 | Prisma Schema | none | none | ✅ OK |
| T2 | Controller | unit | unit | ✅ OK |
| T3 | Util / Interceptor | unit | unit | ✅ OK |
| T4 | Service / CLI | unit | unit | ✅ OK |
| T5 | Auth Service / DTO / Strategy | unit | unit | ✅ OK |
| T6 | DTO | unit | unit | ✅ OK |
| T7 | Service | unit | unit | ✅ OK |
| T8 | Controller | unit | unit | ✅ OK |
| T9 | Service | unit | unit | ✅ OK |
| T10 | Controller | unit | unit | ✅ OK |
| T11 | Frontend Pages | none | none | ✅ OK |
| T12 | Frontend Page / Component | none | none | ✅ OK |
| T13 | Frontend Page / Component | none | none | ✅ OK |
| T14 | Docs / Env / State | none | none | ✅ OK |
