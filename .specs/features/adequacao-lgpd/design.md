# Adequação à LGPD Design

**Spec**: `.specs/features/adequacao-lgpd/spec.md`
**Status**: Approved

---

## Architecture Overview

A solução adiciona controles de privacidade em quatro camadas mantendo o padrão modular NestJS + Prisma no backend e App Router no frontend:

```mermaid
graph TD
    A[Frontend: /privacy, /register, /account, /family] --> B[AuthController / UsersController / FamiliesController / AuditLogsController]
    B --> C[AuthService / UsersService / FamiliesService / AuditLogsService]
    C --> D[PrismaService + PostgreSQL]
    B --> E[AuditLogInterceptor + sanitizePayload]
    E --> D
```

---

## Code Reuse Analysis

### Existing Components to Leverage

| Component | Location | How to Use |
| --------- | -------- | ---------- |
| Regras de senha forte | `backend/src/common/utils/password-rules.util.ts` | Reutilizar `evaluatePassword` / regexes em `ChangePasswordDto` e `UsersService.changePassword` |
| Checklist de senha UI | `frontend/src/lib/password-rules.ts` | Reutilizar `evaluatePasswordRules` na seção de troca de senha em `/account` |
| Blacklist persistente JWT | `backend/src/modules/auth/token-blacklist.service.ts` | Revogar token atual após `PATCH /users/me/password` e `DELETE /users/me` |
| Sanitizador de auditoria | `backend/src/common/utils/sanitizer.util.ts` | Estender `sanitizePayload` com mascaramento de e-mail, redação de `notes` e opção `redactPersonalFields` |
| Modal e AppShell | `frontend/src/components/ui/Modal.tsx`, `frontend/src/components/layout/AppShell.tsx` | Reutilizar modal padrão e barra lateral responsiva |

### Integration Points

| System | Integration Method |
| ------ | ------------------ |
| `AuthModule` ↔ `UsersModule` | `forwardRef` bidirecional para que `UsersController` use `TokenBlacklistService` e `AuthService` use `UsersService` |
| `AuditLogInterceptor` | Detecta endpoints `/auth` e `/users` para redigir `name`/`avatarUrl` mantendo entidades financeiras legíveis |
| `FamiliesService.addMember` | Delega para `inviteMember` garantindo que nenhum endpoint insira membros sem aceite |

---

## Components

### AuditLogs & Sanitizer
- **Purpose**: Impedir leitura de logs órfãos (`userId: null`), mascarar PII nos payloads e anonimizar logs antigos.
- **Location**: `backend/src/modules/audit-logs/`, `backend/src/common/utils/sanitizer.util.ts`, `backend/src/common/interceptors/audit-log.interceptor.ts`
- **Interfaces**:
  - `maskEmail(value: string): string`
  - `sanitizePayload(payload: any, options?: { redactPersonalFields?: boolean }): any`
  - `AuditLogsService.anonymizeExpiredLogs(retentionDays: number): Promise<{ anonymizedCount: number }>`

### Auth & Privacy Info
- **Purpose**: Exigir aceite da política no registro, expor metadados públicos de privacidade e bloquear contas anonimizadas no login e na estratégia JWT.
- **Location**: `backend/src/modules/auth/`
- **Interfaces**:
  - `GET /auth/privacy-info` → metadados do controlador/DPO e retenção
  - `POST /auth/register` → exige `acceptedPrivacyPolicy: true`

### Users LGPD Self-Service
- **Purpose**: Implementar acesso, retificação, troca de senha, portabilidade JSON e anonimização/eliminação de conta (Art. 18).
- **Location**: `backend/src/modules/users/`
- **Interfaces**:
  - `GET /users/me`
  - `PATCH /users/me`
  - `PATCH /users/me/password`
  - `GET /users/me/export`
  - `DELETE /users/me`

