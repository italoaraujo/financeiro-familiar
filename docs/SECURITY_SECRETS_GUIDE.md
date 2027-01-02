# Guia de Rotação de Segredos e Hardening de Credenciais

## 1. Visão Geral e Objetivos

Este documento estabelece as diretrizes de segurança, governança de credenciais e procedimentos operacionais padrão (SOP) para o gerenciamento do ciclo de vida de segredos criptográficos no sistema **Financeiro Familiar**.

A proteção e a rotação periódica de credenciais mitigam o impacto de potenciais exposições acidentais, vazamento em backups ou comprometimento de tokens históricos, garantindo a conformidade com as melhores práticas de DevSecOps, OWASP e LGPD.

---

## 2. Geração Criptograficamente Segura de Segredos

Segredos de aplicação e senhas de infraestrutura nunca devem ser gerados manualmente, baseados em palavras do dicionário ou derivados de informações contextuais.

### 2.1. Geração com OpenSSL (Recomendado)

Para gerar uma chave com alta entropia (256 bits / 32 bytes):

```bash
# Formato Base64 (ideal para JWT_SECRET)
openssl rand -base64 32

# Formato Hexadecimal (64 caracteres)
openssl rand -hex 32
```

### 2.2. Geração via Node.js Crypto

Caso o ambiente não disponha do OpenSSL CLI:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

---

## 3. Diretrizes de Rotação Periódica de Segredos

Recomenda-se a realização de rotação de segredos:
- **Rotina Periódica**: A cada 90 dias para senhas de banco e chaves de sessão.
- **Sob Demanda (Imediata)**: Sempre que houver desligamento de membros com acesso administrativo, suspeita de comprometimento, commits acidentais ou alertas de auditoria.

### 3.1. Rotação do `JWT_SECRET`

O segredo `JWT_SECRET` é utilizado pelo NestJS para assinar e validar tokens de autenticação (JWT) e cookies de sessão.

#### Impacto da Rotação
Ao alterar o `JWT_SECRET`, todos os tokens e sessões ativas previamente emitidos se tornarão imediatamente inválidos (erro `401 Unauthorized`), exigindo que todos os usuários façam novo login.

#### Procedimento de Rotação
1. Gere um novo segredo forte:
   ```bash
   NEW_JWT_SECRET=$(openssl rand -base64 32)
   ```
2. No ambiente de produção ou servidor de hospedagem, atualize o arquivo `.env`:
   ```bash
   # Substitua a variável JWT_SECRET pelo novo valor
   sed -i "s/^JWT_SECRET=.*/JWT_SECRET=${NEW_JWT_SECRET}/" .env
   ```
3. Reinicie o contêiner ou serviço da API backend:
   ```bash
   docker compose restart api
   ```
4. Verifique os logs da aplicação para confirmar a inicialização correta:
   ```bash
   docker compose logs --tail=50 -f api
   ```
5. Teste o fluxo de autenticação realizando um login via frontend ou API.

---

### 3.2. Rotação de Credenciais do Banco de Dados PostgreSQL

#### Procedimento de Rotação em Produção
1. Gere uma nova senha complexa:
   ```bash
   NEW_DB_PASSWORD=$(openssl rand -base64 24)
   ```
2. Conecte-se ao banco de dados PostgreSQL com privilégios administrativos e altere a senha do usuário:
   ```sql
   ALTER USER financial_user WITH PASSWORD 'NOVA_SENHA_AQUI';
   ```
3. Atualize as variáveis no `.env` do servidor:
   - `DB_PASSWORD`
   - `DATABASE_URL` (garantindo que a nova senha com caracteres especiais esteja devidamente escapada via URL encoding se necessário)
4. Reinicie os serviços que dependem da conexão com o banco:
   ```bash
   docker compose restart api
   ```
5. Valide a integridade da conexão conferindo o healthcheck:
   ```bash
   docker compose ps
   docker compose logs --tail=50 api
   ```

---

## 4. Prevenção de Vazamentos no Versionamento (Git)

### 4.1. Regras de `.gitignore`
- O arquivo `.env` e variações (`.env.local`, `.env.production`, `.env.*.local`) **nunca** devem ser comitados no Git.
- Apenas arquivos de modelo (`.env.example`) são versionados.

### 4.2. Padrão para Arquivos `.env.example`
- O arquivo `.env.example` deve conter apenas variáveis com descrições ou placeholders genéricos (ex: `substitua_por_uma_senha_forte_de_banco`).
- **Nenhum** valor real de teste, chave privada ou senha válida pode constar no `.env.example`.

### 4.3. Instalação de Scanners de Pré-Commit (Recomendado)
Para evitar que segredos sejam acidentalmente enviados ao repositório, recomenda-se a instalação de ferramentas como `gitleaks` ou `git-secrets`:

```bash
# Execução local com Docker via Gitleaks
docker run -v $(pwd):/path zricethezav/gitleaks:latest detect --source="/path" -v
```

---

## 5. Hardening no Servidor de Produção

1. **Permissões de Arquivo Restritivas**:
   Garanta que apenas o usuário da aplicação possa ler o arquivo `.env`:
   ```bash
   chmod 600 .env
   chown deploy:deploy .env
   ```
2. **Uso de Secret Managers**:
   Para implantações corporativas em nuvem (AWS, GCP, Azure, Kubernetes), prefira injetar segredos dinamicamente a partir de cofres seguros (AWS Secrets Manager, HashiCorp Vault, Doppler) em vez de persistir arquivos `.env` estáticos em disco.
3. **Auditoria de Acesso**:
   Monitore acessos ao servidor e retenha logs de modificação de arquivos de configuração sensíveis.

