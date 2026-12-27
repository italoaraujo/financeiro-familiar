# OAuth 2.1 para MCP Remoto Tasks

## Execution Protocol (MANDATORY -- do not skip)

Implement these tasks with the `tlc-spec-driven` skill: **activate it by name and follow its Execute flow and Critical Rules.**

---

**Design**: `.specs/features/oauth21-mcp/design.md`
**Status**: Approved

---

## Test Coverage Matrix

| Code Layer | Required Test Type | Coverage Expectation | Location Pattern | Run Command |
| --- | --- | --- | --- | --- |
| Utility / Helper | unit | All branches & boundaries | `backend/test/unit/*.spec.ts` | `cd backend && npx jest <file>` |
| Service | unit | All branches; 1:1 to spec ACs; edge cases | `backend/test/unit/*.spec.ts` | `cd backend && npx jest <file>` |
| Guard / Controller | unit | Happy + edge + error paths | `backend/test/unit/*.spec.ts` | `cd backend && npx jest <file>` |
| OAuth 2.1 + MCP Flow | integration | Discovery -> DCR -> Authorize -> PKCE Token -> `/mcp` -> Rotation -> Reuse -> Revoke -> PAT | `backend/test/integration/*.spec.ts` | `cd backend && npm test` |
| Prisma Schema / Config / Docs | none | `prisma validate` + build gate | — | `cd backend && npm run build` |
| Frontend UI | none | ESLint + Next.js production build | `frontend/src/**` | `cd frontend && npm run lint && npm run build` |

## Gate Check Commands

| Gate Level | When to Use | Command |
| --- | --- | --- |
| Quick | After tasks with unit tests only | `cd backend && npx jest <spec-file>` |
| Full | After tasks with integration tests | `cd backend && npm run build && npm test` |
| Build | After schema/config/frontend tasks or end of phase | Backend build+test or Frontend `npm run lint && npm run build` |

---

## Execution Plan

### Phase 1: Config, Schema & LGPD

```
T1 -> T2 -> T3
```

### Phase 2: OAuth Services, Controllers & Dual-Auth Guard

```
T3 -> T4 -> T5 -> T6 -> T7
```

### Phase 3: End-to-End Integration Tests

```
T7 -> T8
```

### Phase 4: Frontend Consent, `/account` Connections & Docs

```
T8 -> T9 -> T10 -> T11 -> T12 -> T13
```

---

## Task Breakdown

### T1: Add OAuth config utility (`oauth.util.ts`) and env vars

**What**: Create `oauth.util.ts` (`isOAuthEnabled`, `isOAuthDcrEnabled`, `getMcpPublicUrl`, `getOAuthFrontendUrl`, `getMcpResourceUrl`, `isValidRedirectUri`) and document env vars in `.env.example` and `docker-compose.yml`.
**Where**: `backend/src/common/utils/oauth.util.ts`
**Depends on**: None
**Reuses**: `backend/src/common/utils/mcp.util.ts` pattern
**Requirement**: OAUTH-01

**Done when**:
- [x] All config helpers and `isValidRedirectUri` rules implemented
- [x] Env vars added to `.env.example` and `docker-compose.yml`
- [x] `backend/test/unit/oauth.util.spec.ts` passes

**Tests**: unit
**Gate**: quick

---

### T2: Add OAuth 2.1 Prisma models and regenerate client

**What**: Add `OAuthClient`, `OAuthAuthorizationCode`, `OAuthConnection`, `OAuthToken`, and relations on `User`/`Family` in `schema.prisma`, validate and regenerate client.
**Where**: `backend/prisma/schema.prisma`
**Depends on**: T1
**Reuses**: `McpTokenPermission` and `McpTokenScopeMode` enums
**Requirement**: OAUTH-02

**Done when**:
- [x] All 4 models and relations added with SHA-256 hash columns and indexes
- [x] `prisma validate`, `prisma generate`, and `npm run build` exit 0

**Tests**: none (schema — build gate only)
**Gate**: build

---

### T3: Extend sanitizer with OAuth keys and integrate OAuth into LGPD `UsersService`

**What**: Add `code`, `codeverifier`, `refreshtoken`, `accesstoken`, `clientsecret` to `SENSITIVE_KEYS` in `sanitizer.util.ts`, and include `oauthConnections` (no hashes) in `exportUserData` + delete `oAuthAuthorizationCode`/`oAuthConnection` in `anonymizeAndDeleteAccount`.
**Where**: `backend/src/modules/users/users.service.ts`
**Depends on**: T2
**Reuses**: `UsersService`, `sanitizePayload`
**Requirement**: OAUTH-03

**Done when**:
- [x] OAuth sensitive keys redacted by `sanitizePayload`
- [x] `exportUserData` exports `oauthConnections` without hashes; `anonymizeAndDeleteAccount` deletes user codes and connections
- [x] `sanitizer.util.spec.ts` and `users.service.spec.ts` pass

