# Engine do Clube — fase 1

Abra /admin-engine.html (Administração → Engine do Clube). A tela consulta /api/me uma vez; sessões não administrativas não abrem o editor. A renderização e o teste acontecem no navegador, sem chamadas para Cloudflare, gravações na Neon ou publicação de mapas.

- Núcleo compartilhado em tile-world.js: leitura de ladrilhos e colisão do avatar. O mapa padrão do Clube e as regras do Worker continuam usando as mesmas dimensões e colisões.
- Renderizador pixel art em ../tiles.js: aceita uma configuração alternativa sem mudar o cenário padrão.
- editor-model.js: modelo de rascunho versionado, pincel, carimbo de mesa 2x2, histórico e ponto de teste.
- JSON v1: { version: 1, biblioteca: string[], jardim: string[] }. As dimensões atuais são fixas para manter compatibilidade inicial. Não inclui tokens, usuários nem dados do catálogo.
- Salvar rascunho usa localStorage, isolado por ID de conta neste navegador. Exporte o JSON para copiar para outro dispositivo. A importação valida dimensões e caracteres e limita o arquivo a 64 KB.
- Teste da caminhada: WASD/setas, reposicionamento com clique em chão livre. Não abre WebSocket nem muda posições multiplayer.
- Testes: npm test ou node --test frontend/clube/engine/*.test.js.

## Próximas fases

1. Camadas de piso, decoração e objetos independentes; carimbos/sprites próprios, seleção, movimentação e mapas de dimensões configuráveis.
2. Interações literárias, pontos de aparecimento, portas e ligações entre salas validados.
3. Armazenamento de versões de mapas com autorização administrativa e publicação explícita. Cliente e Worker devem usar o mesmo mapa publicado e a mesma versão de colisão, com validação no servidor e reversão. O rascunho local não é um mapa publicado.
