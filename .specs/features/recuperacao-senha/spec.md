# Recuperação de Senha e Módulo de E-mail Reutilizável Specification

## Problem Statement

O sistema Financeiro Familiar não possui infraestrutura de envio de e-mails nem fluxo de recuperação de senha para usuários que esquecem suas credenciais. Esta especificação define um módulo de e-mail desacoplado e reutilizável (`MailModule`) baseado no SDK oficial do Resend (com suporte a modo console em desenvolvimento e degradação graciosa sem chave) e o fluxo completo de recuperação de senha via link seguro de uso único.

## Goals

- [ ] Entregar um `MailModule` global e reutilizável capaz de enviar e-mails HTML + texto puro via Resend com `idempotencyKey`, retry controlado e mascaramento de PII em logs, pronto para futuras funcionalidades.
- [ ] Permitir que usuários recuperem acesso à conta por link único de 256 bits (hash SHA-256, expiração de 30 minutos, cooldown de 60 segundos), invalidando sessões JWT antigas sem derrubar tokens MCP (`McpApiKey`).
- [ ] Garantir postura de segurança e LGPD: anti-enumeração de e-mails, rate limit estrito, limpeza do token na URL do navegador, sanitização em `AuditLog`, remoção na anonimização e expurgo automático em `lgpd-purge.ts`.

## Out of Scope

Explicitly excluded. Documented to prevent scope creep.

| Feature | Reason |
| --- | --- |
| Envio de e-mails para outras funcionalidades (convites familiares, alertas de fatura/orçamento, boas-vindas) | Apenas a infraestrutura reutilizável (`MailModule`) entra neste ciclo; os disparos específicos serão features futuras |
| Fila assíncrona com Redis/BullMQ | Inadequado para o porte atual da instância; envio direto com retry controlado atende ao fluxo síncrono de recuperação |
| Webhooks do Resend (bounce/delivery/complaint) | Fora do MVP; entregabilidade será verificada manualmente e via Deliverability Insights |
| Templates gerenciados no painel do Resend | Decisão do usuário: templates HTML + texto puro mantidos no código do backend |
| Tabela dedicada `email_logs` no PostgreSQL | Decisão do usuário: logs estruturados do NestJS (`maskEmail` + `resendId`) e `AuditLog` existente são suficientes |
| Auto-login após redefinição de senha | Decisão do usuário: redirecionar para `/login?passwordReset=1` preservando política de sessão (`AD-027`) |
| Revogação de tokens MCP (`McpApiKey`) na redefinição de senha | Decisão do usuário: tokens MCP permanecem ativos após troca/redefinição de senha |

---

## Assumptions & Open Questions

Every ambiguity is resolved or recorded here - nothing is left silently unclear.

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Domínio e remetente de envio | `mail.italoaraujo.dev` (`verified`, `sa-east-1`), remetente `Financeiro Familiar <nao-responda@mail.italoaraujo.dev>` | Definido pelo usuário e já verificado no Resend | y |
| Mecanismo de recuperação | Link único `/reset-password?token=<64 hex>` (256 bits) armazenado apenas como hash SHA-256 | Maior entropia e UX de 1 clique; confirmado pelo usuário | y |
| Expiração do token e cooldown por conta | Expiração de 30 minutos; cooldown de 60 segundos validado no servidor | Confirmado pelo usuário no alinhamento | y |
| Invalidar sessões antigas | Incrementar `User.tokenVersion` na redefinição por e-mail e na troca em `/account`, mantendo `McpApiKey` ativos | Confirmado pelo usuário; mantém retrocompatibilidade com JWTs sem `tokenVersion` (`?? 0`) | y |
| Templates de e-mail | HTML responsivo + texto puro no código do backend: (1) recuperação e (2) confirmação pós-troca | Confirmado pelo usuário no alinhamento | y |
| Comportamento sem `RESEND_API_KEY` | `GET /auth/status` expõe `passwordResetEnabled`; sem chave oculta link no `/login` e retorna HTTP `503`; em `APP_ENV=development` aceita `MAIL_DRIVER=console` | Confirmado pelo usuário para suportar dev e instâncias self-hosted | y |
| Pós-redefinição e logs | Redirecionar para `/login?passwordReset=1`; sem tabela `email_logs` | Confirmado pelo usuário e alinhado a `AD-027` | y |
| Método HTTP para validação do token | `POST /auth/reset-password/validate` (token no body JSON) | Evita exposição do token bruto em query string, histórico de proxy e `AuditLog.endpoint` | y |
| URL base dos links nos e-mails | `FRONTEND_URL` com fallback para a primeira origem válida de `ALLOWED_ORIGINS` ou `http://localhost:3000` | Permite deployment em domínio próprio sem hardcode | y |
| Mensagem neutra de solicitação | `"Se o e-mail informado estiver cadastrado, você receberá um link para redefinir sua senha em instantes."` | Anti-enumeração estrita alinhada a `AD-018` | y |

