# Divisão de Compras entre Pessoas Context

**Gathered:** 2026-12-03
**Spec:** `.specs/features/divisao-compras-pessoas/spec.md`
**Status:** Ready for design

---

## Feature Boundary

Permitir dividir despesas (`EXPENSE`) no contexto Familiar (`familyId != null`) — em Cartão de Crédito (à vista e parcelado) e Conta Bancária/Dinheiro — entre 2 ou mais pessoas da família (`Person`), mantendo 1 único lançamento (ou 1 por parcela) com rateio interno em `transaction_splits`, edição posterior com propagação em parcelas, exibição no Extrato (com filtro e resumo por pessoa), na Fatura do Cartão e na exportação CSV.

---

## Implementation Decisions

### Escopo de Tipos e Contexto

- Aplicável apenas a despesas (`EXPENSE`) no contexto Familiar (`familyId != null`).
- Suporta tanto Cartão de Crédito (à vista e parcelado) quanto Conta Bancária / Dinheiro.
- Receitas (`INCOME`), Transferências (`TRANSFER`) e contexto Pessoal permanecem sem divisão.

### Modelo de Rateio e Conciliação

- Rateio estritamente informativo: não controla status "pago/pendente" por participante nem gera receitas automáticas de reembolso.
- Representação com 1 único lançamento (ou 1 por parcela) e rateio interno na tabela `transaction_splits`, preservando conciliação fiel com banco e fatura.

### Modos de Divisão e Parcelamento

- Três modos disponíveis no seletor: Igualitária (padrão), Personalizada por Valor (R$) e Personalizada por Percentual (%).
- Em compras parceladas no Cartão usando o modo Personalizada por Valor (R$), os valores informados na criação referem-se ao valor TOTAL da compra e são distribuídos proporcionalmente entre as parcelas.

### Edição Posterior e Visualização

- Edição de pessoa/rateio liberada no modal "Editar Lançamento" (`PUT /transactions/:id`), propagando para todas as parcelas ativas, independentemente do status da fatura.
- Visualização entregue no Extrato (`/transactions`) com destaque `"Parte de [Nome]: R$ X,XX"` e mini-resumo ao filtrar por pessoa, na Fatura do Cartão (`/cards`) dentro de "Divisão de Gastos por Pessoa" e itens da fatura, e na coluna `"Pessoas / Rateio"` do CSV.

### Agent's Discretion

- Distribuição de centavos residuais no modo Igualitária sequencialmente a partir da primeira pessoa selecionada, e método dos maiores restos (Hamilton) no modo Percentual e na alocação biproporcional de parcelas.
- Organização visual do componente `PersonSplitSelector` dentro dos modais seguindo o tema dark slate/emerald/purple e regras mobile `AD-026`.

### Declined / Undiscussed Gray Areas → Assumptions

- Tratamento de `isPrivate: true`: mantém ocultação de descrição/categoria/tags/notas para outros membros enquanto preserva as cotas por pessoa para o fechamento da fatura (registrado na tabela de suposições do `spec.md`).
- Edição no modo `FIXED` em compra parcelada existente: valores digitados referem-se ao valor da parcela editada, aplicando escala proporcional exata se outra parcela diferir em centavos (registrado na tabela de suposições do `spec.md`).

---

## Specific References

- Reaproveitar padrão visual e de badges de `Person` já existente em `/transactions` e `/cards`.

---

## Deferred Ideas

- Controle de quitação/reembolso por participante e gráfico dedicado por pessoa em `/reports` ficam fora deste escopo e podem ser avaliados em uma feature futura.
