## Validation: recuperacao-senha

**Date**: 2026-12-31
**Spec**: `.specs/features/recuperacao-senha/spec.md`
**Diff range**: `b14757f..360b205` (`b14757f..HEAD`)
**Commits in range**: 16 (`5adb7d2`..`360b205`; 46 files changed, +3858 / -27)
**Verifier**: independent sub-agent (`author != verifier`)
**Result**: PASS

> Re-verification after fix commit `360b205` confirmed the previously flagged `PWD-02` TTL gap (mutant **M10**) and `PWD-03` literal-message assertion note (mutant **M11**) are both closed. **18/18 ACs PASS** and **11/11 discrimination sensor mutants (M1–M11) are KILLED** (0 surviving). Backend full suite gate passed on `8a93e1f` (**52 suites / 627 tests passed, 0 failed, 0 skipped**) and `password-reset.service.spec.ts` passed on `360b205` (**15/15 passed**, test-only change).

---

## Task Completion

| Task | Status | Notes |
| --- | --- | --- |
| T1 | ✅ Done | `resend` SDK in `backend/package.json` & lockfile; mail vars in `.env.example` and `docker-compose.yml` |
| T2 | ✅ Done | `mail.types.ts`, `base-layout.template.ts`, `password-reset.template.ts` + `mail-templates.spec.ts` |
| T3 | ✅ Done | `resend-mail.provider.ts`, `console-mail.provider.ts` + `resend-mail.provider.spec.ts` |
| T4 | ✅ Done | `mail.service.ts`, `mail.module.ts` (`@Global()`), registered in `app.module.ts` + `mail.service.spec.ts` |
| T5 | ✅ Done | `User.tokenVersion` and `PasswordResetToken` in `backend/prisma/schema.prisma` |
| T6 | ✅ Done | `resettoken` in `sanitizer.util.ts`; `tokenVersion` in `auth.service.ts`, `jwt.strategy.ts`, `users.service.ts` |
| T7 | ✅ Done | DTOs, `PasswordResetService`, and `password-reset.service.spec.ts` (fixed in `360b205` to assert `expiresAt` = `now + 30 min`, literal `30`, and literal neutral message) |
| T8 | ✅ Done | `AuthController` endpoints + `@Throttle` + `AuthModule` wiring + specs |
| T9 | ✅ Done | `lgpd-purge.ts` removes expired/used `PasswordResetToken` + `lgpd-purge.spec.ts` |
| T10 | ✅ Done | `api.ts` 401 bypass + `passwordResetEnabled`; `/login` link & banner |
| T11 | ✅ Done | `/forgot-password` page with neutral message and 60s countdown |
| T12 | ✅ Done | `/reset-password` page with `<Suspense>`, `replaceState`, validation, 8-rule checklist, redirect to `/login?passwordReset=1` |
| T13 | ✅ Done | `docs/SECURITY_SECRETS_GUIDE.md` section 7 + `.specs/STATE.md` (`AD-036`) |

---

## Per-AC Evidence Table (`MAIL-01`..`MAIL-06`, `PWD-01`..`PWD-12`)

