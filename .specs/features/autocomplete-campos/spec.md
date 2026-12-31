# Autocomplete de Campos de Lançamentos Specification

## Problem Statement

Atualmente, ao selecionar uma descrição no autocomplete do modal de novo lançamento (`/transactions`), o sistema preenche apenas o texto da descrição. O usuário ainda precisa selecionar manualmente categoria, forma de pagamento (conta ou cartão), conta/cartão específico e tags — mesmo quando repete compras recorrentes (ex.: supermercado, combustível, assinaturas ou transferências habituais). Isso gera atrito repetitivo no uso diário e aumenta a chance de inconsistências na categorização.

## Goals

- [ ] Disponibilizar consulta backend segura e otimizada (`GET /transactions/last-by-description`) que retorna os metadados do último lançamento criado (`createdAt DESC`) correspondente à descrição, tipo e escopo (pessoal/familiar) selecionados.
- [ ] Autopreencher automaticamente no modal de Novo Lançamento os campos correspondentes ao selecionar uma sugestão do autocomplete nas 3 abas: Despesa (categoria, forma de pagamento, conta/cartão e tags), Receita (categoria, conta de destino e tags) e Transferência (conta origem e conta destino).
- [ ] Respeitar integralmente edições manuais do usuário no modal (preenchendo apenas campos não editados manualmente) e aplicar fallback seguro quando categoria, conta, cartão ou tag do último registro estiver arquivado ou excluído.
- [ ] Manter o dropdown atual simples (apenas descrição) e exibir um aviso visual sutil temporário no modal informando os campos preenchidos automaticamente, preservando o modal de Edição restrito apenas à descrição.

## Out of Scope

Explicitly excluded. Documented to prevent scope creep.

| Feature | Reason |
| ------- | ------ |
| Autopreenchimento de Valor (`amount`), Data/Horário, Parcelas (`totalInstallments`), Pessoa/Rateio, Privacidade (`isPrivate`) ou Notas | O usuário solicitou explicitamente apenas categoria, forma de pagamento, cartão/conta e tags (além de contas origem/destino em transferência); preencher valor ou parcelas geraria risco de lançamento incorreto. |
| Autopreenchimento de campos no modal de Edição | No modal de edição, categoria, forma de pagamento e conta/cartão são imutáveis (`AD-029`/`AD-033`), e o usuário optou por manter o autocomplete de edição preenchendo apenas a descrição. |
| Enriquecimento visual dos itens do dropdown com badges de categoria/conta | O usuário optou por manter o dropdown atual simples (somente descrição), reduzindo poluição visual e evitando joins pesados durante a digitação. |
| Busca retroativa em registros mais antigos caso a conta/cartão do último registro esteja arquivada | O usuário optou por manter o último registro como fonte única e apenas preservar o valor atual do formulário para campos indisponíveis. |
| Alteração do contrato de retorno (`string[]`) de `GET /transactions/descriptions` | Mantém retrocompatibilidade total e alta performance durante a digitação, disparando busca de metadados apenas na seleção explícita de uma sugestão. |

---

## Assumptions & Open Questions

Every ambiguity is resolved or recorded here - nothing is left silently unclear.

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --------------------- | -------------- | --------- | ---------- |
| Escopo por aba e modal | Novo Lançamento nas 3 abas (`EXPENSE`, `INCOME`, `TRANSFER`); modal de Edição apenas descrição | Decisão confirmada pelo usuário na entrevista de especificação; em Transferência preenche Conta Origem e Conta Destino | y |
| Critério de "último registro" | Mais recentemente criado (`createdAt DESC`, desempate `id DESC`) | Decisão confirmada pelo usuário; evita que parcelas futuras de compras antigas no cartão passem na frente de lançamentos recentes | y |
| Respeito a edições manuais | Preencher apenas campos não alterados manualmente desde a abertura do modal ou troca de aba | Decisão confirmada pelo usuário; preserva escolhas intencionais já feitas antes da seleção da descrição | y |
| Troca entre sugestões e acoplamento de pagamento | Campos autopreenchidos continuam atualizáveis ao escolher segunda sugestão; editar Conta ou Cartão em Despesa também trava Forma de Pagamento | Decisão confirmada pelo usuário; evita estados inconsistentes entre modo de pagamento e conta/cartão selecionado | y |
| Itens arquivados ou excluídos no último registro | Preencher normalmente os demais campos válidos e manter o valor atual do formulário para itens arquivados/excluídos (em Despesa, cartão/conta arquivado não altera forma de pagamento nem conta/cartão; tags excluídas são ignoradas) | Decisão confirmada pelo usuário; impede seleção de opções inexistentes nos combos do modal | y |
| Feedback visual | Manter dropdown simples (só descrição) e exibir aviso sutil temporário no modal (5s, dispensável) listando os campos preenchidos | Decisão confirmada pelo usuário; dá transparência ao autopreenchimento sem poluir o dropdown | y |
| Conflito de contas em Transferência | Se autopreenchimento resultar em `accountId === destinationAccountId` (ex.: usuário editou manualmente uma das contas), ignorar o lado conflitante | Invariante de domínio (`TransactionsService.transfer` exige origem ≠ destino) para evitar estado inválido no formulário | y |
| Limpeza de tags ao trocar sugestão | Se campo de tags não foi editado manualmente e a nova sugestão tiver `tags: []`, limpar tags previamente autopreenchidas sem exibir "Tags" no aviso | Garante consistência ao alternar entre sugestão A (com tags) e sugestão B (sem tags) | y |
| Dependências externas (dimensão implícita) | N/A porque o recurso consulta apenas o banco PostgreSQL local via Prisma e a API interna NestJS | Não há chamadas a serviços externos de terceiros | y |

