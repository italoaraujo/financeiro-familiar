# OAuth 2.1 para MCP Remoto Specification

## Problem Statement

O servidor MCP remoto já suporta Personal Access Tokens (`fm_...`), mas clientes web e conectores nativos como Claude.ai, ChatGPT e fluxos interativos de IDEs exigem o padrão **OAuth 2.1 com PKCE (`S256`)**, metadata discovery (`RFC 9728` / `RFC 8414`) e Dynamic Client Registration (`RFC 7591`). Sem OAuth 2.1, o usuário precisa criar e copiar tokens manualmente e não dispõe de tela de consentimento nem rotação automática de credenciais.

## Goals

- [ ] Implementar Authorization Server OAuth 2.1 embutido no backend NestJS com tela de consentimento em `/oauth/authorize` no Next.js, coexistindo com os PATs (`fm_...`) atuais no mesmo endpoint `/mcp`.
- [ ] Expor metadata discovery `RFC 9728` (`/.well-known/oauth-protected-resource` e `/mcp`) e `RFC 8414` (`/.well-known/oauth-authorization-server`), além de `resource_metadata` no header `WWW-Authenticate` em respostas `401` do `/mcp`.
- [ ] Suportar Dynamic Client Registration (`RFC 7591`) endurecido (`OAUTH_DCR_ENABLED`, rate limit, `redirect_uris` https/loopback, PKCE `S256` obrigatório).
- [ ] Garantir tokens opacos SHA-256 (`fmoa_` 1h, `fmor_` 30d) com rotação obrigatória de refresh token, detecção de reuso, uso único de authorization code (60s) e revogação (`RFC 7009` + `/account`).
- [ ] Reaproveitar `McpAuthContext` e `McpContextValidator` com escopos `mcp:read` / `mcp:write` e seleção de contexto (`ALL` / `PERSONAL` / `FAMILY`) na tela de consentimento.

## Out of Scope

Explicitly excluded. Documented to prevent scope creep.

| Feature | Reason |
| --- | --- |
| IdP externo (Keycloak / Auth0 / Authentik) | Decisão explícita por Authorization Server embutido no NestJS |
| Remoção dos PATs (`fm_...`) | Coexistência obrigatória para scripts/CLI e compatibilidade retroativa |
| Fluxos OAuth legados (`implicit`, `password`, PKCE `plain`) | Proibidos pelo OAuth 2.1 |
| Clientes confidenciais com `client_secret` | Clientes MCP públicos usam `token_endpoint_auth_method: "none"` + PKCE `S256` |
| OAuth para a REST API geral do app web | Escopo restrito ao servidor MCP (`/mcp`) |

---

## Assumptions & Open Questions

Every ambiguity is resolved or recorded here - nothing is left silently unclear.

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Convivência com PATs | Coexistir (`fm_` + `fmoa_` no mesmo `McpAuthGuard`) | Mantém compatibilidade total com automações e Antigravity já configurado | y |
| Topologia | Embutido no NestJS + consentimento no Next.js (`/oauth/authorize`) | Zero containers extras; reutiliza login, famílias e Prisma | y |
| Registro de clientes | DCR (`POST /oauth/register`) com hardening e flag `OAUTH_DCR_ENABLED=true` | Exigido por Claude.ai, ChatGPT e clientes MCP modernos | y |
| Escopos e contexto | `mcp:read`, `mcp:write` (implica leitura) + seletor `ALL`/`PERSONAL`/`FAMILY` e downgrade opcional na tela | Reutiliza `McpContextValidator` e menor privilégio | y |
| Tokens e TTL | Opacos SHA-256 (`fmoa_` 1h, `fmor_` 30d com rotação, code 60s uso único) | Revogação instantânea e conformidade OAuth 2.1 | y |
| Gestão e LGPD | Seção "Aplicativos OAuth Conectados" em `/account` + exportação sem hashes e deleção em `DELETE /users/me` | Controle do titular e conformidade LGPD | y |
| URLs públicas e discovery | `OAUTH_ENABLED`, `OAUTH_DCR_ENABLED`, `MCP_PUBLIC_URL`, `OAUTH_FRONTEND_URL` + `resource_metadata` em `401` | Funciona local e atrás de proxy reverso HTTPS | y |
| Redirect pós-login | `?redirect=` em `/login` restrito a paths relativos iniciados por `/` (não `//`, sem `\\`) | Evita Open Redirect preservando retorno a `/oauth/authorize` | y |

