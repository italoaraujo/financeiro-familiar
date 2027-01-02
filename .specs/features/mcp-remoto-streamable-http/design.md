# MCP Remoto (Streamable HTTP Stateless) Design

**Spec**: `.specs/features/mcp-remoto-streamable-http/spec.md`
**Status**: Approved

---

## Architecture Overview

O servidor MCP é hospedado como um módulo NestJS (`McpModule`) no backend existente, expondo `/mcp` (Streamable HTTP stateless) e `/mcp/tokens` + `/mcp/status` (gestão REST via JWT). Cada requisição `POST /mcp` passa por `McpOriginGuard` (feature flag + proteção DNS rebinding) e `McpAuthGuard` (PAT SHA-256), instancia seu próprio `McpServer` e `StreamableHTTPServerTransport` sem sessão, executa a operação sobre os services de domínio existentes e fecha ambos ao encerrar a resposta.

```mermaid
flowchart TD
    Client["Cliente MCP Remoto"] -->|"POST /mcp (Bearer fm_...)"| OriginGuard["McpOriginGuard"]
    OriginGuard --> AuthGuard["McpAuthGuard"]
    AuthGuard --> McpCtrl["McpController"]
    McpCtrl --> Factory["McpServerFactory"]
    Factory --> Transport["StreamableHTTPServerTransport (stateless)"]
    Factory --> ReadTools["McpReadToolsService (12 tools)"]
    Factory --> WriteTools["McpWriteToolsService (4 tools, READ_WRITE)"]
    ReadTools --> CtxVal["McpContextValidator"]
    WriteTools --> CtxVal
    ReadTools --> DomainSvc["Services de Dominio"]
    WriteTools --> TxSvc["TransactionsService"]
    WriteTools --> McpAudit["McpAuditService"]
    McpCtrl --> McpAudit
    Browser["Frontend /account"] -->|"JWT /mcp/tokens"| TokensCtrl["McpTokensController"]
    TokensCtrl --> TokensSvc["McpTokensService"]
    TokensSvc --> DB[(PostgreSQL)]
    AuthGuard --> DB
```

---

## Code Reuse Analysis

### Existing Components to Leverage

| Component | Location | How to Use |
| --- | --- | --- |
| `PrismaService` | `backend/src/prisma/prisma.service.ts` | Persistência de `McpApiKey` e pré-checagem de `familyId` |
| `JwtAuthGuard` & `@GetUser` | `backend/src/common/guards/jwt-auth.guard.ts` | Proteger `/mcp/status` e `/mcp/tokens` |
| `getAllowedCorsOrigins` | `backend/src/common/utils/cors.util.ts` | Allowlist de `Origin` em `McpOriginGuard` |
| `getAppVersion` | `backend/src/common/utils/version.util.ts` | `serverInfo.version` do `McpServer` |
| `sanitizePayload` | `backend/src/common/utils/sanitizer.util.ts` | Sanitizar argumentos auditados em `McpAuditService` |
| `AuditLogsService` | `backend/src/modules/audit-logs/audit-logs.service.ts` | Gravar trilhas de auditoria MCP |
| `FamiliesService`, `AccountsService`, `CreditCardsService`, `TransactionsService`, `CategoriesService`, `TagsService`, `BudgetsService`, `GoalsService`, `ReportsService` | `backend/src/modules/*` | Execução de leitura e escrita com RBAC, ACID e soft delete |
| `Modal`, `apiRequest`, `formatDateTime` | `frontend/src/*` | UI da seção `McpTokensSection.tsx` em `/account` |

---

## Components

### `McpTokensService`
- **Purpose**: Gerenciar ciclo de vida e validação criptográfica de Personal Access Tokens MCP.
- **Location**: `backend/src/modules/mcp/mcp-tokens.service.ts`
- **Interfaces**:
  - `hashToken(raw: string): string`
  - `create(userId: string, dto: CreateMcpTokenDto)`
  - `findAll(userId: string)`
  - `revoke(userId: string, tokenId: string)`
  - `validateBearerToken(rawToken: string): Promise<McpAuthContext>`
- **Dependencies**: `PrismaService`

### `McpTokensController`
- **Purpose**: Expor endpoints REST JWT para status e gestão de tokens do usuário.
- **Location**: `backend/src/modules/mcp/mcp-tokens.controller.ts`
- **Interfaces**: `GET /mcp/status`, `POST /mcp/tokens`, `GET /mcp/tokens`, `DELETE /mcp/tokens/:id`
- **Dependencies**: `McpTokensService`, `JwtAuthGuard`

### `McpOriginGuard` & `McpAuthGuard` & `McpContextValidator`
- **Purpose**: Aplicar feature flag, proteção DNS rebinding, autenticação PAT e validação de escopo `ALL`/`PERSONAL`/`FAMILY` + permissão `READ`/`READ_WRITE`.
- **Location**: `backend/src/modules/mcp/guards/` e `backend/src/modules/mcp/mcp-context.validator.ts`
- **Dependencies**: `McpTokensService`, `McpAuditService`, `getAllowedCorsOrigins`, `isMcpEnabled`