**Open questions:** none - all resolved or logged above (required before the spec is confirmed).

---

## User Stories

### P1: Consulta do Último Registro por Descrição no Backend ⭐ MVP

**User Story**: Como usuário autenticado, quero que o sistema recupere os campos ativos do último lançamento criado com a descrição selecionada no mesmo tipo e contexto (pessoal ou familiar), para que o formulário de novo lançamento possa ser preenchido com precisão e segurança.

**Why P1**: É a base de dados necessária para o autopreenchimento, garantindo isolamento multi-tenant, privacidade, ordenação correta com compras parceladas e filtragem de registros arquivados/excluídos.

**Acceptance Criteria** (each line is one EARS pattern):

1. WHEN uma requisição autenticada `GET /transactions/last-by-description` informar `type`, `description` e opcionalmente `familyId` THEN o sistema SHALL retornar o registro ativo (`deletedAt IS NULL`) mais recentemente criado (`createdAt DESC`, desempate `id DESC`) com correspondência exata de `description`, `type` e escopo (`familyId` ou pessoal com `familyId IS NULL`).
2. O sistema SHALL excluir da consulta transações privadas (`isPrivate = true`) pertencentes a outros usuários e verificar acesso ao grupo familiar via `verifyFamilyAccess(userId, familyId, false)`, retornando `HTTP 403` para não-membros.
3. WHEN o último lançamento encontrado for do tipo `EXPENSE` THEN o sistema SHALL retornar `categoryId` (se categoria ativa), `paymentMode` (`CARD` se `creditCardId` ativo ou `ACCOUNT` se `accountId` ativo), o respectivo `creditCardId` ou `accountId` ativo, e a lista `tags` contendo apenas nomes de tags ativas (`deletedAt IS NULL`).
4. WHEN o último lançamento encontrado for do tipo `INCOME` THEN o sistema SHALL retornar `categoryId` (se categoria ativa), `paymentMode: 'ACCOUNT'` e `accountId` (se conta ativa), `creditCardId: null`, `destinationAccountId: null` e `tags` ativas.
5. WHEN o último lançamento encontrado for do tipo `TRANSFER` THEN o sistema SHALL retornar `accountId` (se conta origem ativa), `destinationAccountId` (se conta destino ativa), `categoryId: null`, `paymentMode: null`, `creditCardId: null` e `tags: []`.
6. IF a conta (`isArchived = true` ou `deletedAt IS NOT NULL`), o cartão (`isActive = false` ou `deletedAt IS NOT NULL`), a categoria (`deletedAt IS NOT NULL`) ou alguma tag (`deletedAt IS NOT NULL`) do último lançamento estiver indisponível THEN o sistema SHALL omitir/retornar `null` apenas para o campo indisponível (e `paymentMode: null` quando a conta/cartão de uma despesa estiver indisponível) preservando os demais campos válidos.

**Independent Test**: Chamar `GET /transactions/last-by-description` (via testes unitários do serviço e validação de DTO) para `EXPENSE` (conta e cartão), `INCOME`, `TRANSFER`, compras parceladas recentes vs antigas, contas/cartões arquivados e contexto familiar privado, verificando o payload exato retornado.

---

### P2: Autopreenchimento Inteligente no Modal de Novo Lançamento ⭐ MVP

