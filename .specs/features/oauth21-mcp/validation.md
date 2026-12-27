# OAuth 2.1 para MCP Remoto Validation

## Validation: oauth21-mcp

**Result**: PASS
**Date**: 2026-12-27
**Spec**: `.specs/features/oauth21-mcp/spec.md`
**Diff range**: `f23e25c..f42d511` (12 commits on branch `feature/mcp`)
**Verifier**: independent sub-agent (`author != verifier`)

---

## Task Completion

| Task | Status | Notes |
| ---- | ------ | ----- |
| T1 | ✅ Done | `oauth.util.ts` + env vars |
| T2 | ✅ Done | 4 OAuth Prisma models (`oauth_clients`, `oauth_authorization_codes`, `oauth_connections`, `oauth_tokens`) |
| T3 | ✅ Done | OAuth redaction keys + LGPD export/delete in `UsersService` |
| T4 | ✅ Done | `OAuthClientsService` (DCR RFC 7591) |
| T5 | ✅ Done | `OAuthService` (PKCE `S256`, rotation, reuse detection, RFC 7009 revoke) |
| T6 | ✅ Done | `WellKnownOAuthController` + `OAuthController` |
| T7 | ✅ Done | `McpAuthGuard` dual-auth (`fmoa_` + `fm_`) + `McpModule` wiring |
| T8 | ✅ Done | `backend/test/integration/mcp-oauth21.spec.ts` |
| T9 | ✅ Done | Safe `?redirect=` in `frontend/src/app/login/page.tsx` |
| T10 | ✅ Done | Consent screen at `frontend/src/app/oauth/authorize/page.tsx` |
| T11 | ✅ Done | `OAuthConnectionsSection.tsx` in `/account` |
| T12 | ✅ Done | `README.md` + `docs/SECURITY_SECRETS_GUIDE.md` |
| T13 | ✅ Done | Final gates recorded as completed in `tasks.md` |

---

## Spec-Anchored Acceptance Criteria