### `McpAuditService`
- **Purpose**: Registrar mutações de tools MCP e bloqueios de segurança em `audit_logs` com sanitização LGPD.
- **Location**: `backend/src/modules/mcp/mcp-audit.service.ts`
- **Dependencies**: `AuditLogsService`, `sanitizePayload`

### `McpReadToolsService` & `McpWriteToolsService` & `McpServerFactory` & `McpController`
- **Purpose**: Construir servidor MCP isolado por requisição, registrar 12 tools de leitura e 4 tools de escrita condicional, e atender `POST/GET/DELETE /mcp`.
- **Location**: `backend/src/modules/mcp/`
- **Dependencies**: `@modelcontextprotocol/sdk`, `zod`, serviços de domínio, `McpContextValidator`, `McpAuditService`

---

## Data Models

```prisma
enum McpTokenPermission {
  READ
  READ_WRITE
}

enum McpTokenScopeMode {
  ALL
  PERSONAL
  FAMILY
}

model McpApiKey {
  id          String             @id @default(uuid()) @db.Uuid
  userId      String             @map("user_id") @db.Uuid
  familyId    String?            @map("family_id") @db.Uuid
  name        String             @db.VarChar(100)
  tokenPrefix String             @map("token_prefix") @db.VarChar(16)
  tokenHash   String             @unique @map("token_hash") @db.VarChar(64)
  permission  McpTokenPermission @default(READ)
  scopeMode   McpTokenScopeMode  @default(ALL) @map("scope_mode")
  lastUsedAt  DateTime?          @map("last_used_at") @db.Timestamptz
  expiresAt   DateTime?          @map("expires_at") @db.Timestamptz
  revokedAt   DateTime?          @map("revoked_at") @db.Timestamptz
  createdAt   DateTime           @default(now()) @map("created_at") @db.Timestamptz

  user        User               @relation(fields: [userId], references: [id], onDelete: Cascade)
  family      Family?            @relation(fields: [familyId], references: [id], onDelete: Cascade)

  @@index([userId, revokedAt])
  @@index([familyId])
  @@map("mcp_api_keys")
}
```

**Relationships**: `User 1:N McpApiKey` (`Cascade`), `Family 1:N McpApiKey` (`Cascade`).

---

## Error Handling Strategy

| Error Scenario | Handling | User / Client Impact |
| --- | --- | --- |
| `MCP_ENABLED=false` | HTTP 503 + JSON-RPC `-32000` | Servidor indica indisponibilidade controlada |
| `Origin` não permitida | HTTP 403 + JSON-RPC `-32000` + auditoria | Bloqueio contra DNS rebinding |
| Token ausente/inválido/revogado/expirado | HTTP 401 + `WWW-Authenticate: Bearer realm="mcp"` + JSON-RPC `-32001` + auditoria | Cliente solicita credencial válida |
| `GET /mcp` ou `DELETE /mcp` | HTTP 405 + `Allow: POST` + JSON-RPC `-32000` | Sinaliza modo stateless |
| Erro de escopo / RBAC `VIEWER` / validação na tool | `{ isError: true, content: [{ type: 'text', text }] }` + auditoria | Agente recebe mensagem clara sem mutar dados |
| Erro inesperado em `POST /mcp` | HTTP 500 + JSON-RPC `-32603` (se `!res.headersSent`) | Sem vazamento de stack trace |

---

## Risks & Concerns

| Concern | Location | Impact | Mitigation |
| --- | --- | --- | --- |
| Resolução de subpaths ESM `.js` do `@modelcontextprotocol/sdk` com TS 5.3 CommonJS | `backend/tsconfig.json:1` | Falha de build `TS2307` | Testar na `T1`; mapear `paths` para `node_modules/@modelcontextprotocol/sdk/dist/cjs/*` e `moduleNameMapper` no Jest se necessário |
| `ValidationPipe` global (`forbidNonWhitelisted`) sobre payloads JSON-RPC | `backend/src/main.ts:25` | Rejeição de `POST /mcp` | Usar `@Req()/@Res()` sem `@Body()` em `McpController` |
| `AuditLogInterceptor` registrando handshakes/leituras MCP como `CREATE` | `backend/src/common/interceptors/audit-log.interceptor.ts:20` | Ruído e inchaço em `audit_logs` | Ignorar apenas `cleanPath === '/mcp'` e auditar via `McpAuditService` |
| BOLA cross-scope via IDs (`invoiceId`, `transactionId`) com token restrito | `backend/src/modules/mcp/tools/` | Acesso entre famílias do mesmo usuário | Checar `entity.familyId` contra `token.scopeMode`/`token.familyId` antes de delegar ao service |

---

## Tech Decisions

| Decision | Choice | Rationale |
| --- | --- | --- |
| SDK version | `@modelcontextprotocol/sdk` `^1.25.0` + `zod` | Linha 1.x estável com build CJS (`dist/cjs`) e `registerTool` |
| Transporte stateless | `McpServer` + `StreamableHTTPServerTransport` por request | Zero estado compartilhado, seguro para concorrência |
| Prefixo de rota | `McpController` na raiz `/mcp` e `McpTokensController` em `/mcp/status` e `/mcp/tokens` | Sem conflito de roteamento no NestJS |