**Tests**: unit
**Gate**: quick

---

### T4: Implement `OAuthClientsService` (DCR RFC 7591)

**What**: Create service for registering public OAuth clients with validated `redirect_uris`, client lookup, and `OAUTH_DCR_ENABLED` check.
**Where**: `backend/src/modules/mcp/oauth/oauth-clients.service.ts`
**Depends on**: T3
**Reuses**: `PrismaService`, `oauth.util.ts`
**Requirement**: OAUTH-04

**Done when**:
- [x] Validates `redirect_uris`, enforces `OAUTH_DCR_ENABLED`, stores public client with `tokenEndpointAuthMethod: "none"`
- [x] `backend/test/unit/oauth-clients.service.spec.ts` passes

**Tests**: unit
**Gate**: quick

---

### T5: Implement `OAuthService` (PKCE `S256`, rotation, reuse detection, revocation)

**What**: Implement authorize info/decision, 60s single-use authorization code, `timingSafeEqual` PKCE `S256`, token exchange, refresh token rotation with reuse detection, RFC 7009 revocation, `validateAccessToken`, and user connection listing/revocation.
**Where**: `backend/src/modules/mcp/oauth/oauth.service.ts`
**Depends on**: T4
**Reuses**: `PrismaService`, `OAuthClientsService`, `oauth.util.ts`
**Requirement**: OAUTH-05

**Done when**:
- [x] All authorize/code/token/refresh/reuse/revoke/validate/connections flows implemented
- [x] `backend/test/unit/oauth.service.spec.ts` passes

**Tests**: unit
**Gate**: quick

---

### T6: Implement `WellKnownOAuthController` and `OAuthController`

**What**: Expose RFC 9728 / RFC 8414 discovery endpoints and `/oauth/{register,authorize/info,authorize/decision,token,revoke,connections}` with rate limits and `OAUTH_ENABLED` checks.
**Where**: `backend/src/modules/mcp/oauth/oauth.controller.ts`
**Depends on**: T5
**Reuses**: `JwtAuthGuard`, `@GetUser`, `@Throttle`, `OAuthClientsService`, `OAuthService`
**Requirement**: OAUTH-06

**Done when**:
- [x] Discovery, DCR, authorize, token (JSON + form-urlencoded), revoke, and connections routes wired
- [x] `backend/test/unit/oauth.controller.spec.ts` passes

**Tests**: unit
**Gate**: quick

---

### T7: Upgrade `McpAuthGuard` for dual-auth (`fmoa_` + `fm_`) and register in `McpModule`

**What**: Route `fmoa_` tokens to `OAuthService.validateAccessToken` and `fm_` tokens to `McpTokensService.validateBearerToken`, add `resource_metadata` to `WWW-Authenticate` when `OAUTH_ENABLED`, and wire providers/controllers into `McpModule`.
**Where**: `backend/src/modules/mcp/guards/mcp-auth.guard.ts`
**Depends on**: T6
**Reuses**: `McpTokensService`, `OAuthService`, `oauth.util.ts`
**Requirement**: OAUTH-07

**Done when**:
- [ ] Dual-auth handles both `fmoa_` and `fm_` cleanly
- [ ] `401` emits `resource_metadata` when `OAUTH_ENABLED=true`
- [ ] `mcp-guards.spec.ts` passes and Phase 2 build gate (`npm run build && npm test`) exits 0

**Tests**: unit
**Gate**: build

---

### T8: Add end-to-end OAuth 2.1 + MCP integration tests

**What**: Test full HTTP flow: `401 resource_metadata` -> RFC 9728 -> RFC 8414 -> DCR -> authorize -> PKCE `S256` token -> `POST /mcp` (`fmoa_`) -> refresh rotation -> reuse detection revokes connection -> revoke -> PAT `fm_` still works.
**Where**: `backend/test/integration/mcp-oauth21.spec.ts`
**Depends on**: T7
**Reuses**: Integration test pattern from `mcp-streamable-http.spec.ts`
**Requirement**: OAUTH-08

**Done when**:
- [ ] Full OAuth 2.1 + MCP lifecycle passes over real HTTP `fetch`
- [ ] `cd backend && npm run build && npm test` exits 0

**Tests**: integration
**Gate**: full

---

### T9: Support safe `?redirect=` in `/login`

**What**: Update `frontend/src/app/login/page.tsx` to redirect after login to a validated relative `?redirect=` path (blocking open redirects).
**Where**: `frontend/src/app/login/page.tsx`
**Depends on**: T8
**Reuses**: Next.js `useSearchParams` wrapped safely in `Suspense`
**Requirement**: OAUTH-09

**Done when**:
- [ ] Safe relative `?redirect=/oauth/authorize?...` preserved after login; unsafe values fall back to `/`
- [ ] `cd frontend && npm run lint` exits 0 errors

