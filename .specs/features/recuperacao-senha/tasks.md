# Recuperação de Senha e Módulo de E-mail Reutilizável Tasks

## Execution Protocol (MANDATORY -- do not skip)

Implement these tasks with the `tlc-spec-driven` skill: **activate it by name and follow its Execute flow and Critical Rules.** Do not search for skill files by filesystem path. The skill is the source of truth for the full flow (per-task cycle, sub-agent delegation, adequacy review, Verifier, discrimination sensor).

**If the skill cannot be activated, STOP and tell the user - do not proceed without it.**

---

**Design**: `.specs/features/recuperacao-senha/design.md`
**Status**: Approved

---

## Test Coverage Matrix

> Generated from codebase, project guidelines, and spec - confirmed with user plan approval. Guidelines found: `backend/package.json` (Jest config), `frontend/package.json` (ESLint + Next build), existing specs in `backend/test/unit/*.spec.ts`.

| Code Layer | Required Test Type | Coverage Expectation | Location Pattern | Run Command |
| --- | --- | --- | --- | --- |
| Mail Templates | unit | All renderers, HTML escaping, companion plain-text output | `backend/test/unit/mail-templates.spec.ts` | `cd backend && npm test -- mail-templates.spec.ts` |
| Mail Provider | unit | SDK params, `idempotencyKey`, retries on network/5xx/429 + `retry-after`, no retry on other 4xx, masked logs, console guard | `backend/test/unit/resend-mail.provider.spec.ts` | `cd backend && npm test -- resend-mail.provider.spec.ts` |
| Mail Service | unit | Driver resolution matrix (`resend`/`console`/`disabled`), `isEnabled()`, `send()`, reset/changed helpers | `backend/test/unit/mail.service.spec.ts` | `cd backend && npm test -- mail.service.spec.ts` |
| Domain / Auth Service / Users / Sanitizer | unit | All branches; 1:1 to spec ACs; every listed edge case | `backend/test/unit/*.spec.ts` | `cd backend && npm test -- <pattern>` |
| Controller / Throttler | unit | All routes in scope: happy path, error paths (`503`, `400`), `@Throttle` metadata | `backend/test/unit/auth.controller.spec.ts`, `throttler-security.spec.ts` | `cd backend && npm test -- auth.controller throttler-security` |
| Prisma Schema / Config / Env | none | Build & schema validate gate only | `backend/prisma/schema.prisma`, `.env.example`, `docker-compose.yml` | `cd backend && npx prisma validate && npm run build` |
| Frontend Pages (Next.js 16) | none | ESLint + Next.js Turbopack production build gate (no unit test framework configured in `frontend/package.json`) | `frontend/src/**` | `cd frontend && npm run lint && npm run build` |

## Gate Check Commands

> Generated from codebase.

| Gate Level | When to Use | Command |
| --- | --- | --- |
| Quick | After tasks with unit tests only | `cd backend && npm test -- <spec-pattern>` |
| Full | After tasks touching multiple backend modules | `cd backend && npm test` |
| Build | After config/schema/frontend tasks or end of phase | `cd backend && npx prisma validate && npm run build && npm test` (backend) / `cd frontend && npm run lint && npm run build` (frontend) |

---

## Execution Plan

Phases are ordered and run sequentially - each phase completes before the next begins, and tasks within a phase execute in order.

### Phase 1: Infraestrutura de E-mail Reutilizável (`MailModule`)

```
T1 → T2 → T3 → T4
```

### Phase 2: Schema Prisma, Sessão e API de Recuperação de Senha

```
T5 → T6 → T7 → T8 → T9
```

### Phase 3: Frontend (Next.js 16)

```
T10 → T11 → T12
```

### Phase 4: Documentação e Consolidação

```
T13
```

---

## Task Breakdown

### T1: Instalar SDK `resend` e configurar variáveis de ambiente

**What**: Instalar a dependência oficial `resend` no backend e declarar `RESEND_API_KEY`, `MAIL_FROM`, `MAIL_DRIVER` e `FRONTEND_URL` em `.env.example` e `docker-compose.yml`.
**Where**: `backend/package.json`
**Depends on**: None
**Reuses**: Estrutura existente de `.env.example` e `docker-compose.yml`
**Requirement**: MAIL-01

