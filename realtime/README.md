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
npx wrangler dev  # sala local em http://localhost:8787 (precisa de .dev.vars)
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
