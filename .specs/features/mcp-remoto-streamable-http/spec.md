# MCP Remoto (Streamable HTTP Stateless) Specification

## Problem Statement

Os usuários do Sistema Financeiro Pessoal e Familiar não possuem uma forma padronizada e segura de conectar assistentes de IA e agentes remotos (Antigravity, Claude Code, Cursor, VS Code, Windsurf e scripts) diretamente aos seus dados financeiros. Expor a API REST inteira ou reutilizar JWTs curtos de navegador gera acoplamento frágil, falta de escopo granular e risco de acesso excessivo. Esta entrega implementa um servidor Model Context Protocol (MCP) remoto integrado ao backend NestJS usando transporte Streamable HTTP em modo stateless, autenticado por Personal Access Tokens revogáveis gerenciados em `/account`.

## Goals

- [ ] Expor um endpoint `POST /mcp` aderente ao transporte MCP Streamable HTTP em modo stateless (`enableJsonResponse: true`, sem `Mcp-Session-Id`) integrado ao backend NestJS existente.
- [ ] Garantir autenticação segura via Personal Access Tokens (`fm_<64 hex>`), persistindo apenas hash SHA-256 e prefixo mascarado no PostgreSQL, com permissão (`READ` / `READ_WRITE`) e escopo (`ALL` / `PERSONAL` / `FAMILY`).
- [ ] Disponibilizar 12 tools de leitura e 4 tools de escrita controlada de lançamentos reutilizando integralmente os serviços de domínio, transações ACID, RBAC (`VIEWER`), soft delete e regras de faturas/rateio existentes.
- [ ] Manter conformidade com LGPD e trilha de auditoria (`audit_logs`) registrando mutações MCP e bloqueios de segurança sem registrar payloads brutos de handshake/leitura.
- [ ] Disponibilizar gestão self-service de tokens MCP em `/account` com exibição única do segredo e snippet JSON pronto para clientes.

## Out of Scope

Explicitly excluded. Documented to prevent scope creep.

| Feature | Reason |
| --- | --- |
| OAuth 2.1 + PKCE + Dynamic Client Registration | Fora do escopo desta instância privada/familiar; clientes suportam Bearer PAT |
| SSE stateful e gerenciamento de sessão (`Mcp-Session-Id`) | Decisão explícita por transporte Streamable HTTP em modo stateless |
| MCP Resources e MCP Prompts | Primitivas opcionais fora do escopo; foco em Tools com Tool Annotations |
| CRUD administrativo via MCP (contas, cartões, faturas, metas, orçamentos, categorias, tags, membros) | Menor privilégio; escrita limitada ao core de lançamentos |
| Criação/edição de recorrências via MCP | Não faz parte do escopo selecionado de lançamentos |

---

## Assumptions & Open Questions

Every ambiguity is resolved or recorded here - nothing is left silently unclear.

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Topologia do servidor | Integrado ao backend NestJS existente (`McpModule` em `/mcp`) | Reutiliza Services, Prisma, ACID, RBAC e soft delete sem novo serviço | y |
| Autenticação | Personal Access Tokens (`Authorization: Bearer fm_...`, SHA-256 no PostgreSQL) | Compatível com Antigravity, Cursor, Claude Code, VS Code e scripts | y |
| Primitivas MCP | Apenas Tools com `readOnlyHint`, `destructiveHint`, `idempotentHint` | Suporte universal entre clientes MCP | y |
| Escopo funcional | 12 tools de leitura + 4 tools de escrita (criar/transferir/editar/excluir transação) | Atende consultas e lançamentos sem expor ações administrativas | y |
| Escopo de contexto | `ALL` por padrão, com trava opcional `PERSONAL` ou `FAMILY` por token | Equilibra praticidade e menor privilégio | y |
| Auditoria | Auditar tools de escrita e falhas/bloqueios via `McpAuditService`; pular `POST /mcp` bruto no `AuditLogInterceptor` | Alinhado ao `AD-011`, evita ruído de `initialize`/`tools/list`/leitura | y |
| Feature flag | `MCP_ENABLED=true` por padrão; `false`/`0`/`no`/`off` retorna HTTP 503 em `/mcp` | Permite desativar sem redeploy | y |
| Formato de resposta HTTP | `enableJsonResponse: true` (`application/json`), `405` em `GET`/`DELETE`, checagem de `Origin` | Compatível com proxies reversos e aderente à spec Streamable HTTP | y |
| Limite de tokens ativos | Máximo de 20 tokens ativos por usuário e `@Throttle` de 10 req/min em `POST /mcp/tokens` | Previne abuso e exaustão de chaves | y |
| Paginação máxima | `list_transactions` limita `limit` entre 1 e 100 (padrão 20) | Previne payloads excessivos para agentes | y |