| Requirement / AC | Spec-defined outcome | `file:line` + assertion expression | Status |
| --- | --- | --- | --- |
| **MAIL-01** | Resolve `'resend'` (`resend`/`auto` + non-empty `RESEND_API_KEY`), `'console'` (only `APP_ENV=development` + `MAIL_DRIVER=console`), else `'disabled'` | `backend/test/unit/mail.service.spec.ts:15-40` — `expect(resolveMailDriver({ MAIL_DRIVER: 'auto', RESEND_API_KEY: 're_123', APP_ENV: 'production' })).toBe('resend')` (and all 8 matrix cases covering `resend`/`auto`/`console`/`disabled`/whitespace/`staging`/`production`) | ✅ PASS |
| **MAIL-02** | Invoke Resend SDK with `from`, `to`, `subject`, `html`, `text`, `{ idempotencyKey }` when provided; return `{ id, driver: 'resend' }` | `backend/test/unit/resend-mail.provider.spec.ts:53-65` — `expect(result).toEqual({ id: 're_msg_123', driver: 'resend' });` / `expect(sendMock).toHaveBeenCalledWith({ from, to: baseOptions.to, subject: baseOptions.subject, html: baseOptions.html, text: baseOptions.text, replyTo: baseOptions.replyTo, tags: baseOptions.tags }, { idempotencyKey: 'password-reset/token-1' });` (`:75-103` covers omitted optional fields) | ✅ PASS |
| **MAIL-03** | Retry up to 3 total attempts with exponential backoff on `429` (honoring `retry-after`), `5xx`, or network error; abort immediately on other `4xx` | `backend/test/unit/resend-mail.provider.spec.ts:106-135` (`429` + `Retry-After: 2` → `sleep(2000)`, 2 calls); `:137-164` (`500` → `sleep(250)`, 2 calls); `:166-182` (network error → 3 calls, `sleep(100)`, `sleep(200)`); `:185-209` (`[400, 401, 403, 422]` → 1 call, `sleep` not called) | ✅ PASS *(minor non-blocking note: HTTP-date `retry-after`, `maxRetryAfterMs` cap, and `5xx` exhausting 3 attempts are not directly unit-tested)* |
| **MAIL-04** | Mask recipient via `maskEmail`, log returned `id` and `driver`, never log `RESEND_API_KEY`, raw reset tokens, or HTML bodies | `backend/test/unit/resend-mail.provider.spec.ts:67-73` — `expect(logs).toContain('m***@example.com');` / `expect(logs).toContain('re_msg_123');` / `expect(logs).not.toContain(baseOptions.to);` / `expect(logs).not.toContain(apiKey);` / `expect(logs).not.toContain('HTML_BODY_SECRET_TOKEN_123456');`; `:215-229` (`ConsoleMailProvider` asserts `token=[REDACTED]`, no raw token/email/HTML) | ✅ PASS |
| **MAIL-05** | When `APP_ENV !== 'development'` and `MAIL_DRIVER === 'console'`, treat as `'disabled'` and throw `ServiceUnavailableException` | `backend/test/unit/mail.service.spec.ts:31-36` — `expect(resolveMailDriver({ MAIL_DRIVER: 'console', RESEND_API_KEY: '', APP_ENV: 'production' })).toBe('disabled');` (and `staging` `:34-36`); `:42-60` — `await expect(service.send(...)).rejects.toThrow(ServiceUnavailableException);` | ✅ PASS |
| **MAIL-06** | Shared layout (`renderBaseEmailLayout`) escapes dynamic user-supplied strings with `escapeHtml` and always produces companion `text` body | `backend/test/unit/mail-templates.spec.ts:11-16` (`escapeHtml`); `:18-34` (`renderBaseEmailLayout` escapes `preheader`, `title`, `footerNote`); `:36-55` (`renderPasswordResetEmail` escapes `userName`/`resetUrl`, verifies `text`); `:57-79` (`renderPasswordChangedEmail` formats `America/Sao_Paulo`, escapes HTML, verifies `text`) | ✅ PASS |
| **PWD-01** | `GET /auth/status` returns `{ registrationEnabled, passwordResetEnabled }` reflecting `MailService.isEnabled()` | `backend/test/unit/auth.controller.spec.ts:32-52` — `await expect(controller.getStatus()).resolves.toEqual({ registrationEnabled: true, passwordResetEnabled: true });` (and `false` + omitted optional service fallback) | ✅ PASS |
| **PWD-02** | Generate 256-bit token, persist only SHA-256 hash with `expiresAt = now + 30 minutes`, invalidate prior unused tokens, send email with `idempotencyKey = "password-reset/<tokenId>"` | `backend/test/unit/password-reset.service.spec.ts:162-203` — asserts `updateMany` invalidates prior unused tokens, `createArg.tokenHash === sha256(rawToken)` (64 hex), `createArg.expiresAt` in `[beforeMs + 30 * 60 * 1000, afterMs + 30 * 60 * 1000]`, `emailArg.expiresInMinutes` equals literal `30`, and `emailArg.idempotencyKey` equals `'password-reset/prt-new'` | ✅ PASS *(M10 killed)* |
| **PWD-03** | Unknown email, anonymized user, 60s cooldown, or mail failure returns HTTP `200` with exact neutral message `"Se o e-mail informado estiver cadastrado, você receberá um link para redefinir sua senha em instantes."` | `backend/test/unit/password-reset.service.spec.ts:110-113,129-132,146-149,169-172,209-212` — asserts literal `'Se o e-mail informado estiver cadastrado, você receberá um link para redefinir sua senha em instantes.'` across all 5 scenarios; confirms no token/email on unknown/anon/cooldown and masked log on mail error | ✅ PASS *(M11 killed)* |
| **PWD-04** | When `passwordResetEnabled` is `false`, return HTTP `503` on all 3 reset endpoints | `backend/test/unit/password-reset.service.spec.ts:75-88` — asserts `ServiceUnavailableException` on `requestPasswordReset`, `validateResetToken`, `resetPassword`; `backend/test/unit/auth.controller.spec.ts:72-88,97-105,123-134` — asserts propagation / missing-service `503` | ✅ PASS |
| **PWD-05** | `@Throttle` 5/60000 on `forgot-password` and `reset-password`, 10/60000 on `reset-password/validate`; `@MaxLength` (`email <= 150`, `token <= 256`, `newPassword <= 128`) | `backend/test/unit/throttler-security.spec.ts:38-58` — asserts `THROTTLER:LIMITdefault` / `TTLdefault` = `5/60000`, `10/60000`, `5/60000`; `backend/test/unit/dto-maxlength-validation.spec.ts:302-334` — asserts `maxLength` errors for `email` (150), `token` (256), `newPassword` (128) | ✅ PASS |
| **PWD-06** | `/login` shows `"Esqueci minha senha"` link to `/forgot-password` only when `passwordResetEnabled` is `true`; `/forgot-password` shows neutral confirmation + 60s countdown | Code inspection (`Tests: none` in matrix): `frontend/src/app/login/page.tsx:148-156` (`passwordResetEnabled && <Link href="/forgot-password">Esqueci minha senha</Link>`); `frontend/src/app/forgot-password/page.tsx:10,59-64,159-165` (`RESEND_COOLDOWN_SECONDS = 60`, neutral message, `Reenviar link em ${cooldown}s`) | ✅ PASS |
| **PWD-07** | `POST /auth/reset-password/validate` hashes with SHA-256 and returns `{ valid: true }` iff exists, `usedAt === null`, `expiresAt > now`, user not anonymized; else `{ valid: false }` | `backend/test/unit/password-reset.service.spec.ts:220-266` — asserts `findUnique({ where: { tokenHash: sha256(rawToken) }, include: { user: true } })`, `{ valid: true }` for valid, `{ valid: false }` for missing/used/expired/anonymized | ✅ PASS |
| **PWD-08** | Weak password (failing 8 rules) or password equal to current throws `BadRequestException` (400) without marking token used | `backend/test/unit/password-reset.service.spec.ts:288-310` — asserts `BadRequestException` AND `expect(prisma.passwordResetToken.updateMany).not.toHaveBeenCalled()` for both weak and current password | ✅ PASS |
| **PWD-09** | Atomic `prisma.$transaction`: `updateMany({ where: { id, usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now } })` verifying `count === 1`, invalidates sibling tokens, updates `passwordHash`, increments `tokenVersion` by `1`, leaves `McpApiKey` untouched | `backend/test/unit/password-reset.service.spec.ts:312-360` — asserts `count === 0` throws `BadRequestException` with no user update/email; asserts exact `updateMany` filters, `bcrypt.compare`, `tokenVersion: { increment: 1 }`, and `mcpApiKey.deleteMany`/`updateMany` not called | ✅ PASS |
| **PWD-10** | `JwtStrategy.validate` rejects mismatched `tokenVersion` (`?? 0`) with `401`; `UsersService.changePassword` increments `tokenVersion`; `anonymizeAndDeleteAccount` and `lgpd-purge.ts` delete `PasswordResetToken`; `sanitizer.util.ts` redacts `resettoken` | `backend/test/unit/auth-security.spec.ts:177-213` (rejects `1` and omitted `undefined` vs `2` with `UnauthorizedException`); `backend/test/unit/users.service.spec.ts:212-228` (`tokenVersion: { increment: 1 }`); `:355-357` (`passwordResetToken.deleteMany`); `backend/test/unit/lgpd-purge.spec.ts:95-99` (`OR: [{ expiresAt: { lt: now } }, { usedAt: { not: null } }]`); `backend/test/unit/sanitizer.util.spec.ts:19-33` (`resetToken` & `reset_token` → `'[REDACTED]'`); `backend/test/unit/auth.service.spec.ts:76-80,192-196` (`tokenVersion` in JWT) | ✅ PASS |
| **PWD-11** | After reset commit, send confirmation email with `idempotencyKey = "password-changed/<tokenId>"` in non-blocking `try/catch` | `backend/test/unit/password-reset.service.spec.ts:355-378` — asserts `idempotencyKey: 'password-changed/prt-1'` and confirms rejection does not fail/rollback reset response, logging masked email | ✅ PASS |
| **PWD-12** | `/reset-password?token=...` validates via `POST /auth/reset-password/validate`, clears `?token=` via `window.history.replaceState`, live 8-rule checklist, redirects to `/login?passwordReset=1` without auto-login | Code inspection (`Tests: none` in matrix): `frontend/src/app/reset-password/page.tsx:41-89` (`window.history.replaceState({}, '', '/reset-password')` + `POST /auth/reset-password/validate`); `:221-257` (`evaluatePasswordRules` 8-rule checklist); `:113` (`router.replace('/login?passwordReset=1')`, no login/storage writes); `frontend/src/app/login/page.tsx:12-23,111-113` (banner on `?passwordReset=1`) | ✅ PASS |

