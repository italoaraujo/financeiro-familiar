# MCP Remoto (Streamable HTTP Stateless) Context

**Gathered:** 2026-12-26
**Spec:** `.specs/features/mcp-remoto-streamable-http/spec.md`
**Status:** Approved for execution

---

## Feature Boundary

Servidor MCP Remoto integrado ao backend NestJS (`/mcp`) operando em transporte Streamable HTTP stateless (`enableJsonResponse: true`, sem `Mcp-Session-Id`), autenticado por Personal Access Tokens (`fm_...`) gerenciados em `/account`, expondo 12 tools de leitura e 4 tools de escrita controlada no core de lançamentos com auditoria MCP e conformidade LGPD.

---

## Implementation Decisions

### Topologia e Transporte
- Integrado diretamente ao backend NestJS existente (`McpModule`).
- `StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })`.
- `McpServer` e transport criados por requisição e fechados em `res.on('close')`.
- `GET /mcp` e `DELETE /mcp` retornam HTTP 405 (`Allow: POST`) com erro JSON-RPC `-32000`.
- Validação de header `Origin` contra `ALLOWED_ORIGINS` quando presente (clientes sem `Origin` permitidos).

### Autenticação e Escopo
- Personal Access Tokens dedicados com formato `fm_<64 hex>` (256 bits via `crypto.randomBytes(32)`).
- Persistência exclusiva de `tokenHash` (SHA-256 hex) e `tokenPrefix` (`fm_xxxxxxxx`) na tabela `mcp_api_keys`.
- Permissões: `READ` (padrão) e `READ_WRITE`.
- Contexto: `ALL` (padrão), `PERSONAL`, ou `FAMILY` travado em um `familyId` específico.
- Limite máximo de 20 tokens ativos por usuário e `@Throttle` de 10 req/min em `POST /mcp/tokens`.

### Primitivas e Tools
- Apenas Tools com MCP Tool Annotations (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint: false`).
- 12 tools de leitura reutilizando Services existentes.
- 4 tools de escrita (`create_transaction`, `create_transfer`, `update_transaction`, `delete_transaction`) registradas apenas para tokens `READ_WRITE`, delegando a `TransactionsService`.

### Auditoria, Flag e LGPD
- `MCP_ENABLED=true` por padrão; quando desativado, `/mcp` retorna HTTP 503.
- `AuditLogInterceptor` ignora apenas o path bruto `/mcp` (mantendo auditoria normal em `/mcp/tokens`).
- `McpAuditService` registra mutações MCP e falhas/bloqueios com `source: 'mcp'`, sanitizando payloads e protegendo `isPrivate`/`notes`.
- `UsersService.anonymizeAndDeleteAccount` remove todos os `McpApiKey` do usuário; `exportUserData` exporta apenas metadados sem `tokenHash`.

### Frontend
- Nova seção **"MCP Remoto (Tokens de Acesso)"** em `/account` com status, URL, criação, exibição única com snippet JSON e revogação.

### Agent's Discretion
- Resolução técnica de imports CommonJS do `@modelcontextprotocol/sdk` em TypeScript 5.3 via `paths` / Jest `moduleNameMapper` caso necessário.
- Detalhes de layout e ícones `lucide-react` na seção `/account` seguindo o tema dark slate/emerald/rose existente.

### Declined / Undiscussed Gray Areas → Assumptions
- Limite de paginação de `list_transactions` definido em máximo 100 itens por chamada (padrão 20) para evitar respostas excessivas.
- Formato de resposta HTTP `enableJsonResponse: true` selecionado por simplicidade e compatibilidade com proxies reversos.

---

## Specific References

- Arquitetura existente: NestJS 10, Prisma 5, PostgreSQL 16, Next.js 16.3.8 Turbopack.
- Decisões ativas respeitadas: `AD-003` (dual-context + RBAC), `AD-004` (ACID), `AD-010` (soft delete), `AD-011` (audit logs), `AD-014` (bloqueio `VIEWER`), `AD-017` (throttler + CORS allowlist), `AD-022` (bloqueio de exclusão em fatura fechada/paga), `AD-029`/`AD-033` (edição restrita de lançamento + rateio), `AD-034` (LGPD).

---

## Deferred Ideas

- OAuth 2.1 + PKCE + Dynamic Client Registration para conectores web diretos (Claude.ai / ChatGPT).
- MCP Resources (URIs de leitura) e MCP Prompts guiados.
- Escrita em módulos administrativos (contas, cartões, pagamento de faturas, metas, orçamentos, categorias, tags, famílias).
