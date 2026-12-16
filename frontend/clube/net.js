// Conexão com o servidor de salas (Cloudflare), com reconexão automática.
import { api } from '/api-client.js';

const PING_MS = 30 * 1000;

export function createConnection({ room = 'biblioteca', onMessage, onStatus, onScenario }) {
  let socket = null;
  let pingTimer = null;
  let retryTimer = null;
  let retries = 0;
  let closedByUs = false;
  let generation=0,welcomed=false;

  const status = (state, detail = {}) => onStatus?.(state, detail);

  function cleanup() {
    welcomed=false;
    clearInterval(pingTimer);
    clearTimeout(retryTimer);
    pingTimer = retryTimer = null;
    if (socket) {
      socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
      try { socket.close(1000); } catch { /* já fechado */ }
      socket = null;
    }
  }

  function retryLater(reason) {
    const wait = Math.min(30, 2 ** Math.min(retries, 5)) * 1000;
    retries++;
    status('retrying', { reason, wait });
    retryTimer = setTimeout(connect, wait);
  }

  async function connect() {
    cleanup();
    const attempt=++generation;
    closedByUs = false;
    status('connecting');
    let pass;
    try {
      pass = await api('/api/world/token', { method: 'POST' });
    } catch (error) {
      if(attempt!==generation)return;
      if (/ainda não foi ligado/i.test(error.message)) return status('offline', { message: error.message });
      if (/avatar/i.test(error.message)) return status('needs-avatar', { message: error.message });
      if (/entre para/i.test(error.message)) return status('logged-out');
      return retryLater(error.message);
    }
    if(attempt!==generation)return;
    try{onScenario?.(pass.scenario,pass.sceneVersion||'0');}catch(error){return status('offline',{message:error.message});}
    const base = pass.url.replace(/^http/, 'ws');
    socket = new WebSocket(base + '/room/' + room + '?token=' + encodeURIComponent(pass.token));
    socket.onopen = () => {
      // Só habilita interação online após o servidor confirmar a mesma versão.
      pingTimer = setInterval(() => { if (socket?.readyState === 1) socket.send('ping'); }, PING_MS);
    };
    socket.onmessage = event => {
      if (event.data === 'pong') return;
      let message;
      try { message = JSON.parse(event.data); } catch { return; }
      if(message.t==='welcome'){
        if((message.sceneVersion||'0')!==(pass.sceneVersion||'0')){cleanup();return status('offline',{message:'O servidor ainda utiliza outra versão do cenário.'});}
        welcomed=true;retries=0;status('open');
      }
      onMessage?.(message);
    };
    socket.onclose = event => {
      clearInterval(pingTimer);
      socket = null;welcomed=false;
      if (closedByUs) return;
      if (event.code === 4003) return status('kicked');
      if (event.code === 4004) return status('elsewhere');
      if(event.code===4005)return retryLater('scene-updated');
      if (event.code === 4002) return retryLater('full');
      retryLater('lost');
    };
  }

  return {
    connect,
    send(message) {
      if (!welcomed || socket?.readyState !== 1) return false;
      socket.send(JSON.stringify(message));
      return true;
    },
    close() { closedByUs = true; generation++; cleanup(); status('closed'); },
    get open() { return welcomed && socket?.readyState === 1; }
  };
}
