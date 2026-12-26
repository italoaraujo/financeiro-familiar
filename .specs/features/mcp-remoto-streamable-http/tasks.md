# MCP Remoto (Streamable HTTP Stateless) Tasks

## Execution Protocol (MANDATORY -- do not skip)

Implement these tasks with the `tlc-spec-driven` skill: **activate it by name and follow its Execute flow and Critical Rules.**

---

**Design**: `.specs/features/mcp-remoto-streamable-http/design.md`
**Status**: Approved

---

## Test Coverage Matrix

> Generated from codebase and spec. Guidelines found: `.specs/STATE.md` (`AD-001`..`AD-034`), `backend/package.json` Jest config.

| Code Layer | Required Test Type | Coverage Expectation | Location Pattern | Run Command |
| --- | --- | --- | --- | --- |
| Utility / Helper | unit | All branches and boundary inputs | `backend/test/unit/*.spec.ts` | `cd backend && npx jest <file>` |
| Service (MCP, Users) | unit | All branches; 1:1 to spec ACs; all edge cases | `backend/test/unit/*.spec.ts` | `cd backend && npx jest <file>` |
| Guard / Interceptor | unit | Allow/deny/error paths + audit calls | `backend/test/unit/*.spec.ts` | `cd backend && npx jest <file>` |
| Controller | unit | All routes: happy + edge + error | `backend/test/unit/*.spec.ts` | `cd backend && npx jest <file>` |
| Streamable HTTP Endpoint | integration | Full HTTP lifecycle (`initialize`, `tools/list`, `tools/call`, `405`, `403`, `401`, `503`, concurrency) | `backend/test/integration/*.spec.ts` | `cd backend && npm test` |
| Prisma Schema / Config / Docs | none | Build + `prisma validate` only | — | `cd backend && npx prisma validate && npm run build` |
| Frontend UI Component | none | ESLint + Next.js production build (no frontend test runner configured) | `frontend/src/**` | `cd frontend && npm run lint && npm run build` |

## Gate Check Commands

| Gate Level | When to Use | Command |
| --- | --- | --- |
| Quick | After tasks with unit tests only | `cd backend && npx jest <spec-file>` |
| Full | After tasks with integration tests | `cd backend && npm test` |
| Build | After schema/config/frontend tasks or end of phase | `cd backend && npx prisma validate && npm run build && npm test` (and `cd frontend && npm run lint && npm run build` for Phase 4) |

---

## Execution Plan

Phases are ordered and run sequentially.

### Phase 1: Foundation

```
T1 -> T2 -> T3
```

### Phase 2: Tokens, Guards, Context & Audit

```
T3 -> T4 -> T5 -> T6 -> T7
```

### Phase 3: Stateless Server, 16 Tools & Integration Tests

```
T7 -> T8 -> T9 -> T10 -> T11
```

### Phase 4: Frontend UI & Documentation

```
T11 -> T12 -> T13
```

---

## Task Breakdown

### T1: Install MCP SDK + Zod, verify CJS/TS resolution, and create `mcp.util.ts`

**What**: Install `@modelcontextprotocol/sdk@^1.25.0` and `zod` in `backend/`, ensure CJS/TS resolution works with `nest build` and `jest`, and add `isMcpEnabled` utility with unit tests.
**Where**: `backend/src/common/utils/mcp.util.ts`
**Depends on**: None
**Reuses**: `backend/src/common/utils/swagger.util.ts` pattern
**Requirement**: MCP-01

**Done when**:
- [x] `@modelcontextprotocol/sdk` and `zod` installed and resolvable by both `nest build` and `jest`
- [x] `isMcpEnabled` returns `true` by default and `false` for `'false'`, `'0'`, `'no'`, `'off'`
- [x] `backend/test/unit/mcp.util.spec.ts` passes
- [x] `cd backend && npx jest test/unit/mcp.util.spec.ts && npm run build` exits 0

**Tests**: unit
**Gate**: quick

---

### T2: Add `McpApiKey` Prisma model, enums, and `MCP_ENABLED` env config

**What**: Add `McpTokenPermission`, `McpTokenScopeMode`, and `McpApiKey` (`mcp_api_keys`) to `schema.prisma`, regenerate Prisma client, and document `MCP_ENABLED` in `.env.example` and `docker-compose.yml`.
**Where**: `backend/prisma/schema.prisma`
**Depends on**: T1
**Reuses**: `RevokedToken` pattern in `backend/prisma/schema.prisma`
**Requirement**: MCP-02

