# Adequação à LGPD Specification

## Problem Statement

O Sistema Financeiro Pessoal e Familiar armazena dados pessoais e financeiros compartilhados entre integrantes de famílias sem mecanismos formais de transparência, consentimento e exercício dos direitos do titular previstos na LGPD (Lei nº 13.709/2018). Além disso, há uma brecha de autorização na consulta individual de logs sem `userId`, dados pessoais em texto claro nos payloads de auditoria e adição direta de membros em grupos familiares sem aceite prévio.

## Goals

- [x] Garantir privacidade e controle de acesso nos logs de auditoria, bloqueando leitura de logs órfãos e mascarando PII (`email`, credenciais, `notes` e dados pessoais em `/auth` e `/users`).
- [x] Disponibilizar política de privacidade pública (`/privacy`) com registro de aceite no cadastro (`privacyAcceptedAt`) e fluxo de autoatendimento dos direitos do titular (Art. 18) em `/account`.
- [x] Exigir consentimento explícito na entrada de grupos familiares (`FamilyInvitation`), permitir saída voluntária de membros e possibilitar transferência de titularidade ou encerramento de grupos solo.
- [x] Disponibilizar rotina configurável de retenção e expurgo (`npm run lgpd:purge`) e documentação de governança (ROPA simplificado e resposta a incidentes).

## Out of Scope

Explicitly excluded. Documented to prevent scope creep.

| Feature | Reason |
| ------- | ------ |
| Fluxo de reaceite versionado com bloqueio de tela | Escopo aprovado é instância privada/familiar enxuta |
| Banner de cookies de marketing / analytics | O sistema utiliza exclusivamente cookies essenciais de sessão (`AD-027`) |
| Migração de autenticação para cookies `HttpOnly` no servidor | Alteraria a arquitetura atual de sessão (`AD-027`) sem exigência imediata |
| Envio de e-mails transacionais via SMTP | Sistema não possui servidor SMTP configurado; convites operam in-app |
| Período de carência (30 dias) na exclusão de conta | Usuário optou por anonimização e eliminação imediatas na confirmação |

---

## Assumptions & Open Questions

Every ambiguity is resolved or recorded here - nothing is left silently unclear.

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --------------------- | -------------- | --------- | ---------- |
| Escopo de conformidade LGPD | Instância privada/familiar enxuta (sem reaceite versionado) | Escolhido pelo usuário durante especificação | y |
| Estratégia de exclusão de conta (Art. 18, VI) | Anonimização tombstone do `User` + deleção física de dados estritamente pessoais + preservação de histórico familiar | Evita quebra contábil de famílias compartilhadas e impede `ON DELETE CASCADE` indesejado | y |
| Entrada e saída de grupos familiares | Convite pendente com aceite explícito (`FamilyInvitation`) + saída voluntária de não-`OWNER` | Impede exposição de dados sem consentimento prévio | y |
| `POST /families/:id/members` legado | Delega internamente para `inviteMember` gerando convite `PENDING` | Evita rota paralela que burle o consentimento familiar | y |
| Identificação do Controlador e Encarregado (DPO) | Variáveis de ambiente opcionais (`LGPD_CONTROLLER_NAME`, `LGPD_DPO_NAME`, `LGPD_DPO_EMAIL`) com fallback padrão | Permite configurar responsável em cada instância sem código fixo | y |

**Open questions:** none - all resolved or logged above (required before the spec is confirmed).

---

## User Stories

### P1: Privacidade nos Logs, Retenção e Correção de Brecha ⭐ MVP

**User Story**: As a usuário do sistema, I want que meus dados pessoais sejam mascarados na auditoria, protegidos contra acesso indevido e submetidos a retenção configurável so that meu sigilo financeiro e privacidade estejam protegidos conforme a LGPD.

**Why P1**: Fecha vulnerabilidade de exposição de logs sem `userId` e impede vazamento contínuo de PII em `audit_logs`.

**Acceptance Criteria**:

1. IF a user requests `GET /audit-logs/:id` for a log entry where `familyId` is null and `userId` is null or differs from the requester THEN the system SHALL return `HTTP 403 Forbidden`.
2. WHEN a mutative request is recorded by `AuditLogInterceptor` THEN the system SHALL mask every `email` key as `u***@domain`, redact `notes` and password confirmation keys (`currentPassword`, `newPassword`, `confirmPassword`), and redact `name` and `avatarUrl` on `/auth` and `/users` endpoints.
3. WHEN `npm run lgpd:purge` executes THEN the system SHALL anonymize `ipAddress`, `userAgent`, `oldData`, and `newData` on `AuditLog` entries older than `LGPD_AUDIT_RETENTION_DAYS` (default 180), delete expired `RevokedToken` rows, and physically purge soft-deleted records older than `LGPD_SOFT_DELETE_RETENTION_DAYS` (default 90) without active dependent references.

**Independent Test**: Consultar log sem `userId` recebendo `403`, disparar mutação em `/auth/register` e `/transactions` verificando mascaramento no `AuditLog`, e executar `runLgpdPurge` verificando contadores de limpeza.

---

### P1: Transparência Pública e Aceite no Cadastro ⭐ MVP

**User Story**: As a novo usuário, I want ler a Política de Privacidade antes de criar minha conta e registrar meu aceite so that eu tenha ciência clara sobre o tratamento dos meus dados.

**Why P1**: Atende aos princípios de transparência, finalidade e registro de aceite da LGPD (Arts. 6º e 9º).

**Acceptance Criteria**:

1. The system SHALL serve the `/privacy` page and `GET /auth/privacy-info` publicly without requiring authentication or redirecting unauthenticated visitors to `/login`.
2. WHEN a visitor submits `POST /auth/register` without `acceptedPrivacyPolicy: true` THEN the system SHALL reject the request with `HTTP 400 Bad Request`.
3. WHEN a visitor registers with `acceptedPrivacyPolicy: true` THEN the system SHALL persist `privacyAcceptedAt` with the current UTC timestamp on the created `User` record.

**Independent Test**: Acessar `/privacy` deslogado, tentar registrar sem marcar o checkbox de privacidade (falha `400`), registrar com o checkbox marcado e verificar `privacyAcceptedAt` preenchido.

---

### P1: Direitos do Titular — Retificação, Acesso e Portabilidade (`/account`) ⭐ MVP

**User Story**: As a titular autenticado, I want visualizar e editar meus dados cadastrais, alterar minha senha, consultar meus logs e exportar todos os meus dados em JSON so that eu possa exercer meus direitos do Art. 18 da LGPD de forma autônoma.

**Why P1**: Entrega acesso, confirmação, retificação e portabilidade dos dados do titular.

**Acceptance Criteria**:

1. WHEN an authenticated user calls `GET /users/me` THEN the system SHALL return the active user's profile (`id`, `name`, `email`, `avatarUrl`, `createdAt`, `updatedAt`, `privacyAcceptedAt`, `memberships`) without `passwordHash`.
2. WHEN an authenticated user calls `PATCH /users/me` with valid `name` or `avatarUrl` THEN the system SHALL update `User` and synchronize linked `Person` records within a database transaction.
3. IF an authenticated user calls `PATCH /users/me` changing `email` without providing a valid `currentPassword` THEN the system SHALL reject the request with `HTTP 400` or `HTTP 401`, and IF the new email belongs to another user THEN the system SHALL return `HTTP 409 Conflict`.
4. WHEN an authenticated user calls `PATCH /users/me/password` with valid `currentPassword` and a `newPassword` meeting the 8-rule password policy (`AD-025`) THEN the system SHALL update `passwordHash` and revoke the active JWT token in `TokenBlacklistService`.
5. WHEN an authenticated user calls `GET /users/me/export` THEN the system SHALL return a JSON bundle containing the user's profile (without `passwordHash`), family memberships, invitations, personal records (`familyId: null`), own shared-family contributions (excluding other users' private transactions), and own audit logs.

**Independent Test**: Acessar `/account`, editar nome e confirmar reflexo em `AppShell` e `Person`, tentar alterar e-mail sem senha, alterar senha confirmando revogação do token antigo e baixar `meus-dados-lgpd.json`.

---

### P1: Encerramento e Anonimização de Conta (`DELETE /users/me`) ⭐ MVP

**User Story**: As a titular autenticado, I want encerrar minha conta permanentemente eliminando meus dados pessoais sem corromper o histórico financeiro compartilhado com minha família so that meu direito à eliminação (Art. 18, VI) seja atendido com integridade contábil.

**Why P1**: Cumpre o direito de eliminação/anonimização preservando a consistência dos grupos familiares existentes.

