# Recuperação de Senha e Módulo de E-mail Reutilizável Context

**Gathered:** 2026-12-31
**Spec:** `.specs/features/recuperacao-senha/spec.md`
**Status:** Approved

---

## Feature Boundary

Entregar um `MailModule` global e reutilizável no backend NestJS (SDK oficial `resend` + driver `console` restrito a `development`) e o fluxo completo de recuperação de senha (solicitação, validação, redefinição, invalidação de JWTs, confirmação por e-mail e UI Next.js 16) na branch `feature/recuperacao-senha`.

---

## Implementation Decisions

### Infraestrutura de E-mail e Domínio

- Domínio verificado no Resend: `mail.italoaraujo.dev` (`83876742-897b-4430-8d07-48d3da9866f0`, região `sa-east-1`).
- Remetente padrão: `Financeiro Familiar <nao-responda@mail.italoaraujo.dev>`.
- API key dedicada `sending_access` restrita a `mail.italoaraujo.dev` armazenada somente em `.env` (`RESEND_API_KEY`).
- Templates HTML responsivos e versão texto puro mantidos no código do backend (`backend/src/modules/mail/templates/`).
- Sem tabela extra `email_logs`: logs estruturados do NestJS com `maskEmail` + `resendId` e `AuditLog` existente.
- Degradação graciosa sem `RESEND_API_KEY`: `GET /auth/status` retorna `passwordResetEnabled: false`, frontend oculta o link no `/login` e endpoints de recuperação retornam `HTTP 503`. Em `APP_ENV=development`, `MAIL_DRIVER=console` permite testar sem enviar e-mail real.

### Fluxo de Recuperação e Segurança

- Link único `/reset-password?token=...` com token aleatório de 256 bits (armazenado apenas como hash SHA-256 em `password_reset_tokens`).
- Expiração do token: **30 minutos** (uso único).
- Cooldown por conta: **60 segundos**, validado no servidor + `@Throttle` por IP.
- Dois e-mails: (1) link de recuperação e (2) aviso de confirmação após troca de senha (não-bloqueante).
- Invalidação imediata de todos os JWTs antigos via `User.tokenVersion` (incremento atômico tanto na redefinição quanto em `UsersService.changePassword`), mantendo tokens MCP (`McpApiKey`) ativos.
- Pós-redefinição: redirecionar para `/login?passwordReset=1` com banner de sucesso, sem auto-login (`AD-027`).

### Agent's Discretion

- Layout visual responsivo do template base HTML seguindo a paleta escura/esmeralda do Finanças Familiar (com fallback seguro para clientes de e-mail claros).
- Estrutura interna de backoff exponencial (atraso base, jitter leve) no `ResendMailProvider`.
- Detalhes de microcopy em português nos estados de erro, cooldown e sucesso.

### Declined / Undiscussed Gray Areas → Assumptions

- Validação do token via `POST /auth/reset-password/validate` (no body JSON) para não expor o token bruto em query string/logs HTTP.
- Fallback de `FRONTEND_URL` para primeira origem de `ALLOWED_ORIGINS` ou `http://localhost:3000`.

---

## Specific References

- Seguir o padrão visual de `frontend/src/app/login/page.tsx` e `frontend/src/app/register/page.tsx` (logo, card slate-900/80, inputs slate-800, gradiente emerald/teal, rodapé `v{APP_VERSION}` e link `/privacy`).
- Reutilizar `evaluatePassword` / `evaluatePasswordRules` (`AD-025`), `maskEmail` / `sanitizePayload` (`AD-034`) e `@Throttle` (`AD-017`).
- Seguir boas práticas de `https://resend.com/setup.md` (`idempotencyKey`, verificação de `{ data, error }`, retry apenas em rede/`5xx`/`429` respeitando `retry-after`).

---

## Deferred Ideas

- Envio de e-mails em convites familiares (`FamilyInvitation`), alertas de orçamento/fatura vencida e boas-vindas usando `MailService.send(...)`.
- Webhooks do Resend (`email.bounced`, `email.complained`) para monitorar entregabilidade em produção.
- Fila assíncrona (BullMQ/Redis) caso o volume de e-mails cresça no futuro.
- Tabela `email_logs` para histórico persistido de envios por usuário/tipo.
