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

A Vercel mantém `api/` na raiz para descobrir as funções serverless. As capas ficam em `todioxx/assets-site/book-covers/` e os PDFs em `todioxx/livros/PDFs/`; o Neon armazena somente as URLs.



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

## Armazenamento de capas e PDFs no GitHub

Capas e PDFs são enviados diretamente do navegador para repositórios separados: capas em `todioxx/assets-site/book-covers/` e PDFs em `todioxx/livros/PDFs/`. Os arquivos não são gravados no repositório do site nem passam pelo armazenamento efêmero da Vercel. O Neon guarda as URLs dos arquivos.

O envio usa o GitHub App configurado no servidor. A API valida a sessão e a permissão de administrador, solicita um token de instalação temporário limitado ao repositório de destino de cada operação e à permissão `Contents: write`. O navegador usa o token apenas durante o upload. A chave privada nunca é enviada ao navegador.

Configure na Vercel:
- `GITHUB_APP_ID`: App ID do GitHub App.
- `GITHUB_APP_INSTALLATION_ID`: ID da instalação do App, autorizada para `todioxx/livros` e `todioxx/assets-site`.
- `GITHUB_APP_PRIVATE_KEY`: chave privada PEM, mantida somente como variável secreta.

O endpoint `POST /api/admin/github-upload-token` exige papel de administrador. O token temporário é limitado ao repositório solicitado pela operação: `assets-site` para capas ou `livros` para PDFs.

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
- Moderação (`/admin-moderation.html`): fila de denúncias agrupadas por mensagem e feed com as últimas mensagens de todos os livros, com opção de remover a mensagem ou mantê-la e arquivar as denúncias.

### Leitura, estante e anotações

