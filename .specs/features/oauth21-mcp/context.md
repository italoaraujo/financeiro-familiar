# OAuth 2.1 para MCP Remoto Context

**Gathered:** 2026-12-26
**Spec:** `.specs/features/oauth21-mcp/spec.md`
**Status:** Approved for execution

---

## Feature Boundary

Authorization Server OAuth 2.1 embutido no backend NestJS (`/.well-known/*`, `/oauth/*`) com tela de consentimento no frontend Next.js (`/oauth/authorize`) e gestão de aplicativos conectados em `/account`, coexistindo com Personal Access Tokens (`fm_...`) no endpoint `/mcp`.

---

## Implementation Decisions

- **Coexistência:** `McpAuthGuard` aceita `fmoa_...` (OAuth 2.1) e `fm_...` (PAT).
- **Topologia:** embutido no NestJS + consentimento no Next.js (zero containers novos).
- **DCR (RFC 7591):** aberto com `@Throttle`, `redirect_uris` restritas a `https://` ou loopback (`localhost`/`127.0.0.1`/`[::1]`) sem `#`, `token_endpoint_auth_method: "none"`, flag `OAUTH_DCR_ENABLED=true`.
- **Escopos e contexto:** `mcp:read` e `mcp:write` (implica leitura) + seletor `ALL`/`PERSONAL`/`FAMILY` e downgrade opcional na tela `/oauth/authorize`.
- **Tokens:** opacos SHA-256 no PostgreSQL (`fmoa_` 1h, `fmor_` 30d com rotação obrigatória e detecção de reuso, authorization code 60s de uso único).
- **Gestão e LGPD:** seção "Aplicativos OAuth Conectados" em `/account`, exportação sem hashes e deleção física em `DELETE /users/me`.
- **Discovery e URLs:** `OAUTH_ENABLED=true`, `OAUTH_DCR_ENABLED=true`, `MCP_PUBLIC_URL=http://localhost:3001`, `OAUTH_FRONTEND_URL=http://localhost:3000`; `WWW-Authenticate` em `401` inclui `resource_metadata`.

### Agent's Discretion
- Organização de arquivos dentro de `backend/src/modules/mcp/oauth/`.
- Layout visual dark slate/emerald/rose seguindo `/account`.

### Declined / Undiscussed Gray Areas → Assumptions
- Suporte a `application/x-www-form-urlencoded` e `application/json` em `POST /oauth/token` e `POST /oauth/revoke` (padrão RFC 6749/7009).
- Proteção contra Open Redirect em `/login?redirect=` aceitando apenas paths relativos iniciando por `/` (não `//`, sem `\\`).

---

## Deferred Ideas

- Pré-cadastro manual de clientes OAuth em `/account`.
- Suporte a clientes confidenciais com `client_secret`.