**Open questions:** none - all resolved or logged above.

---

## Implicit-Requirement Dimensions Sweep

| Dimension | Resolution |
| --- | --- |
| Input validation & bounds | Coberto por `PWD-01`, `PWD-05`, `PWD-07`, `PWD-08`: DTOs com `@IsEmail`, `@IsString`, `@IsNotEmpty`, `@MaxLength` (`AD-023`) e política de 8 regras (`AD-025`) |
| Failure / partial-failure states | Coberto por `MAIL-03`, `MAIL-04`, `PWD-03`, `PWD-09`, `PWD-11`: falha no envio de recuperação retorna resposta neutra e loga erro; falha no e-mail de confirmação pós-troca não desfaz a transação |
| Idempotency / retry / duplicate handling | Coberto por `MAIL-02`, `MAIL-03`, `PWD-02`: `idempotencyKey` em todo envio; retry com backoff exponencial (até 3 tentativas) apenas em erro de rede, `5xx` e `429` (respeitando `retry-after`); sem retry em outros `4xx` |
| Auth boundaries & rate limits | Coberto por `PWD-01`, `PWD-06`, `PWD-12`: `@Throttle` de 5 req/min em `forgot-password` e `reset-password`, 10 req/min em `reset-password/validate`; `GET /auth/status` público; invalidação via `tokenVersion` |
| Concurrency / ordering | Coberto por `PWD-09`: consumo atômico via `updateMany` com `where: { id, usedAt: null, expiresAt: { gt: now } }` checando `count === 1` dentro de `prisma.$transaction` |
| Data lifecycle / expiry | Coberto por `PWD-02`, `PWD-10`: TTL de 30 minutos, uso único, remoção na anonimização de conta e expurgo em `lgpd-purge.ts` |
| Observability | Coberto por `MAIL-04`, `MAIL-06`: logs estruturados do NestJS com `maskEmail`, `driver` e `resendId`; sanitização de `resettoken` em `AuditLog` |
| External-dependency failure | Coberto por `MAIL-03`, `MAIL-05`, `PWD-03`: degradação para `HTTP 503` sem configuração; timeout/erro do Resend tratado sem derrubar a API |
| State-transition integrity | Coberto por `PWD-02`, `PWD-08`, `PWD-09`: senha fraca ou igual à atual não consome token; token usado/expirado/substituído nunca pode ser reutilizado |

---

## User Stories

### P1: Infraestrutura Reutilizável de E-mail (`MailModule`) ⭐ MVP

**User Story**: Como desenvolvedor do sistema, eu quero um `MailModule` global e desacoplado com driver Resend e driver console de desenvolvimento para que a recuperação de senha e futuras funcionalidades enviem e-mails com segurança e resiliência.

**Why P1**: Base obrigatória para envio dos e-mails de recuperação e confirmação de senha, e requisito explícito para reutilização futura.

**Acceptance Criteria** (each line is one EARS pattern):

