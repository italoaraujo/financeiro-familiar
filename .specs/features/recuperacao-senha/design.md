# Recuperação de Senha e Módulo de E-mail Reutilizável Design

**Spec**: `.specs/features/recuperacao-senha/spec.md`
**Status**: Approved

---

## Architecture Overview

A arquitetura introduz um módulo global `MailModule` com padrão *Provider* (`ResendMailProvider` para produção e `ConsoleMailProvider` exclusivo para `APP_ENV=development`), permitindo que qualquer módulo futuro injete `MailService` sem acoplamento ao SDK do Resend. O fluxo de recuperação de senha vive no `AuthModule` através de um serviço coeso (`PasswordResetService`) respaldado pela tabela `password_reset_tokens` e pelo contador `User.tokenVersion` para invalidação instantânea de JWTs antigos.

```mermaid
graph TD
    A[Login / Forgot / Reset UI] --> B[AuthController]
    B --> C[PasswordResetService]
    C --> D[(PostgreSQL: password_reset_tokens + users)]
    C --> E[MailService @Global]
    E --> F[Templates HTML + Text]
    E --> G[ResendMailProvider]
    E --> H[ConsoleMailProvider]
    G --> I[Resend API - mail.italoaraujo.dev]
    J[JwtStrategy] --> D
```

---

## Code Reuse Analysis

### Existing Components to Leverage

| Component | Location | How to Use |
| --- | --- | --- |
| `evaluatePassword` | `backend/src/common/utils/password-rules.util.ts` | Validar as 8 regras de senha forte antes de consumir o token de recuperação |
| `maskEmail`, `sanitizePayload` | `backend/src/common/utils/sanitizer.util.ts` | Mascarar e-mails em logs de envio e adicionar `'resettoken'` em `SENSITIVE_KEYS` |
| `PrismaService` | `backend/src/prisma/prisma.service.ts` | Persistência de `PasswordResetToken` e transação ACID (`$transaction`) |
| `AuditLogInterceptor` | `backend/src/common/interceptors/audit-log.interceptor.ts` | Auditoria automática das rotas `POST /auth/forgot-password` e `POST /auth/reset-password*` |
| `evaluatePasswordRules` | `frontend/src/lib/password-rules.ts` | Checklist visual em tempo real das 8 regras em `/reset-password` |
| `apiRequest`, `getAuthStatus` | `frontend/src/lib/api.ts` | Estender `AuthStatusResponse` com `passwordResetEnabled` e bypass 401 em rotas públicas |
| `APP_VERSION` | `frontend/src/lib/version.ts` | Rodapé padronizado nas páginas `/forgot-password` e `/reset-password` |

### Integration Points

| System | Integration Method |
| --- | --- |
| `AppModule` | Registrar `MailModule` (`@Global()`) nos imports globais |
| `AuthModule` / `AuthController` | Expor `passwordResetEnabled` em `GET /auth/status` e 3 endpoints `POST` de recuperação |
| `UsersService` | Incrementar `tokenVersion` em `changePassword` e apagar `passwordResetToken` em `anonymizeAccount` |
| `JwtStrategy` | Comparar `(payload.tokenVersion ?? 0) === (user.tokenVersion ?? 0)` |
| `lgpd-purge.ts` | Excluir `PasswordResetToken` expirados ou já utilizados |
| `docker-compose.yml` / `.env.example` | Declarar e repassar `RESEND_API_KEY`, `MAIL_FROM`, `MAIL_DRIVER`, `FRONTEND_URL` |

---

## Components

### `MailModule` (`backend/src/modules/mail/`)

- **Purpose**: Fornecer envio reutilizável de e-mails com suporte a múltiplos drivers, templates seguros, `idempotencyKey` e retries resilientes.
- **Location**: `backend/src/modules/mail/`
- **Interfaces**:
  - `MailProvider.send(options: MailSendOptions): Promise<MailSendResult>`
  - `MailService.isEnabled(): boolean`
  - `MailService.getDriver(): MailDriver`
  - `MailService.send(options: MailSendOptions): Promise<MailSendResult>`
  - `MailService.sendPasswordResetEmail(params: { to: string; userName: string; resetUrl: string; expiresInMinutes: number; idempotencyKey: string }): Promise<MailSendResult>`
  - `MailService.sendPasswordChangedEmail(params: { to: string; userName: string; changedAt: Date; loginUrl: string; idempotencyKey: string }): Promise<MailSendResult>`
- **Dependencies**: `resend` SDK oficial, `Logger` do NestJS, `maskEmail`
- **Reuses**: `backend/src/common/utils/sanitizer.util.ts`

### `PasswordResetService` (`backend/src/modules/auth/password-reset.service.ts`)

- **Purpose**: Orquestrar geração, validação, consumo atômico de tokens de recuperação, cooldown de 60s e disparo de e-mails.
- **Location**: `backend/src/modules/auth/password-reset.service.ts`
- **Interfaces**:
  - `isEnabled(): boolean`
  - `requestPasswordReset(email: string, requestedIp?: string | null): Promise<{ message: string }>`
  - `validateResetToken(token: string): Promise<{ valid: boolean }>`
  - `resetPassword(token: string, newPassword: string): Promise<{ message: string }>`
