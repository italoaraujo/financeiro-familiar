# Governança LGPD — Sistema Financeiro Pessoal e Familiar

Este documento reúne o inventário simplificado de tratamento de dados pessoais (ROPA, Art. 37 da Lei nº 13.709/2018), a política operacional de retenção/expurgo e o procedimento prático de resposta a incidentes (Art. 48) para instâncias privadas ou familiares.

---

## 1. Registro das Operações de Tratamento (ROPA Simplificado — Art. 37)

| Operação / Módulo | Dados Tratados | Finalidade | Base Legal (Art. 7º) | Compartilhamento | Retenção |
| ----------------- | -------------- | ---------- | -------------------- | ---------------- | -------- |
| Cadastro e Autenticação (`/auth`) | Nome, e-mail, hash bcrypt da senha, data do aceite (`privacyAcceptedAt`), IP/User-Agent no log | Identificação, controle de acesso e comprovação de aceite | Execução de contrato (Art. 7º, V) e cumprimento de obrigação legal/segurança | Não compartilhado com terceiros | Enquanto a conta estiver ativa (logs anonimizados após `LGPD_AUDIT_RETENTION_DAYS`) |
| Gestão Financeira Pessoal (`familyId = null`) | Contas, cartões, faturas, lançamentos, categorias, metas, orçamentos, tags | Controle financeiro individual do titular | Execução de contrato (Art. 7º, V) | Exclusivo do titular | Enquanto a conta estiver ativa; apagados fisicamente ao encerrar conta |
| Gestão Familiar Compartilhada (`familyId != null`) | Nome, e-mail (para membros que aceitaram convite) e lançamentos compartilhados (`isPrivate = false`) | Orçamento e rateio doméstico entre integrantes | Consentimento no aceite do convite (Art. 7º, I) e execução de contrato | Visível apenas aos membros do grupo familiar | Lançamentos compartilhados preservados com anonimização se um membro sair ou excluir a conta |
| Dependentes sem Login (`Person` sem `userId`) | Nome ou apelido e cor | Atribuição de despesas e rateio de compras | Legítimo interesse doméstico / poder familiar (Art. 7º, IX e Art. 14) | Visível apenas aos membros do grupo familiar | Removíveis via soft-delete e elegíveis ao expurgo após `LGPD_SOFT_DELETE_RETENTION_DAYS` |
| Auditoria e Segurança (`AuditLog`, `RevokedToken`) | ID do usuário/família, ação, endpoint, IP, User-Agent, payload sanitizado | Rastreabilidade contábil, prevenção a fraudes e revogação de sessão | Legítimo interesse e segurança (Art. 7º, IX e Art. 46) | Restrito ao próprio titular ou `OWNER`/`ADMIN` da família | PII/IP/payload anonimizados após `LGPD_AUDIT_RETENTION_DAYS` (padrão 180 dias) |

---

## 2. Política de Retenção e Rotina de Expurgo (`lgpd:purge`)

O sistema disponibiliza o script CLI idempotente `backend/prisma/lgpd-purge.ts` configurado pelas variáveis:

- `LGPD_AUDIT_RETENTION_DAYS` (padrão: `180` dias): limpa `ipAddress`, `userAgent`, `oldData` e `newData` de `audit_logs` anteriores ao corte.
- `LGPD_SOFT_DELETE_RETENTION_DAYS` (padrão: `90` dias): expurga fisicamente registros marcados com `deleted_at` anteriores ao corte que não possuam dependências ativas.
- `RevokedToken`: remove tokens expirados (`expires_at < now()`).

### Execução Manual e Agendamento (Cron / Docker)

```bash
# Em desenvolvimento (dentro de backend/)
npm run lgpd:purge

# Em produção (container api compilado)
docker compose exec api npm run lgpd:purge:prod
```

Exemplo de agendamento semanal via `cron` no host (todo domingo às 03:30):

```cron
30 3 * * 0 cd /opt/projetos/financeiro-familiar && docker compose exec -T api npm run lgpd:purge:prod >> /var/log/lgpd-purge.log 2>&1
```

---

## 3. Direitos do Titular (Art. 18) e Fluxos de Atendimento

Todos os direitos aplicáveis ao perfil do sistema estão disponíveis em autoatendimento na página **Minha Conta & Privacidade (`/account`)**:

1. **Confirmação e Acesso (Art. 18, I e II):** visualização dos dados cadastrais, famílias vinculadas, data do aceite da política e histórico de auditoria próprio.
2. **Retificação (Art. 18, III):** edição de nome, e-mail (mediante confirmação da senha atual) e alteração de senha com revogação imediata do token.
3. **Portabilidade (Art. 18, V):** download de pacote estruturado em JSON (`GET /users/me/export`) sem hashes de senha ou transações privadas de terceiros.
4. **Eliminação / Anonimização (Art. 18, VI):** encerramento irreversível (`DELETE /users/me`), apagando dados pessoais e famílias solo, sanitizando lançamentos privados em famílias compartilhadas e anonimizando `Person`, `AuditLog` e `User` para `"Usuário excluído"`.
5. **Revogação de Consentimento Familiar:** saída voluntária de grupos (`POST /families/:id/leave`) e aceite/recusa explícita de convites (`FamilyInvitation`).

---

## 4. Plano Prático de Resposta a Incidentes (Art. 48)

Em caso de suspeita ou confirmação de incidente de segurança envolvendo dados pessoais (vazamento de credenciais, exposição de banco de dados ou acesso não autorizado):

1. **Contenção Imediata (0–2 horas):**
   - Rotacionar `JWT_SECRET` e senhas de banco (`DB_PASSWORD`) seguindo [`SECURITY_SECRETS_GUIDE.md`](./SECURITY_SECRETS_GUIDE.md).
   - Reiniciar os containers da API para invalidar todos os tokens JWT emitidos anteriormente.
   - Bloquear IPs ou acessos externos indevidos no firewall / proxy reverso.
2. **Avaliação e Coleta de Evidências (2–24 horas):**
   - Inspecionar logs de auditoria (`audit_logs`) e logs de acesso do proxy reverso para identificar escopo, período e titulares afetados.
   - Preservar cópia segura dos registros relevantes antes de qualquer limpeza.
3. **Comunicação aos Titulares e à ANPD (prazo razoável — Art. 48, § 1º):**
   - Caso o incidente possa acarretar risco ou dano relevante aos titulares, comunicar os usuários afetados e a **Autoridade Nacional de Proteção de Dados (ANPD)** descrevendo: natureza dos dados afetados, titulares envolvidos, medidas técnicas de proteção adotadas, riscos relacionados e medidas mitigadoras tomadas.
4. **Correção e Prevenção:**
   - Corrigir a causa raiz no código ou infraestrutura, aplicar atualizações de segurança e registrar lições aprendidas.