| Requirement / AC | `file:line` + assertion expression | Spec outcome | Status |
| ---------------- | ---------------------------------- | ------------ | ------ |
| **OAUTH-01** (env defaults, URL helpers, `isValidRedirectUri`) | `backend/test/unit/oauth.util.spec.ts:30-35` — `expect(isOAuthEnabled()).toBe(true); expect(isOAuthDcrEnabled()).toBe(true); expect(isOAuthEnabled('false')).toBe(false); expect(isOAuthEnabled('0')).toBe(false); expect(isOAuthDcrEnabled('OFF')).toBe(false); expect(isOAuthDcrEnabled('no')).toBe(false);`<br>`backend/test/unit/oauth.util.spec.ts:43-48` — `expect(getMcpPublicUrl()).toBe('http://localhost:3001'); expect(getMcpResourceUrl()).toBe('http://localhost:3001/mcp'); expect(getProtectedResourceMetadataUrl()).toBe('http://localhost:3001/.well-known/oauth-protected-resource/mcp'); expect(getOAuthFrontendUrl()).toBe('https://app.example.com');`<br>`backend/test/unit/oauth.util.spec.ts:55-64` — `expect(isValidRedirectUri('https://claude.ai/api/mcp/auth_callback')).toBe(true); expect(isValidRedirectUri('http://localhost:3000/callback')).toBe(true); expect(isValidRedirectUri('http://127.0.0.1:8080/cb')).toBe(true); expect(isValidRedirectUri('http://[::1]:5173/cb')).toBe(true); expect(isValidRedirectUri('http://evil.example.com/cb')).toBe(false); expect(isValidRedirectUri('https://claude.ai/cb#frag')).toBe(false); expect(isValidRedirectUri('javascript:alert(1)')).toBe(false); expect(isValidRedirectUri(' https://claude.ai/cb')).toBe(false); expect(isValidRedirectUri('not-a-url')).toBe(false);` | Defaults `OAUTH_ENABLED=true`, `OAUTH_DCR_ENABLED=true`, `MCP_PUBLIC_URL=http://localhost:3001`; accepts only `https://` or loopback `http://` without `#` | ✅ PASS |
| **OAUTH-02** (SHA-256 hash-only schema) | `backend/prisma/schema.prisma:592-676` — `model OAuthClient` (`@@map("oauth_clients")`), `model OAuthAuthorizationCode` (`codeHash @db.VarChar(64)`, `@@map("oauth_authorization_codes")`), `model OAuthConnection` (`@@map("oauth_connections")`), `model OAuthToken` (`accessTokenHash @db.VarChar(64)`, `refreshTokenHash @db.VarChar(64)`, `@@map("oauth_tokens")`) | Persist only SHA-256 hashes of codes, access tokens, and refresh tokens in PostgreSQL | ✅ PASS |
| **OAUTH-03** (Sanitizer + LGPD export/delete) | `backend/test/unit/sanitizer.util.spec.ts:141-146` — `expect(result.code).toBe('[REDACTED]'); expect(result.code_verifier).toBe('[REDACTED]'); expect(result.refresh_token).toBe('[REDACTED]'); expect(result.access_token).toBe('[REDACTED]'); expect(result.client_secret).toBe('[REDACTED]'); expect(result.grant_type).toBe('authorization_code');`<br>`backend/test/unit/users.service.spec.ts:316-317` — `expect(bundle.personalData.oauthConnections).toHaveLength(1); expect((bundle.personalData.oauthConnections[0] as any).tokens).toBeUndefined();`<br>`backend/test/unit/users.service.spec.ts:383-388` — `expect(prisma.oAuthAuthorizationCode.deleteMany).toHaveBeenCalledWith({ where: { userId: 'user-1' } }); expect(prisma.oAuthConnection.deleteMany).toHaveBeenCalledWith({ where: { userId: 'user-1' } });` | Redact OAuth secrets as `[REDACTED]`; delete user codes/connections on `DELETE /users/me`; export `oauthConnections` without hashes on `GET /users/me/export` | ✅ PASS |
| **OAUTH-04** (DCR RFC 7591) | `backend/test/unit/oauth-clients.service.spec.ts:47-56` — `expect(res.client_id).toMatch(/^mcp_[0-9a-f]{32}$/); expect(res.token_endpoint_auth_method).toBe('none'); expect(res.scope).toBe('mcp:read mcp:write'); expect(res.response_types).toEqual(['code']);`<br>`backend/test/unit/oauth-clients.service.spec.ts:61-70` — `rejects.toThrow(ServiceUnavailableException)` (`OAUTH_ENABLED='false'`), `rejects.toThrow(ForbiddenException)` (`OAUTH_DCR_ENABLED='false'`)<br>`backend/test/unit/oauth-clients.service.spec.ts:74-92` — `rejects.toThrow(BadRequestException)` for empty `redirect_uris`, `http://evil.example/cb`, `https://claude.ai/cb#frag`, `client_secret_post`, `implicit` | Public client (`tokenEndpointAuthMethod: "none"`), `503` when OAuth disabled, `403` when DCR disabled, `400` on invalid `redirect_uri`/method/grant | ✅ PASS |
| **OAUTH-05** (Auth code + PKCE `S256`, rotation, reuse, revoke) | `backend/test/unit/oauth.service.spec.ts:74-103` — `rejects.toThrow(BadRequestException)` on `plain`, unregistered `redirect_uri`, invalid `resource`<br>`backend/test/unit/oauth.service.spec.ts:116-138` — `expect(denied.redirectUrl).toContain('error=access_denied'); expect(approved.redirectUrl).toContain('code=fmac_'); expect(saved.permission).toBe(McpTokenPermission.READ); expect(saved.scope).toBe('mcp:read'); expect(saved.scopeMode).toBe(McpTokenScopeMode.PERSONAL); expect(saved.codeHash).toHaveLength(64);`<br>`backend/test/unit/oauth.service.spec.ts:169-178` — `expect(tokens.access_token).toMatch(/^fmoa_[0-9a-f]{64}$/); expect(tokens.refresh_token).toMatch(/^fmor_[0-9a-f]{64}$/); expect(tokens.token_type).toBe('Bearer'); expect(tokens.expires_in).toBe(OAUTH_ACCESS_TOKEN_TTL_SECONDS);`<br>`backend/test/unit/oauth.service.spec.ts:191-225` — bad PKCE verifier `rejects.toThrow(BadRequestException)`; code replay `rejects.toThrow(BadRequestException)` and revokes `conn-replay`<br>`backend/test/unit/oauth.service.spec.ts:242-274` — refresh rotates (`rotatedAt` set) and reuse revokes `conn-1` (`BadRequestException`)<br>`backend/test/unit/oauth.service.spec.ts:278-285` — `revokeToken` returns `{ revoked: true }` for unknown and valid tokens<br>`backend/test/unit/oauth.service.spec.ts:307-325` — `validateAccessToken` returns `McpAuthContext` and throws `UnauthorizedException` when expired<br>`backend/test/unit/oauth.service.spec.ts:330-338` — `revokeConnection` throws `NotFoundException` / `ForbiddenException` | Single-use 60s code (SHA-256), `S256` PKCE (`timingSafeEqual`), downgrade `READ_WRITE -> READ`, `fmoa_` (3600s) + `fmor_` rotation, reuse revokes connection, RFC 7009 idempotent `200`, ownership check `403` | ✅ PASS |
| **OAUTH-06** (Discovery RFC 9728/8414 & `OAuthController`) | `backend/test/unit/oauth.controller.spec.ts:34-35` — `expect(controller.getProtectedResourceMetadata()).toEqual(expected); expect(controller.getProtectedResourceMcpMetadata()).toEqual(expected);`<br>`backend/test/unit/oauth.controller.spec.ts:40-52` — `expect(withDcr.issuer).toBe('https://api.example.com'); expect(withDcr.code_challenge_methods_supported).toEqual(['S256']); expect(withDcr.token_endpoint_auth_methods_supported).toEqual(['none']); expect(withoutDcr.registration_endpoint).toBeUndefined();`<br>`backend/test/unit/oauth.controller.spec.ts:57-58` — throws `ServiceUnavailableException` when `OAUTH_ENABLED='false'`<br>`backend/test/unit/oauth.controller.spec.ts:91-92` — `expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store'); expect(res.setHeader).toHaveBeenCalledWith('Pragma', 'no-cache');`<br>`backend/test/unit/oauth.controller.spec.ts:98-100` — throttle metadata `10`/`20`/`20` | RFC 9728/8414 discovery metadata, `503` when disabled, `Cache-Control: no-store`, rate limits on `register`/`token`/`revoke` | ✅ PASS |
| **OAUTH-07** (Dual-auth `McpAuthGuard`) | `backend/test/unit/mcp-guards.spec.ts:116-119` — `expect(res.statusCode).toBe(401); expect(res.headers['WWW-Authenticate']).toBe('Bearer realm="mcp", resource_metadata="http://localhost:3001/.well-known/oauth-protected-resource/mcp"');`<br>`backend/test/unit/mcp-guards.spec.ts:127` — `expect(res.headers['WWW-Authenticate']).toBe('Bearer realm="mcp"');` (`OAUTH_ENABLED='false'`)<br>`backend/test/unit/mcp-guards.spec.ts:156-175` — routes `fm_` to `McpTokensService` (`expect(oauthService.validateAccessToken).not.toHaveBeenCalled()`) and `fmoa_` to `OAuthService`<br>`backend/test/integration/mcp-streamable-http.spec.ts:363-366` — `expect(res.headers.get('www-authenticate')).toContain('resource_metadata="http://localhost:3001/.well-known/oauth-protected-resource/mcp"');` | Dual-auth `fmoa_` + `fm_` with `resource_metadata` header on `401` while `OAUTH_ENABLED=true` | ✅ PASS |
| **OAUTH-08** (End-to-end OAuth 2.1 + MCP HTTP) | `backend/test/integration/mcp-oauth21.spec.ts:242-363` — `401` + `resource_metadata` → RFC 9728 → RFC 8414 → DCR `201` → `handleAuthorizeDecision` → form-urlencoded `POST /oauth/token` `200` (`no-store`, `fmoa_`, `fmor_`) → `POST /mcp` (`16` tools) → refresh rotation → reuse `400` → revoked access token `401` → PAT `fm_` still `200` (`12` tools) | Full OAuth 2.1 + MCP Streamable HTTP lifecycle with PAT coexistence | ✅ PASS |
| **OAUTH-09** (Safe `?redirect=` in `/login`) | `frontend/src/app/login/page.tsx:59-70` — checks `rawRedirect.startsWith('/') && !rawRedirect.startsWith('//') && !rawRedirect.includes('\\')`, falls back to `'/'` (static check; frontend has no unit test layer per `tasks.md` matrix) | Relative `?redirect=` preserved; external/unsafe values redirect to `/` | ✅ PASS |
| **OAUTH-10** (Consent screen `/oauth/authorize`) | `frontend/src/app/oauth/authorize/page.tsx:61,100-112,188,208-220` — fetches `/oauth/authorize/info`, supports read-only downgrade & `ALL`/`PERSONAL`/`FAMILY`, submits `/oauth/authorize/decision`, redirects via `window.location.assign(res.redirectUrl)` | Interactive consent screen wired to backend authorize endpoints | ✅ PASS |
| **OAUTH-11** (Connected apps in `/account`) | `frontend/src/components/account/OAuthConnectionsSection.tsx:39,50,71,96` & `frontend/src/app/account/page.tsx:7,492` — renders "Aplicativos OAuth Conectados", lists `/oauth/connections`, revokes via `DELETE /oauth/connections/:id` | User can view and immediately revoke OAuth connections in `/account` | ✅ PASS |
| **OAUTH-12** (Docs) | `README.md:180-190` — documents OAuth 2.1 endpoints and env vars (`OAUTH_ENABLED`, `OAUTH_DCR_ENABLED`, `MCP_PUBLIC_URL`, `OAUTH_FRONTEND_URL`)<br>`docs/SECURITY_SECRETS_GUIDE.md:149-160` — documents PKCE `S256`, rotation/reuse detection, DCR hardening, and emergency shutoff | Complete operational and security documentation | ✅ PASS |