---

## 6. Tokens de Acesso MCP Remoto (`McpApiKey`)

Os clientes MCP remotos autenticam no endpoint `POST /mcp` por meio de Personal Access Tokens individuais gerenciados em `/account`.

### 6.1. Entropia e Armazenamento
- Formato: `fm_` seguido de 64 caracteres hexadecimais (256 bits via `crypto.randomBytes(32)`).
- Apenas o hash SHA-256 (`tokenHash`) e o prefixo mascarado (`tokenPrefix`, 11 caracteres) são gravados na tabela `mcp_api_keys`. O segredo em texto plano é exibido uma única vez no momento da criação.
- Limite máximo de **20 tokens ativos** por usuário e rate limit de **10 criações por minuto** em `POST /mcp/tokens`.

### 6.2. Menor Privilégio, Rotação e Revogação
- **Permissão mínima:** prefira `READ` para assistentes de consulta e habilite `READ_WRITE` apenas quando o fluxo exigir criação/edição/exclusão de lançamentos.
- **Escopo mínimo:** quando um agente atuar em um único contexto, restrinja o token para `PERSONAL` ou para uma `FAMILY` específica.
- **Expiração e rotação:** adote expiração recomendada de **90 dias**. Para rotacionar sem indisponibilidade, gere um novo token em `/account`, atualize o cliente MCP e revogue imediatamente o token anterior.
- **Revogação e emergência:** a revogação em `/account` (ou `DELETE /mcp/tokens/:id`) invalida o token instantaneamente (`HTTP 401`). Em caso de incidente global, desative o endpoint imediatamente definindo `MCP_ENABLED=false` no `.env` e reiniciando o serviço `api` (`HTTP 503`).
- **LGPD:** a exportação `GET /users/me/export` inclui apenas metadados seguros dos tokens (sem `tokenHash`), e o encerramento de conta (`DELETE /users/me`) remove fisicamente todos os tokens do titular.

---

## 7. Credenciais de E-mail Transacional (`Resend`)

O envio de e-mails (recuperação de senha e confirmações) usa o módulo global `MailModule` integrado ao SDK oficial do Resend.

### 7.1. Variáveis de Ambiente

| Variável | Descrição | Valor Padrão / Restrição |
| --- | --- | --- |
| `RESEND_API_KEY` | Chave de API do Resend | Criar com permissão mínima **`sending_access`**, restrita ao domínio `mail.italoaraujo.dev`. Nunca commitar ou compartilhar. |
| `MAIL_FROM` | Remetente padrão dos e-mails | `Financeiro Familiar <nao-responda@mail.italoaraujo.dev>` |
| `MAIL_DRIVER` | Driver ativo (`auto`, `resend`, `console`, `disabled`) | `auto` usa `resend` quando `RESEND_API_KEY` está definida. **`console` funciona apenas com `APP_ENV=development`** (fora desse ambiente é tratado como `disabled`). |
| `FRONTEND_URL` | URL base dos links enviados nos e-mails | Fallback para a primeira origem de `ALLOWED_ORIGINS` ou `http://localhost:3000`. |
| `RESEND_WEBHOOK_SECRET` | Segredo de assinatura Svix (`whsec_...`) para `POST /webhooks/resend` | Fail-closed: vazio faz o endpoint retornar `HTTP 503`. Nunca commitar ou expor em logs. |

### 7.2. Governança e Rotação de `RESEND_API_KEY`

- **Menor privilégio:** no painel do Resend, gere a chave exclusivamente com escopo **`sending_access`** vinculada ao domínio verificado `mail.italoaraujo.dev`. Evite chaves `full_access` em produção.
- **Rotação (recomendada a cada 90 dias ou em suspeita de exposição):**
  1. No painel do Resend (ou CLI oficial), crie uma nova chave `sending_access` restrita a `mail.italoaraujo.dev`.
  2. Atualize `RESEND_API_KEY` no arquivo `.env` de produção (ou no Secret Manager) mantendo `chmod 600 .env`.
  3. Reinicie o serviço backend: `docker compose restart api`.
  4. Valide o envio em produção (ex.: solicitação de recuperação de senha) e confirme entrega nos logs mascarados (`driver: 'resend'`).
  5. Revogue imediatamente a chave anterior no painel do Resend.
- **Desativação de emergência:** remova `RESEND_API_KEY` ou defina `MAIL_DRIVER=disabled` e reinicie `api`. O sistema oculta o link de recuperação no `/login` e responde `HTTP 503` nos endpoints de recuperação.

### 7.3. Registro e Rotação do Webhook de Entregabilidade (`POST /webhooks/resend`)

O endpoint `POST /webhooks/resend` valida a assinatura criptográfica Svix (`svix-id`, `svix-timestamp`, `svix-signature`) sobre o corpo bruto da requisição (`rawBody: true`), registra alertas mascarados em log e grava `MailDeliverability` em `audit_logs` para `email.bounced` e `email.complained`.

1. Com a API publicada em HTTPS, registre o webhook no Resend:
   ```bash
   npx resend-cli@latest webhooks create \
     --endpoint https://<sua-api>/webhooks/resend \
     --events email.bounced email.complained
   ```
2. Salve o valor `signing_secret` (`whsec_...`) retornado na variável `RESEND_WEBHOOK_SECRET` do `.env` de produção (ou Secret Manager) e reinicie o serviço `api`.
3. **Rotação do segredo:** execute `npx resend-cli@latest webhooks rotate-signing-secret <webhook-id>`, atualize `RESEND_WEBHOOK_SECRET` e reinicie `api`.
