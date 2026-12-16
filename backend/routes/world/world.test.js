import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorldToken, readWorldToken, signChatMessage, verifyChatMessage } from '../../lib/world-token.js';
import { createAvatarHandler } from '../avatar.js';
import { createWorldTokenHandler } from './token.js';
import { createWorldReportHandler } from './report.js';
import { shelvesFromGenres } from './config.js';

const SECRET = 'segredo-de-teste-com-mais-de-32-caracteres';
const member = { id: 'u-1', username: 'leitora', email: 'x@exemplo.com', role: 'member', status: 'approved' };
const avatar = { v: 1, body: 1, skin: 2, hair: 3, hairColor: 0, top: 4, bottom: 1, acc: 2 };

function response() {
  return {
    statusCode: 200, headers: {},
    status(code) { this.statusCode = code; return this; },
    setHeader(name, value) { this.headers[name] = value; return this; },
    end(value) { this.body = value ? JSON.parse(value) : null; return this; }
  };
}
function fakeSql(run = () => []) {
  const calls = [];
  const sql = (parts, ...values) => {
    const query = parts.join('$');
    calls.push({ query, values });
    return Promise.resolve(run({ query, values }));
  };
  sql.calls = calls;
  return sql;
}
const allowAll = async () => true;

test('passe assinado volta igual e expira em 5 minutos', async () => {
  const token = await createWorldToken(SECRET, { sub: 'u-1', name: 'leitora', role: 'member', avatar }, 1000);
  const claims = await readWorldToken(SECRET, token, 1000 + 60);
  assert.equal(claims.sub, 'u-1');
  assert.deepEqual(claims.avatar, avatar);
  assert.equal(await readWorldToken(SECRET, token, 1000 + 301), null);
});

test('passe com dados trocados ou outra chave é recusado', async () => {
  const token = await createWorldToken(SECRET, { sub: 'u-1', name: 'leitora', role: 'member' }, 1000);
  const [, signature] = token.split('.');
  const forged = btoa(JSON.stringify({ sub: 'u-1', role: 'admin', exp: 99999 })).replace(/=+$/, '') + '.' + signature;
  assert.equal(await readWorldToken(SECRET, forged, 1000), null);
  assert.equal(await readWorldToken(SECRET + 'x', token, 1000), null);
  assert.equal(await readWorldToken(SECRET, 'lixo', 1000), null);
});

test('assinatura de mensagem do chat não serve como passe', async () => {
  const message = { room: 'biblioteca', id: 5, uid: 'u-2', name: 'outro', text: 'oi', at: 1 };
  const sig = await signChatMessage(SECRET, message);
  assert.ok(await verifyChatMessage(SECRET, { ...message, sig }));
  assert.equal(await verifyChatMessage(SECRET, { ...message, text: 'outra coisa', sig }), false);
});

test('avatar: salva só peças conhecidas', async () => {
  const sql = fakeSql();
  const handler = createAvatarHandler({ currentUserFn: async () => member, dbFn: () => sql, allowFn: allowAll });
  let res = response();
  await handler({ method: 'PUT', body: { avatar: { ...avatar, skin: 99 } }, headers: {} }, res);
  assert.equal(res.statusCode, 400);
  res = response();
  await handler({ method: 'PUT', body: { avatar: { ...avatar, extra: '<script>' } }, headers: {} }, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.avatar, avatar);
  assert.ok(!sql.calls.at(-1).values.some(value => String(value).includes('script')));
});

test('passe: exige login e avatar, e não leva e-mail', async () => {
  const env = { VERCEL_ENV:'production', WORLD_TOKEN_SECRET: SECRET, WORLD_REALTIME_URL: 'wss://salas.exemplo.workers.dev/' };
  let res = response();
  await createWorldTokenHandler({ currentUserFn: async () => null, env })({ method: 'POST', body:{}, headers: {} }, res);
  assert.equal(res.statusCode, 401);

  res = response();
  await createWorldTokenHandler({ currentUserFn: async () => member, dbFn: () => fakeSql(() => []), allowFn: allowAll, env })({ method: 'POST', body:{}, headers: {} }, res);
  assert.equal(res.statusCode, 409);

  res = response();
  await createWorldTokenHandler({ currentUserFn: async () => member, dbFn: () => fakeSql(({query}) => query.includes('club_scenario_versions')?[]:[{ config: avatar }]), allowFn: allowAll, env })({ method: 'POST', body:{}, headers: {} }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.url, 'wss://salas.exemplo.workers.dev');
  const claims = await readWorldToken(SECRET, res.body.token);
  assert.equal(claims.sub, 'u-1');
  assert.equal(claims.role, 'member');
  assert.ok(!JSON.stringify(claims).includes('exemplo.com'));
});