1. `MAIL-01` — The system SHALL resolve the active mail driver as `'resend'` when `MAIL_DRIVER` is `'resend'` or `'auto'` and `RESEND_API_KEY` is non-empty, as `'console'` only when `APP_ENV` is `'development'` and `MAIL_DRIVER` is `'console'`, and as `'disabled'` in all other cases. <!-- ubiquitous -->
2. `MAIL-02` — WHEN `MailService.send` is called with the `'resend'` driver THEN the system SHALL invoke the official Resend SDK passing `from`, `to`, `subject`, `html`, `text`, and `{ idempotencyKey }` when provided, and SHALL return `{ id, driver: 'resend' }`. <!-- event-driven -->
3. `MAIL-03` — IF the Resend SDK returns an error with HTTP status `429`, `5xx`, or throws a network error THEN the system SHALL retry up to 3 total attempts with exponential backoff honoring `retry-after` when present, and IF it returns any other `4xx` error THEN the system SHALL abort immediately without retrying. <!-- unwanted-behavior -->
4. `MAIL-04` — The system SHALL mask recipient email addresses using `maskEmail` in all logs, SHALL log the returned message `id` and `driver` on success, and SHALL never log `RESEND_API_KEY`, raw reset tokens, or full email HTML bodies. <!-- ubiquitous -->
5. `MAIL-05` — WHERE `APP_ENV` is not `'development'` and `MAIL_DRIVER` is `'console'` the system SHALL treat the mail driver as `'disabled'` and `MailService.send` SHALL throw `ServiceUnavailableException`. <!-- optional-feature -->
6. `MAIL-06` — The system SHALL render HTML templates through a shared layout helper (`renderBaseEmailLayout`) that escapes all dynamic user-supplied strings with `escapeHtml` and always produces a companion plain-text (`text`) body. <!-- ubiquitous -->

**Independent Test**: Executar `npm test -- mail-templates resend-mail.provider mail.service` validando seleção de driver, retry/no-retry, `idempotencyKey`, escape XSS e mascaramento de logs.

---

### P1: Solicitação de Recuperação de Senha ⭐ MVP

**User Story**: Como usuário que esqueceu a senha, eu quero solicitar um link de recuperação por e-mail a partir da tela de login para redefinir meu acesso com segurança.

**Why P1**: Fluxo principal de entrada da recuperação de senha.

**Acceptance Criteria**:

1. `PWD-01` — WHEN a client calls `GET /auth/status` THEN the system SHALL return `{ registrationEnabled, passwordResetEnabled }`, where `passwordResetEnabled` reflects `MailService.isEnabled()`. <!-- event-driven -->
2. `PWD-02` — WHEN `POST /auth/forgot-password` is called for an active non-anonymized user outside the 60-second cooldown THEN the system SHALL generate a 256-bit cryptographically random token, persist only its SHA-256 hash with `expiresAt = now + 30 minutes`, invalidate prior unused tokens for that user, and send the password reset email using `idempotencyKey = "password-reset/<tokenId>"`. <!-- event-driven -->
3. `PWD-03` — IF `POST /auth/forgot-password` is called for an unknown email, an anonymized account (`anonymizedAt != null`), a user within the 60-second cooldown, or a transient mail provider failure THEN the system SHALL return HTTP `200` with the exact neutral message `"Se o e-mail informado estiver cadastrado, você receberá um link para redefinir sua senha em instantes."`. <!-- unwanted-behavior -->
4. `PWD-04` — IF `passwordResetEnabled` is `false` THEN the system SHALL respond with HTTP `503` on `POST /auth/forgot-password`, `POST /auth/reset-password/validate`, and `POST /auth/reset-password`. <!-- unwanted-behavior -->
5. `PWD-05` — The system SHALL enforce `@Throttle({ default: { limit: 5, ttl: 60000 } })` on `POST /auth/forgot-password` and `POST /auth/reset-password`, and `@Throttle({ default: { limit: 10, ttl: 60000 } })` on `POST /auth/reset-password/validate`, while enforcing `@MaxLength` bounds on all DTO fields (`email <= 150`, `token <= 256`, `newPassword <= 128`). <!-- ubiquitous -->
6. `PWD-06` — WHERE `passwordResetEnabled` is `true` the `/login` page SHALL display the `"Esqueci minha senha"` link navigating to `/forgot-password`, and `/forgot-password` SHALL display the neutral confirmation message with a 60-second resend countdown after submission. <!-- optional-feature -->