**Acceptance Criteria**:

1. IF a user is `OWNER` of any family that has at least one other member and calls `DELETE /users/me` THEN the system SHALL reject the request with `HTTP 409 Conflict` listing the blocking families.
2. IF a user calls `DELETE /users/me` with an invalid `password` or `confirmationText` different from `'EXCLUIR'` THEN the system SHALL reject the request with `HTTP 401` or `HTTP 400` without modifying data.
3. WHEN an eligible user calls `DELETE /users/me` with valid credentials THEN the system SHALL inside a single transaction delete solo owned families and all strictly personal records (`familyId: null`), sanitize own shared-family private transactions (`isPrivate: true`), unlink and anonymize linked `Person` records to `'Usuário excluído'`, anonymize own `AuditLog` PII, mark `User` as anonymized (`name: 'Usuário excluído'`, `email: 'deleted_<id>@anonymized.local'`, `anonymizedAt`), and revoke the current JWT.
4. WHILE a `User` has a non-null `anonymizedAt` timestamp THEN the system SHALL reject login attempts and JWT authentication via `JwtStrategy.validate` with `HTTP 401 Unauthorized`.

**Independent Test**: Tentar excluir conta sendo `OWNER` com membros (`409`), transferir titularidade, excluir conta com senha + `EXCLUIR`, confirmar login rejeitado (`401`), tokens existentes bloqueados e lançamentos familiares preservados sob `"Usuário excluído"`.

---

### P2: Consentimento em Grupos Familiares, Saída Voluntária e Titularidade

**User Story**: As a integrante de grupo familiar, I want aceitar ou recusar convites antes de entrar em uma família, sair voluntariamente quando quiser e transferir a titularidade caso seja proprietário so that nenhum dado meu seja exposto ou mantido vinculado contra a minha vontade.

**Why P2**: Fecha a lacuna de consentimento no compartilhamento familiar e viabiliza a saída e exclusão de conta do proprietário.

**Acceptance Criteria**:

1. WHEN an `OWNER` or `ADMIN` invites an email via `POST /families/:id/invitations` (or legacy `POST /families/:id/members`) THEN the system SHALL create a `FamilyInvitation` with status `PENDING` without immediately inserting a `FamilyMember`, rejecting `OWNER` role with `HTTP 400` and returning a uniform error message if the target email does not exist, is anonymized, is already a member, or already has a `PENDING` invitation.
2. WHEN the invited user calls `POST /families/invitations/:invitationId/accept` THEN the system SHALL update the invitation to `ACCEPTED` and atomically create the `FamilyMember` and linked `Person` record inside a transaction, and WHEN calling `decline` THEN the system SHALL update status to `DECLINED`.
3. WHEN a non-`OWNER` member calls `POST /families/:id/leave` THEN the system SHALL remove their `FamilyMember` row and unlink `Person.userId` while preserving historical transactions, and IF the requester is `OWNER` THEN the system SHALL return `HTTP 400 Bad Request`.
4. WHEN the `OWNER` calls `PATCH /families/:id/transfer-ownership` targeting an existing family member THEN the system SHALL transfer `Family.ownerId`, promote the target member to `OWNER`, and demote the previous owner to `ADMIN` atomically, and WHEN calling `DELETE /families/:id` on a solo family THEN the system SHALL delete the family and its data atomically (or return `HTTP 409 Conflict` if other members exist).

**Independent Test**: Convidar usuário B (não vira membro até aceitar), aceitar como B, sair do grupo como B, transferir titularidade do `OWNER` para B e excluir grupo solo.

---

### P2: Governança e Documentação LGPD

**User Story**: As a administrador da instância, I want contar com documentação de governança (ROPA, retenção e resposta a incidentes) e variáveis de ambiente claras so that a operação do sistema mantenha conformidade prática com a LGPD.

**Why P2**: Documenta as obrigações organizacionais complementares (Arts. 37 e 48) sem adicionar complexidade de runtime.

**Acceptance Criteria**:

1. The system SHALL document optional LGPD environment variables (`LGPD_CONTROLLER_NAME`, `LGPD_DPO_NAME`, `LGPD_DPO_EMAIL`, `LGPD_AUDIT_RETENTION_DAYS`, `LGPD_SOFT_DELETE_RETENTION_DAYS`) in `.env.example` and maintain `docs/LGPD_GOVERNANCA.md` covering ROPA (Art. 37), retention purge scheduling, and incident response (Art. 48).