- **Dependencies**: `PrismaService`, `MailService`, `UsersService`, `crypto`, `bcrypt`
- **Reuses**: `evaluatePassword`, `maskEmail`

### Frontend Auth Pages (`frontend/src/app/`)

- **Purpose**: Experiência completa de solicitação e redefinição de senha integrada ao design existente.
- **Location**: `frontend/src/app/login/page.tsx`, `frontend/src/app/forgot-password/page.tsx`, `frontend/src/app/reset-password/page.tsx`
- **Dependencies**: `apiRequest`, `getAuthStatus`, `evaluatePasswordRules`, `lucide-react`, `APP_VERSION`
- **Reuses**: Padrão visual de `login/page.tsx` e `register/page.tsx`

---

## Data Models

### `User` (modificação aditiva)

```prisma
tokenVersion        Int                  @default(0) @map("token_version")
passwordResetTokens PasswordResetToken[]
```

### `PasswordResetToken` (novo modelo)

```prisma
model PasswordResetToken {
  id          String    @id @default(uuid()) @db.Uuid
  userId      String    @map("user_id") @db.Uuid
  tokenHash   String    @unique @map("token_hash") @db.VarChar(64)
  expiresAt   DateTime  @map("expires_at") @db.Timestamptz
  usedAt      DateTime? @map("used_at") @db.Timestamptz
  requestedIp String?   @map("requested_ip") @db.VarChar(45)
  createdAt   DateTime  @default(now()) @map("created_at") @db.Timestamptz

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId, createdAt])
  @@index([expiresAt])
  @@map("password_reset_tokens")
}
```

**Relationships**: N:1 com `User` (`onDelete: Cascade`).

---

## Error Handling Strategy

| Error Scenario | Handling | User Impact |
| --- | --- | --- |
| `passwordResetEnabled === false` | Lança `ServiceUnavailableException` (`HTTP 503`) | Link oculto no `/login`; mensagem de funcionalidade indisponível em `/forgot-password` e `/reset-password` |
| E-mail inexistente, anonimizado ou em cooldown 60s | Retorna `HTTP 200` com mensagem neutra sem revelar estado | Evita enumeração de contas |
| Falha no Resend durante solicitação | Retry até 3x em rede/`5xx`/`429`, depois log mascarado e resposta `HTTP 200` neutra | Não vaza existência da conta nem erro interno |
| Senha fraca ou igual à atual em `resetPassword` | `BadRequestException` (`HTTP 400`) antes de consumir o token | Usuário corrige a senha usando o mesmo link |
| Token inválido, expirado ou já consumido (inclusive race condition) | `BadRequestException` (`HTTP 400`) com mensagem única | Tela amigável com botão para solicitar novo link |
| Falha no e-mail de confirmação pós-troca | Capturada em `try/catch` com log mascarado | Nova senha permanece salva e usuário segue para `/login?passwordReset=1` |

---

## Risks & Concerns

| Concern | Location (file:line) | Impact | Mitigation |
| --- | --- | --- | --- |
| Vazamento do token bruto em logs HTTP/AuditLog | `backend/src/common/interceptors/audit-log.interceptor.ts:58` | Token válido poderia aparecer em `audit_logs` | Validação via `POST` (body JSON), adição de `'resettoken'` em `SENSITIVE_KEYS` e limpeza imediata da URL via `replaceState` |
| Compatibilidade de `AuthController` em testes unitários existentes | `backend/test/unit/auth-security.spec.ts:179` | `new AuthController(mockAuthService, blacklistService)` quebraria se o 3º parâmetro for obrigatório | Marcar `passwordResetService` como `@Optional()` ou atualizar a instanciação em `auth-security.spec.ts` |
| `useSearchParams()` em Next.js 16 build standalone | `frontend/src/app/reset-password/page.tsx` | Falha no `next build` sem `<Suspense>` | Envolver o componente cliente que usa `useSearchParams()` em `<Suspense>` |
| Mocks Prisma em `users.service.spec.ts` | `backend/test/unit/users.service.spec.ts` | `anonymizeAccount` passa a chamar `passwordResetToken.deleteMany` | Atualizar mocks unitários em T6 e validar todos os testes |

---

## Tech Decisions (only non-obvious ones)

| Decision | Choice | Rationale |
| --- | --- | --- |
| Invalidação global de sessões JWT | `User.tokenVersion` (`Int @default(0)`) em vez de inserir todos os JWTs na blacklist | Não precisamos conhecer os JWTs ativos do usuário; `tokenVersion` revoga instantaneamente qualquer token anterior com O(1) e compatibilidade retroativa (`?? 0`) |
| Validação de token | `POST /auth/reset-password/validate` | Evita token bruto em URL/query strings registradas por proxies e `AuditLog.endpoint` |
| Retries no `ResendMailProvider` | Backoff exponencial até 3 tentativas somente para erro de rede, `5xx` e `429` (`retry-after`) | Conformidade direta com `resend.com/setup.md`, evitando amplificação de erros `4xx` definitivos |
| Chaves de idempotência | `password-reset/<tokenId>` e `password-changed/<tokenId>` | Previne e-mails duplicados em retries transitórios dentro da janela de 24h do Resend |

> **Project-level decision:** `AD-036` será registrada em `.specs/STATE.md` em T13 consolidando o `MailModule` reutilizável e a invalidação de sessões via `User.tokenVersion`.