**Open questions:** none - all resolved or logged above.

---

## User Stories

### P1: Configuração, Schema OAuth e LGPD

**User Story**: As an operator, I want explicit OAuth 2.1 configuration flags, database tables storing only hashed credentials, and LGPD compliance so that OAuth secrets are never stored in plaintext or leaked in logs.

**Why P1**: Fundação de segurança e persistência para todo o fluxo OAuth 2.1.

**Acceptance Criteria**:

1. The system SHALL default `OAUTH_ENABLED` and `OAUTH_DCR_ENABLED` to `true`, `MCP_PUBLIC_URL` to `http://localhost:3001`, and `OAUTH_FRONTEND_URL` to `http://localhost:3000`.
2. WHEN validating a `redirect_uri` THEN the system SHALL accept only `https://` URLs or loopback `http://localhost`, `http://127.0.0.1`, `http://[::1]` URLs without URL fragments (`#`).
3. The system SHALL persist only SHA-256 hashes of authorization codes, access tokens, and refresh tokens in PostgreSQL (`oauth_clients`, `oauth_authorization_codes`, `oauth_connections`, `oauth_tokens`).
4. WHEN `sanitizePayload` processes objects containing `code`, `code_verifier`, `refresh_token`, `access_token`, or `client_secret` THEN the system SHALL redact their values as `[REDACTED]`.
5. WHEN a user deletes their account via `DELETE /users/me` THEN the system SHALL delete all `OAuthAuthorizationCode` and `OAuthConnection` records owned by that user inside the same transaction.
6. WHEN a user exports their data via `GET /users/me/export` THEN the system SHALL include `oauthConnections` metadata inside `personalData` without exposing any token hash.

**Independent Test**: Executar testes unitários de `oauth.util.spec.ts`, `sanitizer.util.spec.ts`, `users.service.spec.ts` e `prisma validate`.

---

### P1: Discovery Metadata (`RFC 9728` / `RFC 8414`) e Dynamic Client Registration (`RFC 7591`)

**User Story**: As an MCP client, I want to discover protected resource and authorization server metadata and dynamically register with validated redirect URIs so that I can initiate OAuth 2.1 automatically.

**Why P1**: Passo obrigatório para conexão automática de Claude.ai, ChatGPT e Antigravity.

**Acceptance Criteria**:

1. WHEN a client calls `GET /.well-known/oauth-protected-resource` or `GET /.well-known/oauth-protected-resource/mcp` THEN the system SHALL return HTTP 200 with `resource`, `authorization_servers`, and `scopes_supported: ["mcp:read", "mcp:write"]`.
2. WHEN a client calls `GET /.well-known/oauth-authorization-server` THEN the system SHALL return HTTP 200 with `issuer`, `authorization_endpoint`, `token_endpoint`, `registration_endpoint`, `revocation_endpoint`, `response_types_supported: ["code"]`, `grant_types_supported: ["authorization_code", "refresh_token"]`, `code_challenge_methods_supported: ["S256"]`, and `token_endpoint_auth_methods_supported: ["none"]`.
3. IF `OAUTH_ENABLED` is `false` THEN discovery and `/oauth/*` endpoints SHALL return HTTP 503.
4. IF `OAUTH_DCR_ENABLED` is `false` THEN `POST /oauth/register` SHALL return HTTP 403.
5. WHEN a client calls `POST /oauth/register` with valid `redirect_uris` THEN the system SHALL create an `OAuthClient` with `tokenEndpointAuthMethod: "none"` and return HTTP 201 with `client_id` and registered metadata.
6. IF `POST /oauth/register` supplies an invalid `redirect_uri` (non-https non-loopback or containing `#`) THEN the system SHALL reject the request with HTTP 400.

**Independent Test**: Testar `OAuthClientsService` e `OAuthController` / `WellKnownOAuthController` via testes unitários e integração.

---

### P1: Fluxo Authorization Code + PKCE (`S256`), Rotação de Refresh Token e Revogação

**User Story**: As an MCP client and user, I want a secure Authorization Code + PKCE `S256` flow with single-use codes, rotating refresh tokens, reuse detection, and RFC 7009 revocation so that sessions remain protected against interception and replay.

