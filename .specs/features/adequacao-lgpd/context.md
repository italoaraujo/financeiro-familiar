# Adequação à LGPD Context

**Gathered:** 2026-12-04
**Spec:** `.specs/features/adequacao-lgpd/spec.md`
**Status:** Ready for design

---

## Feature Boundary

Adequação técnica enxuta à LGPD para instância privada/familiar, cobrindo privacidade e retenção de logs de auditoria, página pública de privacidade com aceite no cadastro, autoatendimento completo dos direitos do titular em `/account` (retificação, senha, portabilidade JSON, logs próprios, exclusão com anonimização preservando histórico familiar) e fluxo de convite com aceite explícito, saída voluntária e transferência de titularidade em grupos familiares.

---

## Implementation Decisions

### Escopo Geral (Instância Privada / Familiar)
- Adotar modelo enxuto sem fluxo de reaceite versionado nem banner complexo de cookies de marketing (apenas cookies essenciais de sessão conforme `AD-027`).
- Expor informações de Controlador e Encarregado (DPO) na Política de Privacidade (`/privacy`) via endpoint público alimentado por variáveis de ambiente.

### Exclusão e Anonimização de Conta (Art. 18, VI)
- Aplicar anonimização tombstone no registro `User` (`name = 'Usuário excluído'`, `email = 'deleted_<id>@anonymized.local'`, `anonymizedAt = now()`) para não disparar `ON DELETE CASCADE` sobre transações compartilhadas.
- Excluir fisicamente dados estritamente pessoais (`familyId: null`) e grupos familiares solo em ordem topológica segura.
- Sanitizar descrição e notas de transações `isPrivate: true` do usuário em famílias compartilhadas, mantendo valores e saldos íntegros, e desvincular/anonimizar registros `Person`.
- Bloquear encerramento com `HTTP 409` caso o usuário seja `OWNER` de família com outros membros ativos.

### Grupos Familiares (Consentimento e Saída)
- Substituir a inserção direta pelo fluxo de convite pendente (`FamilyInvitation`), redirecionando inclusive `POST /families/:id/members` para gerar convite pendente.
- Permitir que membros não-`OWNER` saiam voluntariamente (`POST /families/:id/leave`).
- Permitir ao `OWNER` transferir a titularidade (`PATCH /families/:id/transfer-ownership`) ou excluir grupo solo (`DELETE /families/:id`).

### Agent's Discretion
- Detalhes de layout e ícones em `/privacy`, `/account` e `/family`, mantendo o padrão visual escuro (`slate-950`/`emerald`) e responsividade (`AD-005`, `AD-026`).
- Ordem topológica interna de limpeza em `UsersService.anonymizeAndDeleteAccount`, `FamiliesService.deleteFamily` e `lgpd-purge.ts`.

### Declined / Undiscussed Gray Areas → Assumptions
- Identificação de Controlador/DPO via `.env` com fallback padrão (`LGPD_CONTROLLER_NAME`, `LGPD_DPO_NAME`, `LGPD_DPO_EMAIL`).
- Prazos padrão de retenção configuráveis (`180` dias para PII em `AuditLog`, `90` dias para registros soft-deleted).

---

## Specific References

- Política de senha forte de 8 regras (`AD-025`): `backend/src/common/utils/password-rules.util.ts` e `frontend/src/lib/password-rules.ts`.
- Sessão sem `localStorage` (`AD-027`) e revogação persistente de JWT (`AD-023`): `TokenBlacklistService` e `frontend/src/lib/cookies.ts`.

---

## Deferred Ideas

- Fluxo de reaceite versionado de Política de Privacidade com tabela `ConsentVersion`.
- Envio de notificações de convite por e-mail via provedor SMTP.
- Período de carência configurável antes da anonimização definitiva da conta.
