# modern-web-guidance Validation

**Date**: 2026-12-16
**Spec**: `.specs/features/modern-web-guidance/spec.md`
**Diff range**: `b59dcac..e15b813`
**Verifier**: independent sub-agent (author ≠ verifier)

---

## Task Completion

Não há arquivo `tasks.md` nesta entrega; todas as 10 exigências rastreadas em `spec.md` (`MWG-01` a `MWG-10`) estão implementadas no intervalo `b59dcac..e15b813`.

| Requirement Range | Status  | Notes                                                     |
| ----------------- | ------- | --------------------------------------------------------- |
| MWG-01 .. MWG-05  | ✅ Done | Formulários de credenciais (`login`, `register`, `account`, `family`) |
| MWG-06 .. MWG-07  | ✅ Done | Scrollbars padrão e fallback WebKit em `globals.css`      |
| MWG-08 .. MWG-10  | ✅ Done | Migração de `Modal.tsx` para `<dialog>` nativo e CSS      |

---

## Spec-Anchored Acceptance Criteria

### P1: Preenchimento Automático e Semântica em Formulários de Credenciais

| Criterion (WHEN X THEN Y) | Spec-defined outcome | `file:line` + evidence | Result |
| ------------------------- | -------------------- | ---------------------- | ------ |
| WHEN usuário acessa login em `login/page.tsx` THEN e-mail com `autoComplete="username"`, `spellCheck={false}`, `id`/`name` + `<label htmlFor>` e senha com `autoComplete="current-password"` | `id="login-email"`, `name="email"`, `autoComplete="username"`, `spellCheck={false}`, `htmlFor="login-email"`; `id="login-password"`, `name="password"`, `autoComplete="current-password"`, `htmlFor="login-password"` | `frontend/src/app/login/page.tsx:100-116`, `frontend/src/app/login/page.tsx:121-136` | ✅ PASS |
| WHEN usuário acessa cadastro em `register/page.tsx` THEN Senha e Confirmar Senha com `autoComplete="new-password"` e e-mail com `autoComplete="email"` e `spellCheck={false}` | `autoComplete="email"` e `spellCheck={false}` no e-mail; `autoComplete="new-password"` em senha e confirmação | `frontend/src/app/register/page.tsx:166-182`, `frontend/src/app/register/page.tsx:187-202`, `frontend/src/app/register/page.tsx:231-246` | ✅ PASS |
| WHEN usuário confirma senha atual em troca de e-mail, troca de senha, exclusão de conta ou exclusão de família THEN campo com `autoComplete="current-password"` | Todos os 4 campos de confirmação de senha atual possuem `autoComplete="current-password"` | `frontend/src/app/account/page.tsx:326-339`, `frontend/src/app/account/page.tsx:379-391`, `frontend/src/app/account/page.tsx:629-641`, `frontend/src/app/family/page.tsx:1137-1149` | ✅ PASS |
| WHEN usuário preenche "Nova Senha" ou "Confirmar Nova Senha" em `account/page.tsx` THEN ambos com `autoComplete="new-password"` | `id="account-new-password"` e `id="account-confirm-new-password"` com `autoComplete="new-password"` | `frontend/src/app/account/page.tsx:395-407`, `frontend/src/app/account/page.tsx:428-440` | ✅ PASS |
| System SHALL manter `id` e `name` estáveis e associação explícita `<label htmlFor>` em todos os campos alterados | Todos os inputs de credenciais alterados possuem `id`, `name` e `<label htmlFor>` correspondentes | `frontend/src/app/login/page.tsx:100-136`, `frontend/src/app/register/page.tsx:146-246`, `frontend/src/app/account/page.tsx:326-641`, `frontend/src/app/family/page.tsx:1137-1149` | ✅ PASS |

### P1: Estilização Padrão de Barras de Rolagem

| Criterion (WHEN X THEN Y) | Spec-defined outcome | `file:line` + evidence | Result |
| ------------------------- | -------------------- | ---------------------- | ------ |
| System SHALL definir `scrollbar-color` (variáveis CSS thumb/track) e `scrollbar-width: thin` para `.overflow-x-auto` e `.overflow-y-auto` | `--scrollbar-thumb`, `--scrollbar-track`, `scrollbar-color: var(--scrollbar-thumb) var(--scrollbar-track)` e `scrollbar-width: thin` | `frontend/src/app/globals.css:32-39` | ✅ PASS |
| WHERE navegador não suporta `scrollbar-color: auto` THEN fallback `::-webkit-scrollbar*` exclusivamente dentro de `@supports not (scrollbar-color: auto)` com `scrollbar-width: auto` | Bloco `@supports not (scrollbar-color: auto)` contendo `scrollbar-width: auto` e seletores `::-webkit-scrollbar*` | `frontend/src/app/globals.css:41-69` | ✅ PASS |
| System SHALL preservar cores escuras e dimensões atuais (`6px` no fallback WebKit) | `rgba(51, 65, 85, 0.8)`, `rgba(15, 23, 42, 0.6)`, `height: 6px; width: 6px;` e hover `rgba(16, 185, 129, 0.6)` | `frontend/src/app/globals.css:34-35`, `frontend/src/app/globals.css:49-50`, `frontend/src/app/globals.css:67` | ✅ PASS |

### P2: Migração do Componente Modal para `<dialog>` Nativo

