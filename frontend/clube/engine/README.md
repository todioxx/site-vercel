# Engine do Clube — fase 3: objetos e mobiliário

Abra /admin-engine.html (Administração → Engine do Clube). A tela consulta /api/me; sessões não administrativas não abrem o editor. Todos os rascunhos, colisões e ações de teste acontecem no navegador. O catálogo real é consultado por GET /api/books quando necessário e fica em memória nesta abertura do editor. O rascunho e a prévia não escrevem no Neon; somente o botão de publicação grava uma nova versão.

## Objetos

Use Selecionar objeto e clique em uma peça. Estantes, portas, fontes e mesas contíguas são selecionadas como uma unidade; decoração e paredes podem ser selecionadas individualmente. Altere o nome, a colisão, se é interativo, e a ação: catálogo por gênero (ou automático da estante original), discussão com livro opcional, portal, mensagem ou sentar (cadeiras e poltronas). Clique em Aplicar propriedades; o histórico permite desfazer/refazer. Salve o rascunho explicitamente para recuperar em outra sessão do navegador.

No modo Testar caminhada, clique em um objeto para testar diretamente, ou aproxime-se e pressione E. Catálogo e livro são reais (abertura do leitor normal); a discussão é uma simulação que não cria sala/chat; portais transportam apenas o avatar local para um ponto livre na biblioteca, rua ou jardim. Nenhuma ação é publicada no jogo online. Cadeiras e poltronas sentam o avatar com sprite próprio; clique novamente, pressione E ou caminhe para levantar.

- JSON v3: { version: 3, biblioteca: string[], jardim: string[], objects: Record<id, propriedades> }. Dimensões permanecem fixas. IDs são derivados da área, âncora e peça; o editor preserva as propriedades quando possível ao alterar os ladrilhos. As mesas novas são carimbos 2x2 TX/YZ, fundindo automaticamente módulos que compartilham uma borda, com um tampo contínuo e uma única ação. Eliminar um componente elimina a configuração vinculada.
- Importações v1/v2 são migradas automaticamente. O rascunho salvo no navegador na fase 1 também é recuperado. A importação valida o esquema, referências, dimensões, ações e campos, com limite de 4 MB.
- A engine de colisão aceita uma função opcional de sobreposição para os objetos do rascunho. A configuração padrão compartilhada com o Worker continua inalterada.
- Testes: npm test ou node --test frontend/clube/engine/*.test.js.

## Próximas fases

Camadas e objetos independentes, sprites próprios, dimensões variáveis, edição de pontos de destino e sincronização de NPCs entre os jogadores. A publicação versionada já usa o mesmo núcleo de colisão no cliente e no Worker. O rascunho nunca altera o mapa multiplayer.

A borracha remove a peça inteira clicada (incluindo mesas e estantes agrupadas), e o histórico recupera o objeto e suas propriedades. Como o mapa ainda tem camada única, o piso é reconstituído conforme a região e vizinhança. Novas mesas exigem espaço vazio de 2×2.

## Registro de publicações
A API /api/world/scenarios registra versões imutáveis no Neon, com escrita exclusiva de administradores. Restaurar cria uma nova versão. Aplique as migrações 20261216_world_scenarios.sql e 20261216_world_scenarios_channels.sql antes de usar. Ao entrar/reconectar, o jogo carrega a versão vigente; na ausência de versão, usa o mapa original. O Worker aceita somente a versão assinada do seu ambiente. Desenvolvimento e produção não compartilham publicações; consulte realtime/README.md para o teste local sem deploy.
