# 💰 Sistema de Gestão Financeira Pessoal & Familiar

<p align="center">
  <img src="https://img.shields.io/badge/Next.js%2014-000000?style=for-the-badge&logo=nextdotjs&logoColor=white" alt="Next.js" />
  <img src="https://img.shields.io/badge/NestJS%2010-E0234E?style=for-the-badge&logo=nestjs&logoColor=white" alt="NestJS" />
  <img src="https://img.shields.io/badge/PostgreSQL%2016-4169E1?style=for-the-badge&logo=postgresql&logoColor=white" alt="PostgreSQL" />
  <img src="https://img.shields.io/badge/Prisma%20ORM-2D3748?style=for-the-badge&logo=prisma&logoColor=white" alt="Prisma" />
  <img src="https://img.shields.io/badge/TailwindCSS-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white" alt="Tailwind CSS" />
  <img src="https://img.shields.io/badge/Docker%20Compose-2496ED?style=for-the-badge&logo=docker&logoColor=white" alt="Docker" />
</p>

Plataforma completa e moderna para controle financeiro pessoal e em grupo familiar, com suporte a múltiplas contas bancárias, cartões de crédito com ciclos de fechamento e fatura, parcelamentos, tetos de gastos com alertas de consumo, metas financeiras com aportes e exportação de relatórios.

---

## ✨ Funcionalidades Principais

- **👤 Visão Pessoal vs. 🏠 Visão Familiar (Context Switcher)**:
  - Alternância instantânea no cabeçalho entre finanças individuais e finanças compartilhadas da família.
  - Controle de permissões baseado em papéis (RBAC): `OWNER`, `ADMIN`, `MEMBER` e `VIEWER`.
- **🏦 Contas & Carteiras**:
  - Gestão de Contas Correntes, Poupanças, Investimentos e Dinheiro Físico.
  - Acompanhamento de saldo inicial vs. saldo atual em tempo real.
  - Arquivamento de contas inativas com preservação de histórico.
- **💳 Cartões de Crédito & Gestão de Faturas**:
  - Cadastro de cartões com limite total, disponível e barra visual de limite comprometido.
  - Ciclos automáticos de fatura (`YYYY-MM`) baseados no dia de fechamento e vencimento.
  - Liquidação/pagamento de faturas com débito automático em conta bancária.
- **💸 Lançamentos Financeiros & Extrato**:
  - Receitas, despesas e transferências bancárias atômicas entre contas.
  - Compras parceladas no cartão de crédito com divisão exata de centavos e alocação nas faturas subsequentes.
  - Lançamentos com flag de privacidade (`isPrivate`) que ocultam detalhes de outros membros familiares.
- **🎯 Tetos de Gastos & Orçamentos (Budgets)**:
  - Definição de limites mensais de gastos por categoria.
  - Cálculo de consumo em tempo real com alertas visuais ao atingir 80% e 100% do teto.
- **🏆 Metas Financeiras (Goals & Sonhos)**:
  - Criação de metas com valor alvo e data limite estimada.
  - Histórico de aportes com débito automático opcional de conta corrente.
- **📊 Relatórios & Exportação**:
  - Dashboard consolidado com KPIs (Saldo Geral, Receitas, Despesas e Balanço Líquido).
  - Gráficos interativos com **Recharts** (distribuição por categoria e fluxo de caixa de 6 meses).
  - Exportação completa do extrato filtrado em planilha **CSV**.

---

## 🏛️ Arquitetura & Stack Tecnológica

```
financeiro-familiar/
├── backend/                     # API RESTful em NestJS 10 + TypeScript
│   ├── prisma/                  # Modelagem Relacional e Seed Script
│   │   ├── schema.prisma        # 11 Tabelas com tipos PostgreSQL DECIMAL(15,2)
│   │   └── seed.ts              # Categorias padrão e usuário administrador
│   ├── src/
│   │   ├── modules/             # Auth, Users, Families, Accounts, Credit Cards,
│   │   │                        # Categories, Transactions, Budgets, Goals, Reports
│   │   └── common/              # Guards JWT, Decorators, Interceptors
│   └── test/                    # 11 Suítes de Teste (Unitários e Integração E2E)
│
├── frontend/                    # Web App em Next.js 14 (App Router) + React 18
│   ├── src/
│   │   ├── app/                 # Rotas: /, /login, /register, /transactions,
│   │   │                        # /accounts, /cards, /budgets, /goals, /family, /reports
│   │   ├── components/layout/   # AppShell responsivo com Sidebar e Context Switcher
│   │   ├── context/             # AuthProvider com persistência e RBAC
│   │   └── lib/                 # Cliente HTTP fetch e formatadores monetários
│
└── docker-compose.yml           # Orquestração de Containers (Postgres, API, Web)
```

---

## 🚀 Como Executar