**Tools**:

- MCP: NONE
- Skill: NONE

**Done when**:

- [x] Dependência `resend` adicionada em `backend/package.json` e `backend/package-lock.json`
- [x] `.env.example` e `docker-compose.yml` (serviço `api`) declaram `RESEND_API_KEY`, `MAIL_FROM`, `MAIL_DRIVER` e `FRONTEND_URL`
- [x] Gate check passes: `cd backend && npm run build`

**Tests**: none
**Gate**: build

**Commit**: `build(mail): add resend sdk and mail environment configuration`

---

### T2: Criar tipos de e-mail e templates HTML + texto puro

**What**: Criar `mail.types.ts`, `base-layout.template.ts` (com `escapeHtml`) e `password-reset.template.ts` (recuperação e confirmação pós-troca) com testes unitários.
**Where**: `backend/src/modules/mail/templates/password-reset.template.ts`
**Depends on**: T1
**Reuses**: Paleta visual escura/esmeralda do Finanças Familiar
**Requirement**: MAIL-06

**Tools**:

- MCP: NONE
- Skill: NONE

**Done when**:

- [x] `mail.types.ts` exporta `MailSendOptions`, `MailSendResult`, `MailProvider`, `MailDriver`
- [x] `base-layout.template.ts` exporta `escapeHtml` e `renderBaseEmailLayout`
- [x] `password-reset.template.ts` exporta `renderPasswordResetEmail` e `renderPasswordChangedEmail` gerando `{ subject, html, text }`
- [x] `backend/test/unit/mail-templates.spec.ts` verifica escape XSS, link/tempo de expiração e corpo texto puro
- [x] Gate check passes: `cd backend && npm test -- mail-templates.spec.ts`

**Tests**: unit
**Gate**: quick

**Commit**: `feat(mail): add mail contracts and password reset email templates`

---

### T3: Implementar `ResendMailProvider` e `ConsoleMailProvider`

**What**: Implementar provedor Resend (SDK oficial, `idempotencyKey`, backoff exponencial em rede/`5xx`/`429` respeitando `retry-after`, sem retry em outros `4xx`, logs mascarados) e provedor Console (restrito a `APP_ENV=development`) com testes unitários.
**Where**: `backend/src/modules/mail/providers/resend-mail.provider.ts`
**Depends on**: T2
**Reuses**: `maskEmail` em `backend/src/common/utils/sanitizer.util.ts`
**Requirement**: MAIL-02, MAIL-03, MAIL-04, MAIL-05

**Tools**:

- MCP: NONE
- Skill: NONE

**Done when**:

- [x] `ResendMailProvider` envia `{ from, to, subject, html, text }` e `{ idempotencyKey }` via SDK oficial
- [x] Checa `{ data, error }` e aplica retry até 3 tentativas apenas em rede, `5xx` e `429` (honrando `retry-after`)
- [x] Não faz retry em outros erros `4xx` e mascara destinatário via `maskEmail` sem logar chave/HTML
- [x] `ConsoleMailProvider` mascara destinatário e retorna `{ id: 'console-...', driver: 'console' }`
- [x] `backend/test/unit/resend-mail.provider.spec.ts` cobre todos os cenários
- [x] Gate check passes: `cd backend && npm test -- resend-mail.provider.spec.ts`

**Tests**: unit
**Gate**: quick

**Commit**: `feat(mail): add resend and console mail providers with retry backoff`

---

### T4: Criar `MailService` e `MailModule` global e registrar em `AppModule`

**What**: Implementar `MailService` (resolução de driver, `isEnabled`, `getDriver`, `send`, helpers `sendPasswordResetEmail` e `sendPasswordChangedEmail`), criar `MailModule` (`@Global()`), registrar em `AppModule` e adicionar testes unitários.
**Where**: `backend/src/modules/mail/mail.service.ts`
**Depends on**: T3
**Reuses**: `ResendMailProvider`, `ConsoleMailProvider`, templates de T2
**Requirement**: MAIL-01, MAIL-02, MAIL-04, MAIL-05

**Tools**:

- MCP: NONE
- Skill: NONE

**Done when**:

- [x] `MailService` implementa matriz de resolução de drivers (`resend` / `console` / `disabled`) conforme `MAIL-01` e `MAIL-05`
- [x] `MailModule` marcado com `@Global()` exporta `MailService` e está registrado em `backend/src/app.module.ts`
- [x] `backend/test/unit/mail.service.spec.ts` cobre seleção de drivers, `isEnabled()`, `send()` desabilitado (`503`) e helpers
- [x] Gate check passes: `cd backend && npm test -- mail.service.spec.ts`

**Tests**: unit
**Gate**: quick

**Commit**: `feat(mail): add global reusable mail module and service`

---

### T5: Atualizar schema Prisma com `User.tokenVersion` e `PasswordResetToken`

**What**: Adicionar `tokenVersion` em `User` e o modelo `PasswordResetToken` (`password_reset_tokens`) em `backend/prisma/schema.prisma`, validar e gerar o Prisma Client.
**Where**: `backend/prisma/schema.prisma`
**Depends on**: T4
**Reuses**: Padrão de `RevokedToken` e `McpApiKey` no mesmo schema
**Requirement**: PWD-02, PWD-09, PWD-10

**Tools**:

- MCP: NONE
- Skill: NONE

**Done when**:

- [x] `User` contém `tokenVersion Int @default(0) @map("token_version")` e `passwordResetTokens PasswordResetToken[]`
- [x] `PasswordResetToken` contém `id`, `userId`, `tokenHash @unique @db.VarChar(64)`, `expiresAt`, `usedAt`, `requestedIp @db.VarChar(45)`, `createdAt`, índices `[userId, createdAt]` e `[expiresAt]` e `onDelete: Cascade`
- [x] Gate check passes: `cd backend && npx prisma validate && npx prisma generate && npm run build`

**Tests**: none
**Gate**: build

**Commit**: `feat(db): add user tokenVersion and password reset tokens model`

---

### T6: Implementar invalidação de sessão por `tokenVersion` e sanitização de `resettoken`

**What**: Atualizar `sanitizer.util.ts` (`'resettoken'`), `auth.service.ts` (`tokenVersion` no JWT), `jwt.strategy.ts` (validação `tokenVersion`) e `users.service.ts` (incremento em `changePassword`, exclusão de tokens em `anonymizeAccount`) com testes unitários atualizados.
**Where**: `backend/src/modules/auth/jwt.strategy.ts`
**Depends on**: T5
**Reuses**: `UsersService`, `TokenBlacklistService`, `sanitizePayload`
**Requirement**: PWD-10, MAIL-04

**Tools**:

- MCP: NONE
- Skill: NONE

**Done when**:

- [x] `SENSITIVE_KEYS` inclui `'resettoken'` em `sanitizer.util.ts`
- [x] `AuthService.generateToken` inclui `tokenVersion` no payload JWT
- [x] `JwtStrategy.validate` rejeita com `UnauthorizedException` quando `(payload.tokenVersion ?? 0) !== (user.tokenVersion ?? 0)`
- [x] `UsersService.changePassword` incrementa `tokenVersion: { increment: 1 }`
- [x] `UsersService.anonymizeAccount` remove `passwordResetToken` do usuário
- [x] Testes `auth-security.spec.ts`, `auth.service.spec.ts`, `users.service.spec.ts` e `sanitizer.util.spec.ts` atualizados e passando
- [x] Gate check passes: `cd backend && npm test -- auth-security auth.service users.service sanitizer.util`

**Tests**: unit
**Gate**: quick

**Commit**: `feat(auth): invalidate jwt sessions via tokenVersion and redact resettoken`

---

### T7: Criar DTOs e `PasswordResetService`

**What**: Criar `forgot-password.dto.ts`, `validate-reset-token.dto.ts`, `reset-password.dto.ts` (com `@MaxLength`) e implementar `PasswordResetService` com testes unitários completos.
**Where**: `backend/src/modules/auth/password-reset.service.ts`
**Depends on**: T6
**Reuses**: `evaluatePassword`, `MailService`, `PrismaService`, `maskEmail`
**Requirement**: PWD-02, PWD-03, PWD-04, PWD-05, PWD-07, PWD-08, PWD-09, PWD-11

