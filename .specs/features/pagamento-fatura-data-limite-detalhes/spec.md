# Pagamento de Fatura com Data/Hora, Limite e Detalhes Specification

## Problem Statement

O formulário de pagamento de fatura de cartão de crédito não permite escolher a data e o horário do pagamento, não exibe o valor já pago previamente quando existem pagamentos parciais e não bloqueia pagamentos acima do valor restante da fatura. Além disso, a tela de detalhes da fatura não exibe quanto já foi pago (com suas respectivas datas) nem quanto falta pagar.

## Goals

- [ ] Permitir definir data e hora no pagamento de fatura, persistindo em `transactionDate` e `paidAt`.
- [ ] Impedir pagamento acima do saldo restante da fatura (`totalAmount - paidAmount`) no backend e no frontend, exibindo o valor já pago no formulário.
- [ ] Exibir nos detalhes da fatura o valor já pago, quanto falta pagar e o histórico dos pagamentos realizados com valor e data/hora.

## Out of Scope

Explicitly excluded. Documented to prevent scope creep.

| Feature | Reason |
| --- | --- |
| Edição de pagamentos já realizados na tela de detalhes | Estorno continua sendo feito via exclusão do lançamento no extrato. |
| Múltiplas moedas ou juros/multas automáticos sobre faturas | Fora do escopo do modelo financeiro atual em BRL. |
| Pagamentos futuros agendados com status pendente | Pagamentos de fatura continuam sendo efetivados como `COMPLETED`. |

---

## Assumptions & Open Questions

Every ambiguity is resolved or recorded here - nothing is left silently unclear.

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Campos de data e hora na API | Tornar `paymentDate` e `paymentTime` opcionais no `PayInvoiceDto`, pré-preenchidos com data/hora local atual na UI. | Mantém retrocompatibilidade da API e agiliza o fluxo padrão do usuário. | y |
| Horário padrão quando só `paymentDate` é enviada | Aplicar `12:00` local quando `paymentDate` é informada sem `paymentTime`; se ambos omitidos, usar `new Date()`. | Mantém consistência com `TransactionsService.parseTransactionDate`. | y |
| Data de quitação `paidAt` | Persistir a data/hora escolhida pelo usuário em `paidAt` quando o pagamento quitar integralmente a fatura. | Reflete a data real informada para o pagamento da fatura. | y |
| Teto máximo de pagamento | Exigir `0 < amountToPay <= (totalAmount - paidAmount)` usando precisão decimal no backend e em centavos inteiros no frontend. | Evita pagamentos excedentes mesmo em múltiplos pagamentos parciais. | y |

**Open questions:** none - all resolved or logged above (required before the spec is confirmed).

---

## User Stories

### P1: Pagamento de fatura com data/hora, exibição do valor já pago e bloqueio de excedente ⭐ MVP

**User Story**: As a usuário do sistema financeiro, I want informar data e hora ao pagar uma fatura, visualizar quanto já foi pago e ser impedido de pagar mais do que o restante, so that meus pagamentos reflitam o momento real e nunca ultrapassem o valor devido.

**Why P1**: Garante integridade financeira e controle temporal no fluxo principal de pagamento de faturas.

**Acceptance Criteria** (each line is one EARS pattern):

1. WHEN `payInvoice` recebe `paymentDate` e `paymentTime` THEN the system SHALL persistir a data/hora resolvida em `transaction.transactionDate` e, na quitação total, em `invoice.paidAt`.
2. IF `amountToPay` exceder `invoice.totalAmount - invoice.paidAmount` ou se `remainingAmount <= 0` THEN the system SHALL rejeitar a operação com `BadRequestException` informando o valor tentado e o valor restante, sem alterar fatura ou conta.
3. WHEN o usuário abre o modal de pagamento de fatura em `/cards` THEN the system SHALL exibir campos `Data do Pagamento` e `Horário` pré-preenchidos com a data e hora local atuais e enviá-los no `POST /credit-cards/invoices/:invoiceId/pay`.
4. WHILE a fatura possuir `paidAmount > 0` the modal de pagamento SHALL exibir o valor total da fatura, o valor já pago e o valor restante (`totalAmount - paidAmount`).
5. IF o usuário informar valor maior que o restante da fatura ou menor/igual a zero no modal de pagamento THEN the system SHALL exibir erro inline e desabilitar o botão de confirmação.