**Open questions:** none - all resolved or logged above.

---

## User Stories

### P1: Transporte MCP Remoto Stateless e Feature Flag

**User Story**: As an MCP client, I want to communicate with `POST /mcp` over stateless Streamable HTTP so that I can discover and invoke tools without managing server sessions.

**Why P1**: Fundação obrigatória do protocolo MCP remoto.

**Acceptance Criteria**:

1. WHEN a client sends `POST /mcp` with a valid Bearer token and a JSON-RPC `initialize` request THEN the system SHALL return HTTP 200 with `Content-Type: application/json`, a valid JSON-RPC `result.serverInfo`, and no `Mcp-Session-Id` response header.
2. WHEN a client sends `GET /mcp` or `DELETE /mcp` THEN the system SHALL return HTTP 405 with header `Allow: POST` and a JSON-RPC 2.0 error payload (`code: -32000`).
3. IF `MCP_ENABLED` evaluates to `false` THEN the system SHALL reject requests to `/mcp` with HTTP 503 and a JSON-RPC 2.0 error payload (`code: -32000`).
4. The system SHALL instantiate an isolated `McpServer` and `StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })` per `POST /mcp` request and close both when the response closes.
5. WHEN two concurrent `POST /mcp` requests arrive with different tokens (`READ` and `READ_WRITE`) THEN the system SHALL execute each in its own `McpServer` instance with zero cross-request leakage of tools or context.

**Independent Test**: Enviar requisições HTTP `initialize`, `GET`, `DELETE` e duas chamadas concorrentes para `/mcp` e validar headers, códigos de status e ausência de `Mcp-Session-Id`.

---

### P1: Autenticação, Tokens PAT e Segurança de Origem

**User Story**: As a user, I want to create, list, and revoke scoped Personal Access Tokens so that external MCP clients access only what I authorize.

**Why P1**: Impede acesso não autorizado e protege contra vazamento de credenciais e DNS rebinding.

**Acceptance Criteria**:

1. WHEN an authenticated user calls `POST /mcp/tokens` with valid payload THEN the system SHALL create a `McpApiKey` with token format `fm_<64 hex>`, persist only its SHA-256 `tokenHash` and 11-character `tokenPrefix`, and return the plain `token` exactly once.
2. IF a user already has 20 active (non-revoked, non-expired) tokens when calling `POST /mcp/tokens` THEN the system SHALL reject the request with HTTP 400.
3. IF `scopeMode` is `FAMILY` without a valid `familyId` or for a family where the user is not a member THEN the system SHALL reject `POST /mcp/tokens` with HTTP 400 or HTTP 403.
4. IF `scopeMode` is `ALL` or `PERSONAL` and `familyId` is supplied THEN the system SHALL reject `POST /mcp/tokens` with HTTP 400.
5. WHEN an authenticated user calls `GET /mcp/tokens` THEN the system SHALL return the user's tokens ordered by `createdAt DESC` without exposing `tokenHash`.
6. WHEN an authenticated user calls `DELETE /mcp/tokens/:id` for a token they own THEN the system SHALL set `revokedAt` and return the sanitized token metadata; IF another user owns the token THEN the system SHALL return HTTP 403; IF it does not exist THEN the system SHALL return HTTP 404.
7. IF a request to `/mcp` carries an `Origin` header not listed in `getAllowedCorsOrigins()` THEN the system SHALL reject it with HTTP 403 and a JSON-RPC error payload.
8. WHEN a request to `/mcp` omits the `Origin` header THEN the system SHALL allow origin validation to pass for CLI and server clients.
9. IF a request to `/mcp` has a missing, malformed, unknown, revoked, expired, anonymized-user, or removed-family-member Bearer token THEN the system SHALL reject it with HTTP 401, header `WWW-Authenticate: Bearer realm="mcp"`, and a JSON-RPC error payload.
10. WHEN a user deletes their account via `DELETE /users/me` THEN the system SHALL physically delete all `McpApiKey` records owned by that user inside the same transaction.
11. WHEN a user exports their data via `GET /users/me/export` THEN the system SHALL include `mcpApiKeys` metadata inside `personalData` without exposing `tokenHash`.

