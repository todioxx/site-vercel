# Todiox · controle de autorizações na dev

## Iniciar no Windows

1. Instale o Node.js 24 LTS se necessário. Extraia o ZIP em uma pasta nova, de preferência com caminho curto, como `C:\Todiox-dev`.
2. Abra `INICIAR-LOCAL.cmd` e mantenha a janela aberta. O pacote inclui as dependências locais. Quem usa o código pelo Git pode instalá-las com `npm install --prefix local/limits --ignore-scripts`.
3. Abra [o login](http://localhost:3000/login.html). Caso outra aplicação já use a porta 3000, use no PowerShell `$env:LOCAL_PORT=3100` e depois `node local/limits/server.mjs`. Acesse a porta escolhida.
4. Entre como **admin**, **leitor** ou **leitor2**. A senha das três contas fictícias é **teste123**. Não use credenciais reais.

O servidor atende apenas no computador local. O PGlite mantém as tabelas em memória e aplica a migração 022 no início. Não exige .env, Neon, Vercel, Cloudflare ou chaves dos provedores. A demonstração usa o catálogo, o leitor, a autenticação e as rotas de limite do projeto, com três livros fictícios e um PDF de exemplo. A entrega dos PDFs é simulada. Recursos secundários como presença, discussões e notas não fazem parte deste teste. Ctrl+C encerra o servidor e descarta o estado.

## Teste rápido

1. Em [Administração → Limites de acesso](http://localhost:3000/admin-limits.html), ajuste o intervalo para 0 e o limite do mesmo livro para 1. Salve.
2. Em uma janela privada, entre como leitor. Baixe duas vezes [Cartas do observatório](http://localhost:3000/?livro=livro-0). Na segunda solicitação, confira a mensagem de espera. Abra também o leitor para verificar que funciona.
3. Na primeira janela, atualize o painel. Confira a conta, o consumo e a ocorrência. Use **Zerar e desbloquear** e repita o download. A opção **Isentar** desliga as duas contagens dessa conta e zera os contadores.
4. Para testar o bloqueio temporário, defina 2 recusas em 1 minuto e bloqueio de 1 minuto. Após o primeiro download permitido, tente mais duas vezes. O limite do mesmo livro continua valendo até o fim dos 5 minutos, mesmo que o bloqueio acabe antes.
5. Use **Restaurar padrões** para recuperar as regras originais. Isso preserva o consumo e as isenções. Para recomeçar tudo, reinicie o servidor.

Para executar os testes automatizados locais, rode `node --test local/limits/test.mjs` na pasta extraída. Os testes criam outro banco descartável.

## Integração

O ZIP é uma cópia de teste, sem histórico Git. O arquivo `controle-por-conta.patch` contém o commit local relativo à main 57e34e3. Para importar em outro clone com o diretório de trabalho limpo, use a branch dev local na mesma base e `git am caminho/do/controle-por-conta.patch`. Não é preciso importar para testar o ZIP. O projeto exige a migração 022 no banco de destino antes de uma publicação futura. Nenhum comando de publicação faz parte do teste.