**User Story**: Como usuário cadastrando um novo lançamento, quero que ao selecionar uma sugestão no autocomplete de descrição os campos correspondentes sejam preenchidos automaticamente respeitando o que eu já tiver alterado manualmente, para agilizar o cadastro sem perder controle do formulário.

**Why P2**: Entrega diretamente o valor de experiência do usuário solicitado nas 3 abas do modal de Novo Lançamento com comportamento seguro e previsível.

**Acceptance Criteria** (each line is one EARS pattern):

1. WHEN o usuário selecionar uma sugestão no `AutocompleteInput` do modal de Novo Lançamento (via clique ou tecla `Enter`) THEN o sistema SHALL disparar o callback `onSelect` e aplicar os campos ativos retornados pelo último lançamento correspondente à aba ativa (`EXPENSE`, `INCOME` ou `TRANSFER`).
2. WHILE o modal de Novo Lançamento estiver aberto na mesma aba, IF o usuário já tiver alterado manualmente um campo (`categoria`, `forma de pagamento`/`conta`/`cartão`, `conta origem`, `conta destino` ou `tags`) THEN o sistema SHALL preservar o valor manual desse campo ao selecionar uma sugestão, aplicando autopreenchimento apenas nos campos não editados manualmente.
3. WHEN o usuário alterar manualmente a Conta ou o Cartão na aba Despesa THEN o sistema SHALL travar também a Forma de Pagamento contra sobrescrita automática até o fechamento do modal ou troca de aba.
4. WHEN o usuário selecionar uma segunda sugestão no mesmo modal sem ter editado manualmente os campos autopreenchidos pela primeira sugestão THEN o sistema SHALL atualizar esses campos com os valores da nova sugestão (inclusive limpando tags se a nova sugestão não possuir tags).
5. WHEN o modal de Novo Lançamento for fechado, reaberto ou quando o usuário trocar de aba ou contexto familiar THEN o sistema SHALL resetar o controle de campos editados manualmente e invalidar requisições de autopreenchimento em andamento.
6. O sistema SHALL manter o modal de Edição (`Editar Lançamento`) preenchendo exclusivamente o campo de descrição ao selecionar uma sugestão do autocomplete, sem alterar tags ou outros campos.

**Independent Test**: Abrir o modal de Novo Lançamento, selecionar uma descrição existente em Despesa, Receita e Transferência verificando preenchimento dos campos-alvo; editar manualmente a categoria, selecionar outra sugestão e confirmar que a categoria manual permanece intacta enquanto os demais campos atualizam; abrir o modal de Edição e confirmar que apenas a descrição muda.

---

### P3: Feedback Visual Sutil, Cache e Resiliência

**User Story**: Como usuário, quero saber de forma discreta quais campos foram preenchidos automaticamente após escolher uma sugestão, sem poluir o dropdown e sem travar o formulário caso a rede falhe ou eu troque rapidamente de sugestão.

**Why P3**: Garante clareza visual ao usuário e robustez operacional em cenários de concorrência, falha de rede ou uso repetido na mesma sessão.

**Acceptance Criteria** (each line is one EARS pattern):

1. WHEN o autopreenchimento aplicar pelo menos um campo no modal de Novo Lançamento THEN o sistema SHALL exibir um aviso visual sutil temporário no modal (auto-ocultação em 5 segundos e botão para fechar) listando os nomes dos campos preenchidos, mantendo o dropdown de sugestões simples (somente descrição).
2. WHERE o resultado de `GET /transactions/last-by-description` para uma combinação de contexto, tipo e descrição já estiver em cache válido (TTL 5 minutos) na sessão THEN o frontend SHALL reutilizar o resultado em memória sem nova requisição HTTP, limpando o cache ao fechar o modal ou após criar, editar ou excluir lançamentos.
3. IF uma requisição de autopreenchimento responder fora de ordem após o usuário digitar outra descrição, selecionar outra sugestão, trocar de aba ou fechar o modal THEN o sistema SHALL descartar a resposta obsoleta sem modificar o formulário.

**Independent Test**: Selecionar uma sugestão e verificar exibição e desaparecimento automático do aviso com os campos preenchidos; selecionar a mesma sugestão novamente verificando reutilização do cache; simular resposta lenta seguida de troca de aba e confirmar que o estado não é corrompido.

---

## Edge Cases

