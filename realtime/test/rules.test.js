import test from 'node:test';
import assert from 'node:assert/strict';
import { checkChat, checkMove, cleanChat } from '../src/rules.js';
import { SPAWN, TILE } from '../../frontend/clube/map.js';

test('passo normal é aceito', () => {
  assert.ok(checkMove(SPAWN, { x: SPAWN.x, y: SPAWN.y - 10 }, 150));
});

test('teletransporte e passo longo demais são recusados', () => {
  assert.equal(checkMove(SPAWN, { x: SPAWN.x, y: SPAWN.y - 200 }, 150), false);
  // Mesmo esperando muito, o passo máximo fica limitado.
  assert.equal(checkMove(SPAWN, { x: SPAWN.x, y: SPAWN.y - 100 }, 60000), false);
});

test('não atravessa parede nem estante', () => {
  // Estante 5 ocupa a linha 5; tenta pular da linha 6 para a 4 por cima dela.
  const below = { x: 3.5 * TILE, y: 6.6 * TILE };
  assert.equal(checkMove(below, { x: 3.5 * TILE, y: 4.5 * TILE }, 500), false);
  // Ao lado da entrada há parede; a porta central é caminhável por design.
  const besideDoor = { x: 13.5 * TILE, y: SPAWN.y };
  assert.equal(checkMove(besideDoor, { x: besideDoor.x, y: besideDoor.y + 20 }, 500), false);
  assert.equal(checkMove(SPAWN, { x: SPAWN.x, y: SPAWN.y + 20 }, 500), true);
});

test('chat: texto puro e limite de tamanho', () => {
  assert.equal(cleanChat('  oi\n\u0000 tudo   bem?  '), 'oi tudo bem?');
  assert.equal(cleanChat('a'.repeat(400)).length, 300);
  assert.equal(cleanChat(42), '');
});

test('chat: uma mensagem por segundo e silêncio de 60 s para quem insiste', () => {
  let state = { chatAt: 0, strikes: 0, mutedUntil: 0 };
  let result = checkChat(state, 10000);
  assert.ok(result.ok);
  state = result.state;
  for (let i = 1; i <= 2; i++) { result = checkChat(state, 10000 + i * 10); assert.equal(result.ok, false); state = result.state; }
  result = checkChat(state, 10040);
  assert.equal(result.ok, false);
  assert.ok(result.state.mutedUntil > 10040);
  assert.equal(checkChat(result.state, 20000).ok, false);
  assert.ok(checkChat(result.state, 80000).ok);
});