| Criterion (WHEN X THEN Y) | Spec-defined outcome | `file:line` + evidence | Result |
| ------------------------- | -------------------- | ---------------------- | ------ |
| WHILE `isOpen` é `true` THEN abrir `<dialog>` via `showModal()` sem `z-[9999]` ou `document.body.style.overflow = 'hidden'` | `dialog.showModal()` dentro de `<dialog>` nativo, sem `createPortal`, `z-[9999]` ou bloqueio de `body.style.overflow` | `frontend/src/components/ui/Modal.tsx:24-27`, `frontend/src/components/ui/Modal.tsx:83-89` | ✅ PASS |
| WHEN usuário pressiona `Esc` ou gesto de voltar no mobile THEN disparar fechamento nativo e invocar `onClose()` | Listener `dialog.addEventListener('close', handleClose)` invocando `onCloseRef.current()` | `frontend/src/components/ui/Modal.tsx:37-41` | ✅ PASS |
| WHEN usuário clica fora do `<dialog>` THEN fechar modal e invocar `onClose()` (`closedby="any"` + fallback `pointerdown`/`pointerup`) | `closedby="any"` no `<dialog>` + fallback verificando `'closedBy' in HTMLDialogElement.prototype` e `getBoundingClientRect()` | `frontend/src/components/ui/Modal.tsx:50-80`, `frontend/src/components/ui/Modal.tsx:85` | ✅ PASS |
| WHILE `<dialog>:modal` está aberto THEN `overscroll-behavior: contain` em `dialog:modal` e `overflow: hidden; overscroll-behavior: contain` em `dialog::backdrop` | Regras CSS aplicadas em `globals.css` | `frontend/src/app/globals.css:129-136` | ✅ PASS |
| System SHALL omitir `role="dialog"`, `aria-modal` e armadilhas manuais de foco | `<dialog>` renderizado sem `role="dialog"`, `aria-modal` ou focus trap manual | `frontend/src/components/ui/Modal.tsx:83-89` | ✅ PASS |

**Status**: ✅ All 13 ACs covered and verified with `file:line` evidence.

---

## Discrimination Sensor

- **Sensor depth**: N/A (não há suíte de testes automatizados de UI/componentes no frontend; verificação determinística realizada via `modern-web-guidance legacy-scan`, `eslint` e `next build`).

---

## Code Quality

| Principle | Status |
| --------- | ------ |
| Minimum code | ✅ |
| Surgical changes | ✅ |
| No scope creep | ✅ |
| Matches patterns | ✅ |
| Spec-anchored outcome check | ✅ |
| Documented guidelines followed: `modern-web-guidance` | ✅ |

---

## Edge Cases

- [x] `isOpen` transicionando para `true` quando `dialog.open` já é `true` não chama `showModal()` novamente (`frontend/src/components/ui/Modal.tsx:24-27`).
- [x] Seleção de texto iniciada dentro do modal e solta fora no backdrop mantém o modal aberto via `pressedOutside && outside(e)` (`frontend/src/components/ui/Modal.tsx:64-72`).
- [x] Desmontagem do modal enquanto aberto fecha o `<dialog>` no cleanup do efeito (`frontend/src/components/ui/Modal.tsx:42-47`).

---

## Gate Check

- **Legacy scan**: `npx -y modern-web-guidance@latest legacy-scan frontend/src --json` → Exit code `0`, `totalFindings: 0` (38 guias, 52 regras, 28 arquivos escaneados).
- **Lint**: `cd frontend && npm run lint` → Exit code `0`, `0 errors` (`30 warnings` pré-existentes no projeto).
- **Build**: `cd frontend && npm run build` → Exit code `0`, compilado com TypeScript e Next.js 16.3.8 (15/15 páginas estáticas geradas).

---

## Requirement Traceability Update

| Requirement | Previous Status | New Status  |
| ----------- | --------------- | ----------- |
| MWG-01      | Implemented     | ✅ Verified |
| MWG-02      | Implemented     | ✅ Verified |
| MWG-03      | Implemented     | ✅ Verified |
| MWG-04      | Implemented     | ✅ Verified |
| MWG-05      | Implemented     | ✅ Verified |
| MWG-06      | Implemented     | ✅ Verified |
| MWG-07      | Implemented     | ✅ Verified |
| MWG-08      | Implemented     | ✅ Verified |
| MWG-09      | Implemented     | ✅ Verified |
| MWG-10      | Implemented     | ✅ Verified |

---

## Summary

**Overall**: PASS ✅ Ready

**Spec-anchored check**: 13/13 ACs matched spec outcome (0 gaps)
**Edge cases**: 3/3 handled correctly
**Gate**: `legacy-scan` (`totalFindings: 0`), `npm run lint` (`0 errors`), `npm run build` (clean pass)

**What works**: Todos os campos de credenciais em `login`, `register`, `account` e `family` usam `autoComplete`, `id`, `name` e `<label htmlFor>` adequados; `globals.css` usa `scrollbar-color` e `scrollbar-width: thin` com fallback WebKit isolado em `@supports not (scrollbar-color: auto)`; `Modal.tsx` opera sobre `<dialog>` nativo (`showModal()`, `closedby="any"` + fallback `pointerdown`/`pointerup`, contenção de overscroll e cleanup seguro).

**Issues found**: None.