**Why P1**: Núcleo de segurança do OAuth 2.1.

**Acceptance Criteria**:

1. IF an authorization request uses a missing `code_challenge`, a `code_challenge_method` other than `S256`, an unknown `client_id`, or a `redirect_uri` that does not exactly match a registered URI THEN the system SHALL reject it with HTTP 400.
2. WHEN an authenticated user approves an authorization via `POST /oauth/authorize/decision` THEN the system SHALL issue a single-use authorization code valid for 60 seconds, storing only its SHA-256 hash, honoring optional permission downgrade (`READ_WRITE` -> `READ`) and chosen `scopeMode`/`familyId`, and return `redirectUrl` containing `code` and `state`.
3. WHEN a client calls `POST /oauth/token` with `grant_type=authorization_code` and matching PKCE `S256` `code_verifier`, `redirect_uri`, `client_id`, and `resource` (when present) THEN the system SHALL mark the code used atomically and return HTTP 200 with `access_token` (`fmoa_...`, `expires_in: 3600`), `refresh_token` (`fmor_...`), `token_type: "Bearer"`, and `scope`.
4. IF an authorization code is expired, has a mismatched `code_verifier` (checked via `timingSafeEqual`), mismatched `redirect_uri`, or mismatched `client_id` THEN the system SHALL reject `POST /oauth/token` with HTTP 400 (`invalid_grant`).
5. IF a previously used authorization code is replayed THEN the system SHALL reject it with HTTP 400 (`invalid_grant`) and revoke any connection issued from that authorization.
6. WHEN a client calls `POST /oauth/token` with `grant_type=refresh_token` and a valid active `refresh_token` THEN the system SHALL atomically mark the old token rotated and issue a new `fmoa_...` + `fmor_...` pair on the same connection.
7. IF a rotated refresh token is reused THEN the system SHALL revoke the entire `OAuthConnection` (all tokens) and return HTTP 400 (`invalid_grant`).
8. WHEN a client calls `POST /oauth/revoke` with an access or refresh token THEN the system SHALL revoke its `OAuthConnection` and return HTTP 200 even if the token is unknown (`RFC 7009`).

**Independent Test**: Executar `oauth.service.spec.ts` e `mcp-oauth21.spec.ts` validando todos os fluxos, expiração, replay e rotação.

---

### P1: Dual-Auth no `McpAuthGuard` (`fmoa_` + `fm_`)

**User Story**: As the MCP server, I want `McpAuthGuard` to accept both OAuth 2.1 access tokens (`fmoa_...`) and Personal Access Tokens (`fm_...`) and emit RFC 9728 `resource_metadata` on `401` responses so that both auth methods share the same RBAC and tool layer.

**Why P1**: Conecta OAuth 2.1 ao endpoint `/mcp` sem duplicar regras.

**Acceptance Criteria**:

1. WHEN `POST /mcp` carries `Authorization: Bearer fmoa_...` THEN `McpAuthGuard` SHALL validate the token via `OAuthService.validateAccessToken` and attach the resulting `McpAuthContext` (`userId`, `tokenId`, `tokenPrefix`, `permission`, `scopeMode`, `familyId`).
2. WHEN `POST /mcp` carries `Authorization: Bearer fm_...` THEN `McpAuthGuard` SHALL continue validating via `McpTokensService.validateBearerToken`.
3. WHILE `OAUTH_ENABLED` is `true`, WHEN `McpAuthGuard` returns HTTP 401 THEN it SHALL include `WWW-Authenticate: Bearer realm="mcp", resource_metadata="<MCP_PUBLIC_URL>/.well-known/oauth-protected-resource/mcp"`.
4. IF an OAuth access token is expired, revoked, belongs to an anonymized user, or its `FAMILY` membership was removed THEN `McpAuthGuard` SHALL reject the request with HTTP 401.

**Independent Test**: Testar `mcp-guards.spec.ts` e `mcp-oauth21.spec.ts`.

---

### P2: Tela de Consentimento `/oauth/authorize`, Redirect Seguro em `/login` e Gestão em `/account`

**User Story**: As a user, I want to sign in seamlessly when redirected from `/oauth/authorize`, choose the permission and context to grant on a clear consent screen, and view/disconnect authorized apps in `/account`.

**Why P2**: Completa a experiência end-to-end para usuários finais.