### Pré-requisitos
- [Docker](https://www.docker.com/) e [Docker Compose](https://docs.docker.com/compose/) instalados, **OU**
- Node.js 20+ e PostgreSQL 16 local.

---

### Opção 1: Execução com Docker Compose (Recomendado)

1. Clone o repositório:
```bash
git clone git@github.com:italoaraujo/financeiro-familiar.git
cd financeiro-familiar
```

2. Suba todos os serviços:
```bash
docker compose up --build
```

3. Acesse os serviços nos seguintes endereços:
- **Aplicação Web (Frontend)**: [http://localhost:3000](http://localhost:3000)
- **API REST (Backend)**: [http://localhost:3001](http://localhost:3001)
- **Documentação Interativa (Swagger)**: [http://localhost:3001/api/docs](http://localhost:3001/api/docs)
- **Banco de Dados PostgreSQL**: `localhost:5432`

---

### Opção 2: Execução Manual para Desenvolvimento Local

#### 1. Iniciar Banco de Dados
```bash
docker compose up -d postgres
```

#### 2. Configurar e Iniciar o Backend
```bash
cd backend
npm install
cp .env.example .env

# Sincronizar o banco e popular dados iniciais
npx prisma db push
npm run prisma:seed

# Iniciar em modo de desenvolvimento
npm run start:dev
```

#### 3. Configurar e Iniciar o Frontend
```bash
cd ../frontend
npm install

# Iniciar em modo de desenvolvimento
npm run dev
```

---

## 🔑 Credenciais Padrão para Demonstração

O banco de dados é inicializado automaticamente com um usuário e categorias de exemplo:

- **E-mail**: `admin@exemplo.com`
- **Senha**: `123456`

---

## 🧪 Testes Automatizados

O projeto possui suítes completas de testes unitários e de integração de domínio para garantir a precisão de cálculos decimais monetários e regras de negócio:

```bash
# Executar todos os testes no backend
npm --prefix backend test
```

---

## 🤖 Servidor MCP Remoto (Streamable HTTP Stateless)

O backend NestJS expõe um servidor **Model Context Protocol (MCP)** remoto no endpoint `POST /mcp`, operando em transporte **Streamable HTTP stateless** (`enableJsonResponse: true`, sem `Mcp-Session-Id`).

- **Ativação:** controlado por `MCP_ENABLED` (padrão `true`; defina `false` para retornar `HTTP 503`).
- **Autenticação:** Personal Access Tokens (`Authorization: Bearer fm_...`) gerenciados em **`/account` → MCP Remoto (Tokens de Acesso)**. Apenas o hash SHA-256 e o prefixo mascarado são armazenados no PostgreSQL.
- **Permissões e Escopo:**
  - `READ` (padrão): expõe **12 tools** de consulta (`list_families`, `list_family_people`, `list_accounts`, `list_credit_cards`, `get_invoice_details`, `list_transactions`, `list_categories`, `list_tags`, `list_budgets`, `list_goals`, `get_dashboard_summary`, `get_financial_reports`).
  - `READ_WRITE`: adiciona **4 tools** de escrita controlada (`create_transaction`, `create_transfer`, `update_transaction`, `delete_transaction`), sempre respeitando RBAC (`VIEWER` bloqueado), regras contábeis ACID, faturas fechadas/pagas e auditoria LGPD.
  - Contexto: `ALL` (padrão), `PERSONAL`, ou `FAMILY` restrito a um grupo familiar específico.
- **Segurança:** requisições `GET /mcp` e `DELETE /mcp` retornam `HTTP 405` (`Allow: POST`), origens presentes fora de `ALLOWED_ORIGINS` retornam `HTTP 403` (proteção contra DNS rebinding), e cada requisição executa em uma instância isolada de `McpServer`.

### Exemplo de Configuração para Clientes MCP (Antigravity / Cursor / Claude Code / VS Code)

```json
{
  "mcpServers": {
    "financeiro-familiar": {
      "type": "http",
      "url": "http://localhost:3001/mcp",
      "headers": {
        "Authorization": "Bearer fm_SEU_TOKEN_AQUI"
      }
    }
  }
}
```

### Autenticação OAuth 2.1 (Claude.ai / ChatGPT / IDEs)

O endpoint `/mcp` também suporta **OAuth 2.1 com PKCE (`S256`)**, coexistindo com Personal Access Tokens (`fm_...`):

- **Discovery:** `GET /.well-known/oauth-protected-resource/mcp` (RFC 9728) e `GET /.well-known/oauth-authorization-server` (RFC 8414).
- **Dynamic Client Registration (RFC 7591):** `POST /oauth/register` (controlado por `OAUTH_DCR_ENABLED`).
- **Consentimento:** `/oauth/authorize` no frontend (permite reduzir escrita para leitura e escolher contexto `Todos`, `Pessoal` ou `Família`).
- **Tokens & Revogação:** `POST /oauth/token` (`fmoa_` 1h + `fmor_` 30d com rotação obrigatória e detecção de reuso), `POST /oauth/revoke` (RFC 7009) e gestão em **`/account` → Aplicativos OAuth Conectados**.
- **Variáveis de ambiente:** `OAUTH_ENABLED=true`, `OAUTH_DCR_ENABLED=true`, `MCP_PUBLIC_URL=http://localhost:3001`, `OAUTH_FRONTEND_URL=http://localhost:3000`.

---

## 📜 Licença

Este projeto é disponibilizado sob a licença [MIT](LICENSE).
