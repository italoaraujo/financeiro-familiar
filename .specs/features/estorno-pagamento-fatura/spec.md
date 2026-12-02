# Estorno de Pagamento de Fatura Specification

## Problem Statement

Ao excluir um lançamento de pagamento de fatura de cartão de crédito no extrato, o sistema estorna corretamente o saldo da conta bancária debitada, mas não reverte o valor pago (`paidAmount`), a data de pagamento (`paidAt`) nem o status (`PAID` para `OPEN` ou `CLOSED`) da fatura correspondente. Isso ocorre porque a transação de despesa gerada por `payInvoice` não possui vínculo estruturado com a fatura paga.

## Goals

- [ ] Vincular explicitamente toda transação de pagamento de fatura à respectiva `CreditCardInvoice` no momento do pagamento (`payInvoice`).
- [ ] Reverter atomicamente `paidAmount`, `status` e `paidAt` da fatura quando a transação de pagamento for excluída (`TransactionsService.remove`), mantendo o estorno do saldo da conta bancária.

## Out of Scope

Explicitly excluded. Documented to prevent scope creep.

| Feature | Reason |
| --- | --- |
| Fallback para pagamentos legados sem `paidInvoiceId` | Sistema ainda não está em produção; dispensado explicitamente pelo usuário. |
| Edição de valor ou fatura de um pagamento já efetuado | O sistema permite apenas edição de descrição e tags em transações; estorno é feito via exclusão. |
| Múltiplas moedas ou taxas bancárias no estorno | Fora do escopo do modelo financeiro atual em BRL. |
| Tela dedicada de histórico de pagamentos na UI | O estorno ocorre diretamente pela exclusão do lançamento já existente no extrato. |

---

## Assumptions & Open Questions

Every ambiguity is resolved or recorded here - nothing is left silently unclear.

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Vínculo entre transação de pagamento e fatura | Adicionar coluna opcional `paidInvoiceId` em `Transaction` (relação `InvoicePayments`) em vez de reutilizar `invoiceId`. | `invoiceId` já representa compras lançadas no cartão (`CreditCardInvoice.transactions`); reutilizá-lo faria o pagamento aparecer como despesa dentro da fatura e acionaria o bloqueio de exclusão em faturas pagas. | y |
| Status de destino da fatura ao estornar pagamento | `CLOSED` se `closingDate <= fim do dia atual`, ou `OPEN` caso contrário (mesma regra de `syncInvoiceStatuses`). | Mantém consistência com o ciclo de fechamento automático já adotado no projeto (AD-008). | y |
| Pagamentos parciais múltiplos | Subtrair `transaction.amount` de `paidAmount` (com piso em `0.00`). Se `newPaidAmount >= totalAmount && newPaidAmount > 0`, manter `PAID`; caso contrário, limpar `paidAt` e aplicar `OPEN`/`CLOSED`. | Preserva integridade caso uma fatura tenha recebido mais de um pagamento parcial. | y |

**Open questions:** none - all resolved or logged above (required before the spec is confirmed).

---

## User Stories

### P1: Estorno completo da fatura ao excluir lançamento de pagamento ⭐ MVP

**User Story**: As a usuário do sistema financeiro, I want que ao excluir um lançamento de pagamento de fatura o saldo da conta seja devolvido e a fatura volte a ficar pendente (Aberta ou Fechada), so that meu controle de cartão de crédito reflita a realidade financeira.

**Why P1**: Corrige a inconsistência financeira central reportada pelo usuário entre saldo bancário e status da fatura.

**Acceptance Criteria** (each line is one EARS pattern):

1. WHEN `payInvoice` cria uma transação de despesa para pagamento de fatura THEN the system SHALL persistir `paidInvoiceId` na transação referenciando a `CreditCardInvoice` paga.
2. WHEN o usuário exclui uma transação vinculada via `paidInvoiceId` com status `COMPLETED` THEN the system SHALL incrementar `currentBalance` da conta bancária pelo valor da transação e decrementar `paidAmount` da fatura pelo mesmo valor dentro da mesma transação ACID.
3. WHEN após o estorno o novo `paidAmount` da fatura for menor que `totalAmount` (ou igual a `0.00`) e `closingDate` for anterior ou igual ao fim do dia atual THEN the system SHALL atualizar `status` da fatura para `CLOSED` e definir `paidAt` como `null`.
4. WHEN após o estorno o novo `paidAmount` da fatura for menor que `totalAmount` (ou igual a `0.00`) e `closingDate` for posterior ao fim do dia atual THEN the system SHALL atualizar `status` da fatura para `OPEN` e definir `paidAt` como `null`.
5. WHILE uma fatura possui múltiplos pagamentos cujo restante após exclusão ainda cobre `totalAmount` (`newPaidAmount >= totalAmount` e `newPaidAmount > 0`) the system SHALL manter `status` como `PAID` e preservar `paidAt`, atualizando apenas `paidAmount`.

**Independent Test**: Pagar uma fatura `CLOSED` ou `OPEN`, verificar que ficou `PAID` e a conta foi debitada; excluir a transação de pagamento e verificar que o saldo da conta retornou, `paidAmount` voltou a `0.00`, `paidAt` ficou `null` e `status` voltou para `CLOSED` ou `OPEN`.

---

## Edge Cases

- IF o cálculo de `paidAmount - transaction.amount` resultar em valor negativo THEN the system SHALL limitar `paidAmount` da fatura ao mínimo de `0.00`.
- IF a exclusão falhar por erro de banco durante o estorno da fatura THEN the system SHALL realizar rollback completo da transação ACID, mantendo saldo da conta, `deletedAt` e fatura inalterados.
- WHEN uma compra do cartão (vinculada por `invoiceId`, não `paidInvoiceId`) pertencente a uma fatura `PAID` tentar ser excluída THEN the system SHALL continuar bloqueando a exclusão com `BadRequestException`.

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| --- | --- | --- | --- |
| EST-01 | P1: Estorno completo da fatura | Specify | Pending |
| EST-02 | P1: Estorno completo da fatura | Specify | Pending |
| EST-03 | P1: Estorno completo da fatura | Specify | Pending |
| EST-04 | P1: Estorno completo da fatura | Specify | Pending |
| EST-05 | P1: Estorno completo da fatura | Specify | Pending |

**Coverage:** 5 total, 0 mapped to tasks, 5 unmapped ⚠️

---

## Success Criteria

- [ ] Excluir o lançamento de pagamento de fatura devolve o saldo da conta e reverte a fatura para `OPEN` ou `CLOSED` com `paidAmount` atualizado e `paidAt = null`.
- [ ] Todos os testes unitários existentes e novos de `TransactionsService` e `CreditCardsService` passam (`npm test`).
- [ ] Build do backend (`npm run build`) passa sem erros.