**Acceptance Criteria**:

1. WHEN `/login` receives a safe relative `?redirect=` query param (starts with `/` and not `//`, no `\\`) THEN after login it SHALL redirect to that path; IF the param is external or unsafe THEN it SHALL redirect to `/`.
2. WHEN an authenticated user opens `/oauth/authorize` THEN the page SHALL fetch `GET /oauth/authorize/info`, display client name and requested scopes, allow downgrading `mcp:write` to read-only, allow selecting `ALL`/`PERSONAL`/`FAMILY`, and on approve/deny redirect the browser to the backend-returned `redirectUrl`.
3. WHEN a user opens `/account` THEN the page SHALL render an "Aplicativos OAuth Conectados" section listing active/revoked OAuth connections and allowing immediate revocation via `DELETE /oauth/connections/:id`.

**Independent Test**: Executar `npm run lint && npm run build` no frontend.

---

### P3: Documentação OAuth 2.1

**User Story**: As a maintainer, I want `README.md` and `docs/SECURITY_SECRETS_GUIDE.md` updated with OAuth 2.1 setup, env vars, and hardening guidance.

**Why P3**: Consolida operação segura para Claude.ai, ChatGPT e Antigravity.

**Acceptance Criteria**:

1. The system documentation SHALL describe OAuth 2.1 endpoints, `OAUTH_ENABLED`, `OAUTH_DCR_ENABLED`, `MCP_PUBLIC_URL`, and `OAUTH_FRONTEND_URL` in `README.md`.
2. The system security guide SHALL document PKCE `S256`, refresh token rotation/reuse detection, DCR hardening, and emergency shutoff in `docs/SECURITY_SECRETS_GUIDE.md`.

---

## Edge Cases

- IF `POST /oauth/token` receives `application/x-www-form-urlencoded` body (standard OAuth client behavior) THEN the controller SHALL parse and process it identically to `application/json`.
- IF `resource` is provided in `/oauth/authorize` or `/oauth/token` and does not match `<MCP_PUBLIC_URL>/mcp` THEN the system SHALL reject the request with HTTP 400.
- IF `POST /oauth/authorize/decision` is called with `approve: true` and `scopeMode: FAMILY` without membership in `familyId` THEN the system SHALL reject with HTTP 403.
- IF `DELETE /oauth/connections/:id` targets another user's connection THEN the system SHALL reject with HTTP 403.

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| --- | --- | --- | --- |
| OAUTH-01 | P1: Configuração, Schema OAuth e LGPD | Phase 1 | Verified |
| OAUTH-02 | P1: Configuração, Schema OAuth e LGPD | Phase 1 | Verified |
| OAUTH-03 | P1: Configuração, Schema OAuth e LGPD | Phase 1 | Verified |
| OAUTH-04 | P1: Discovery Metadata e DCR | Phase 2 | Verified |
| OAUTH-05 | P1: Authorization Code + PKCE + Rotation | Phase 2 | Verified |
| OAUTH-06 | P1: Discovery Metadata e Controllers | Phase 2 | Verified |
| OAUTH-07 | P1: Dual-Auth no `McpAuthGuard` | Phase 2 | Verified |
| OAUTH-08 | P1: Integração End-to-End OAuth 2.1 + MCP | Phase 3 | Verified |
| OAUTH-09 | P2: Redirect Seguro em `/login` | Phase 4 | Verified |
| OAUTH-10 | P2: Tela de Consentimento `/oauth/authorize` | Phase 4 | Verified |
| OAUTH-11 | P2: Gestão em `/account` | Phase 4 | Verified |
| OAUTH-12 | P3: Documentação OAuth 2.1 | Phase 4 | Verified |

**Coverage:** 12 total, 12 mapped to tasks, 0 unmapped.

---

## Success Criteria

- [ ] Discovery `RFC 9728`/`RFC 8414`, DCR `RFC 7591`, Authorization Code + PKCE `S256`, Refresh Rotation + Reuse Detection, and `RFC 7009` Revocation pass end-to-end tests.
- [ ] Both `fmoa_...` (OAuth 2.1) and `fm_...` (PAT) tokens work seamlessly on `POST /mcp`.
- [ ] Backend `prisma validate`, `npm run build`, and full Jest suite pass with zero failures.
- [ ] Frontend `npm run lint` and `npm run build` pass with zero errors.