**Independent Test**: Chamar `GET /auth/status` e `POST /auth/forgot-password` com chave ativa e ausente; verificar `200` neutro, criação do hash SHA-256, bloqueio por cooldown de 60s e `503` quando desabilitado.

---

### P1: Validação de Token, Redefinição de Senha e Invalidação de Sessões ⭐ MVP

**User Story**: Como usuário com um link válido de recuperação, eu quero definir uma nova senha forte, invalidar sessões JWT antigas e receber confirmação por e-mail para retomar o acesso com segurança.

**Why P1**: Conclui a recuperação de acesso garantindo integridade atômica e proteção das sessões.

**Acceptance Criteria**:

1. `PWD-07` — WHEN `POST /auth/reset-password/validate` is called with a token THEN the system SHALL hash it with SHA-256 and return HTTP `200` `{ valid: true }` only when the token exists, `usedAt` is `null`, `expiresAt > now`, and the user is not anonymized; otherwise it SHALL return HTTP `200` `{ valid: false }`. <!-- event-driven -->
2. `PWD-08` — IF `POST /auth/reset-password` receives a `newPassword` that fails `evaluatePassword` (8 rules from `AD-025`) or matches the user's current password hash THEN the system SHALL throw `BadRequestException` (HTTP `400`) without marking the token as used. <!-- unwanted-behavior -->
3. `PWD-09` — WHEN `POST /auth/reset-password` succeeds THEN the system SHALL execute an atomic `prisma.$transaction` that consumes the token via `updateMany({ where: { id, usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now } })` verifying `count === 1`, marks other pending tokens for the user as used, updates `passwordHash`, increments `User.tokenVersion` by `1`, and leaves `McpApiKey` records untouched. <!-- event-driven -->
4. `PWD-10` — WHILE a user's `tokenVersion` differs from `payload.tokenVersion ?? 0` in a presented JWT THEN `JwtStrategy.validate` SHALL reject the request with HTTP `401 UnauthorizedException`, and `UsersService.changePassword` SHALL also increment `tokenVersion` by `1`; `UsersService.anonymizeAccount` and `lgpd-purge.ts` SHALL delete `PasswordResetToken` rows owned/expired/used accordingly, and `sanitizer.util.ts` SHALL redact `resettoken`. <!-- state-driven -->
5. `PWD-11` — WHEN the password reset transaction commits THEN the system SHALL attempt to send a password-changed confirmation email with `idempotencyKey = "password-changed/<tokenId>"` in a non-blocking `try/catch` block so that a provider error never rolls back or fails the HTTP `200` reset response. <!-- event-driven -->
6. `PWD-12` — WHEN the user opens `/reset-password?token=...` in the browser THEN the frontend SHALL validate the token via `POST /auth/reset-password/validate`, immediately remove `?token=...` from the address bar with `window.history.replaceState`, enforce the live 8-rule password checklist, and redirect to `/login?passwordReset=1` on success without auto-login. <!-- event-driven -->

**Independent Test**: Submeter token válido com senha fraca (recebe 400 e token continua válido), depois com senha forte (recebe 200, JWT antigo retorna 401, MCP key intacta, segunda submissão do mesmo token retorna 400, e-mail de confirmação disparado).

---

## Edge Cases