**Independent Test**: Abrir uma fatura de R$ 500,00 com R$ 200,00 já pagos; verificar que o modal mostra Total R$ 500,00, Já Pago R$ 200,00, Falta Pagar R$ 300,00, bloqueia R$ 301,00 e permite pagar R$ 300,00 com data/hora personalizada.

---

### P2: Detalhes da fatura com histórico de pagamentos e saldo restante

**User Story**: As a usuário do sistema financeiro, I want ver nos detalhes da fatura os valores já pagos com suas respectivas datas e quanto falta pagar, so that eu acompanhe facilmente quitações parciais e totais.

**Why P2**: Dá transparência completa ao histórico de liquidação dentro do próprio modal de detalhes da fatura.

**Acceptance Criteria** (each line is one EARS pattern):

1. WHEN `getInvoiceDetails` é chamado THEN the system SHALL retornar `remainingAmount` (`max(0, totalAmount - paidAmount)`) e `payments` contendo as transações de pagamento ativas (`deletedAt: null`) ordenadas por `transactionDate DESC` com `id`, `amount`, `paymentDate`, `accountName` e `description`.
2. WHEN o usuário abre o modal de detalhes da fatura em `/cards` THEN the system SHALL exibir o valor total, o valor já pago (`paidAmount`), quanto falta pagar (`remainingAmount`) e a seção `Pagamentos Realizados` com valor, data/hora formatada e conta de cada pagamento.

**Independent Test**: Abrir detalhes de uma fatura paga parcial ou totalmente e verificar exibição de total, já pago, falta pagar e lista de pagamentos com data/hora e valor.

---

## Edge Cases

- IF `dto.amount` for `0` THEN the system SHALL rejeitar com `BadRequestException` em vez de quitar o saldo restante.
- WHEN `paymentDate` e `paymentTime` são omitidos na API THEN the system SHALL utilizar a data/hora atual (`new Date()`).
- WHEN `paymentDate` é enviada sem `paymentTime` THEN the system SHALL assumir horário padrão `12:00` no fuso local.
- WHEN um pagamento anterior foi excluído (`deletedAt != null`) THEN the system SHALL omiti-lo da lista `payments` retornada por `getInvoiceDetails`.

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| --- | --- | --- | --- |
| PAG-01 | P1: Pagamento com data/hora e limite | Specify | Pending |
| PAG-02 | P1: Pagamento com data/hora e limite | Specify | Pending |
| PAG-03 | P2: Detalhes com histórico e restante | Specify | Pending |
| PAG-04 | P1: Pagamento com data/hora e limite | Specify | Pending |
| PAG-05 | P1: Pagamento com data/hora e limite | Specify | Pending |
| PAG-06 | P1: Pagamento com data/hora e limite | Specify | Pending |
| PAG-07 | P2: Detalhes com histórico e restante | Specify | Pending |

**Coverage:** 7 total, 0 mapped to tasks, 7 unmapped ⚠️

---

## Success Criteria

- [ ] Usuário consegue definir data e hora ao pagar uma fatura e visualizar essa data/hora tanto no extrato quanto nos detalhes da fatura.
- [ ] Usuário visualiza o valor já pago no formulário de pagamento e nos detalhes da fatura, além do valor restante.
- [ ] Pagamentos acima do valor restante são bloqueados no frontend e no backend.
- [ ] Testes unitários do backend e builds de backend e frontend passam sem erros.