**Tools**:

- MCP: NONE
- Skill: NONE

**Done when**:

- [x] DTOs validam `email` (max 150), `token` (max 256) e `newPassword` (max 128)
- [x] `requestPasswordReset` respeita feature flag (`503`), anti-enumeração (`200` neutro), cooldown 60s, TTL 30min, SHA-256, invalida tokens anteriores e usa `idempotencyKey`
- [x] `validateResetToken` retorna `{ valid: boolean }` (checa `usedAt`, `expiresAt`, `anonymizedAt`)
- [x] `resetPassword` valida política de 8 regras e senha diferente da atual antes de consumir o token, consome atomicamente em `$transaction` (`count === 1`), incrementa `tokenVersion` sem tocar em `McpApiKey` e dispara e-mail de confirmação não-bloqueante
- [x] `password-reset.service.spec.ts` e `dto-maxlength-validation.spec.ts` cobrem todos os cenários e edge cases
- [x] Gate check passes: `cd backend && npm test -- password-reset.service dto-maxlength-validation`

**Tests**: unit
**Gate**: quick

**Commit**: `feat(auth): implement password reset service and dtos`

---

### T8: Expor endpoints de recuperação em `AuthController` e `AuthModule`

**What**: Atualizar `GET /auth/status` com `passwordResetEnabled` e adicionar `POST /auth/forgot-password`, `POST /auth/reset-password/validate` e `POST /auth/reset-password` com `@Throttle`, registrando `PasswordResetService` em `AuthModule` e adicionando testes de controller e throttler.
**Where**: `backend/src/modules/auth/auth.controller.ts`
**Depends on**: T7
**Reuses**: `AuthService`, `TokenBlacklistService`, `PasswordResetService`
**Requirement**: PWD-01, PWD-04, PWD-05, PWD-07, PWD-09

**Tools**:

- MCP: NONE
- Skill: NONE

**Done when**:

- [x] `GET /auth/status` retorna `{ registrationEnabled, passwordResetEnabled }`
- [x] Rotas `POST /auth/forgot-password` (5/60s), `POST /auth/reset-password/validate` (10/60s) e `POST /auth/reset-password` (5/60s) expostas com `@HttpCode(200)` e Swagger decorators
- [x] `AuthModule` registra e exporta `PasswordResetService`
- [x] `auth.controller.spec.ts` e `throttler-security.spec.ts` passam cobrindo happy/error/throttle
- [x] Gate check passes: `cd backend && npm test -- throttler-security auth.controller`

**Tests**: unit
**Gate**: quick

**Commit**: `feat(auth): expose password reset endpoints with rate limiting`

---

### T9: Estender expurgo LGPD para `PasswordResetToken`

**What**: Atualizar `backend/prisma/lgpd-purge.ts` para excluir tokens de recuperação expirados ou já utilizados e atualizar `backend/test/unit/lgpd-purge.spec.ts`.
**Where**: `backend/prisma/lgpd-purge.ts`
**Depends on**: T8
**Reuses**: Padrão existente de `revokedToken.deleteMany` em `lgpd-purge.ts`
**Requirement**: PWD-10

**Tools**:

- MCP: NONE
- Skill: NONE

**Done when**:

- [x] `runLgpdPurge` remove `passwordResetToken` com `expiresAt < now` ou `usedAt != null` e retorna `passwordResetTokensDeleted`
- [x] `backend/test/unit/lgpd-purge.spec.ts` valida a contagem e critérios de remoção
- [x] Gate check passes: `cd backend && npm run build && npm test`

**Tests**: unit
**Gate**: build

**Commit**: `feat(lgpd): purge expired and used password reset tokens`

---

### T10: Atualizar `api.ts` e `/login` com feature flag e banner pós-redefinição

**What**: Estender `AuthStatusResponse` com `passwordResetEnabled` e bypass 401 em `/forgot-password` e `/reset-password` no `api.ts`, e atualizar `/login` com link condicional `"Esqueci minha senha"` e banner para `?passwordReset=1`.
**Where**: `frontend/src/app/login/page.tsx`
**Depends on**: T9
**Reuses**: `getAuthStatus`, `APP_VERSION`, layout de `/login`
**Requirement**: PWD-06, PWD-12