**Done when**:
- [x] `McpTokenPermission`, `McpTokenScopeMode`, `McpApiKey`, and relations on `User` and `Family` defined
- [x] `MCP_ENABLED` added to `.env.example` and `docker-compose.yml`
- [x] `cd backend && npx prisma validate && npx prisma generate && npm run build` exits 0

**Tests**: none (schema/config — build gate only)
**Gate**: build

---

### T3: Integrate `McpApiKey` into LGPD export and account deletion in `UsersService`

**What**: Export `mcpApiKeys` metadata (excluding `tokenHash`) in `UsersService.exportUserData` and delete all user `mcpApiKey` records in `UsersService.anonymizeAndDeleteAccount`.
**Where**: `backend/src/modules/users/users.service.ts`
**Depends on**: T2
**Reuses**: Existing `prisma.$transaction` cleanup in `UsersService`
**Requirement**: MCP-03

**Done when**:
- [x] `exportUserData` includes `mcpApiKeys` in `personalData` without `tokenHash`
- [x] `anonymizeAndDeleteAccount` deletes all `mcpApiKey` rows owned by the user
- [x] Unit tests updated in `backend/test/unit/users.service.spec.ts` and passing

**Tests**: unit
**Gate**: quick

---

### T4: Implement `CreateMcpTokenDto` and `McpTokensService`

**What**: Create DTO and service for generating `fm_<64 hex>` tokens, SHA-256 hashing, max 20 active tokens enforcement, `scopeMode`/`familyId` validation, listing without hash, revocation with ownership check, and bearer validation with non-blocking `lastUsedAt` update.
**Where**: `backend/src/modules/mcp/mcp-tokens.service.ts`
**Depends on**: T3
**Reuses**: `PrismaService`, `TokenBlacklistService` SHA-256 pattern
**Requirement**: MCP-04

**Done when**:
- [x] `CreateMcpTokenDto` validates name, permission, scopeMode, familyId, and expiresInDays
- [x] `McpTokensService` passes all happy, boundary (20 tokens), expired, revoked, anonymized, removed-member, and BOLA unit tests in `backend/test/unit/mcp-tokens.service.spec.ts`

**Tests**: unit
**Gate**: quick

---

### T5: Implement `McpTokensController`

**What**: Create JWT-protected REST endpoints `GET /mcp/status`, `POST /mcp/tokens` (`@Throttle` 10/min), `GET /mcp/tokens`, and `DELETE /mcp/tokens/:id`.
**Where**: `backend/src/modules/mcp/mcp-tokens.controller.ts`
**Depends on**: T4
**Reuses**: `JwtAuthGuard`, `@GetUser`, `@Throttle`
**Requirement**: MCP-05

**Done when**:
- [x] All 4 routes implemented and rate-limited on `POST /mcp/tokens`
- [x] `backend/test/unit/mcp-tokens.controller.spec.ts` passes

**Tests**: unit
**Gate**: quick

---

### T6: Implement `McpOriginGuard`, `McpAuthGuard`, and `McpContextValidator`

**What**: Add shared types, origin guard (feature flag 503 + Origin allowlist 403), bearer auth guard (401 + `WWW-Authenticate`), and context validator (`resolveEffectiveFamilyId`, `assertEntityFamilyAllowed`, `assertWritePermission`).
**Where**: `backend/src/modules/mcp/mcp-context.validator.ts`
**Depends on**: T5
**Reuses**: `getAllowedCorsOrigins`, `isMcpEnabled`, `McpTokensService`
**Requirement**: MCP-06, MCP-07

**Done when**:
- [x] Disabled MCP returns 503 JSON-RPC error
- [x] Invalid `Origin` returns 403; missing `Origin` passes
- [x] Invalid/missing/revoked/expired token returns 401 with `WWW-Authenticate: Bearer realm="mcp"`
- [x] `McpContextValidator` enforces `ALL`/`PERSONAL`/`FAMILY` and `READ_WRITE`
- [x] `backend/test/unit/mcp-guards.spec.ts` passes

**Tests**: unit
**Gate**: quick