---

## Discrimination Sensor

Executed in isolated temporary copy `/tmp/oauth-sensor-scratch` (with symlinked `node_modules`; real repository untouched, scratch deleted after run).

| Mutant | Target `file:line` | Behavior fault injected | Test run | Result |
| ------ | ------------------ | ----------------------- | -------- | ------ |
| M1 | `backend/src/modules/mcp/oauth/oauth.service.ts:183` | Accept non-`S256` (`'plain'`) in `OAuthService.getAuthorizeInfo` | `test/unit/oauth.service.spec.ts` | ✅ KILLED (`exit=1`, 1 failed / 7 passed) |
| M2 | `backend/src/modules/mcp/oauth/oauth.service.ts:364` | Skip PKCE `verifyPkceS256` check in `OAuthService.exchangeAuthorizationCode` | `test/unit/oauth.service.spec.ts` | ✅ KILLED (`exit=1`, 1 failed / 7 passed) |
| M3 | `backend/src/modules/mcp/oauth/oauth.service.ts:446` | Skip refresh token reuse detection (`if (tokenRecord.rotatedAt)`) in `OAuthService.exchangeRefreshToken` | `test/unit/oauth.service.spec.ts` + `test/integration/mcp-oauth21.spec.ts` | ✅ KILLED (`exit=1`, 2 failed / 7 passed) |
| M4 | `backend/src/common/utils/oauth.util.ts:79` | Allow `http://evil.example` in `isValidRedirectUri` | `test/unit/oauth.util.spec.ts` + `test/unit/oauth-clients.service.spec.ts` | ✅ KILLED (`exit=1`, 2 failed / 4 passed) |
| M5 | `backend/src/modules/mcp/guards/mcp-auth.guard.ts:58` | Skip `fmoa_` routing in `McpAuthGuard` (always call `mcpTokensService`) | `test/unit/mcp-guards.spec.ts` + `test/integration/mcp-oauth21.spec.ts` | ✅ KILLED (`exit=1`, 2 failed / 10 passed) |
| M6 | `backend/src/modules/mcp/guards/mcp-auth.guard.ts:21` | Omit `resource_metadata` in `McpAuthGuard.buildWwwAuthenticateHeader` | `test/unit/mcp-guards.spec.ts` + `test/integration/mcp-oauth21.spec.ts` | ✅ KILLED (`exit=1`, 2 failed / 10 passed) |

**Sensor depth**: P0-full (6 targeted behavior-level mutations across all critical auth/PKCE/DCR/guard paths)
**Sensor result**: **6/6 KILLED** (0 survived)

---

## Gate Check

- **Command**: `npm --prefix backend test`
- **Result**: **52/52 test suites passed, 599/599 tests passed, 0 failed** (note: one expected `AuditLogsService` error log and one Prisma engine warning printed during unrelated suites; exit code `0`).

---

## Ranked Gaps

None

*(Non-blocking observation for future hardening: `oauth.service.spec.ts` does not yet have dedicated unit cases for anonymized user or removed `FAMILY` member inside `validateAccessToken`, nor for `OAUTH-09`..`11` automated frontend unit tests since the Test Coverage Matrix uses lint/build for frontend UI. Both are outside failing criteria.)*
