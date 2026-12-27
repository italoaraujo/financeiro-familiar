# OAuth 2.1 para MCP Remoto Design

**Spec**: `.specs/features/oauth21-mcp/spec.md`
**Status**: Approved

---

## Architecture Overview

O módulo OAuth 2.1 vive em `backend/src/modules/mcp/oauth/` e é registrado pelo `McpModule`. Os endpoints públicos `/.well-known/*` e `/oauth/*` implementam RFC 9728, RFC 8414, RFC 7591 (DCR), OAuth 2.1 Authorization Code + PKCE `S256`, Refresh Token Rotation com detecção de reuso e RFC 7009 Revocation. O `McpAuthGuard` roteia `fmoa_...` para `OAuthService.validateAccessToken` e `fm_...` para `McpTokensService.validateBearerToken`.

```mermaid
flowchart TD
    Client["Cliente MCP (Claude.ai / ChatGPT / Antigravity)"]
    Web["Frontend Next.js (/oauth/authorize, /login, /account)"]
    WK["WellKnownOAuthController (/.well-known/*)"]
    OAuthCtrl["OAuthController (/oauth/*)"]
    McpGuard["McpAuthGuard (fmoa_ + fm_)"]
    OAuthClients["OAuthClientsService"]
    OAuthSvc["OAuthService"]
    PatSvc["McpTokensService"]
    DB[(PostgreSQL)]

    Client --> WK
    Client --> OAuthCtrl
    Web --> OAuthCtrl
    Client -->|"POST /mcp (fmoa_ or fm_)"| McpGuard
    McpGuard --> OAuthSvc
    McpGuard --> PatSvc
    OAuthCtrl --> OAuthClients
    OAuthCtrl --> OAuthSvc
    OAuthClients --> DB
    OAuthSvc --> DB
    PatSvc --> DB
```

---

## Code Reuse Analysis

| Component | Location | How to Use |
| --- | --- | --- |
| `McpTokenPermission` / `McpTokenScopeMode` | `backend/prisma/schema.prisma` | Reaproveitados em `OAuthAuthorizationCode` e `OAuthConnection` |
| `McpAuthContext` | `backend/src/modules/mcp/mcp.types.ts` | Retorno unificado de `OAuthService.validateAccessToken` e `McpTokensService.validateBearerToken` |
| `McpTokensService` | `backend/src/modules/mcp/mcp-tokens.service.ts` | Mantido intacto para tokens `fm_...` |
| `McpAuthGuard` | `backend/src/modules/mcp/guards/mcp-auth.guard.ts` | Estendido com dual-auth e `resource_metadata` em `401` |
| `sanitizePayload` | `backend/src/common/utils/sanitizer.util.ts` | Estendido com chaves OAuth (`code`, `codeverifier`, `refreshtoken`, `accesstoken`, `clientsecret`) |
| `JwtAuthGuard` / `@GetUser` | `backend/src/common/` | Protege `/oauth/authorize/*` e `/oauth/connections` |
| `Modal` / `apiRequest` / `formatDateTime` | `frontend/src/` | Reaproveitados em `/oauth/authorize` e `OAuthConnectionsSection.tsx` |

---

## Data Models

- `OAuthClient` (`oauth_clients`)
- `OAuthAuthorizationCode` (`oauth_authorization_codes`)
- `OAuthConnection` (`oauth_connections`)
- `OAuthToken` (`oauth_tokens`)

Todos os códigos e tokens são armazenados exclusivamente como hash SHA-256 (`VarChar(64)`).

---

## Error Handling Strategy

| Error Scenario | Handling |
| --- | --- |
| `OAUTH_ENABLED=false` | HTTP 503 em `/.well-known/*` e `/oauth/*` |
| `OAUTH_DCR_ENABLED=false` | HTTP 403 em `POST /oauth/register` |
| `redirect_uri` inválida | HTTP 400 (`invalid_redirect_uri`) |
| PKCE inválido / não `S256` | HTTP 400 (`invalid_grant` / `invalid_request`) |
| Code expirado ou reutilizado | HTTP 400 (`invalid_grant`); reuso revoga conexão |
| Refresh token expirado ou reutilizado | HTTP 400 (`invalid_grant`); reuso revoga toda `OAuthConnection` |
| Token ausente/inválido em `/mcp` | HTTP 401 + `WWW-Authenticate` com `resource_metadata` |

---

## Risks & Concerns

| Concern | Location | Impact | Mitigation |
| --- | --- | --- | --- |
| `POST /oauth/token` recebe `application/x-www-form-urlencoded` | `OAuthController` | Falha se só aceitar JSON | Express `urlencoded` já está habilitado no NestJS; usar `@Req()` sem `forbidNonWhitelisted` ou DTO flexível |
| Open Redirect em `/login?redirect=` | `frontend/src/app/login/page.tsx` | Phishing pós-login | Validar `redirect.startsWith('/') && !redirect.startsWith('//') && !redirect.includes('\\')` |
| Vazamento de `code`/`code_verifier`/`refresh_token` em `audit_logs` | `sanitizer.util.ts` | Exposição de credenciais | Adicionar todas as chaves OAuth normalizadas em `SENSITIVE_KEYS` |
| Reuso de refresh token em concorrência | `OAuthService.exchangeRefreshToken` | Bypass de rotação | Executar verificação + atualização em `prisma.$transaction` |