---

### T7: Implement `McpAuditService` and selective `/mcp` bypass in `AuditLogInterceptor`

**What**: Create `McpAuditService` to audit MCP mutations and security failures with LGPD sanitization, and skip raw `POST /mcp` in `AuditLogInterceptor` while keeping `/mcp/tokens` audited.
**Where**: `backend/src/modules/mcp/mcp-audit.service.ts`
**Depends on**: T6
**Reuses**: `AuditLogsService`, `sanitizePayload`
**Requirement**: MCP-08

**Done when**:
- [ ] `McpAuditService` logs `method: 'MCP'`, `metadata.source: 'mcp'`, `toolName`, `tokenId`, `tokenPrefix`, sanitized args, and `[PRIVATE]` masking
- [ ] `AuditLogInterceptor` skips only `cleanPath === '/mcp'`
- [ ] `mcp-audit.service.spec.ts` and updated `audit-log.interceptor.spec.ts` pass
- [ ] Phase 2 build gate (`npm run build && npm test`) passes

**Tests**: unit
**Gate**: build

---

### T8: Implement `McpReadToolsService` (12 Read Tools)

**What**: Add response serialization helper and register all 12 read-only MCP tools with Zod schemas, Tool Annotations, scope validation, `get_invoice_details` entity-level check, and `list_transactions` limit cap (1..100).
**Where**: `backend/src/modules/mcp/tools/mcp-read-tools.service.ts`
**Depends on**: T7
**Reuses**: `FamiliesService`, `AccountsService`, `CreditCardsService`, `TransactionsService`, `CategoriesService`, `TagsService`, `BudgetsService`, `GoalsService`, `ReportsService`
**Requirement**: MCP-09

**Done when**:
- [ ] All 12 read tools registered with `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`
- [ ] Cross-scope access blocked on `familyId` args and `get_invoice_details`
- [ ] `backend/test/unit/mcp-read-tools.service.spec.ts` passes

**Tests**: unit
**Gate**: quick

---

### T9: Implement `McpWriteToolsService` (4 Write Tools)

**What**: Register `create_transaction`, `create_transfer`, `update_transaction`, and `delete_transaction` with defense-in-depth permission check, target transaction `familyId` check, `TransactionsService` delegation, and `McpAuditService` logging.
**Where**: `backend/src/modules/mcp/tools/mcp-write-tools.service.ts`
**Depends on**: T8
**Reuses**: `TransactionsService`, `PrismaService`, `McpContextValidator`, `McpAuditService`
**Requirement**: MCP-10

**Done when**:
- [ ] All 4 write tools registered with proper annotations (`delete_transaction` has `destructiveHint: true`)
- [ ] `READ` token blocked defensively; cross-scope `update`/`delete` blocked; `VIEWER` blocked
- [ ] Success and failure executions audited via `McpAuditService`
- [ ] `backend/test/unit/mcp-write-tools.service.spec.ts` passes

**Tests**: unit
**Gate**: quick

---

### T10: Implement `McpServerFactory`, `McpController`, `McpModule`, and wire `AppModule`

**What**: Create per-request `McpServerFactory` (registers write tools only for `READ_WRITE`), `McpController` (`POST /mcp` stateless JSON + `GET/DELETE /mcp` -> 405 `Allow: POST`), `McpModule`, and import it in `AppModule`.
**Where**: `backend/src/modules/mcp/mcp.controller.ts`
**Depends on**: T9
**Reuses**: `McpOriginGuard`, `McpAuthGuard`, `McpReadToolsService`, `McpWriteToolsService`, `getAppVersion`
**Requirement**: MCP-11

**Done when**:
- [ ] `POST /mcp` creates fresh `McpServer` + `StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })` and closes on `res.on('close')`
- [ ] `GET /mcp` and `DELETE /mcp` return HTTP 405 with `Allow: POST`
- [ ] `McpModule` registered in `AppModule`
- [ ] `backend/test/unit/mcp.controller.spec.ts` passes and `npm run build` exits 0

**Tests**: unit
**Gate**: quick

---

### T11: Add Stateless Streamable HTTP Integration Tests