- **Leitor de PDF** (`/reader.html?bookId=...`): abre o PDF dentro do site com [PDF.js](https://mozilla.github.io/pdf.js/), hospedado em `frontend/vendor/pdfjs/` (sem CDN). Tem navegação por botões, campo de página e teclado (setas, PageUp/PageDown, Home/End), zoom e ajuste à largura da tela.
- **Progresso salvo automaticamente**: a página atual é gravada 1,5 s depois que a pessoa para de virar páginas e também ao fechar a aba. Na próxima vez, o livro reabre na mesma página. `?page=N` abre numa página específica.
- **Estante**: cada livro pode ficar como *Quero ler*, *Lendo*, *Lido* ou *Abandonado*. Abrir o leitor coloca o livro em *Lendo* (se ainda não tinha status ou estava em *Quero ler*). Na última página aparece o botão *Marcar como lido*.
- **No catálogo**: os cards mostram uma etiqueta de status e uma barra de progresso; o modal do livro tem o seletor da estante, a barra "Página X de Y", o botão *Ler no site / Continuar leitura* e o link para as anotações.
- **Anotações particulares**: dentro do leitor, cada pessoa escreve anotações ligadas à página atual (ou gerais). Clicar na página da anotação leva até ela. Só a autora vê, edita e apaga; não existe rota de administrador para anotações.
- O coração / "Minha lista" continua igual e é independente da estante.

### Discussões e denúncias

- Cada livro tem uma página de discussões (`/discussions.html?bookId=...`) com conversas, respostas e curtidas.
- As conversas carregam em páginas de 20; cada conversa mostra as 5 respostas mais recentes e um botão para ver as anteriores.
- Membros podem denunciar mensagens de outras pessoas (spoiler, ofensiva, spam ou outro motivo). O autor não vê quem denunciou.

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
- **Neon:** armazena usuários, sessões, livros, favoritos, avaliações, discussões, denúncias, anotações, progresso de leitura e curiosidades manuais.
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
| `api/auth/` | Cadastro, login e logout |
| `api/admin/` | APIs restritas a administradores |
| `api/presence/` | Recebimento dos sinais de presença |
| `api/books.js` | Consulta do catálogo publicado |
| `api/favorites.js` | Consulta e alteração dos favoritos |
| `api/me.js` | Consulta do usuário da sessão atual |
| `backend/lib/auth.js` | Criação e validação de sessões |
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

### Estruturas atuais identificadas no Neon

| Estrutura | Tipo | Finalidade |
|---|---|---|
| `users` | Tabela | Contas, status e permissões |
| `sessions` | Tabela | Sessões autenticadas e presença |
| `books` | Tabela | Catálogo de livros |
| `favorites` | Tabela | Favoritos e progresso da estante |
| `book_ratings` | Tabela | Avaliações |
| `book_discussions` | Tabela | Discussões por livro |
| `discussion_replies` | Tabela | Respostas |
| `discussion_likes` | Tabela | Curtidas |
| `discussion_reports` | Tabela | Denúncias e moderação |
| `book_notes` | Tabela | Anotações particulares |
| `rate_limits` | Tabela | Limites de tentativas por janela |
| `book_curiosities` | Tabela | Curiosidades manuais e publicadas |
| `admin_reading_progress` | View | Visão administrativa do progresso |

As tabelas antigas `book_curiosity_generation` e `email_verification_tokens` foram removidas após a desativação dos fluxos correspondentes. A coluna histórica `users.email_verified_at` foi preservada porque ainda contém valores antigos; ela não participa do fluxo atual de autenticação.

### Cuidados com o schema

`backend/database/schema.sql` é um arquivo de referência e contém comandos de criação/ajuste de estrutura. **Não execute o arquivo inteiro em produção sem comparar com o schema real do Neon e revisar cada instrução.** O arquivo contém alterações de migração e remoções de colunas antigas que podem não ser apropriadas para todas as instalações.

A estrutura real do banco deve ser confirmada no Neon antes de qualquer migração. Backups e uma branch de teste são recomendados antes de mudanças estruturais.

### Migrações

As tabelas criadas depois do schema inicial ficam em `database/migrations/`. Todas usam `IF NOT EXISTS` e podem ser executadas mais de uma vez. Aplique em ordem, uma única vez por banco:

| Arquivo | O que cria |
|---|---|
| `20261204_book_discussions.sql` | Conversas, respostas e curtidas (`book_discussions`, `discussion_replies`, `discussion_likes`) |
| `20261205_book_ratings.sql` | Avaliações de 1 a 5 estrelas (`book_ratings`). **Obrigatória:** sem ela o `GET /api/books` falha |
| `20261205_discussions_pagination.sql` | Índices da paginação das discussões |
| `20261205_rate_limits.sql` | Contadores do limite de tentativas (`rate_limits`) |
| `20261205_moderation.sql` | Denúncias (`discussion_reports`) e índices do feed de moderação |
| `20261205_reading.sql` | Colunas `is_favorite`, `status`, `current_page`, `page_count` e `updated_at` em `favorites`, e a tabela `book_notes` |

A tabela `favorites` passou a guardar a relação da pessoa com o livro: o coração (`is_favorite`, que fica `true` em todas as linhas antigas), o status da estante e o progresso de leitura. Uma linha só existe enquanto guarda alguma dessas informações.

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
| GET | `/api/favorites` | Autenticado | Listar IDs dos favoritos (`favorites`) e a estante com status e progresso (`shelf`) |
| POST | `/api/favorites` | Autenticado | Alternar favorito de um livro |
| PATCH | `/api/favorites` | Autenticado | `{ bookId, status }` muda a estante (`null` remove); `{ bookId, currentPage, pageCount }` salva o progresso |
| GET | `/api/books?id=...` | Autenticado | Um livro só (usado pelo leitor) |
| GET | `/api/notes?bookId=...` | Autenticado | Anotações da própria pessoa no livro (`countOnly=1` devolve só o total) |
| POST / PATCH / DELETE | `/api/notes` | Autora | Criar `{ bookId, page, body }`, editar `{ id, body }` ou apagar `{ id }` |
| POST | `/api/ratings` | Autenticado | Avaliar um livro de 1 a 5 estrelas |
| GET | `/api/discussions?bookId=...` | Autenticado | Listar conversas (20 por página; `before=<id>` para a próxima página) |
| GET | `/api/discussions?bookId=...&discussionId=...&beforeReply=<id>` | Autenticado | Listar respostas anteriores de uma conversa |
| GET | `/api/discussions?bookId=...&countOnly=1` | Autenticado | Total de mensagens do livro |
| POST | `/api/discussions` | Autenticado | `action`: `create`, `reply`, `like` ou `report` |
| PATCH / DELETE | `/api/discussions` | Autor ou admin | Editar ou excluir conversa/resposta |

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
| GET | `/api/admin/moderation?view=reports` | Admin | Denúncias abertas, agrupadas por mensagem |
| GET | `/api/admin/moderation?view=feed` | Admin | Últimas mensagens de todos os livros (30 por página; `before` com o `nextCursor`) |
| GET | `/api/admin/moderation?view=count` | Admin | Quantidade de mensagens com denúncia aberta |
| POST | `/api/admin/moderation` | Admin | `{ action: 'remove' | 'dismiss', target: 'post' \| 'reply', targetId }` |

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

### Limite de tentativas

`backend/lib/rate-limit.js` conta tentativas por janela fixa de tempo na tabela `rate_limits`. Quando o limite é ultrapassado, a API responde HTTP 429 com o cabeçalho `Retry-After` e uma mensagem dizendo quanto tempo aguardar.

| Ação | Limite | Chave |
|---|---|---|
| Login | 10 tentativas / 15 min | nome de usuário |
| Login | 50 tentativas / 15 min | IP |
| Cadastro | 10 / hora | IP |
| Nova conversa | 5 / minuto | usuário |
| Resposta | 10 / minuto | usuário |
| Curtida | 60 / minuto | usuário |
| Denúncia | 10 / hora | usuário |
| Nova anotação | 30 / minuto | usuário |

Os limites por IP são folgados porque redes de universidade costumam colocar muitas pessoas atrás do mesmo IP. As chaves são gravadas como hash SHA-256, então o banco não guarda IPs nem nomes de usuário em texto. Para ajustar um limite, altere o objeto `LIMITS` no próprio arquivo.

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

### Limites e catálogo de demonstração

Use Node.js 24 LTS com npm. Na branch dev, rode `npm run start:local` ou `npm run dev`. No Windows também é possível abrir `INICIAR-LOCAL.cmd`. A primeira execução instala as dependências de teste, sem baixar variáveis da Vercel. Abra http://localhost:3000/login.html e entre como admin, leitor ou leitor2, com a senha local teste123. Use `npm run test:limits` para rodar a suíte em outro banco descartável.

O servidor de demonstração usa PGlite em memória, arquivos e contas fictícias. O teste não acessa o Neon. Para usar outra porta, configure LOCAL_PORT antes de iniciar. Consulte [TESTE-LOCAL.md](TESTE-LOCAL.md).

### Aplicação completa com Neon de desenvolvimento

Use `npm ci` na raiz, configure `.env.local` com DATABASE_URL de um banco de desenvolvimento e as variáveis necessárias para os serviços a testar, e execute `npm run start:vercel`. Esse comando carrega `.env` e `.env.local` quando presentes, preservando variáveis já definidas no terminal. O banco precisa das migrações, incluindo `backend/migrations/022_pdf_limits.sql`. Evite apontar para produção. Não envie os arquivos de ambiente ao GitHub. O comando direto `vercel dev` não usa o servidor de demonstração.

O script `npm run check` declarado no `package.json` verifica apenas o arquivo indicado no próprio script; não representa uma suíte completa de testes do projeto.

---

## Variáveis de ambiente

O arquivo `.env.example` documenta somente as variáveis utilizadas pelo fluxo atual:

| Variável | Uso | Observação |
|---|---|---|
| `DATABASE_URL` | Conexão PostgreSQL Neon | Obrigatória para as APIs que acessam o banco |
| `ADMIN_EMAIL` | Define o papel inicial no cadastro quando o e-mail coincide | A conta ainda precisa de aprovação |
| `GITHUB_APP_ID` | Identificador do GitHub App | Necessário para upload de capas e PDFs |
| `GITHUB_APP_INSTALLATION_ID` | Instalação do App com acesso a `todioxx/livros` e `todioxx/assets-site` | Necessário para upload |
| `GITHUB_APP_PRIVATE_KEY` | Chave privada PEM do App | Segredo; nunca expor ao navegador |
| `STORAGE_MIGRATION_EXECUTOR_ENABLED` | Libera somente migrações no localhost (`VERCEL_ENV=development`) | Defina `true` apenas no `.env` local após validar as credenciais e a conectividade; não habilita exclusões |

Não são mais necessárias as antigas variáveis `APP_URL`, `RESEND_API_KEY` e `EMAIL_FROM`, pois o fluxo de confirmação por e-mail foi removido. Mantenha valores reais somente nas variáveis de ambiente da Vercel ou em arquivo local ignorado pelo Git.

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

O script ainda pode preservar referências antigas de mídia no formato Wix. O catálogo mantém compatibilidade com esses registros históricos; migre as capas para URLs do repositório independente `todioxx/assets-site` antes de remover essa compatibilidade.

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

1. **Upload de arquivos:** capas são enviadas diretamente para `todioxx/assets-site/book-covers/` e PDFs para `todioxx/livros/PDFs/`, usando tokens temporários do GitHub App. A Vercel participa da autorização, não do tráfego do arquivo.
2. **Presença:** é uma estimativa baseada em heartbeat e janela de 60 segundos, não uma conexão em tempo real por WebSocket.
3. **E-mail:** o fluxo atual não envia confirmação automática. O cadastro aguarda aprovação administrativa.
4. **Mídia antiga:** ainda existem registros do catálogo com referências `wix:image://`; por isso, parte das capas ainda depende de arquivos hospedados na Wix. Essa é a pendência principal para independência completa.
5. **Testes automatizados:** o `package.json` não declara uma suíte abrangente de testes automatizados. Testes manuais e validações adicionais devem acompanhar mudanças importantes.
6. **Leitor de PDF:** só abre arquivos PDF, e o servidor onde o arquivo está precisa permitir leitura por outros sites (CORS). O `raw.githubusercontent.com`, usado hoje para os livros, permite. Quando não for possível, o leitor mostra um link para abrir o arquivo original. EPUB e outros formatos continuam só com download. A página é desenhada como imagem, então ainda não dá para selecionar ou buscar texto dentro do livro.
7. **Schema:** o arquivo `backend/database/schema.sql` deve ser comparado com o banco real antes de ser executado em produção.

---

## Links úteis

- [Site Todiox](https://site-vercel-vert.vercel.app)
- [Repositório GitHub](https://github.com/todioxx/site-vercel)
- [Documentação da Vercel](https://vercel.com/docs)
- [Documentação do Neon](https://neon.com/docs)
- [Documentação do PostgreSQL](https://www.postgresql.org/docs/)

---

**Manutenção desta documentação:** revise o README sempre que houver mudanças relevantes na arquitetura, nas APIs, no schema, nas variáveis de ambiente ou nos fluxos de autenticação e administração.

### Controle de autorizações de PDF por conta

Veja [TESTE-LOCAL.md](TESTE-LOCAL.md) para o teste isolado com PGlite, sem credenciais. O script usa Node 24 ou Node 22.15+ com registerHooks. Ao usar outro banco, aplique primeiro a migração específica [022_pdf_limits.sql](backend/migrations/022_pdf_limits.sql) em um ambiente de teste com users.id UUID e books.id TEXT. Não execute o schema histórico inteiro em um banco existente.

O backend chama pdf_authorize nas rotas book-download e pdf-file com os IDs obtidos da sessão aprovada e do catálogo. O piloto usa X-PDF-Mode e o diagnóstico consome uma autorização de leitura. A cota se aplica à emissão, inclusive quando a transferência falha depois. URLs já emitidas, acessos diretos aos provedores, links externos cadastrados fora dessas rotas e transferências internas do Worker estão fora dessa contagem. Uma autorização de leitura também pode carregar o PDF completo. O mecanismo não filtra tráfego antes da função da Vercel.

O PostgreSQL serializa as decisões por conta e tipo com FOR UPDATE. As janelas móveis de download são de 3 segundos entre autorizações, 3 por livro em 5 minutos, 10 por minuto, 30 por hora e 100 em 24 horas. A leitura permite 30 autorizações por minuto. Por padrão, 10 recusas no minuto iniciado pela primeira recusa bloqueiam só aquela ação durante 15 minutos. O erro 429 inclui Retry-After em segundos. Os contadores têm no máximo duas linhas por usuário, com histórico limitado pelas cotas. A rotina storage-cron limpa contadores inativos após 25 horas e eventos após 30 dias, preservando isenções.

Administração → Limites de acesso usa GET e PATCH /api/admin/pdf-limits. Ações save, restore, reset, exempt e enforce exigem administrador. Ajustes valem na próxima autorização. Pausar preserva contadores anteriores, mas não conta novas emissões. Zerar, conceder ou retirar uma isenção limpa os dois contadores da conta e registra o evento. Os demais limites do sistema, como os de login, são independentes.