**Independent Test**: Criar token via `McpTokensService`/`McpTokensController`, validar hash-only, testar bloqueios 400/401/403/404, testar exclusão e portabilidade LGPD em `UsersService`.

---

### P1: Tools de Leitura (12 Tools) e Isolamento de Contexto

**User Story**: As a user querying my finances via an AI assistant, I want 12 read-only MCP tools constrained by my token's context scope so that I can inspect balances, cards, invoices, transactions, budgets, goals, and reports safely.

**Why P1**: Entrega o valor principal de consulta financeira via MCP.

**Acceptance Criteria**:

1. WHEN a client with a `READ` token invokes `tools/list` THEN the system SHALL return exactly the 12 read tools (`list_families`, `list_family_people`, `list_accounts`, `list_credit_cards`, `get_invoice_details`, `list_transactions`, `list_categories`, `list_tags`, `list_budgets`, `list_goals`, `get_dashboard_summary`, `get_financial_reports`), each annotated with `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`.
2. WHILE a token has `scopeMode = PERSONAL`, IF a tool receives any `familyId` THEN the system SHALL return an error response (`isError: true`) without returning family data.
3. WHILE a token has `scopeMode = FAMILY`, WHEN a tool omits `familyId` THEN the system SHALL resolve the effective `familyId` to `token.familyId`; IF the tool receives a different `familyId` THEN the system SHALL return an error response (`isError: true`).
4. WHEN `get_invoice_details` is invoked for an invoice whose credit card `familyId` violates the token's `scopeMode` THEN the system SHALL return an error response (`isError: true`) without exposing invoice details.
5. WHEN `list_transactions` is invoked with `limit` omitted THEN the system SHALL default to 20 and SHALL reject values above 100.

**Independent Test**: Executar `McpReadToolsService` com tokens `ALL`, `PERSONAL` e `FAMILY` cobrindo as 12 tools, annotations e bloqueios cross-scope.

---

### P2: Tools de Escrita Controlada (4 Tools) e Auditoria MCP

**User Story**: As a user with a `READ_WRITE` token, I want to create, transfer, update, and delete transactions through MCP while preserving all accounting rules, RBAC protections, and audit trails.

**Why P2**: Habilita automação de lançamentos com segurança contábil e rastreabilidade.

**Acceptance Criteria**:

1. WHEN a client with a `READ_WRITE` token invokes `tools/list` THEN the system SHALL return all 16 tools (12 read tools plus `create_transaction`, `create_transfer`, `update_transaction`, `delete_transaction`).
2. WHEN a client with a `READ` token attempts to invoke any write tool THEN the system SHALL return an error (`isError: true` or JSON-RPC method/tool error) without mutating data.
3. WHEN `update_transaction` or `delete_transaction` targets a transaction whose `familyId` violates the token's `scopeMode` THEN the system SHALL return an error (`isError: true`) before calling `TransactionsService`.
4. The system SHALL annotate `delete_transaction` with `destructiveHint: true` and `readOnlyHint: false`.
5. WHEN any write tool executes (success or failure) THEN the system SHALL record an audit entry via `McpAuditService` with `method: 'MCP'`, `metadata.source: 'mcp'`, `toolName`, `tokenId`, `tokenPrefix`, sanitized payload (`sanitizePayload`), and masked `description: '[PRIVATE]'` when `isPrivate === true`.
6. WHEN an HTTP `POST /mcp` request passes through `AuditLogInterceptor` THEN the interceptor SHALL skip raw HTTP logging while continuing to audit mutative requests to `/mcp/tokens`.

**Independent Test**: Testar as 4 tools de escrita em `McpWriteToolsService`, bloqueio `VIEWER`, bloqueio cross-scope, auditoria LGPD e bypass seletivo do `AuditLogInterceptor`.

---

### P2: Gestão de Tokens MCP em `/account`

**User Story**: As a user, I want to view MCP server status, create tokens with custom permissions/scope/expiration, copy the secret and client JSON snippet once, and revoke tokens from `/account`.

**Why P2**: Permite usar o servidor MCP sem chamadas manuais à API REST.

**Acceptance Criteria**:

1. WHEN the user opens `/account` THEN the system SHALL render a "MCP Remoto (Tokens de Acesso)" section showing MCP status (`Ativo` / `Desativado`), endpoint URL (`${apiUrl}/mcp`), and the list of tokens with masked prefix, permission, scope, last usage, expiration, and status.
2. WHEN the user creates a new token in `/account` THEN the system SHALL open a one-time secret modal displaying the full `fm_...` token, a copy button, and a copyable JSON `mcpServers` configuration snippet containing `url` and `Authorization: Bearer <token>`.
3. WHEN the user confirms revocation of an active token in `/account` THEN the system SHALL call `DELETE /mcp/tokens/:id` and refresh the list showing status `Revogado`.

**Independent Test**: Executar `npm run lint` e `npm run build` no frontend e inspecionar o componente `McpTokensSection.tsx` integrado em `/account`.

---

### P3: Documentação Operacional e de Segurança

**User Story**: As a maintainer, I want updated README and secrets documentation covering remote MCP setup, `MCP_ENABLED`, and token rotation so that deployments stay secure.

**Why P3**: Consolida governança e onboarding.

**Acceptance Criteria**:

1. The system documentation SHALL describe the stateless Streamable HTTP endpoint `/mcp`, the `MCP_ENABLED` variable, token creation in `/account`, and a JSON client configuration example in `README.md`.
2. The system security guide SHALL document MCP Personal Access Token entropy, least-privilege scoping, rotation, and revocation procedures in `docs/SECURITY_SECRETS_GUIDE.md`.

---

## Edge Cases

- IF a token's `expiresAt` is in the past or equal to current time THEN the system SHALL reject it with HTTP 401.
- IF a `FAMILY`-scoped token belongs to a user later removed from that family THEN the system SHALL reject requests to `/mcp` with HTTP 401.
- IF updating `lastUsedAt` fails transiently THEN the system SHALL still authenticate and process the MCP request without failing.
- IF `POST /mcp` receives an unexpected internal error before headers are sent THEN the system SHALL respond with HTTP 500 and JSON-RPC error `code: -32603`.
- IF a `VIEWER` family member holds a `READ_WRITE` token and calls a write tool in that family THEN `TransactionsService` SHALL throw `ForbiddenException` and the tool SHALL return `isError: true` while auditing the failure.

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| --- | --- | --- | --- |
| MCP-01 | P1: Transporte MCP Remoto Stateless | Phase 1 | Verified |
| MCP-02 | P1: Autenticação e Tokens PAT | Phase 1 | Verified |
| MCP-03 | P1: Autenticação e Tokens PAT (LGPD) | Phase 1 | Verified |
| MCP-04 | P1: Autenticação e Tokens PAT | Phase 2 | Verified |
| MCP-05 | P1: Autenticação e Tokens PAT | Phase 2 | Verified |
| MCP-06 | P1: Autenticação e Segurança de Origem | Phase 2 | Verified |
| MCP-07 | P1: Tools de Leitura e Contexto | Phase 2 | Verified |
| MCP-08 | P2: Auditoria MCP | Phase 2 | Verified |
| MCP-09 | P1: Tools de Leitura (12 Tools) | Phase 3 | Verified |
| MCP-10 | P2: Tools de Escrita Controlada (4 Tools) | Phase 3 | Verified |
| MCP-11 | P1: Transporte MCP Remoto Stateless | Phase 3 | Verified |
| MCP-12 | P1: Transporte MCP Remoto Stateless (Concorrência) | Phase 3 | Verified |
| MCP-13 | P2: Gestão de Tokens MCP em `/account` | Phase 4 | Verified |
| MCP-14 | P3: Documentação Operacional e Segurança | Phase 4 | Verified |

**Coverage:** 14 total, 14 mapped to tasks, 0 unmapped.

---

## Success Criteria

- [ ] `POST /mcp` responds statelessly over Streamable HTTP with `application/json` and zero `Mcp-Session-Id` header.
- [ ] `READ` tokens expose exactly 12 tools; `READ_WRITE` tokens expose exactly 16 tools.
- [ ] `GET /mcp` and `DELETE /mcp` return HTTP 405 with `Allow: POST`.
- [ ] Backend `prisma validate`, `npm run build`, and full Jest test suite pass with zero failures or skipped tests.
- [ ] Frontend `npm run lint` and `npm run build` pass with zero errors.
