// Regras da sala, sem nada da Cloudflare, para dar para testar com node --test.
import { isWalkable, WALK_SPEED } from '../../frontend/clube/map.js';

export const MAX_PEOPLE = 30;
export const HISTORY_SIZE = 50;
export const CHAT_MAX_LENGTH = 300;
export const CHAT_MIN_INTERVAL_MS = 1000;
export const CHAT_STRIKES_TO_MUTE = 3;
export const CHAT_MUTE_MS = 60 * 1000;
export const KICK_MS = 15 * 60 * 1000;
export const DIRECTIONS = ['down', 'up', 'left', 'right'];

// Confere um passo pedido pelo navegador. O passo só vale se a distância
// cabe na velocidade máxima (com folga para atraso de rede) e se o caminho
// inteiro, não só o ponto final, está livre de paredes e móveis.
export function checkMove(from, to, elapsedMs) {
  if (!Number.isFinite(to.x) || !Number.isFinite(to.y)) return false;
  const elapsed = Math.min(Math.max(elapsedMs, 50), 500);
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  if (distance > WALK_SPEED * (elapsed / 1000) * 1.5 + 4) return false;
  const steps = Math.max(1, Math.ceil(distance / 4));
  for (let i = 1; i <= steps; i++) {
    const x = from.x + ((to.x - from.x) * i) / steps;
    const y = from.y + ((to.y - from.y) * i) / steps;
    if (!isWalkable(x, y)) return false;
  }
  return true;
}

// Texto puro: tira caracteres de controle, junta espaços e corta no limite.
export function cleanChat(value) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, CHAT_MAX_LENGTH);
}

// Decide o que fazer com uma mensagem do chat de quem está em `state`.
// Retorna { ok, state, notice } sem mexer no estado original.
export function checkChat(state, now) {
  const next = { ...state };
  if (next.mutedUntil && next.mutedUntil > now) {
    return { ok: false, state: next, notice: 'Você está sem poder falar por mais ' + Math.ceil((next.mutedUntil - now) / 1000) + ' s.' };
  }
  if (now - (next.chatAt || 0) < CHAT_MIN_INTERVAL_MS) {
    next.strikes = (next.strikes || 0) + 1;
    if (next.strikes >= CHAT_STRIKES_TO_MUTE) {
      next.strikes = 0;
      next.mutedUntil = now + CHAT_MUTE_MS;
      return { ok: false, state: next, notice: 'Muitas mensagens seguidas. Você fica 60 s sem poder falar.' };
    }
    return { ok: false, state: next, notice: 'Espere um segundo entre as mensagens.' };
  }
  next.chatAt = now;
  next.strikes = Math.max(0, (next.strikes || 0) - 1);
  return { ok: true, state: next };
}