**Tools**:

- MCP: NONE
- Skill: NONE

**Done when**:

- [x] `AuthStatusResponse` inclui `passwordResetEnabled: boolean` (fallback `false`)
- [x] `apiRequest` não redireciona em `401` quando pathname inclui `/forgot-password` ou `/reset-password`
- [x] `/login` exibe link `"Esqueci minha senha"` apenas quando `passwordResetEnabled === true`
- [x] `/login?passwordReset=1` exibe banner verde de sucesso (envolvido em `<Suspense>` para Next 16)
- [x] Gate check passes: `cd frontend && npm run lint && npm run build`

**Tests**: none
**Gate**: build

**Commit**: `feat(web): add conditional forgot password link and reset banner on login`

---

### T11: Criar página `/forgot-password`

**What**: Criar `frontend/src/app/forgot-password/page.tsx` seguindo o visual de `/login` com estado de indisponibilidade, envio de e-mail, mensagem neutra e contador visual de cooldown de 60 segundos.
**Where**: `frontend/src/app/forgot-password/page.tsx`
**Depends on**: T10
**Reuses**: `apiRequest`, `getAuthStatus`, `APP_VERSION`
**Requirement**: PWD-06

**Tools**:

- MCP: NONE
- Skill: NONE

**Done when**:

- [x] Checa `passwordResetEnabled` e exibe estado amigável quando indisponível
- [x] Submete `POST /auth/forgot-password` com e-mail, exibe confirmação neutra e contagem regressiva de 60s
- [x] Inclui link de retorno para `/login`, versão `v{APP_VERSION}` e link `/privacy`
- [x] Gate check passes: `cd frontend && npm run lint && npm run build`

**Tests**: none
**Gate**: build

**Commit**: `feat(web): add forgot password page with cooldown countdown`

---

### T12: Criar página `/reset-password`

**What**: Criar `frontend/src/app/reset-password/page.tsx` com `<Suspense>`, validação via `POST /auth/reset-password/validate`, limpeza imediata de `?token=` via `window.history.replaceState`, checklist em tempo real das 8 regras e redirecionamento para `/login?passwordReset=1`.
**Where**: `frontend/src/app/reset-password/page.tsx`
**Depends on**: T11
**Reuses**: `evaluatePasswordRules` em `frontend/src/lib/password-rules.ts`, `apiRequest`, `APP_VERSION`
**Requirement**: PWD-12

**Tools**:

- MCP: NONE
- Skill: NONE

**Done when**:

- [x] Lê `token` via `useSearchParams()` dentro de `<Suspense>` e limpa a barra de endereço com `window.history.replaceState({}, '', '/reset-password')`
- [x] Valida token via `POST /auth/reset-password/validate`; exibe tela de link inválido/expirado com link para `/forgot-password` quando inválido
- [x] Exibe checklist em tempo real das 8 regras e validação de confirmação de senha
- [x] Ao concluir `POST /auth/reset-password`, redireciona para `/login?passwordReset=1` sem auto-login
- [x] Gate check passes: `cd frontend && npm run lint && npm run build`

**Tests**: none
**Gate**: build

**Commit**: `feat(web): add reset password page with token validation and checklist`

---

### T13: Atualizar documentação de segredos e `.specs/STATE.md`

**What**: Documentar governança/rotação de `RESEND_API_KEY` em `docs/SECURITY_SECRETS_GUIDE.md` e registrar `AD-036` e status em `.specs/STATE.md`.
**Where**: `docs/SECURITY_SECRETS_GUIDE.md`
**Depends on**: T12
**Reuses**: Estrutura existente de `docs/SECURITY_SECRETS_GUIDE.md` e `.specs/STATE.md`
**Requirement**: MAIL-01, PWD-10

**Tools**:

- MCP: NONE
- Skill: NONE

**Done when**:

- [x] `docs/SECURITY_SECRETS_GUIDE.md` documenta criação restrita (`sending_access`), rotação e variáveis de e-mail
- [x] `.specs/STATE.md` contém `AD-036` e snapshot atualizado
- [x] Gate check passes: backend (`npx prisma validate && npm run build && npm test`) e frontend (`npm run lint && npm run build`)

**Tests**: none
**Gate**: build

**Commit**: `docs(security): document resend api key governance and record AD-036`

---

## Phase Execution Map

```
Phase 1 → Phase 2 → Phase 3 → Phase 4

Phase 1:  T1 → T2 → T3 → T4 → T5
Phase 2:  T5 → T6 → T7 → T8 → T9 → T10
Phase 3:  T10 → T11 → T12 → T13
Phase 4:  T13
```

---

## Task Granularity Check

| Task | Scope | Status |
| --- | --- | --- |
| T1: Resend SDK & env config | Config + 1 dep | ✅ Granular |
| T2: Mail types & templates | Cohesive template module + spec | ✅ Granular |
| T3: Resend & Console providers | Provider layer + spec | ✅ Granular |
| T4: MailService & MailModule | Service + global wiring + spec | ✅ Granular |
| T5: Prisma schema update | Schema only | ✅ Granular |
| T6: tokenVersion & sanitizer | Session invalidation cross-cut + specs | ✅ Granular |
| T7: DTOs & PasswordResetService | 1 domain service + DTOs + specs | ✅ Granular |
| T8: AuthController & AuthModule | HTTP routes + throttle + specs | ✅ Granular |
| T9: LGPD purge update | 1 script + spec | ✅ Granular |
| T10: api.ts & /login updates | Auth status & banner | ✅ Granular |
| T11: /forgot-password page | 1 page | ✅ Granular |
| T12: /reset-password page | 1 page | ✅ Granular |
| T13: Security docs & STATE.md | Docs only | ✅ Granular |

---

## Diagram-Definition Cross-Check

| Task | Depends On (task body) | Diagram Shows | Status |
| --- | --- | --- | --- |
| T1 | None | start of Phase 1 | ✅ Match |
| T2 | T1 | T1 → T2 | ✅ Match |
| T3 | T2 | T2 → T3 | ✅ Match |
| T4 | T3 | T3 → T4 | ✅ Match |
| T5 | T4 | Phase 1 → Phase 2, start of Phase 2 | ✅ Match |
| T6 | T5 | T5 → T6 | ✅ Match |
| T7 | T6 | T6 → T7 | ✅ Match |
| T8 | T7 | T7 → T8 | ✅ Match |
| T9 | T8 | T8 → T9 | ✅ Match |
| T10 | T9 | Phase 2 → Phase 3, start of Phase 3 | ✅ Match |
| T11 | T10 | T10 → T11 | ✅ Match |
| T12 | T11 | T11 → T12 | ✅ Match |
| T13 | T12 | Phase 3 → Phase 4, start of Phase 4 | ✅ Match |

---

## Test Co-location Validation

| Task | Code Layer Created/Modified | Matrix Requires | Task Says | Status |
| --- | --- | --- | --- | --- |
| T1: Resend SDK & env config | Config / deps | none | none | ✅ OK |
| T2: Mail types & templates | Mail Templates | unit | unit | ✅ OK |
| T3: Resend & Console providers | Mail Provider | unit | unit | ✅ OK |
| T4: MailService & MailModule | Mail Service | unit | unit | ✅ OK |
| T5: Prisma schema update | Schema | none | none | ✅ OK |
| T6: tokenVersion & sanitizer | Auth / Users / Sanitizer | unit | unit | ✅ OK |
| T7: DTOs & PasswordResetService | Domain Service / DTOs | unit | unit | ✅ OK |
| T8: AuthController & AuthModule | Controller / Throttler | unit | unit | ✅ OK |
| T9: LGPD purge update | LGPD Purge Script | unit | unit | ✅ OK |
| T10: api.ts & /login updates | Frontend Pages | none | none | ✅ OK |
| T11: /forgot-password page | Frontend Pages | none | none | ✅ OK |
| T12: /reset-password page | Frontend Pages | none | none | ✅ OK |
| T13: Security docs & STATE.md | Docs | none | none | ✅ OK |
