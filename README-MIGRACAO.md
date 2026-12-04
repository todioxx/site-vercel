# Todiox — base de migração para Vercel

Esta versão preserva a interface estática do projeto original e substitui chamadas Wix no navegador por rotas próprias `/api`. A Wix continua intacta; este projeto ainda não está publicado nem conectado a um banco.

## O que foi preparado
- Site original em `site/` (HTML/CSS/JS), com chamadas Wix removidas do fluxo principal.
- API Vercel para livros, sessão, cadastro, login, verificação de e-mail, favoritos e aprovação administrativa.
- PostgreSQL: `database/schema.sql`.
- Importador CSV do CMS Wix: `scripts/import-books.mjs`.

## Serviços e configuração
1. Crie um banco PostgreSQL no Neon e execute `database/schema.sql`.
2. Configure `DATABASE_URL`, `APP_URL`, `RESEND_API_KEY`, `EMAIL_FROM` e `ADMIN_EMAIL` nas variáveis de ambiente da Vercel.
3. Instale dependências (`npm install`) e teste com `npx vercel dev`.
4. Exporte a coleção `Livros` do Wix CMS como CSV. Confira os nomes das colunas e importe com `node scripts/import-books.mjs caminho/do/arquivo.csv`.
5. Publique o projeto na Vercel. Cadastre a conta de administrador com o e-mail definido em `ADMIN_EMAIL`; confirme o e-mail e aprove os usuários em `/admin.html`.

## Importante antes de produção
- O arquivo recebido não inclui os registros das coleções `Livros` e `Favoritos`, nem os usuários do Wix. Esses dados precisam ser exportados/importados separadamente. Senhas de membros Wix não são migráveis diretamente; os usuários deverão criar/redefinir suas senhas no novo sistema.
- Os links de download e imagens que ainda apontarem para `wixstatic.com` ou `usrfiles.com` continuarão dependendo da mídia Wix. Para independência total, baixe esses arquivos e hospede-os em armazenamento próprio, atualizando `cover_url` e `download_url`.
- Configure domínio e remetente verificado no Resend antes de habilitar cadastro em produção.
- Proteção adicional contra abuso (rate limit/WAF) deve ser ativada antes de abrir o cadastro publicamente.
- Nunca coloque `DATABASE_URL`, `RESEND_API_KEY` ou segredos no código do navegador ou no Git.

## Importação da coleção Livros recebida
O arquivo `data/Livros.csv` é a exportação enviada pelo usuário (12 registros). O importador foi ajustado para reconhecer os cabeçalhos reais em português: `ID`, `Título`, `Autor`, `Gênero`, `Descrição`, `Ano de publicação`, `Páginas`, `Capa`, `Link de download`, `Ordem` e `Created Date`.

Com `DATABASE_URL` configurada e o schema aplicado, execute na raiz do projeto:

```bash
npm install
node scripts/import-books.mjs ./data/Livros.csv
```

Observações desta exportação:
- 12 registros identificados; 2 estão sem link de download e sem capa (Frankenstein e O Cão dos Baskervilles).
- Os campos `Capa` estão no formato `wix:image://`. O importador preserva essas referências, mas elas ainda dependem da mídia Wix. Para independência completa, será necessário exportar/baixar as imagens e substituir as referências por URLs ou caminhos do novo armazenamento.
- Os campos `Link de download` atuais apontam para arquivos no GitHub `raw.githubusercontent.com`, portanto não dependem do Wix; é recomendável validar se todos os arquivos permanecem acessíveis antes da publicação.
- `Ordem` está vazia nos 12 registros; a importação usa a ordem das linhas do CSV como ordem inicial, sem alterar os títulos ou categorias.
