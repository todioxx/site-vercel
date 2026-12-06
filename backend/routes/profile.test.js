import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfileHandler } from './profile.js';
import { createProfileSearchHandler } from './profile-search.js';

function response() {
  return {
    statusCode: 200,
    headers: {},
    status(code) { this.statusCode = code; return this; },
    setHeader(name, value) { this.headers[name] = value; return this; },
    end(value) { this.body = value ? JSON.parse(value) : null; return this; }
  };
}

function fakeSql(run) {
  const calls = [];
  const sql = (parts, ...values) => {
    const query = parts.reduce((text, part, index) => text + part + (index < values.length ? `$${index + 1}` : ''), '');
    calls.push({ query, values });
    return Promise.resolve(run({ query, values, index: calls.length - 1 }));
  };
  sql.calls = calls;
  return sql;
}

const approvedProfile = {
  id: 'internal-user-id', username: 'leitor', displayName: 'Leitor Todiox',
  bio: 'Olá', createdAt: '2026-01-01T00:00:00.000Z',
  profileVisible: true, shelfVisible: false
};

test('perfil pessoal exige sessão autenticada', async () => {
  const handler = createProfileHandler({ currentUserFn: async () => null, dbFn: () => { throw new Error('DB não deveria ser chamado'); } });
  const res = response();
  await handler({ method: 'GET', query: {}, headers: {} }, res);
  assert.equal(res.statusCode, 401);
});

test('edição rejeita user_id enviado pelo cliente, mesmo com sessão válida', async () => {
  const handler = createProfileHandler({ currentUserFn: async () => ({ id: 'owner-id', username: 'leitor' }), dbFn: () => { throw new Error('DB não deveria ser chamado'); } });
  const res = response();
  await handler({ method: 'PATCH', body: { user_id: 'victim-id', bio: 'tentativa' }, headers: {} }, res);
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.message, 'Campo não permitido.');
});

test('edição válida usa o id da sessão como proprietário', async () => {
  const sessionId = 'session-owner-id';
  const sql = fakeSql(({ query, values, index }) => {
    if (index === 0) return [{ ...approvedProfile, id: sessionId, username: 'leitor', profileVisible: false, shelfVisible: false }];
    assert.match(query, /UPDATE users SET username = \$1 WHERE id = \$2/);
    assert.equal(values[1], sessionId);
    assert.doesNotMatch(query, /user_id\s*=\s*\$\d+.*victim/i);
    return [{ username: 'leitor' }];
  });
  const handler = createProfileHandler({ currentUserFn: async () => ({ id: sessionId, username: 'leitor' }), dbFn: () => sql });
  const res = response();
  await handler({ method: 'PATCH', body: { username: 'leitor', displayName: 'Leitora', bio: '', profileVisible: true, shelfVisible: false }, headers: {} }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.username, 'leitor');
});

test('perfil público oculto não revela dados nem carrega estante', async () => {
  const sql = fakeSql(() => [{ ...approvedProfile, profileVisible: false }]);
  const handler = createProfileHandler({ currentUserFn: async () => null, dbFn: () => sql });
  const res = response();
  await handler({ method: 'GET', query: { username: 'leitor' }, headers: {} }, res);
  assert.equal(res.statusCode, 404);
  assert.equal(sql.calls.length, 1);
  assert.match(sql.calls[0].query, /u\.status = 'approved'/);
});

test('perfil público remove id interno e não retorna estante privada', async () => {
  const sql = fakeSql(() => [{ ...approvedProfile }]);
  const handler = createProfileHandler({ currentUserFn: async () => null, dbFn: () => sql });
  const res = response();
  await handler({ method: 'GET', query: { username: 'leitor' }, headers: {} }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.profile.username, 'leitor');
  assert.equal('id' in res.body.profile, false);
  assert.equal('avatarUrl' in res.body.profile, false);
  assert.equal(res.body.stats, null);
  assert.deepEqual(res.body.shelf, []);
  assert.deepEqual(res.body.favorites, []);
  assert.equal(JSON.stringify(res.body).includes('internal-user-id'), false);
});

test('pesquisa exige sessão antes de consultar usuários', async () => {
  const handler = createProfileSearchHandler({ currentUserFn: async () => null, dbFn: () => { throw new Error('DB não deveria ser chamado'); } });
  const res = response();
  await handler({ method: 'GET', query: { q: 'leitor' }, headers: {} }, res);
  assert.equal(res.statusCode, 401);
});

test('pesquisa limita resultados a perfis aprovados e explicitamente visíveis sem retornar avatar', async () => {
  const sql = fakeSql(({ query }) => {
    assert.match(query, /u\.status = 'approved'/);
    assert.match(query, /COALESCE\(p\.profile_visible, false\) = true/);
    assert.match(query, /LIMIT \$4/);
    assert.doesNotMatch(query.slice(0, query.indexOf('FROM')), /email|password_hash|u\.id|avatar_url/);
    return [{ username: 'leitor', displayName: 'Leitor Todiox' }];
  });
  const handler = createProfileSearchHandler({
    currentUserFn: async () => ({ id: 'viewer-id' }), dbFn: () => sql,
    allowFn: async (_sql, _res, name, identity) => { assert.equal(name, 'profileSearch'); assert.equal(identity, 'viewer-id'); return true; }
  });
  const res = response();
  await handler({ method: 'GET', query: { q: 'lei' }, headers: {} }, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.users, [{ username: 'leitor', displayName: 'Leitor Todiox' }]);
});

test('pesquisa interrompe consultas quando o limite é excedido', async () => {
  const handler = createProfileSearchHandler({
    currentUserFn: async () => ({ id: 'viewer-id' }),
    dbFn: () => fakeSql(() => { throw new Error('A busca não deveria ser executada'); }),
    allowFn: async (_sql, res) => { res.status(429).end(JSON.stringify({ message: 'Limite de buscas excedido.' })); return false; }
  });
  const res = response();
  await handler({ method: 'GET', query: { q: 'lei' }, headers: {} }, res);
  assert.equal(res.statusCode, 429);
  assert.equal(res.body.message, 'Limite de buscas excedido.');
});

test('API recusa tentativa de fornecer URL de avatar', async () => {
  const sql = fakeSql(() => { throw new Error('DB não deveria ser chamado'); });
  const handler = createProfileHandler({ currentUserFn: async () => ({ id: 'internal-user-id', username: 'leitor' }), dbFn: () => sql });
  const res = response();
  await handler({ method: 'PATCH', body: { avatarUrl: 'https://example.com/avatar.jpg' }, headers: {} }, res);
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.message, 'Campo não permitido.');
  assert.equal(sql.calls.length, 0);
});

test('perfil não lê nem atualiza coluna avatar_url', async () => {
  const sql = fakeSql(({ query, index }) => {
    if (index === 0) {
      assert.doesNotMatch(query, /avatar_url/i);
      return [{ ...approvedProfile, profileVisible: false, shelfVisible: false }];
    }
    assert.doesNotMatch(query, /avatar_url/i);
    return [{ username: 'leitor' }];
  });
  const handler = createProfileHandler({ currentUserFn: async () => ({ id: 'internal-user-id', username: 'leitor' }), dbFn: () => sql });
  const res = response();
  await handler({ method: 'PATCH', body: { profileVisible: true }, headers: {} }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(sql.calls.length, 2);
});