- IF two concurrent `POST /auth/reset-password` requests arrive with the same valid token THEN the system SHALL allow exactly one to commit (`count === 1`) and reject the second with `BadRequestException` (HTTP `400`).
- IF a user requests a second password reset after 60 seconds while the first token is still unused THEN the system SHALL mark the previous unused token as invalidated (`usedAt = now`) so only the latest link works.
- IF `POST /auth/reset-password` receives a malformed or expired token THEN the system SHALL return `BadRequestException` with `'Link de recuperação inválido ou expirado. Solicite um novo link.'`.
- IF `MAIL_FROM` is unset in the environment THEN the system SHALL default to `'Financeiro Familiar <nao-responda@mail.italoaraujo.dev>'`.
- IF `FRONTEND_URL` is unset in the environment THEN the system SHALL resolve the first origin from `ALLOWED_ORIGINS`, falling back to `'http://localhost:3000'`.
- IF the browser refreshes `/reset-password` without a token query parameter or after the link was rejected THEN the UI SHALL display an error state with a button linking back to `/forgot-password`.
- IF a user lands on `/login?passwordReset=1` THEN the `/login` page SHALL display a confirmation banner instructing the user to sign in with the new password.

---

## Requirement Traceability

Each requirement gets a unique ID for tracking across design, tasks, and validation.

| Requirement ID | Story | Phase | Status |
| --- | --- | --- | --- |
| MAIL-01 | P1: Infraestrutura Reutilizável de E-mail | Phase 1 | Verified |
| MAIL-02 | P1: Infraestrutura Reutilizável de E-mail | Phase 1 | Verified |
| MAIL-03 | P1: Infraestrutura Reutilizável de E-mail | Phase 1 | Verified |
| MAIL-04 | P1: Infraestrutura Reutilizável de E-mail | Phase 1 | Verified |
| MAIL-05 | P1: Infraestrutura Reutilizável de E-mail | Phase 1 | Verified |
| MAIL-06 | P1: Infraestrutura Reutilizável de E-mail | Phase 1 | Verified |
| PWD-01 | P1: Solicitação de Recuperação de Senha | Phase 2 | Verified |
| PWD-02 | P1: Solicitação de Recuperação de Senha | Phase 2 | Verified |
| PWD-03 | P1: Solicitação de Recuperação de Senha | Phase 2 | Verified |
| PWD-04 | P1: Solicitação de Recuperação de Senha | Phase 2 | Verified |
| PWD-05 | P1: Solicitação de Recuperação de Senha | Phase 2 | Verified |
| PWD-06 | P1: Solicitação de Recuperação de Senha | Phase 3 | Implementing |
| PWD-07 | P1: Validação, Redefinição e Sessões | Phase 2 | Verified |
| PWD-08 | P1: Validação, Redefinição e Sessões | Phase 2 | Verified |
| PWD-09 | P1: Validação, Redefinição e Sessões | Phase 2 | Verified |
| PWD-10 | P1: Validação, Redefinição e Sessões | Phase 2 | Verified |
| PWD-11 | P1: Validação, Redefinição e Sessões | Phase 2 | Verified |
| PWD-12 | P1: Validação, Redefinição e Sessões | Phase 3 | Implementing |

**ID format:** `[CATEGORY]-[NUMBER]` (`MAIL-01`..`MAIL-06`, `PWD-01`..`PWD-12`)

**Status values:** Pending → In Design → In Tasks → Implementing → Verified

**Coverage:** 18 total, 18 mapped to tasks, 0 unmapped

---

## Success Criteria

- [ ] `MailModule` global compilado, testado e pronto para ser injetado por qualquer módulo futuro.
- [ ] Todos os 18 requisitos (`MAIL-01`..`MAIL-06`, `PWD-01`..`PWD-12`) verificados com testes unitários automatizados e Verificador Independente em `PASS`.
- [ ] Backend (`prisma validate`, `npm run build`, `npm test`) e Frontend (`npm run lint`, `npm run build`) passam com 0 erros.
- [ ] Envio real via Resend com `mail.italoaraujo.dev` atinge status `delivered` e deduplicação por `idempotencyKey` é confirmada.