test('passe: sem a Cloudflare configurada, avisa que está desligado', async () => {
  const res = response();
  await createWorldTokenHandler({ currentUserFn: async () => member, env: {} })({ method: 'POST', body:{}, headers: {} }, res);
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.offline, true);
});

test('denúncia: só aceita mensagem assinada pela sala, e não a própria', async () => {
  const env = { WORLD_TOKEN_SECRET: SECRET };
  const now = () => 2000;
  const base = { room: 'biblioteca', id: 1500000, uid: 'u-2', name: 'outro', text: 'mensagem ruim', at: 1500 };
  const sig = await signChatMessage(SECRET, base);

  let sql = fakeSql();
  let res = response();
  await createWorldReportHandler({ currentUserFn: async () => member, dbFn: () => sql, allowFn: allowAll, env, now })(
    { method: 'POST', body: { message: { ...base, text: 'texto inventado', sig }, reason: 'ofensivo' }, headers: {} }, res);
  assert.equal(res.statusCode, 400);
  assert.equal(sql.calls.length, 0);

  res = response();
  await createWorldReportHandler({ currentUserFn: async () => ({ ...member, id: 'u-2' }), dbFn: () => sql, allowFn: allowAll, env, now })(
    { method: 'POST', body: { message: { ...base, sig }, reason: 'ofensivo' }, headers: {} }, res);
  assert.equal(res.statusCode, 400);

  res = response();
  await createWorldReportHandler({ currentUserFn: async () => member, dbFn: () => sql, allowFn: allowAll, env, now })(
    { method: 'POST', body: { message: { ...base, sig }, reason: 'ofensivo', details: 'xingou' }, headers: {} }, res);
  assert.equal(res.statusCode, 201);
  assert.match(sql.calls[0].query, /world_chat/);
  assert.ok(sql.calls[0].values.includes('mensagem ruim'));
});

test('estantes: gêneros em ordem e a última junta o que sobrar', () => {
  const genres = ['Romance', 'Fantasia', 'Terror', 'Ficção científica', 'Biografia', 'Poesia', 'Mistério', 'Clássicos', 'Contos', 'Humor'];
  const shelves = shelvesFromGenres(genres);
  assert.equal(shelves.length, 8);
  assert.equal(shelves[0].label, 'Biografia');
  assert.equal(shelves[7].label, 'Mais gêneros');
  assert.equal(shelves[7].genres.length, 3);
  assert.equal(shelvesFromGenres(['Romance'])[1].label, 'Estante vazia');
});


test('passe de desenvolvimento nunca usa URL do Worker de produção', async()=>{
 const env={VERCEL_ENV:'development',WORLD_TOKEN_SECRET:SECRET,WORLD_REALTIME_URL:'wss://prod.workers.dev'};
 const res=response();
 await createWorldTokenHandler({currentUserFn:async()=>member,env})({method:'POST',body:{},headers:{}},res);
 assert.equal(res.statusCode,503);
});
test('passe inclui versão exata de desenvolvimento sem incluir cenário na assinatura',async()=>{
 const env={VERCEL_ENV:'development',WORLD_TOKEN_SECRET:SECRET,WORLD_REALTIME_LOCAL_URL:'http://localhost:8787'};
 const draft={version:3,objects:{},npcs:[]};
 const sql=fakeSql(({query})=>query.includes('club_scenario_versions')?[{id:'42',scenario:draft}]:[{config:avatar}]);
 const res=response();
 await createWorldTokenHandler({currentUserFn:async()=>member,env,dbFn:()=>sql,allowFn:allowAll})({method:'POST',body:{},headers:{}},res);
 assert.equal(res.statusCode,200);
 assert.equal(res.body.sceneVersion,'42');assert.deepEqual(res.body.scenario,draft);
 assert.equal(await readWorldToken(SECRET,res.body.token),null);
 assert.deepEqual(sql.calls.at(-1).values,['development']);
});
