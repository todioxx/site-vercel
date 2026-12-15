import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {start} from './server.mjs';
import {engine} from './database.mjs';

const server=await start(0);
const origin='http://127.0.0.1:'+server.address().port;
after(async()=>{server.close();await engine.close();});
const call=(path,cookie='',body,headers={})=>fetch(origin+'/api/'+path,{
  method:body?(path==='auth/login'?'POST':'PATCH'):'GET',redirect:'manual',
  headers:{cookie,'Content-Type':'application/json',...headers},body:body?JSON.stringify(body):undefined
});
async function login(username){
  const r=await call('auth/login','',{username,password:'teste123'});
  assert.equal(r.status,200);
  return r.headers.get('set-cookie').split(';')[0];
}
const admin=await login('admin'),one=await login('leitor'),again=await login('leitor'),two=await login('leitor2');
const limits='admin/pdf-limits';
const info=async()=>{const r=await call(limits,admin); assert.equal(r.status,200);return r.json();};
const change=async data=>assert.equal((await call(limits,admin,data)).status,200);
const {settings,accounts}=await info();
const userId=accounts.find(u=>u.username==='leitor').id;
const reset=()=>change({action:'reset',userId});
const save=values=>change({action:'save',settings:{...settings,...values}});
const read = 'book-pages?id=livro-0';
const original = 'book-download?id=livro-0';
const legacy = 'pdf-file?key=PDFs%2Flivro.pdf&provider=coritan';
const status = async (path, cookie, expected, headers) => {
  const response = await call(path, cookie, undefined, headers);
  assert.equal(response.status, expected);
  return response;
};

test('Sessão obrigatória e edição exclusiva do administrador', async () => {
  await status(read, '', 401);
  await status(original, '', 401);
  await status(limits, one, 403);
  assert.equal((await call(limits, one, {action:'restore'})).status, 403);
  assert.equal((await call(limits, admin, {action:'save', settings:{...settings,per_day:-1}})).status, 400);
  assert.equal((await call(limits, admin, {action:'restore'}, {'Sec-Fetch-Site':'cross-site'})).status, 400);
  await status('book-pages?id=inexistente', one, 404);
});

test('Rotas antigas não entregam o original nem redirecionam', async () => {
  for (const path of [original, original+'&download=0', original+'&download=1', legacy, legacy+'&download=1']) {
    for (const cookie of [one, admin]) {
      const response = await status(path, cookie, 403, {'Range':'bytes=0-19','X-PDF-Mode':'read'});
      assert.equal(response.headers.get('location'), null);
      assert.equal((await response.json()).code, 'downloads_disabled');
    }
  }
});

test('Catálogo sem origem, imagem com sessão e busca retorna somente páginas', async () => {
  const { books } = await (await status('books', one, 200)).json();
  assert.ok(books.every(book => book.canRead));
  assert.ok(books.every(book => !('downloadUrl' in book || 'stableDownloadUrl' in book || 'protectedPdf' in book)));
  assert.deepEqual(await (await status(read, one, 200)).json(), {pageCount:1});
  const page = await status(read+'&page=1', one, 200, {'Range':'bytes=0-50'});
  assert.equal(page.headers.get('content-type'), 'image/jpeg');
  assert.equal(page.headers.get('cache-control'), 'private, no-store');
  assert.equal(page.headers.get('location'), null);
  const bytes = Buffer.from(await page.arrayBuffer());
  assert.equal(bytes.subarray(0,3).toString('hex'), 'ffd8ff');
  assert.equal(bytes.subarray(0,5).toString().startsWith('%PDF-'), false);
  const secondAccount = await status(read+'&page=1', two, 200);
  assert.notDeepEqual(bytes, Buffer.from(await secondAccount.arrayBuffer()));
  const search = await status(read+'&q=todiox', one, 200);
  assert.deepEqual(await search.json(), {matches:[1],scannedThrough:1,next:null});
  await status(read+'&page=2', one, 404);
  await status(read+'&page=1&q=todiox', one, 400);
  await status(read+'&page=1&page=2', one, 400);
  await engine.exec("UPDATE books SET published=false WHERE id='livro-0'");
  try {
    await status(read+'&page=1', one, 404);
    await status(read+'&page=1', admin, 404);
  } finally {
    await engine.exec("UPDATE books SET published=true WHERE id='livro-0'");
  }
});

test('Contagem compartilhada por conta e bloqueio de requisições paralelas', async () => {
  await reset();
  await save({read_minute:3, strikes:100});
  const requests = await Promise.all(Array.from({length:12}, (_,i) => call(read, i%2 ? one : again)));
  assert.equal(requests.filter(r=>r.status===200).length,3);
  assert.equal(requests.filter(r=>r.status===429).length,9);
  const denied = requests.find(r=>r.status===429);
  assert.ok(Number(denied.headers.get('retry-after'))>0);
  assert.equal((await denied.json()).reason,'read');
  await status(read,two,200);
  assert.equal((await info()).accounts.find(account=>account.id===userId).reads,3);
});

test('Falha no armazenamento informa referência sem revelar o arquivo original', async () => {
  await reset();
  await engine.exec('UPDATE storage_assets SET size_bytes=size_bytes+1 WHERE id=0');
  try {
    const response = await status(read+'&page=1', one, 503);
    const body = await response.json();
    assert.match(body.reference, /^[a-f0-9]{8}$/);
    assert.match(body.message, new RegExp(body.reference));
    assert.match(body.message, /armazenamento/);
    assert.doesNotMatch(body.message, /Content integrity mismatch|https?:\/\//);
    assert.equal(response.headers.get('location'), null);
  } finally {
    await engine.exec('UPDATE storage_assets SET size_bytes=size_bytes-1 WHERE id=0');
  }
  await status(read+'&page=1', one, 200);
});

test('Bloqueio, desbloqueio, isenção e padrões da leitura', async () => {
  await reset();
  await save({read_minute:1, strikes:2});
  await status(read,one,200);
  await status(read,one,429);
  const blocked = await status(read,again,429);
  assert.equal((await blocked.json()).reason,'blocked');
  const panel = await info();
  assert.ok(panel.accounts.find(account=>account.id===userId).read_block);
  assert.ok(panel.events.some(event=>event.reason==='blocked'));
  await change({action:'exempt',userId});
  await status(read,one,200);
  await status(read,one,200);
  await change({action:'enforce',userId});
  await status(read,one,200);
  await status(read,one,429);
  await save({enabled:false});
  await status(read,one,200);
  await change({action:'restore'});
  assert.deepEqual((await info()).settings,settings);
});

test('Limpeza periódica', async () => {
  await engine.exec("UPDATE rate_limit_counters SET updated_at=now()-interval '26 hours';UPDATE rate_limit_events SET created_at=now()-interval '31 days';SELECT pdf_limit_cleanup()");
  assert.equal((await info()).events.length,0);
});