**Status**: **18/18 ACs PASS** (0 gaps, 0 spec-precision gaps).

---

## Discrimination Sensor

Executed in isolated scratch directories (`/tmp/verifier-scratch-pwd/backend` on `8a93e1f` for M1–M9; `/tmp/verifier-scratch-pwd-recheck/backend` on `360b205` for M10–M11). Each source file was restored after its test run, scratch directories were deleted completely, and `git status --porcelain` confirmed an untouched real working tree (only `?? .specs/features/recuperacao-senha/validation.md`).

| Mutant | Target `file:line` | Behavior fault injected | Test run | Result |
| --- | --- | --- | --- | --- |
| **M1** | `backend/src/modules/mail/mail.service.ts:41` | Removed `&& appEnv === 'development'` guard (allow `console` outside dev) | `mail.service.spec.ts` | ✅ KILLED (`exit=1`, 1 failed, 5 passed) |
| **M2** | `backend/src/modules/mail/providers/resend-mail.provider.ts:90` | Returned `false` for `statusCode === 429` (stop retrying on 429) | `resend-mail.provider.spec.ts` | ✅ KILLED (`exit=1`, 1 failed, 9 passed) |
| **M3** | `backend/src/modules/mail/providers/resend-mail.provider.ts:93` | Changed `statusCode >= 500` → `statusCode >= 400` (retry on non-429 4xx) | `resend-mail.provider.spec.ts` | ✅ KILLED (`exit=1`, 4 failed, 6 passed) |
| **M4** | `backend/src/modules/auth/jwt.strategy.ts:43` | Disabled `tokenVersion` mismatch check (`if (false && ...)`) | `auth-security.spec.ts` | ✅ KILLED (`exit=1`, 1 failed, 14 passed) |
| **M5** | `backend/src/modules/auth/password-reset.service.ts:78` | Bypassed 60-second cooldown check (`if (false && ...)`) | `password-reset.service.spec.ts` | ✅ KILLED (`exit=1`, 1 failed, 14 passed) |
| **M6** | `backend/src/modules/auth/password-reset.service.ts:68` | Dropped `|| user.anonymizedAt` check in `requestPasswordReset` | `password-reset.service.spec.ts` | ✅ KILLED (`exit=1`, 1 failed, 14 passed) |
| **M7** | `backend/src/modules/auth/password-reset.service.ts:164` | Consumed token via `updateMany` before throwing `BadRequestException` on weak password | `password-reset.service.spec.ts` | ✅ KILLED (`exit=1`, 1 failed, 14 passed) |
| **M8** | `backend/src/modules/auth/password-reset.service.ts:186` | Dropped `consumed.count !== 1` atomic consumption check (`if (false && ...)`) | `password-reset.service.spec.ts` | ✅ KILLED (`exit=1`, 1 failed, 14 passed) |
| **M9** | `backend/src/common/utils/sanitizer.util.ts:9` | Removed `'resettoken'` from `SENSITIVE_KEYS` | `sanitizer.util.spec.ts` | ✅ KILLED (`exit=1`, 1 failed, 12 passed) |
| **M10** *(re-run on `360b205`)* | `backend/src/modules/auth/password-reset.service.ts:14` | Changed `RESET_TOKEN_TTL_MINUTES = 30` → `999` (30-min expiry broken) | `password-reset.service.spec.ts` | ✅ KILLED (`exit=1`, 1 failed, 14 passed) |
| **M11** *(new on `360b205`)* | `backend/src/modules/auth/password-reset.service.ts:17-18` | Changed `NEUTRAL_RESET_REQUEST_MESSAGE` to leak account existence | `password-reset.service.spec.ts` | ✅ KILLED (`exit=1`, 5 failed, 10 passed) |

