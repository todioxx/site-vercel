// Conexão com o servidor de salas (Cloudflare), com reconexão automática.
import { api } from '/api-client.js';

const PING_MS = 30 * 1000;

export function createConnection({ room = 'biblioteca', onMessage, onStatus }) {
  let socket = null;
  let pingTimer = null;
  let retryTimer = null;
  let retries = 0;
  let closedByUs = false;

  const status = (state, detail = {}) => onStatus?.(state, detail);

  function cleanup() {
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
    closedByUs = false;
    status('connecting');
    let pass;
    try {
      pass = await api('/api/world/token', { method: 'POST' });
    } catch (error) {
      if (/ainda não foi ligado/i.test(error.message)) return status('offline', { message: error.message });
      if (/avatar/i.test(error.message)) return status('needs-avatar', { message: error.message });
      if (/entre para/i.test(error.message)) return status('logged-out');
      return retryLater(error.message);
    }
    const base = pass.url.replace(/^http/, 'ws');
    socket = new WebSocket(base + '/room/' + room + '?token=' + encodeURIComponent(pass.token));
    socket.onopen = () => {
      retries = 0;
      status('open');
      pingTimer = setInterval(() => { if (socket?.readyState === 1) socket.send('ping'); }, PING_MS);
    };
    socket.onmessage = event => {
      if (event.data === 'pong') return;
      let message;
      try { message = JSON.parse(event.data); } catch { return; }
      onMessage?.(message);
    };
    socket.onclose = event => {
      clearInterval(pingTimer);
      socket = null;
      if (closedByUs) return;
      if (event.code === 4003) return status('kicked');
      if (event.code === 4004) return status('elsewhere');
      if (event.code === 4002) return retryLater('full');
      retryLater('lost');
    };
  }

  return {
    connect,
    send(message) {
      if (socket?.readyState !== 1) return false;
      socket.send(JSON.stringify(message));
      return true;
    },
    close() { closedByUs = true; cleanup(); status('closed'); },
    get open() { return socket?.readyState === 1; }
  };
}
