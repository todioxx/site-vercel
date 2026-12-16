// Porta de entrada do servidor de salas.
// Confere o passe e a origem, e só então entrega a conexão para a sala.
import { validSceneId } from '../../frontend/clube/engine/published-scene.js';
import { readWorldToken, worldTokenSecret } from '../../backend/lib/world-token.js';
export { Room } from './room.js';

const ROOM_NAMES = new Set(['biblioteca']);

function allowedOrigin(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map(item => item.trim()).filter(Boolean);
  return allowed.includes(origin);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/' || url.pathname === '/health') return new Response('ok');

    const match = url.pathname.match(/^\/room\/([a-z0-9-]{1,48})$/);
    if (!match || (!ROOM_NAMES.has(match[1])&&!/^private-[0-9a-f-]{36}$/.test(match[1]))) return new Response('Sala não encontrada.', { status: 404 });
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Esperava WebSocket.', { status: 426 });
    if (!allowedOrigin(request, env)) return new Response('Origem não permitida.', { status: 403 });

    const channel=env.WORLD_SCENARIO_CHANNEL||'production';
    const claims = await readWorldToken(worldTokenSecret(env.WORLD_TOKEN_SECRET,channel), url.searchParams.get('token'));
    if (!claims) return new Response('Passe inválido ou vencido.', { status: 401 });

    if(claims.channel!==channel || !validSceneId(claims.sceneVersion))return new Response('Passe de outro ambiente ou cenário inválido.',{status:403});
    if((claims.room||'biblioteca')!==match[1])return new Response('Passe de outra sala.',{status:403});
    // Monta um pedido novo: o cabeçalho com os dados do usuário só vem daqui,
    // nunca do navegador.
    const headers = new Headers({ Upgrade: 'websocket', 'X-World-User': JSON.stringify(claims), 'X-World-Pass': url.searchParams.get('token') });
    const stub = env.ROOMS.get(env.ROOMS.idFromName(match[1]));
    const response=await stub.fetch(new Request('https://sala/' + match[1], { headers }));
    if(response.status!==101)console.warn('Room handshake rejected',{status:response.status,room:match[1],channel,version:claims.sceneVersion});
    return response;
  }
};