**Sensor depth**: P0-full (11 manual behavior-level mutations covering auth, session, mail, retry, sanitizer, neutral message, and token TTL)
**Result**: **11/11 killed, 0 survived** — **PASS**

---

## Code Quality

| Check | Status |
| --- | --- |
| Minimum code / no scope creep | ✅ |
| Surgical changes (only files required by feature) | ✅ |
| Matches existing patterns/style | ✅ |
| Spec-anchored outcome check | ✅ (all exact spec literals & bounds asserted) |
| Per-layer Coverage Expectation met | ✅ (minor non-blocking note below for `resend-mail.provider.spec.ts`) |
| Documented guidelines followed (`backend/package.json` Jest, `frontend/package.json` ESLint + Next build) | ✅ |

---

## Edge Cases

- [x] Concurrent `POST /auth/reset-password` race condition (`count === 1` check inside `$transaction`) — covered and M8 killed
- [x] Second password reset after 60s invalidates previous unused token (`updateMany({ where: { userId, usedAt: null } })`) — covered
- [x] Malformed/expired token returns `BadRequestException` with `'Link de recuperação inválido ou expirado. Solicite um novo link.'` — covered
- [x] `MAIL_FROM` unset defaults to `'Financeiro Familiar <nao-responda@mail.italoaraujo.dev>'` — covered
- [x] `FRONTEND_URL` unset falls back to first `ALLOWED_ORIGINS`, then `'http://localhost:3000'` — covered
- [x] `/reset-password` without token or with rejected token renders invalid-link state linking to `/forgot-password` — inspected (`frontend/src/app/reset-password/page.tsx:161-190`)
- [x] `/login?passwordReset=1` displays confirmation banner — inspected (`frontend/src/app/login/page.tsx:12-23,111-113`)