**Independent Test**: Verificar presença e conteúdo completo de `docs/LGPD_GOVERNANCA.md` e `.env.example`.

---

## Edge Cases

- IF a user submits `PATCH /users/me` with the exact same email (case-insensitive) THEN the system SHALL allow updating `name` or `avatarUrl` without requiring `currentPassword`.
- IF a user with `anonymizedAt` set attempts to access any protected route using a previously issued non-blacklisted JWT THEN the system SHALL reject with `HTTP 401 Unauthorized`.
- IF an `OWNER` or `ADMIN` cancels a `PENDING` invitation via `DELETE /families/:id/invitations/:invitationId` THEN the system SHALL mark it `CANCELLED` and reject subsequent accept/decline attempts with `HTTP 400 Bad Request`.
- IF a `User` creates personal categories, accounts, credit cards, goals, recurrences, budgets, or transactions and then deletes their account THEN the system SHALL delete those personal records in topological dependency order without failing on `onDelete: Restrict` foreign keys.
- IF `runLgpdPurge` encounters a soft-deleted `Account` or `Category` that is still referenced by active (`deletedAt: null`) records THEN the system SHALL skip deleting that parent record so active financial data remains intact.

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| -------------- | ----- | ----- | ------ |
| LGPD-01 | P1: Privacidade nos Logs, Retenção e Correção de Brecha | Phase 1 | Verified |
| LGPD-02 | P1: Privacidade nos Logs, Retenção e Correção de Brecha | Phase 1 | Verified |
| LGPD-03 | P1: Privacidade nos Logs, Retenção e Correção de Brecha | Phase 1 | Verified |
| LGPD-04 | P1: Transparência Pública e Aceite no Cadastro | Phase 2 | Verified |
| LGPD-05 | P1: Transparência Pública e Aceite no Cadastro | Phase 2 | Verified |
| LGPD-06 | P1: Direitos do Titular — Retificação, Acesso e Portabilidade | Phase 3 | Verified |
| LGPD-07 | P1: Direitos do Titular — Retificação, Acesso e Portabilidade | Phase 3 | Verified |
| LGPD-08 | P1: Direitos do Titular — Retificação, Acesso e Portabilidade | Phase 3 | Verified |
| LGPD-09 | P1: Direitos do Titular — Retificação, Acesso e Portabilidade | Phase 3 | Verified |
| LGPD-10 | P1: Encerramento e Anonimização de Conta | Phase 3 | Verified |
| LGPD-11 | P1: Encerramento e Anonimização de Conta | Phase 3 | Verified |
| LGPD-12 | P2: Consentimento em Grupos Familiares, Saída Voluntária e Titularidade | Phase 4 | Verified |
| LGPD-13 | P2: Consentimento em Grupos Familiares, Saída Voluntária e Titularidade | Phase 4 | Verified |
| LGPD-14 | P2: Consentimento em Grupos Familiares, Saída Voluntária e Titularidade | Phase 4 | Verified |
| LGPD-15 | P2: Consentimento em Grupos Familiares, Saída Voluntária e Titularidade | Phase 4 | Verified |
| LGPD-16 | P2: Governança e Documentação LGPD | Phase 5 | Verified |

**ID format:** `LGPD-[NUMBER]`

**Status values:** Pending → In Design → In Tasks → Implementing → Verified

**Coverage:** 16 total, 16 mapped to tasks, 0 unmapped

---

## Success Criteria

- [x] `GET /audit-logs/:id` bloqueia logs sem `userId` (`403`) e payloads gravados mascaram e-mails, notas e PII em `/auth` e `/users`.
- [x] `/privacy` acessível sem autenticação e `POST /auth/register` exige aceite e grava `privacyAcceptedAt`.
- [x] `/account` permite editar perfil, trocar senha (revogando token), baixar JSON completo de portabilidade, visualizar logs próprios e encerrar conta com anonimização familiar íntegra.
- [x] `/family` opera via convites explícitos, permite saída voluntária, transferência de titularidade e exclusão de grupo solo.
- [x] `npm test`, `npm run build` (backend) e `npm run lint && npm run build` (frontend) passam 100% com aprovação do Verifier independente.
