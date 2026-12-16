# Modernização Web do Frontend Specification

## Problem Statement

A auditoria com **Modern Web Guidance** no frontend identificou padrões legados que prejudicam preenchimento automático de senhas, compatibilidade padrão de barras de rolagem e acessibilidade de modais. Especificamente, os 9 campos de senha em formulários de autenticação/confirmação carecem de `autoComplete` adequado, as barras de rolagem em [globals.css](file:///var/www/italo/financeiro-familiar/frontend/src/app/globals.css) dependem apenas de `::-webkit-scrollbar*` sem `scrollbar-color`/`scrollbar-width`, e o componente [Modal.tsx](file:///var/www/italo/financeiro-familiar/frontend/src/components/ui/Modal.tsx) usa `<div>` via portal com bloqueio manual de scroll em vez de `<dialog>` nativo.

## Goals

- [ ] Garantir 100% de conformidade dos campos de credenciais e confirmação de senha com `autoComplete` (`current-password`, `new-password`, `username`) e associação explícita de `<label>`/`id`/`name`.
- [ ] Padronizar a estilização de barras de rolagem com `scrollbar-color` e `scrollbar-width: thin`, preservando fallback WebKit isolado em `@supports not (scrollbar-color: auto)`.
- [ ] Migrar o componente compartilhado `Modal` para `<dialog>` nativo com `showModal()`, mantendo a API externa (`isOpen`, `onClose`, `children`, `maxWidth`) e ganhando acessibilidade, top-layer, fechamento por `Esc` e contenção de scroll nativos.

## Out of Scope

Explicitamente excluído para evitar aumento de escopo nesta entrega.

| Feature | Reason |
| ------- | ------ |
| Migração de dropdowns/autocompletes para `popover` nativo (`AutocompleteInput`, `TagInput`) | Envolve lógica de teclado/posicionamento distinta e não foi priorizada nesta modernização |
| Refatoração de backend, APIs ou regras de negócio | Auditoria restrita à camada web/UI do frontend |
| Alterações de design visual (cores, tipografia, espaçamentos) | Objetivo é modernizar a semântica e APIs da plataforma web preservando a identidade visual atual |

---

## Assumptions & Open Questions

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --------------------- | -------------- | --------- | ---------- |
| Política de suporte de navegadores para fallbacks | Manter fallback `@supports not (scrollbar-color: auto)` para scrollbars e fallback `pointerdown`/`pointerup` para `closedby="any"` quando ausente | `scrollbar-color` e `<dialog closedby>` são recursos recentes (Safari ainda sem suporte completo a `closedby`); o fallback garante experiência consistente sem regressão | n |
| Compatibilidade da interface do componente `Modal` | Preservar props existentes (`isOpen`, `onClose`, `children`, `maxWidth`) internamente usando `<dialog>` | Evita refatorar dezenas de chamadas nas páginas consumidoras mantendo o comportamento esperado de abertura/fechamento controlado por estado React | n |
| Campos de e-mail em formulários de login e cadastro | Incluir `autoComplete="username"` (login) / `autoComplete="email"` (cadastro), `spellCheck={false}`, `id` e `name` estáveis | Navegadores e gerenciadores de senhas exigem `id`/`name` estáveis e `autocomplete` no identificador junto ao campo de senha | n |

**Open questions:** none - all resolved or logged above.

---

## Implicit-Requirement Dimensions

Escopo **Medium**: cobertas as dimensões aplicáveis ao domínio de formulários, CSS e diálogos modais.

- **Input validation & bounds**: Preservada a validação HTML (`type="email"`, `required`, `maxLength`) e regras de senha existentes, adicionando `autoComplete`, `spellCheck={false}` e vinculação `<label htmlFor>` + `id`/`name` estáveis.
- **State-transition integrity**: Sincronização bidirecional entre a prop `isOpen` do `Modal` e os métodos nativos `showModal()` / `close()` + evento `close` do `<dialog>`, evitando exceções quando o diálogo já estiver aberto ou fechado.
- **Remaining dimensions**: N/A for this scope (não há chamadas externas novas, persistência, filas ou alterações de autenticação no servidor).

---

## User Stories

### P1: Preenchimento Automático e Semântica em Formulários de Credenciais ⭐ MVP

**User Story**: Como usuário do sistema, quero que meu navegador e gerenciador de senhas reconheçam corretamente os campos de e-mail, senha atual e nova senha para entrar, cadastrar e confirmar ações sensíveis sem digitação manual repetitiva.

**Why P1**: Corrige 9 achados verificados pelo `legacy-scan` (`autofill-sign-in-form` / `autofill-sign-up-form`) e melhora diretamente segurança, acessibilidade e conversão no login e configurações de conta.

**Acceptance Criteria**:

1. WHEN o usuário acessa o formulário de login em `login/page.tsx` THEN the system SHALL renderizar o campo de e-mail com `autoComplete="username"`, `spellCheck={false}`, `id` e `name` estáveis associados ao `<label htmlFor>` e o campo de senha com `autoComplete="current-password"`.
2. WHEN o usuário acessa o formulário de cadastro em `register/page.tsx` THEN the system SHALL renderizar os campos "Senha" e "Confirmar Senha" com `autoComplete="new-password"` e o campo de e-mail com `autoComplete="email"` e `spellCheck={false}`.
3. WHEN o usuário confirma a senha atual para troca de e-mail, alteração de senha, exclusão de conta em `account/page.tsx` ou exclusão de família em `family/page.tsx` THEN the system SHALL renderizar o campo de senha atual com `autoComplete="current-password"`.
4. WHEN o usuário preenche "Nova Senha" ou "Confirmar Nova Senha" em `account/page.tsx` THEN the system SHALL renderizar ambos os campos com `autoComplete="new-password"`.
5. The system SHALL manter `id` e `name` estáveis e associação explícita `<label htmlFor>` em todos os campos de credenciais alterados.

**Independent Test**: Inspecionar os atributos DOM renderizados em `/login`, `/register`, `/account` e `/family` e validar que o `npx modern-web-guidance legacy-scan frontend/src --json` reporta 0 achados de `autofill-sign-in-form`.

---

### P1: Estilização Padrão de Barras de Rolagem ⭐ MVP

**User Story**: Como usuário em qualquer navegador moderno (Firefox, Chrome, Edge ou Safari), quero visualizar barras de rolagem estilizadas de forma consistente nos containers com scroll sem depender exclusivamente de seletores proprietários.

**Why P1**: Corrige os 3 achados verificados pelo `legacy-scan` (`customize-scrollbar-color-and-thickness`) em `globals.css`.

**Acceptance Criteria**:

1. The system SHALL definir `scrollbar-color` (usando variáveis CSS para thumb e track com contraste mínimo de 3:1) e `scrollbar-width: thin` para `.overflow-x-auto` e `.overflow-y-auto` em `globals.css`.
2. WHERE o navegador não suporta `scrollbar-color: auto` THEN the system SHALL aplicar o fallback `::-webkit-scrollbar*` exclusivamente dentro de `@supports not (scrollbar-color: auto)` com `scrollbar-width: auto` na regra do container dentro desse bloco.
3. The system SHALL preservar as cores escuras e dimensões visuais atuais (`6px` no fallback WebKit) nos containers roláveis.

**Independent Test**: Verificar em `globals.css` a presença de `scrollbar-color`, `scrollbar-width: thin` e o bloco `@supports not (scrollbar-color: auto)`, confirmando 0 achados de `customize-scrollbar-color-and-thickness` no `legacy-scan`.

---

### P2: Migração do Componente Modal para `<dialog>` Nativo

**User Story**: Como usuário de teclado, leitor de tela ou dispositivo móvel, quero que os modais do aplicativo utilizem o elemento nativo `<dialog>` para que eu possa fechá-los com `Esc`, manter o foco contido e retornar o foco ao botão de origem ao fechar.

**Why P2**: Melhora significativamente acessibilidade (WCAG), semântica e comportamento de scroll em todos os modais do app sem alterar o contrato das páginas consumidoras.

**Acceptance Criteria**:

1. WHILE `isOpen` é `true` THEN the system SHALL abrir o elemento `<dialog>` via `showModal()` garantindo renderização na top-layer nativa sem uso de `z-[9999]` ou `document.body.style.overflow = 'hidden'`.
2. WHEN o usuário pressiona a tecla `Esc` ou aciona o gesto de voltar no mobile THEN the system SHALL disparar o fechamento nativo do `<dialog>` e invocar `onClose()`.
3. WHEN o usuário clica fora da área de conteúdo do `<dialog>` (no backdrop) THEN the system SHALL fechar o modal e invocar `onClose()` (via `closedby="any"` com fallback `pointerdown`/`pointerup` fora do `getBoundingClientRect()` quando `'closedBy' in HTMLDialogElement.prototype` for falso).
4. WHILE um `<dialog>:modal` está aberto THEN the system SHALL aplicar `overscroll-behavior: contain` em `dialog:modal` e `overflow: hidden; overscroll-behavior: contain` em `dialog::backdrop` para conter o encadeamento de scroll.
5. The system SHALL omitir `role="dialog"`, `aria-modal` e armadilhas manuais de foco no `<dialog>` modal nativo.

**Independent Test**: Abrir e fechar modais em `/transactions`, `/budgets` e `/account` via clique no backdrop, tecla `Esc` e botão de fechar, verificando retorno de foco ao elemento disparador e ausência de manipulação de `document.body.style.overflow`.

---

## Edge Cases

- IF `isOpen` transicionar para `true` quando `dialogRef.current.open` já for `true` THEN the system SHALL evitar chamar `showModal()` novamente para não lançar `InvalidStateError`.
- IF o usuário iniciar uma seleção de texto dentro do modal e soltar o ponteiro fora dele sobre o backdrop THEN the system SHALL manter o modal aberto (exigindo que tanto `pointerdown` quanto `pointerup` ocorram fora dos limites do diálogo no fallback).
- IF o modal for desmontado enquanto aberto THEN the system SHALL fechar o `<dialog>` de forma limpa sem deixar o restante da página inerte.

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| -------------- | ----- | ----- | ------ |
| MWG-01 | P1: Preenchimento Automático e Semântica em Formulários de Credenciais | Execute | Implemented |
| MWG-02 | P1: Preenchimento Automático e Semântica em Formulários de Credenciais | Execute | Implemented |
| MWG-03 | P1: Preenchimento Automático e Semântica em Formulários de Credenciais | Execute | Implemented |
| MWG-04 | P1: Preenchimento Automático e Semântica em Formulários de Credenciais | Execute | Implemented |
| MWG-05 | P1: Preenchimento Automático e Semântica em Formulários de Credenciais | Execute | Implemented |
| MWG-06 | P1: Estilização Padrão de Barras de Rolagem | Execute | Implemented |
| MWG-07 | P1: Estilização Padrão de Barras de Rolagem | Execute | Implemented |
| MWG-08 | P2: Migração do Componente Modal para `<dialog>` Nativo | Execute | Implemented |
| MWG-09 | P2: Migração do Componente Modal para `<dialog>` Nativo | Execute | Implemented |
| MWG-10 | P2: Migração do Componente Modal para `<dialog>` Nativo | Execute | Implemented |

**Coverage:** 10 total, 10 implemented, 0 unmapped (aguardando Verifier).

---

## Success Criteria

- [ ] `npx -y modern-web-guidance@latest legacy-scan frontend/src --json` retorna `0` ocorrências para `autofill-sign-in-form` e `customize-scrollbar-color-and-thickness`.
- [ ] Todos os modais via `Modal.tsx` operam sobre `<dialog>` nativo (`showModal()`), fecham com `Esc` e clique no backdrop, e não bloqueiam `document.body.style.overflow`.
- [ ] Build de produção (`npm run build` em `frontend/`) e lint (`npm run lint`) passam sem erros após a implementação futura.