**What**: Create integration test suite sending real HTTP `fetch` calls to an ephemeral NestJS server covering `initialize`, `tools/list` (`READ` 12 vs `READ_WRITE` 16), `tools/call`, `405`, `403`, `401`, `503`, and concurrent requests with different tokens.
**Where**: `backend/test/integration/mcp-streamable-http.spec.ts`
**Depends on**: T10
**Reuses**: Existing integration test conventions in `backend/test/integration/`
**Requirement**: MCP-11, MCP-12

**Done when**:
- [ ] All Streamable HTTP protocol, auth, origin, feature flag, and concurrency assertions pass
- [ ] Phase 3 build gate (`cd backend && npm run build && npm test`) exits 0

**Tests**: integration
**Gate**: build

---

### T12: Add `McpTokensSection.tsx` and integrate into `/account`

**What**: Build the MCP token management section (status badge, endpoint URL, create modal, one-time secret + copyable JSON snippet modal, list table, revoke confirmation) and integrate it in `frontend/src/app/account/page.tsx`.
**Where**: `frontend/src/components/account/McpTokensSection.tsx`
**Depends on**: T11
**Reuses**: `Modal`, `apiRequest`, `formatDateTime`, `lucide-react`
**Requirement**: MCP-13

**Done when**:
- [ ] Section renders status, URL, create flow, one-time secret + JSON snippet, token list, and revoke flow
- [ ] `cd frontend && npm run lint && npm run build` exits 0

**Tests**: none (frontend has no test runner — lint + build gate)
**Gate**: build

---

### T13: Update Documentation and Run Full Verification

**What**: Document remote stateless Streamable HTTP MCP usage in `README.md` and token security/rotation in `docs/SECURITY_SECRETS_GUIDE.md`, then verify full backend and frontend builds and tests.
**Where**: `README.md`
**Depends on**: T12
**Reuses**: Existing docs formatting
**Requirement**: MCP-14

**Done when**:
- [ ] `README.md` and `docs/SECURITY_SECRETS_GUIDE.md` updated
- [ ] Full backend (`prisma validate && npm run build && npm test`) and frontend (`npm run lint && npm run build`) checks exit 0

**Tests**: none (docs + full verification gate)
**Gate**: build

---

## Task Granularity Check

| Task | Scope | Status |
| --- | --- | --- |
| T1–T13 | 1 cohesive deliverable/module per task | ✅ Granular |

## Diagram-Definition Cross-Check

| Task | Depends On (task body) | Diagram Shows | Status |
| --- | --- | --- | --- |
| T1 | None | start of Phase 1 | ✅ Match |
| T2 | T1 | T1 -> T2 | ✅ Match |
| T3 | T2 | T2 -> T3 | ✅ Match |
| T4 | T3 (Phase 1) | start of Phase 2 | ✅ Match |
| T5 | T4 | T4 -> T5 | ✅ Match |
| T6 | T5 | T5 -> T6 | ✅ Match |
| T7 | T6 | T6 -> T7 | ✅ Match |
| T8 | T7 (Phase 2) | start of Phase 3 | ✅ Match |
| T9 | T8 | T8 -> T9 | ✅ Match |
| T10 | T9 | T9 -> T10 | ✅ Match |
| T11 | T10 | T10 -> T11 | ✅ Match |
| T12 | T11 (Phase 3) | start of Phase 4 | ✅ Match |
| T13 | T12 | T12 -> T13 | ✅ Match |

## Test Co-location Validation

| Task | Code Layer | Matrix Requires | Task Says | Status |
| --- | --- | --- | --- | --- |
| T1 | Utility | unit | unit | ✅ OK |
| T2 | Prisma Schema / Config | none | none | ✅ OK |
| T3 | Service | unit | unit | ✅ OK |
| T4 | Service | unit | unit | ✅ OK |
| T5 | Controller | unit | unit | ✅ OK |
| T6 | Guard / Validator | unit | unit | ✅ OK |
| T7 | Service / Interceptor | unit | unit | ✅ OK |
| T8 | Service (Read Tools) | unit | unit | ✅ OK |
| T9 | Service (Write Tools) | unit | unit | ✅ OK |
| T10 | Controller / Factory | unit | unit | ✅ OK |
| T11 | Streamable HTTP Endpoint | integration | integration | ✅ OK |
| T12 | Frontend UI Component | none | none | ✅ OK |
| T13 | Docs | none | none | ✅ OK |
