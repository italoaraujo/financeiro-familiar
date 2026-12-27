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

## 7. Segurança OAuth 2.1 para MCP Remoto

O servidor OAuth 2.1 embutido coexiste com os PATs (`fm_...`) e segue as recomendações da especificação MCP Authorization:

- **PKCE `S256` obrigatório:** fluxos `implicit`, `password` e PKCE `plain` são rejeitados. A comparação do desafio usa `crypto.timingSafeEqual`.
- **Authorization Code de uso único (60s):** apenas o hash SHA-256 é persistido. Em caso de reuso do código, a conexão emitida é revogada imediatamente.
- **Tokens opacos e rotação:** access tokens (`fmoa_...`, 1h) e refresh tokens (`fmor_...`, 30d) são salvos como hash SHA-256. A cada renovação o refresh token anterior é rotacionado; se for reutilizado, toda a `OAuthConnection` é revogada automaticamente.
- **Hardening de DCR (`POST /oauth/register`):** rate limit de 10 req/min, `redirect_uris` restritas a `https://` ou loopback (`localhost`/`127.0.0.1`/`[::1]`) sem fragmentos (`#`), apenas clientes públicos (`token_endpoint_auth_method: "none"`).
- **Desligamento de emergência:** defina `OAUTH_DCR_ENABLED=false` para bloquear novos registros de clientes ou `OAUTH_ENABLED=false` para desabilitar todo o fluxo OAuth 2.1 (`HTTP 503`) mantendo PATs operacionais.
- **Sanitização e LGPD:** `code`, `code_verifier`, `access_token`, `refresh_token` e `client_secret` são redigidos como `[REDACTED]` nos logs de auditoria; `DELETE /users/me` elimina todas as conexões e códigos OAuth do titular.
