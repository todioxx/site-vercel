# Todiox

Plataforma de catálogo de livros com autenticação, favoritos e painel administrativo. O projeto utiliza páginas HTML/CSS/JavaScript, APIs serverless na Vercel e PostgreSQL hospedado no Neon.

- **Site:** https://site-vercel-vert.vercel.app
- **Repositório:** https://github.com/todioxx/site-vercel
- **Branch principal:** `main`
- **Hospedagem da aplicação:** Vercel
- **Banco de dados:** Neon PostgreSQL

> Esta documentação descreve a implementação encontrada no repositório. Quando uma configuração da Vercel, do Neon ou de outro serviço não puder ser comprovada apenas pelo código, ela é identificada como configuração externa e não como algo automaticamente garantido.

---

## Índice

- [Visão geral](#visão-geral)
- [Funcionalidades](#funcionalidades)
- [Tecnologias](#tecnologias)
- [Arquitetura](#arquitetura)
- [Estrutura do repositório](#estrutura-do-repositório)
- [Fluxos principais](#fluxos-principais)
- [Banco de dados](#banco-de-dados)
- [Documentação das APIs](#documentação-das-apis)
- [Autenticação e segurança](#autenticação-e-segurança)
- [Presença dos usuários](#presença-dos-usuários)
- [Configuração local](#configuração-local)
- [Variáveis de ambiente](#variáveis-de-ambiente)
- [Publicação na Vercel](#publicação-na-vercel)
- [Importação de livros](#importação-de-livros)
- [Manutenção e solução de problemas](#manutenção-e-solução-de-problemas)
- [Cuidados para contribuir](#cuidados-para-contribuir)
- [Limitações e pontos de atenção](#limitações-e-pontos-de-atenção)

---

## Visão geral

### Organização de frontend e backend

- `frontend/`: frontend estático publicado pela Vercel.
- `api/`: pontos de entrada das funções serverless; permanece na raiz porque a Vercel identifica as rotas por essa pasta.
- `backend/lib/`: autenticação, acesso ao banco e utilitários do servidor.
- `backend/database/`: schema do PostgreSQL.
- `backend/scripts/` e `backend/data/`: rotinas administrativas e dados de importação.
- `backend/storage/book-covers/`: capas de livros versionadas no GitHub.

A Vercel mantém `api/` na raiz para preservar as rotas. Os arquivos enviados pelos administradores não devem ser guardados permanentemente no disco da Vercel; a pasta `backend/storage/book-covers/` documenta e organiza a integração, enquanto os arquivos reais deverão ficar em armazenamento persistente externo. O Neon guardará a URL pública de cada capa.



O Todiox é uma plataforma de leitura e descoberta de livros. Usuários autenticados e aprovados podem acessar o catálogo e manter uma lista de favoritos. Administradores possuem uma área restrita para acompanhar indicadores, gerenciar membros e administrar os livros publicados.

A aplicação é dividida em três partes:

1. **Interface web:** arquivos estáticos localizados em `frontend/`.
2. **APIs:** funções serverless localizadas em `api/`.
3. **Persistência:** banco PostgreSQL no Neon, acessado pelas funções do servidor.

O navegador não recebe a conexão direta com o banco. As operações de dados passam pelas APIs do projeto.

## Organização atual do código

- `frontend/`: páginas, estilos e JavaScript executados no navegador.
- `backend/`: lógica compartilhada do servidor, banco, scripts, dados e capas.
- `api/`: rotas serverless na raiz, exigência mantida para descoberta automática pela Vercel.
- `lib/`: pequenos arquivos de compatibilidade que redirecionam imports antigos para `backend/lib/`.

A Vercel publica `frontend/` como diretório estático. As rotas de `api/` continuam na raiz e usam os módulos de `backend/lib/` por meio dos arquivos de compatibilidade em `lib/`.

## Armazenamento de capas no GitHub

As capas enviadas pelo formulário administrativo são gravadas em `backend/storage/book-covers/` no repositório `todioxx/site-vercel`. O banco Neon guarda somente a URL pública da imagem. O envio é feito por `POST /api/admin/book-covers`, com validação de administrador, tipo real do arquivo e limite de 2,5 MB. São aceitos JPG, PNG, WEBP e GIF.

Os PDFs de livros são enviados **diretamente do navegador para `todioxx/livros`**, na pasta `PDFs/`, pela API do GitHub. O conteúdo do PDF não passa pela Vercel: a Vercel apenas valida a sessão de administrador e emite um token de instalação temporário do GitHub App, limitado ao repositório `todioxx/livros` e à permissão `Contents: write`. O token fica somente em memória no navegador e expira automaticamente. O limite configurado no formulário é 70 MB por arquivo para manter a requisição JSON em base64 dentro de uma margem mais segura para a API do GitHub.

Para habilitar o envio direto de PDFs, crie um GitHub App sem webhook e instale-o somente no repositório `todioxx/livros`, com permissão de repositório **Contents: Read and write**. Configure na Vercel:
- `GITHUB_APP_ID`: App ID do GitHub App.
- `GITHUB_APP_INSTALLATION_ID`: ID da instalação do App no repositório `todioxx/livros`.
- `GITHUB_APP_PRIVATE_KEY`: chave privada PEM gerada para o App (manter somente como variável secreta da Vercel).

O endpoint `POST /api/admin/github-upload-token` exige sessão e papel de administrador. Ele solicita ao GitHub um token temporário limitado também ao ID do repositório `1482793226` (`todioxx/livros`) e à permissão `Contents: write`. Não coloque a chave privada nem o token de instalação no frontend, no GitHub ou em mensagens.

Para as capas, mantenha as variáveis existentes:
- `GITHUB_TOKEN`: token fine-grained com permissão **Contents: Read and write** somente para `todioxx/site-vercel`.
- `GITHUB_REPOSITORY`: `todioxx/site-vercel` (opcional; esse é o padrão).
- `GITHUB_BRANCH`: `main` (opcional; esse é o padrão).

Cada envio cria um commit no repositório correspondente. Prefira arquivos otimizados e evite envios repetidos desnecessários.

## Funcionalidades

### Área pública e conta

- Tela de login com nome de usuário e senha.
- Formulário de solicitação de acesso com nome de usuário, e-mail, senha e confirmação.
- Contas novas entram com status `pending_approval` e aguardam aprovação administrativa.
- Login permitido somente para contas com status `approved`.
- Encerramento de sessão.
- Verificação da sessão atual por meio de `/api/me`.

### Catálogo

- Listagem de livros publicados.
- Organização por gênero.
- Busca por título ou autor na interface.
- Visualização dos detalhes do livro.
- Links externos para capas e arquivos de leitura/download.
- Exibição de informações como autor, gênero, ano e páginas.

### Favoritos

- Usuários autenticados podem consultar sua lista.
- É possível adicionar ou remover um livro dos favoritos.
- Os favoritos ficam associados ao usuário no banco.
- A exclusão de um usuário ou livro remove os favoritos relacionados por integridade referencial (`ON DELETE CASCADE`).

### Administração

- Painel de controle com total de livros e usuários.
- Gráfico de livros por gênero.
- Gráfico de usuários por nível de acesso.
- Gerenciamento de solicitações de acesso.
- Aprovação e rejeição de solicitações.
- Alteração de nível entre membro e administrador.
- Exclusão de usuários.
- Cadastro, edição, publicação/ocultação e exclusão de livros.
- Pop-up de presença e indicador de quantidade de usuários online.

As APIs administrativas verificam a permissão no servidor. A interface não é a única barreira de acesso.

---

## Tecnologias

| Tecnologia | Papel no projeto |
|---|---|
| HTML | Estrutura das páginas |
| CSS | Estilo e responsividade |
| JavaScript (ES Modules) | Interações e chamadas às APIs |
| Node.js | Runtime das funções serverless |
| Vercel | Hospedagem do site e execução das APIs |
| Neon PostgreSQL | Banco de dados relacional |
| `@neondatabase/serverless` | Conexão das APIs com PostgreSQL |
| `bcryptjs` | Hash de senhas |
| `csv-parse` | Leitura de arquivos CSV na importação |
| GitHub | Código-fonte e histórico de alterações |

As versões e dependências declaradas estão em `package.json`.

---

## Arquitetura

```mermaid
flowchart TD
    Browser["Navegador do usuário"]
    Static["Vercel: páginas em site/"]
    API["Vercel: funções em api/"]
    Auth["lib/auth.js"]
    DBLib["lib/db.js"]
    Neon[("Neon PostgreSQL")]

    Browser --> Static
    Browser -->|"Requisições HTTP /api/*"| API
    API --> Auth
    API --> DBLib
    DBLib --> Neon
    Auth --> Neon
```

### Responsabilidade de cada camada

- **`frontend/`:** apresenta as páginas e realiza requisições HTTP. Não deve guardar credenciais do banco.
- **`api/`:** valida método, entrada, autenticação e autorização; executa as operações necessárias.
- **`backend/lib/`:** reúne funções compartilhadas de banco, autenticação, cookies e respostas HTTP.
- **Neon:** armazena usuários, sessões, livros, favoritos e tokens de verificação legados.
- **Vercel:** publica o conteúdo de `frontend/` e disponibiliza as funções em `api/`.

O arquivo `vercel.json` define `frontend` como diretório de saída estática. As funções em `api/` são reconhecidas pela estrutura do projeto Vercel.

---

## Estrutura do repositório

```text
site-vercel/
├── api/
│   ├── admin/
│   │   ├── books.js
│   │   ├── presence.js
│   │   └── users.js
│   ├── auth/
│   │   ├── login.js
│   │   ├── logout.js
│   │   ├── register.js
│   │   ├── resend-verification.js
│   │   └── verify.js
│   ├── presence/
│   │   └── heartbeat.js
│   ├── books.js
│   ├── favorites.js
│   └── me.js
├── data/
│   └── Livros.csv
├── database/
│   └── schema.sql
├── lib/
│   ├── auth.js
│   ├── db.js
│   └── http.js
├── scripts/
│   └── import-books.mjs
├── site/
│   ├── admin.html
│   ├── admin-home.js
│   ├── admin-users.html
│   ├── admin-users.js
│   ├── admin.js
│   ├── api-client.js
│   ├── app.js
│   ├── books.html
│   ├── index.html
│   ├── login.html
│   ├── login.js
│   ├── presence.js
│   └── styles.css
├── .env.example
├── .gitignore
├── INSTRUCOES.txt
├── package.json
├── vercel.json
└── README.md
```

### Arquivos e diretórios importantes

| Caminho | Responsabilidade |
|---|---|
| `api/auth/` | Cadastro, login, logout e rotas antigas de verificação de e-mail |
| `api/admin/` | APIs restritas a administradores |
| `api/presence/` | Recebimento dos sinais de presença |
| `api/books.js` | Consulta do catálogo publicado |
| `api/favorites.js` | Consulta e alteração dos favoritos |
| `api/me.js` | Consulta do usuário da sessão atual |
| `backend/lib/auth.js` | Criação e validação de sessões e tokens |
| `backend/lib/db.js` | Conexão com o Neon |
| `backend/lib/http.js` | Respostas JSON, leitura do corpo, cookies e métodos HTTP |
| `frontend/app.js` | Interface principal do catálogo e favoritos |
| `frontend/login.js` | Formulários e fluxo de autenticação |
| `frontend/admin-home.js` | Indicadores, gráficos e presença no painel |
| `frontend/admin-users.js` | Interface de gestão de membros |
| `frontend/admin.js` | Interface de gestão de livros |
| `frontend/api-client.js` | Cliente HTTP compartilhado pelo front-end |
| `frontend/presence.js` | Heartbeat enviado pelo navegador |
| `backend/database/schema.sql` | Referência de estrutura SQL e índices |
| `backend/scripts/import-books.mjs` | Importação de livros de um CSV |

---

## Fluxos principais

### Cadastro e aprovação

1. O visitante preenche nome de usuário, e-mail, senha e confirmação.
2. O navegador envia os dados para `POST /api/auth/register`.
3. A API valida o nome de usuário, o e-mail e a senha.
4. A senha é transformada em hash com bcryptjs, custo 12.
5. A conta é gravada com status `pending_approval`.
6. Um administrador aprova ou rejeita a solicitação na área de gerenciamento.
7. Depois da aprovação, o usuário pode entrar.

O cadastro atual não envia automaticamente um e-mail de confirmação: a rota de registro grava a conta como pendente de aprovação administrativa.

### Login

1. O usuário envia nome de usuário e senha para `POST /api/auth/login`.
2. A API busca a conta pelo nome de usuário.
3. O bcryptjs compara a senha informada com o hash armazenado.
4. A API verifica o status da conta.
5. Se a conta estiver aprovada, cria uma sessão e envia o cookie de sessão.

### Favoritos

1. O front-end solicita os favoritos com `GET /api/favorites`.
2. Para alternar um favorito, envia `POST /api/favorites` com `bookId`.
3. A API usa o usuário autenticado da sessão; o cliente não escolhe o `user_id` que será alterado.
4. A relação é inserida ou removida da tabela `favorites`.

### Administração

As páginas administrativas consomem APIs protegidas. Mesmo que alguém tente chamar essas rotas manualmente, o servidor verifica a sessão e a função `admin`.

---

## Banco de dados

O banco utilizado pela aplicação é PostgreSQL no Neon. A conexão é feita por `@neondatabase/serverless`, usando a variável de ambiente `DATABASE_URL`.

### Tabelas identificadas no schema do repositório

| Tabela | Finalidade | Campos relevantes |
|---|---|---|
| `users` | Contas e permissões | `id`, `username`, `email`, `password_hash`, `role`, `status`, `created_at` |
| `sessions` | Sessões autenticadas | `token_hash`, `user_id`, `expires_at`, `created_at`, `last_seen_at` |
| `books` | Catálogo | `id`, `title`, `author`, `genre`, `cover_url`, `download_url`, `published` |
| `favorites` | Relação usuário/livro | `user_id`, `book_id`, `created_at` |
| `email_verification_tokens` | Tokens de confirmação legados | `token_hash`, `user_id`, `expires_at`, `used_at` |

### Relações

```mermaid
erDiagram
    USERS ||--o{ SESSIONS : possui
    USERS ||--o{ FAVORITES : salva
    BOOKS ||--o{ FAVORITES : recebe
    USERS ||--o{ EMAIL_VERIFICATION_TOKENS : possui

    USERS {
      uuid id PK
      text username
      text email
      text password_hash
      text role
      text status
      timestamptz created_at
    }
    SESSIONS {
      text token_hash PK
      uuid user_id FK
      timestamptz expires_at
      timestamptz last_seen_at
    }
    BOOKS {
      text id PK
      text title
      text author
      text genre
      boolean published
    }
    FAVORITES {
      uuid user_id FK
      text book_id FK
      timestamptz created_at
    }
    EMAIL_VERIFICATION_TOKENS {
      text token_hash PK
      uuid user_id FK
      timestamptz expires_at
      timestamptz used_at
    }
```

### Status de conta usados no código/schema

- `pending_approval`: cadastro aguardando análise do administrador.
- `approved`: conta aprovada e apta a autenticar.
- `pending_email`: estado legado de confirmação de e-mail.
- `rejected`: estado previsto no schema/fluxos antigos; a interface administrativa atual rejeita removendo a conta.

### Cuidados com o schema

`backend/database/schema.sql` é um arquivo de referência e contém comandos de criação/ajuste de estrutura. **Não execute o arquivo inteiro em produção sem comparar com o schema real do Neon e revisar cada instrução.** O arquivo contém alterações de migração e remoções de colunas antigas que podem não ser apropriadas para todas as instalações.

A estrutura real do banco deve ser confirmada no Neon antes de qualquer migração. Backups e uma branch de teste são recomendados antes de mudanças estruturais.

---

## Documentação das APIs

Todas as rotas abaixo são relativas ao domínio publicado, por exemplo `https://site-vercel-vert.vercel.app`.

### Autenticação e conta

| Método | Rota | Acesso | Finalidade |
|---|---|---|---|
| POST | `/api/auth/register` | Público | Criar solicitação de acesso |
| POST | `/api/auth/login` | Público | Autenticar usuário aprovado |
| POST | `/api/auth/logout` | Sessão/cookie | Encerrar a sessão atual |
| GET | `/api/me` | Autenticado | Retornar dados públicos do usuário atual |
| GET | `/api/auth/verify` | Legado | Consumir token de verificação de e-mail |
| POST | `/api/auth/resend-verification` | Legado | Reenviar confirmação por e-mail |

#### `POST /api/auth/register`

Corpo esperado:

```json
{
  "username": "usuario",
  "email": "usuario@example.com",
  "password": "uma-senha",
  "confirmPassword": "uma-senha"
}
```

Validações presentes no código:
- Nome de usuário entre 3 e 30 caracteres; letras minúsculas, números, ponto, hífen e underline.
- E-mail em formato válido.
- Senha com pelo menos 8 caracteres.
- Confirmação igual à senha.
- Não permite repetir e-mail ou nome de usuário.

Resposta de sucesso: HTTP 201, estado `OWNER_APPROVAL_REQUIRED`. A conta fica pendente de aprovação.

#### `POST /api/auth/login`

Corpo esperado:

```json
{
  "username": "usuario",
  "password": "uma-senha"
}
```

O login só cria uma sessão quando o status é `approved`. Credenciais inválidas retornam HTTP 401. Contas pendentes recebem um estado informativo e não recebem sessão.

#### `POST /api/auth/logout`

Remove do banco o registro da sessão correspondente ao cookie apresentado e limpa o cookie no navegador.

#### `GET /api/me`

Retorna os dados públicos do usuário autenticado. Sem sessão válida, retorna HTTP 401.

### Catálogo e favoritos

| Método | Rota | Acesso | Finalidade |
|---|---|---|---|
| GET | `/api/books` | Autenticado | Listar livros publicados |
| GET | `/api/favorites` | Autenticado | Listar IDs dos favoritos |
| POST | `/api/favorites` | Autenticado | Alternar favorito de um livro |

#### `POST /api/favorites`

Corpo esperado:

```json
{
  "bookId": "id-do-livro"
}
```

A API identifica o usuário pela sessão. O mesmo endpoint adiciona o livro se ainda não for favorito ou remove a relação se já existir.

### Administração

| Método | Rota | Acesso | Finalidade |
|---|---|---|---|
| GET | `/api/admin/users` | Admin | Listar solicitações, usuários aprovados e estatísticas |
| PATCH | `/api/admin/users` | Admin | Aprovar, alterar papel ou excluir usuário |
| GET | `/api/admin/books` | Admin | Listar todos os livros |
| POST | `/api/admin/books` | Admin | Cadastrar livro |
| PATCH | `/api/admin/books` | Admin | Editar livro |
| DELETE | `/api/admin/books` | Admin | Excluir livro |
| GET | `/api/admin/presence` | Admin | Consultar presença dos usuários |

#### `PATCH /api/admin/users`

Ações implementadas no corpo:
- Aprovação: `{ "userId": "...", "status": "approved" }`
- Alteração de papel: `{ "userId": "...", "action": "toggle-role" }`
- Exclusão: `{ "userId": "...", "action": "delete" }`
- Rejeição de solicitação: `{ "userId": "...", "status": "rejected" }`

A rejeição de uma solicitação remove a conta. A API impede que o administrador altere ou exclua a própria conta por essa rota e protege a existência de pelo menos um administrador.

#### `POST /api/admin/books` e `PATCH /api/admin/books`

Os campos aceitos incluem:
- `id` (necessário na edição).
- `title` e `author` (obrigatórios).
- `description`, `year`, `genre`, `pages`.
- `coverUrl` e `downloadUrl` (quando informados, devem usar HTTPS).
- `sortOrder` e `published`.

O cadastro gera um ID UUID quando nenhum ID é informado.

#### `GET /api/admin/presence`

Retorna usuários aprovados, última atividade, papel e estado online. Exige usuário autenticado com papel `admin`.

### Presença

| Método | Rota | Acesso | Finalidade |
|---|---|---|---|
| POST | `/api/presence/heartbeat` | Autenticado | Registrar atividade recente |

A rota atualiza `last_seen_at` nas sessões ainda válidas do usuário autenticado.

---

## Autenticação e segurança

### Senhas

- O cadastro utiliza `bcryptjs` com fator de custo 12.
- O banco armazena `password_hash`, nunca a senha em texto puro.
- No login, `bcrypt.compare` compara a senha informada com o hash.
- Hash de senha não é criptografia reversível: não existe operação normal para recuperar a senha original.

### Sessões

- O servidor gera um token aleatório com 32 bytes.
- O navegador recebe o token no cookie `todiox_session`.
- O banco armazena somente o SHA-256 do token, não o token original.
- A validade inicial da sessão é de 30 dias.
- O cookie utiliza `HttpOnly` e `SameSite=Lax`; o atributo `Secure` é adicionado quando `NODE_ENV=production` na criação da sessão.
- O logout remove o registro correspondente no banco.

### Autorização administrativa

As rotas administrativas chamam `currentUser(req)` e verificam `user.role === 'admin'` no servidor. Não basta ocultar links ou botões no navegador.

### Boas práticas obrigatórias

- Nunca publicar `.env`, tokens, senhas ou strings de conexão.
- Não inserir credenciais diretamente em JavaScript enviado ao navegador.
- Validar dados no servidor mesmo que já exista validação no formulário.
- Usar HTTPS em produção.
- Fazer backup antes de alterações destrutivas no banco.
- Revisar permissões antes de adicionar novas rotas administrativas.

---

## Presença dos usuários

A presença utiliza um mecanismo de heartbeat.

1. `frontend/presence.js` envia um POST para `/api/presence/heartbeat` ao carregar e aproximadamente a cada 20 segundos.
2. O envio é pausado quando a página fica oculta e é retomado quando volta a ficar visível.
3. A API valida a sessão e atualiza `sessions.last_seen_at` nas sessões não expiradas do usuário.
4. `api/admin/presence.js` consulta a atividade mais recente das sessões válidas.
5. Um usuário é considerado online quando a última atividade registrada ocorreu nos últimos 60 segundos.
6. O painel consulta a API a cada 10 segundos enquanto está visível e atualiza o indicador e o pop-up.

**Interpretação:** online significa atividade recente do navegador, não comprovação de que a pessoa está olhando para a tela ou usando mouse/teclado. Uma aba visível pode continuar enviando heartbeat mesmo sem interação.

Como o heartbeat atualiza todas as sessões válidas do mesmo usuário, uma sessão ativa pode manter esse usuário como online mesmo que outra aba ou dispositivo esteja inativo.

---

## Configuração local

### Pré-requisitos

- Node.js 22 ou superior.
- npm.
- Acesso a um banco PostgreSQL Neon.
- Vercel CLI para executar o ambiente local semelhante ao deploy.

### Passo a passo

1. Clone o repositório:

```bash
git clone https://github.com/todioxx/site-vercel.git
cd site-vercel
```

2. Instale as dependências:

```bash
npm install
```

3. Crie um arquivo local de variáveis de ambiente a partir do modelo:

```bash
cp .env.example .env
```

No Windows PowerShell, pode usar:

```powershell
Copy-Item .env.example .env
```

4. Edite o arquivo `.env` com as configurações reais. Não compartilhe nem envie esse arquivo ao GitHub.

5. Execute localmente:

```bash
npm run dev
```

O script utiliza `vercel dev`. Se a Vercel CLI não estiver disponível, instale as dependências do projeto novamente ou execute `npx vercel dev`.

O script `npm run check` declarado no `package.json` verifica apenas o arquivo indicado no próprio script; não representa uma suíte completa de testes do projeto.

---

## Variáveis de ambiente

O modelo `.env.example` lista:

| Variável | Uso | Observação |
|---|---|---|
| `DATABASE_URL` | Conexão PostgreSQL Neon | Obrigatória para APIs que acessam o banco |
| `APP_URL` | URL base usada pela rota legada de verificação | Necessária somente para esse fluxo de e-mail |
| `RESEND_API_KEY` | Chave do Resend | Associada ao endpoint legado de reenvio |
| `EMAIL_FROM` | Remetente de e-mail | Associada ao endpoint legado de reenvio |
| `ADMIN_EMAIL` | E-mail comparado no cadastro para definir o papel inicial | Não substitui a aprovação da conta |
| `GITHUB_APP_ID` | Identificador do GitHub App usado para autorizar upload direto de PDFs | Necessário para PDFs |
| `GITHUB_APP_INSTALLATION_ID` | Identificador da instalação do App | Necessário para PDFs |
| `GITHUB_APP_PRIVATE_KEY` | Chave privada PEM do GitHub App | Segredo; nunca expor ao navegador |

**Atenção ao fluxo de e-mail:** embora existam no repositório arquivos de verificação e reenvio de e-mail, o fluxo atual de `api/auth/register.js` cria diretamente a conta com status `pending_approval` e não dispara e-mail. As rotas de verificação e a dependência Resend permanecem no código como legado. Não considere o envio de e-mail ativo apenas porque essas variáveis aparecem no exemplo.

Mantenha os valores reais somente no painel de variáveis da Vercel e/ou no arquivo local ignorado pelo Git.

---

## Publicação na Vercel

O repositório está estruturado para publicação pela Vercel:

- Diretório de saída estática: `frontend`.
- Funções serverless: diretório `api`.
- Configuração de projeto: `vercel.json`.
- Runtime Node.js declarado em `package.json`: versão 22 ou superior.

Fluxo habitual:

1. Fazer a alteração no código.
2. Revisar os arquivos modificados.
3. Testar localmente sempre que possível.
4. Enviar commit para a branch `main`.
5. Aguardar a Vercel processar o deploy conectado ao repositório.
6. Conferir o status do deploy e testar a funcionalidade no site publicado.

**Um commit no GitHub não comprova, por si só, que o deploy terminou com sucesso.** A confirmação deve ser feita no painel da Vercel.

---

## Importação de livros

O projeto contém:
- Arquivo de dados: `backend/data/Livros.csv`.
- Script: `backend/scripts/import-books.mjs`.

O script lê um CSV com cabeçalho e importa/atualiza os registros na tabela `books`, usando o ID como chave de conflito.

Exemplo de execução:

```bash
DATABASE_URL="SUA_CONEXAO_NEON" node backend/scripts/import-books.mjs ./backend/data/Livros.csv
```

No PowerShell:

```powershell
$env:DATABASE_URL="SUA_CONEXAO_NEON"
node backend/scripts/import-books.mjs ./backend/data/Livros.csv
```

Não coloque a conexão real em arquivos versionados, comandos compartilhados ou capturas de tela.

O script preserva referências de mídia no formato Wix quando encontradas no CSV. Essas referências precisam ser avaliadas e, se necessário, migradas para URLs de armazenamento independente antes de remover qualquer dependência de arquivos hospedados na Wix.

---

## Manutenção e solução de problemas

### Usuário não consegue entrar

Verificar:
- Se o nome de usuário foi digitado corretamente.
- Se a conta existe.
- Se o status da conta está `approved`.
- Se as APIs de autenticação estão funcionando.
- Se `DATABASE_URL` está configurada corretamente na Vercel.

### Cadastro não aparece como aprovado

Esse comportamento é esperado: novos cadastros entram como `pending_approval`. Um administrador deve aprovar a solicitação em **Gerenciar membros**.

### Painel administrativo retorna acesso negado

Verificar:
- Se a sessão ainda é válida.
- Se o usuário possui `role = 'admin'`.
- Se a rota está validando corretamente a permissão no servidor.

### Indicador de presença mostra offline

Verificar:
- Se o usuário está autenticado e aprovado.
- Se a página está visível.
- Se `frontend/presence.js` foi carregado.
- Se `POST /api/presence/heartbeat` responde com sucesso.
- Se a coluna `sessions.last_seen_at` existe no banco.
- Se a última atividade ocorreu dentro dos últimos 60 segundos.

### API não consegue acessar o banco

Verificar a variável `DATABASE_URL` no ambiente correto (local ou Vercel), a disponibilidade do Neon e os logs da função na Vercel. Nunca copiar credenciais para mensagens ou issues públicas.

### Antes de alterar o banco

1. Confirmar o schema real no Neon.
2. Fazer backup ou snapshot adequado.
3. Preferir testar em uma branch separada do Neon.
4. Revisar o SQL e o impacto sobre dados existentes.
5. Executar apenas a migração necessária.
6. Validar o resultado antes de publicar código dependente da alteração.

---

## Cuidados para contribuir

- Preservar o comportamento existente ao adicionar funcionalidades.
- Não remover recursos sem solicitação e revisão explícita.
- Manter autorização administrativa no servidor.
- Não confiar em IDs de usuário enviados pelo navegador para definir o proprietário de uma operação.
- Usar consultas parametrizadas pela interface do Neon.
- Tratar erros sem expor stack traces, senhas ou dados internos ao usuário final.
- Não registrar tokens, cookies ou dados sensíveis nos logs.
- Atualizar esta documentação quando rotas, tabelas, variáveis ou fluxos forem alterados.
- Testar cadastro, login, favoritos, catálogo e operações administrativas após mudanças relevantes.
- Confirmar o deploy na Vercel antes de considerar a alteração publicada.

## Limitações e pontos de atenção

1. **Upload de PDFs:** o navegador envia o PDF diretamente à API do GitHub; a Vercel participa somente da autorização temporária. O recurso depende da configuração do GitHub App e tem limite de 90 MB por arquivo. Capas continuam usando a rota de upload existente na Vercel.
2. **Presença:** é uma estimativa baseada em heartbeat e janela de 60 segundos, não uma conexão em tempo real por WebSocket.
3. **E-mail:** há endpoints e dependência de e-mail legados no repositório, mas o cadastro atual não dispara confirmação por e-mail.
4. **Mídia antiga:** o código do catálogo ainda reconhece referências `wix:image://` e o importador pode preservar essas referências. Verifique as capas e downloads antes de afirmar independência completa de qualquer armazenamento antigo da Wix.
5. **Testes automatizados:** o `package.json` não declara uma suíte abrangente de testes automatizados. Testes manuais e validações adicionais devem acompanhar mudanças importantes.
6. **Schema:** o arquivo `backend/database/schema.sql` deve ser comparado com o banco real antes de ser executado em produção.

---

## Links úteis

- [Site Todiox](https://site-vercel-vert.vercel.app)
- [Repositório GitHub](https://github.com/todioxx/site-vercel)
- [Documentação da Vercel](https://vercel.com/docs)
- [Documentação do Neon](https://neon.com/docs)
- [Documentação do PostgreSQL](https://www.postgresql.org/docs/)

---

**Manutenção desta documentação:** revise o README sempre que houver mudanças relevantes na arquitetura, nas APIs, no schema, nas variáveis de ambiente ou nos fluxos de autenticação e administração.