**Tests**: none (frontend — lint/build gate)
**Gate**: build

---

### T10: Build consent screen `/oauth/authorize`

**What**: Create `frontend/src/app/oauth/authorize/page.tsx` displaying client info, requested scopes, optional downgrade to read-only, `ALL`/`PERSONAL`/`FAMILY` selector, and approve/deny actions redirecting to the returned `redirectUrl`.
**Where**: `frontend/src/app/oauth/authorize/page.tsx`
**Depends on**: T9
**Reuses**: `useAuth`, `apiRequest`, `lucide-react`
**Requirement**: OAUTH-10

**Done when**:
- [ ] Redirects unauthenticated user to `/login?redirect=...` preserving query string
- [ ] Approves/denies cleanly and redirects to `redirectUrl`
- [ ] `cd frontend && npm run lint` exits 0 errors

**Tests**: none (frontend — lint/build gate)
**Gate**: build

---

### T11: Add `OAuthConnectionsSection.tsx` to `/account`

**What**: Create component listing OAuth connections and allowing revocation via `DELETE /oauth/connections/:id`, integrated into `frontend/src/app/account/page.tsx`.
**Where**: `frontend/src/components/account/OAuthConnectionsSection.tsx`
**Depends on**: T10
**Reuses**: `Modal`, `apiRequest`, `formatDateTime`
**Requirement**: OAUTH-11

**Done when**:
- [ ] Displays app name, permission, scope/family, last used, status, and disconnect confirmation
- [ ] `cd frontend && npm run lint && npm run build` exits 0

**Tests**: none (frontend — lint/build gate)
**Gate**: build

---

### T12: Document OAuth 2.1 in `README.md` and `SECURITY_SECRETS_GUIDE.md`

**What**: Document OAuth 2.1 endpoints, env vars, PKCE `S256`, rotation, reuse detection, DCR hardening, and emergency shutoff.
**Where**: `README.md`
**Depends on**: T11
**Reuses**: Existing documentation sections
**Requirement**: OAUTH-12

**Done when**:
- [ ] `README.md` and `docs/SECURITY_SECRETS_GUIDE.md` updated cleanly

**Tests**: none (docs — build gate)
**Gate**: build

---

### T13: Run full backend and frontend verification gate

**What**: Run final `prisma validate` (with cached engines), backend `npm run build && npm test`, and frontend `npm run lint && npm run build`.
**Where**: `backend/package.json`
**Depends on**: T12
**Reuses**: Existing project scripts
**Requirement**: OAUTH-08, OAUTH-12

**Done when**:
- [ ] Backend and frontend gates exit 0 with zero failures

**Tests**: none (verification gate)
**Gate**: build

---

## Task Granularity Check

| Task | Scope | Status |
| --- | --- | --- |
| T1–T13 | 1 cohesive deliverable per task | ✅ Granular |

## Diagram-Definition Cross-Check

| Task | Depends On (task body) | Diagram Shows | Status |
| --- | --- | --- | --- |
| T1 | None | start of Phase 1 | ✅ Match |
| T2 | T1 | T1 -> T2 | ✅ Match |
| T3 | T2 | T2 -> T3 | ✅ Match |
| T4 | T3 | T3 -> T4 | ✅ Match |
| T5 | T4 | T4 -> T5 | ✅ Match |
| T6 | T5 | T5 -> T6 | ✅ Match |
| T7 | T6 | T6 -> T7 | ✅ Match |
| T8 | T7 | T7 -> T8 | ✅ Match |
| T9 | T8 | T8 -> T9 | ✅ Match |
| T10 | T9 | T9 -> T10 | ✅ Match |
| T11 | T10 | T10 -> T11 | ✅ Match |
| T12 | T11 | T11 -> T12 | ✅ Match |
| T13 | T12 | T12 -> T13 | ✅ Match |

## Test Co-location Validation

| Task | Code Layer | Matrix Requires | Task Says | Status |
| --- | --- | --- | --- | --- |
| T1 | Utility | unit | unit | ✅ OK |
| T2 | Prisma Schema | none | none | ✅ OK |
| T3 | Utility / Service | unit | unit | ✅ OK |
| T4 | Service | unit | unit | ✅ OK |
| T5 | Service | unit | unit | ✅ OK |
| T6 | Controller | unit | unit | ✅ OK |
| T7 | Guard | unit | unit | ✅ OK |
| T8 | OAuth 2.1 + MCP Endpoint | integration | integration | ✅ OK |
| T9 | Frontend Page | none | none | ✅ OK |
| T10 | Frontend Page | none | none | ✅ OK |
| T11 | Frontend Component | none | none | ✅ OK |
| T12 | Docs | none | none | ✅ OK |
| T13 | Verification Gate | none | none | ✅ OK |
