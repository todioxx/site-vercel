# Servidor de salas do Clube do Livro

Serviço à parte, na Cloudflare (Workers + Durable Objects, plano gratuito), que
cuida só do tempo real: quem está na biblioteca, o movimento dos bonecos e o
chat ao vivo. O site, a API e o banco continuam na Vercel e no Neon.

## Como funciona

1. A página `clube.html` pede `POST /api/world/token` à Vercel.
2. A Vercel confere o login (só contas aprovadas) e devolve um passe assinado
   com HMAC, válido por 5 minutos, com id, nome, papel e avatar. Sem e-mail.
3. O navegador abre o WebSocket em `/room/biblioteca?token=...`.
4. O Worker confere a origem e a assinatura com a mesma chave
   (`WORLD_TOKEN_SECRET`) e entrega a conexão para a sala.
5. A sala valida cada passo (velocidade e paredes), limita o chat (300
   caracteres, 1 por segundo, 60 s de silêncio para quem insiste) e assina cada
   mensagem, para a denúncia poder ser conferida pela Vercel. O chat global é coletivo; mensagens
  privadas são entregues apenas ao remetente e destinatário, com até 50 mensagens
  recentes por conversa guardadas no armazenamento da sala. Cada mesa pode iniciar
  uma discussão própria: o primeiro participante escolhe o livro, os demais entram
  na mesma conversa, e a mesa só fica livre novamente após 2 minutos sem participantes.
  O histórico de cada sessão de mesa guarda até 50 mensagens no armazenamento da sala.

Arquivos compartilhados com o site: `backend/lib/world-token.js`,
`frontend/clube/map.js` e `frontend/clube/avatar-data.js`.

## Cota gratuita

- Hibernação de WebSocket: a sala dorme quando ninguém se mexe.
- O navegador manda o movimento no máximo a cada 150 ms e sai sozinho depois
  de 5 minutos parado ou com a aba escondida.
- Até 30 pessoas na sala.
- Se a cota diária acabar, a sala fica fora do ar até o dia seguinte; nada é
  cobrado no plano gratuito.

## Rodar e testar

```
npm install
npm test          # regras de movimento e chat
npm run dev       # sala local em http://localhost:8787 (precisa de .dev.vars)
```

`.dev.vars` (não vai para o git): `WORLD_TOKEN_SECRET=<32+ caracteres>`.

## Publicar (precisa de conta Cloudflare gratuita)

```
npx wrangler login
npx wrangler secret put WORLD_TOKEN_SECRET
npx wrangler deploy
```

A interface também oferece um seletor de emojis que insere o símbolo no campo
  de mensagem. O chat privado lista apenas pessoas conectadas à biblioteca.

Depois, na Vercel, configure `WORLD_TOKEN_SECRET` (o mesmo valor) e
`WORLD_REALTIME_URL` (`wss://todiox-realtime.<subdominio>.workers.dev`).
Se o domínio do site mudar, ajuste `ALLOWED_ORIGINS` em `wrangler.toml`.
Sem essas variáveis, o Clube abre em modo "sozinho", sem chat.


## Publicação do cenário — teste local, sem deploy

1. Atualize a branch dev e mantenha o Neon real configurado no arquivo .env.local da raiz.
2. Para testar sozinho, basta `npm run start:local` na raiz. O ambiente de desenvolvimento não emite passes para o Worker de produção.
3. Para testar multiplayer, configure `WORLD_REALTIME_LOCAL_URL=http://127.0.0.1:8787` no .env.local da raiz. Crie `realtime/.dev.vars` (ignorado pelo Git) com `WORLD_TOKEN_SECRET` igual à variável do .env.local. Não envie esse segredo ao GitHub. Em outro terminal, dentro de realtime, execute `npm ci` e `npm run dev`. Reinicie o servidor local da raiz.
4. No editor, publique o cenário e abra/recarregue o Clube do Livro em http://localhost:3000. Para testar com duas contas, use dois navegadores/perfis. O Worker consulta a versão exata autorizada pelo passe e a mantém no Durable Object local. Quando alguém entra com uma publicação mais recente, os participantes antigos reconectam; amizades e DMs não são apagados, mesas de discussão são encerradas.

As versões de desenvolvimento e produção são separadas na mesma tabela Neon. Quando o código da main e o Worker de produção forem atualizados futuramente, publique o cenário desejado no editor aberto pela URL de produção; para levar um mapa já criado na dev, exporte/importe seu JSON no editor. Não é necessário novo deploy para publicar os próximos mapas. As falas e movimentos de NPC são simulados localmente, não sincronizados entre dispositivos.
