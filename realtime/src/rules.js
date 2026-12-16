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
export function checkMove(from, to, elapsedMs, walkable=isWalkable) {
  if (!Number.isFinite(to.x) || !Number.isFinite(to.y)) return false;
  const elapsed = Math.min(Math.max(elapsedMs, 50), 500);
  const dx = to.x - from.x, dy = to.y - from.y;
  const distance = Math.hypot(dx, dy);
  if (distance > WALK_SPEED * (elapsed / 1000) * 1.5 + 4) return false;

  // O cliente resolve colisões por eixo (X e depois Y) para deslizar
  // junto às bordas. Validar apenas a diagonal entre início/fim rejeita
  // movimentos legítimos ao contornar o canto de um móvel e causa
  // correções repetidas de posição, percebidas como um loop.
  const clearSegment = (x1, y1, x2, y2) => {
    const steps = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 2));
    for (let i = 1; i <= steps; i++) {
      const ratio = i / steps;
      if (!walkable(x1 + (x2 - x1) * ratio, y1 + (y2 - y1) * ratio)) return false;
    }
    return true;
  };

  // Aceita o mesmo trajeto em L que o cliente pode efetivamente percorrer.
  // A rota alternativa também cobre pequenos arredondamentos de coordenadas.
  const xThenY = clearSegment(from.x, from.y, to.x, from.y)
    && clearSegment(to.x, from.y, to.x, to.y);
  if (xThenY) return true;
  const yThenX = clearSegment(from.x, from.y, from.x, to.y)
    && clearSegment(from.x, to.y, to.x, to.y);
  return yThenX;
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
