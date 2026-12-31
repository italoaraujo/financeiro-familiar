# Autocomplete de Campos de Lançamentos Context

**Gathered:** 2026-12-30
**Spec:** `.specs/features/autocomplete-campos/spec.md`
**Status:** Ready for design

---

## Feature Boundary

Ao selecionar uma sugestão no autocomplete do campo Descrição do modal de **Novo Lançamento** (`/transactions`), preencher automaticamente os campos correspondentes com base no último registro criado daquela descrição (`createdAt DESC`), respeitando edições manuais prévias, fallback para itens arquivados/excluídos e feedback visual discreto.

---

## Implementation Decisions

### Escopo por Aba e Modal

- Atuar nas **3 abas do modal de Novo Lançamento**:
  - **Despesa (`EXPENSE`)**: Categoria, Forma de Pagamento (`Conta Bancária / Dinheiro` vs `Cartão de Crédito`), Conta ou Cartão selecionado, e Tags.
  - **Receita (`INCOME`)**: Categoria, Conta de Destino e Tags.
  - **Transferência (`TRANSFER`)**: Conta Origem e Conta Destino.
- No **modal de Edição (`Editar Lançamento`)**, manter o comportamento atual: selecionar uma sugestão preenche **apenas a descrição**, sem alterar tags ou outros campos.
- Campos explicitamente **fora** do autopreenchimento: Valor (`amount`), Data, Horário, Parcelas (`totalInstallments`), Pessoa/Rateio, Privacidade (`isPrivate`) e Notas.

### Critério de "Último Registro"

- Ordenar por **último lançamento efetivamente criado** (`createdAt DESC`, desempate `id DESC`).
- Evita que parcelas futuras de compras parceladas antigas no cartão (cujo `transactionDate` cai meses à frente conforme `AD-020`) prevaleçam sobre lançamentos mais recentes.
- Manter exatamente as mesmas regras de isolamento do autocomplete atual: mesmo `type`, mesmo contexto (`familyId` ou pessoal `familyId: null`), `deletedAt: null` (`AD-010`) e privacidade (`OR: [{ isPrivate: false }, { userId }]`, `AD-003`).

### Respeito a Edições Manuais e Troca de Sugestão

- Preencher **apenas campos que o usuário ainda não alterou manualmente** desde a abertura do modal ou troca de aba.
- Campos preenchidos pelo próprio autocomplete **não** são marcados como editados manualmente — se o usuário escolher uma sugestão A e em seguida trocar para uma sugestão B no mesmo modal, os campos autopreenchidos atualizam para os dados da sugestão B (inclusive limpando tags se a sugestão B não tiver tags).
- Em **Despesa**, alterar manualmente `Conta` ou `Cartão` trava também `Forma de Pagamento` contra sobrescrita automática (bloco acoplado de método de pagamento).
- Fechar/reabrir o modal, trocar de aba ou alternar família reseta todo o rastreamento de campos editados manualmente.

### Fallback para Itens Arquivados ou Excluídos

- Se categoria, conta, cartão ou tag do último registro estiver arquivada (`Account.isArchived = true`, `CreditCard.isActive = false`) ou excluída logicamente (`deletedAt != null`), preencher normalmente os demais campos válidos e manter o valor atual do formulário para o item indisponível.
- Em **Despesa**, se a conta ou cartão do último lançamento estiver arquivado/excluído, **não** alterar a Forma de Pagamento nem a Conta/Cartão atual do formulário.
- Não realizar busca retroativa em transações mais antigas.
- Em **Transferência**, nunca permitir que o autopreenchimento deixe `accountId === destinationAccountId`.

### Feedback Visual e UX

- Manter o **dropdown atual simples** (somente a descrição e selo `anterior`, sem chips/subtextos extras).
- Exibir um **aviso visual sutil temporário** dentro do modal (auto-ocultação após ~5s e opção de fechar) após autopreencher pelo menos um campo, listando os campos preenchidos (ex.: `Preenchido pelo último lançamento: Categoria, Forma de pagamento, Cartão, Tags`).
- Se nenhum campo for aplicado (ex.: todos já editados manualmente ou registro não encontrado), não exibir o aviso.

### Agent's Discretion

- Arquitetura do endpoint backend (`GET /transactions/last-by-description` dedicado para preservar retrocompatibilidade de `GET /transactions/descriptions`), estratégia de cache em memória no frontend (TTL 5 minutos), duração exata do aviso temporário (5s) e estilo Tailwind harmônico com o tema escuro existente.

### Declined / Undiscussed Gray Areas → Assumptions

- Nenhuma área cinzenta foi recusada; todas as 6 decisões de produto foram confirmadas explicitamente com o usuário e registradas também em `spec.md` (`Assumptions & Open Questions`).

---

## Specific References

- Reaproveita o componente [AutocompleteInput.tsx](file:///opt/projetos/financeiro-familiar/frontend/src/components/ui/AutocompleteInput.tsx) e os padrões do endpoint `GET /transactions/descriptions` em [transactions.service.ts](file:///opt/projetos/financeiro-familiar/backend/src/modules/transactions/transactions.service.ts) e [transactions.controller.ts](file:///opt/projetos/financeiro-familiar/backend/src/modules/transactions/transactions.controller.ts).
- Conformidade com decisões arquiteturais ativas em `.specs/STATE.md`: `AD-003` (tenancy/privacidade), `AD-010` (soft delete), `AD-014` (RBAC VIEWER — endpoint é read-only), `AD-015` (tags), `AD-020` (parcelas com datas futuras), `AD-023` (`@MaxLength` em DTOs), `AD-029`/`AD-033` (modal de edição imutável), `AD-030`/`AD-031` (arquivamento de contas e cartões).

---

## Deferred Ideas

None - discussion stayed within feature scope.