- IF `description` enviada para `GET /transactions/last-by-description` estiver vazia, contiver apenas espaços ou exceder 255 caracteres THEN o sistema SHALL rejeitar com `HTTP 400` no DTO (`MaxLength(255)` / `IsNotEmpty`) ou retornar `{ found: false, ... }` sem erro 500.
- IF nenhum lançamento ativo corresponder à descrição informada THEN `GET /transactions/last-by-description` SHALL retornar `HTTP 200` com `{ found: false, categoryId: null, paymentMode: null, accountId: null, destinationAccountId: null, creditCardId: null, tags: [] }` e o frontend SHALL manter o formulário inalterado sem exibir aviso.
- IF a requisição `GET /transactions/last-by-description` falhar por erro de rede ou timeout THEN o frontend SHALL registrar o erro no console e manter a descrição selecionada e os campos atuais do formulário sem bloquear a submissão.
- IF o usuário editar manualmente um campo enquanto a requisição de autopreenchimento estiver em voo THEN o frontend SHALL verificar o estado vivo de campos editados no momento da resposta e preservar o valor editado manualmente.
- IF na aba Transferência o autopreenchimento de Conta Origem ou Conta Destino colidir com a outra conta (resultando em `accountId === destinationAccountId`) THEN o frontend SHALL ignorar o preenchimento conflitante mantendo o formulário válido.
- IF o último lançamento da descrição pertencer a um cartão que foi arquivado ou a uma conta arquivada THEN o frontend SHALL manter a forma de pagamento e conta/cartão atuais do formulário e preencher normalmente categoria e tags válidas.
- IF todos os campos-alvo da aba já tiverem sido editados manualmente pelo usuário THEN o sistema SHALL não alterar nenhum campo e SHALL não exibir o aviso temporário de autopreenchimento.

---

## Requirement Traceability

Each requirement gets a unique ID for tracking across design, tasks, and validation.

| Requirement ID | Story | Phase | Status |
| -------------- | ----- | ----- | ------ |
| AFILL-01 | P1: Consulta do Último Registro por Descrição no Backend | Tasks (T1, T2, T3) | Verified |
| AFILL-02 | P1: Consulta do Último Registro por Descrição no Backend | Tasks (T2, T3) | Verified |
| AFILL-03 | P1: Consulta do Último Registro por Descrição no Backend | Tasks (T2) | Verified |
| AFILL-04 | P1: Consulta do Último Registro por Descrição no Backend | Tasks (T2) | Verified |
| AFILL-05 | P1: Consulta do Último Registro por Descrição no Backend | Tasks (T2) | Verified |
| AFILL-06 | P1: Consulta do Último Registro por Descrição no Backend | Tasks (T2) | Verified |
| AFILL-07 | P2: Autopreenchimento Inteligente no Modal de Novo Lançamento | Tasks (T4, T5, T6) | Implementing |
| AFILL-08 | P2: Autopreenchimento Inteligente no Modal de Novo Lançamento | Tasks (T4, T6) | Implementing |
| AFILL-09 | P2: Autopreenchimento Inteligente no Modal de Novo Lançamento | Tasks (T4, T6) | Implementing |
| AFILL-10 | P2: Autopreenchimento Inteligente no Modal de Novo Lançamento | Tasks (T4, T6) | Implementing |
| AFILL-11 | P2: Autopreenchimento Inteligente no Modal de Novo Lançamento | Tasks (T6) | In Tasks |
| AFILL-12 | P2: Autopreenchimento Inteligente no Modal de Novo Lançamento | Tasks (T5, T6) | In Tasks |
| AFILL-13 | P3: Feedback Visual Sutil, Cache e Resiliência | Tasks (T5, T6) | In Tasks |
| AFILL-14 | P3: Feedback Visual Sutil, Cache e Resiliência | Tasks (T4, T6) | Implementing |
| AFILL-15 | P3: Feedback Visual Sutil, Cache e Resiliência | Tasks (T6) | In Tasks |

**Coverage:** 15 total, 15 mapped to tasks, 0 unmapped

---

## Success Criteria

How we know the feature is successful:

- [ ] Selecionar uma sugestão de descrição no modal de Novo Lançamento preenche automaticamente categoria, forma de pagamento, cartão/conta e tags em Despesa, categoria, conta e tags em Receita, e conta origem/destino em Transferência, com base no último lançamento criado (`createdAt DESC`).
- [ ] Edições manuais feitas antes da seleção nunca são sobrescritas, e itens arquivados/excluídos nunca quebram o formulário ou geram seleções inválidas.
- [ ] Modal de Edição permanece isolado preenchendo apenas a descrição, e `GET /transactions/descriptions` mantém 100% de retrocompatibilidade.
- [ ] 100% dos testes unitários do backend (`npm test`), build do backend (`npm run build`), lint (`npm run lint`) e build do frontend (`npm run build`) passam sem erros.