---

## Gate Check

- **Backend full suite (`cd backend && npm test` on `8a93e1f`)**: **52 passed test suites (52 total), 627 passed tests (627 total), 0 failed, 0 skipped** (16.63 s)
- **Backend targeted re-check (`cd backend && npm test -- password-reset.service.spec.ts` on `360b205`)**: **1 passed suite, 15 passed tests, 0 failed, 0 skipped** (4.743 s; commit `360b205` modified only `backend/test/unit/password-reset.service.spec.ts`)
- **Test count before feature** (from `.specs/features/mcp-remoto-streamable-http/validation.md`): 47 suites / 577 tests
- **Test count after feature**: 52 suites / 627 tests (**+5 suites / +50 new tests**)
- **Diff stat (`git diff --stat b14757f..HEAD`)**: 46 files changed, 3858 insertions(+), 27 deletions(-)
- **Repository isolation**: `/tmp/verifier-scratch-pwd` and `/tmp/verifier-scratch-pwd-recheck` removed; `git status --porcelain` shows only `?? .specs/features/recuperacao-senha/validation.md`.
- **Host note**: During full `npm test`, Jest printed a non-fatal Prisma `debian-openssl-3.0.x` engine lookup stderr message from an existing test import; all 52 suites and 627 tests exited 0.

---

## Minor Non-Blocking Notes

1. `backend/test/unit/resend-mail.provider.spec.ts` (`MAIL-03`): HTTP-date `retry-after` parsing, `maxRetryAfterMs` capping, and `5xx` failing after all 3 attempts are implemented in `resend-mail.provider.ts` (`:62-84,136-157`) but not directly covered by dedicated unit tests.
2. `backend/test/unit/password-reset.service.spec.ts` (`PWD-07`): exact `expiresAt === now` boundary is implemented safely (`expiresAt.getTime() > Date.now()`) without a dedicated boundary test.
3. `backend/test/unit/password-reset.service.spec.ts` (`PWD-08`/`PWD-09`): `INVALID_RESET_TOKEN_MESSAGE` and `PASSWORD_RESET_SUCCESS_MESSAGE` are still compared via imported constants (non-blocking; runtime values match spec).

---

## Ranked Gaps

None.

---

## Lessons Check

The previously surviving mutant **M10** (asserting against an imported constant instead of the spec literal and omitting `expiresAt`) was fixed in `360b205`. Because the Verifier is restricted to writing only `.specs/features/recuperacao-senha/validation.md`, no edit was made to `.specs/lessons.md`; the orchestrator may optionally distill that pattern (`assert spec-defined numeric/string literals directly rather than importing the production constant`) into project lessons.