### Families Invitations & Ownership
- **Purpose**: Gerenciar convites pendentes com aceite/recusa, saída voluntária, transferência de `OWNER` e exclusão de família solo.
- **Location**: `backend/src/modules/families/`
- **Interfaces**:
  - `POST /families/:id/invitations`, `GET /families/:id/invitations`, `DELETE /families/:id/invitations/:invitationId`
  - `GET /families/invitations/pending`, `POST /families/invitations/:invitationId/accept`, `POST /families/invitations/:invitationId/decline`
  - `POST /families/:id/leave`, `PATCH /families/:id/transfer-ownership`, `DELETE /families/:id`

---

## Data Models

### `User` (adições) e `FamilyInvitation`

```prisma
enum FamilyInvitationStatus {
  PENDING
  ACCEPTED
  DECLINED
  CANCELLED
}

model User {
  // ...campos existentes
  privacyAcceptedAt DateTime? @map("privacy_accepted_at") @db.Timestamptz
  anonymizedAt      DateTime? @map("anonymized_at") @db.Timestamptz
}

model FamilyInvitation {
  id            String                 @id @default(uuid()) @db.Uuid
  familyId      String                 @map("family_id") @db.Uuid
  invitedById   String                 @map("invited_by_id") @db.Uuid
  invitedUserId String                 @map("invited_user_id") @db.Uuid
  role          FamilyMemberRole       @default(MEMBER)
  status        FamilyInvitationStatus @default(PENDING)
  createdAt     DateTime               @default(now()) @map("created_at") @db.Timestamptz
  respondedAt   DateTime?              @map("responded_at") @db.Timestamptz
}
```

---

## Error Handling Strategy

| Error Scenario | Handling | User Impact |
| -------------- | -------- | ----------- |
| Usuário tenta excluir conta sendo `OWNER` com membros | `ConflictException (409)` com lista de famílias bloqueantes | UI alerta e direciona para `/family` para transferir titularidade ou encerrar o grupo |
| Alteração de e-mail sem `currentPassword` válida | `BadRequestException (400)` / `UnauthorizedException (401)` | Mensagem clara no formulário de perfil |
| Convite para e-mail inexistente, anonimizado ou já convidado | `BadRequestException (400)` com mensagem uniforme (`AD-018`) | Evita enumeração de e-mails cadastrados |
| Tentativa de login ou uso de JWT por conta anonimizada | `UnauthorizedException (401)` | Acesso bloqueado imediatamente |

---

## Risks & Concerns

| Concern | Location | Impact | Mitigation |
| ------- | -------- | ------ | ---------- |
| Dependência circular entre `AuthModule` e `UsersModule` | `backend/src/modules/auth/auth.module.ts` | Falha de inicialização NestJS DI | Usar `forwardRef(() => UsersModule)` e `forwardRef(() => AuthModule)` com `@Inject(forwardRef(() => TokenBlacklistService))` |
| Conflito de rota `:id` com `invitations/pending` | `backend/src/modules/families/families.controller.ts` | `GET /families/invitations/pending` cairia em `getFamily` | Declarar rotas estáticas `invitations/*` antes de `@Get(':id')` |
| Foreign keys `onDelete: Restrict` em `Transaction`, `Goal`, `Recurrence`, `Budget` | `backend/prisma/schema.prisma` | Erro de FK ao apagar dados pessoais ou famílias solo | Executar deleções em ordem topológica estrita: `Transaction` → `Recurrence` → `Goal` → `Budget` → `CreditCard` → `Account` → `Tag` → `Category` → `Person` → `FamilyInvitation` → `FamilyMember` → `Family` |

---

## Tech Decisions

| Decision | Choice | Rationale |
| -------- | ------ | --------- |
| Anonimização tombstone em `User` | Atualizar `User` com `anonymizedAt` + `deleted_<id>@anonymized.local` | Evita `ON DELETE CASCADE` sobre transações compartilhadas e bloqueia reuso do e-mail excluído apenas se desejado (permite novo cadastro com o mesmo e-mail pois `email` é liberado) |
| Registrar `AD-034` no `STATE.md` | Consolidar padrão LGPD no fechamento da feature | Mantém histórico de decisões arquiteturais do projeto atualizado |
