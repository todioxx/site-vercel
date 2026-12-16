// Passe curto do Clube do Livro e assinatura das mensagens do chat ao vivo.
//
// Este arquivo é usado em dois lugares: pela API na Vercel (Node) e pelo
// servidor de salas na Cloudflare (Workers). Por isso usa só Web Crypto,
// que existe nos dois ambientes, e não importa nada do Node.
//
// Formato do passe: base64url(JSON) + "." + base64url(HMAC-SHA256).
// A assinatura leva um prefixo por tipo ("token" ou "chat"), então a
// assinatura de uma mensagem do chat nunca serve como passe, e vice-versa.

export const TOKEN_TTL_SECONDS = 5 * 60;

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const keyCache = new Map();

function toBase64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text) {
  const normal = String(text).replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(normal + '='.repeat((4 - (normal.length % 4)) % 4));
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

async function hmacKey(secret) {
  if (!secret || String(secret).length < 32) throw new Error('WORLD_TOKEN_SECRET ausente ou curta demais (mínimo 32 caracteres).');
  if (!keyCache.has(secret)) {
    keyCache.set(secret, crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']));
  }
  return keyCache.get(secret);
}

async function sign(secret, kind, text) {
  const signature = await crypto.subtle.sign('HMAC', await hmacKey(secret), encoder.encode(kind + '\n' + text));
  return toBase64Url(new Uint8Array(signature));
}

async function verify(secret, kind, text, signature) {
  try {
    return await crypto.subtle.verify('HMAC', await hmacKey(secret), fromBase64Url(signature), encoder.encode(kind + '\n' + text));
  } catch {
    return false;
  }
}

// Cria o passe. `claims` deve ter: sub (id do usuário), name, role e avatar.
export async function createWorldToken(secret, claims, nowSeconds = Math.floor(Date.now() / 1000)) {
  const payload = toBase64Url(encoder.encode(JSON.stringify({ ...claims, iat: nowSeconds, exp: nowSeconds + TOKEN_TTL_SECONDS })));
  return payload + '.' + await sign(secret, 'token', payload);
}

// Confere o passe. Retorna os dados ou null se estiver inválido ou vencido.
export async function readWorldToken(secret, token, nowSeconds = Math.floor(Date.now() / 1000)) {
  const [payload, signature, extra] = String(token || '').split('.');
  if (!payload || !signature || extra !== undefined) return null;
  if (!await verify(secret, 'token', payload, signature)) return null;
  try {
    const claims = JSON.parse(decoder.decode(fromBase64Url(payload)));
    if (!claims || typeof claims.sub !== 'string' || !Number.isFinite(claims.exp) || claims.exp < nowSeconds) return null;
    return claims;
  } catch {
    return null;
  }
}

// Texto que a sala assina para cada mensagem do chat. A denúncia manda a
// mensagem de volta para a API, que confere se foi a sala que a enviou.
const chatText = message => JSON.stringify([message.room, message.id, message.uid, message.name, message.text, message.at]);

export async function signChatMessage(secret, message) {
  return sign(secret, 'chat', chatText(message));
}

export async function verifyChatMessage(secret, message) {
  if (!message || typeof message.sig !== 'string') return false;
  return verify(secret, 'chat', chatText(message), message.sig);
}

// Separa criptograficamente os passes locais dos passes aceitos em produção.
export function worldTokenSecret(secret, channel) {
  if (!secret || String(secret).length < 32) throw new Error('WORLD_TOKEN_SECRET ausente ou curta demais.');
  return channel==='development'?String(secret)+'\nworld-development-v1':secret;
}
