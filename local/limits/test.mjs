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
const path='book-download?id=livro-0',file=path+'&download=1';
const {books}=await (await call('books',one)).json();
const legacy=books[0].downloadUrl.split('/api/')[1]+'&download=1';
const status=async(p,c,expected)=>assert.equal((await call(p,c)).status,expected);

test('Sessão obrigatória e edição exclusiva do administrador',async()=>{
  await status(file,'',401);
  await status(limits,one,403);
  assert.equal((await call(limits,one,{action:'restore'})).status,403);
  assert.equal((await call(limits,admin,{action:'save',settings:{...settings,per_day:-1}})).status,400);
  assert.equal((await call(limits,admin,{action:'restore'},{'Sec-Fetch-Site':'cross-site'})).status,400);
  await status('book-download?id=inexistente',one,404);
  await status(file+'&download=0',one,400);
});
test('Mesmo usuário, duas sessões e rota antiga compartilham a contagem',async()=>{
  await status(file,one,302);
  const r=await call(legacy,again);
  assert.equal(r.status,429);
  assert.ok(+r.headers.get('retry-after')>0);
  assert.equal((await r.json()).reason,'gap');
  await status(file,two,302);
  await status(path,one,302);
  assert.equal((await info()).accounts.find(u=>u.id===userId).downloads,1);
});
test('Mesmo livro e autorizações simultâneas',async()=>{
  await reset();await save({gap_seconds:0,strikes:100});
  const group=await Promise.all(Array.from({length:20},(_,i)=>call(i%2?file:legacy,i%3?one:again)));
  assert.equal(group.filter(r=>r.status===302).length,3);
  assert.equal(group.filter(r=>r.status===429).length,17);
  assert.equal((await (await call(file,one)).json()).reason,'book');
  await status('book-download?id=livro-1&download=1',one,302);
  await status('book-download?id=livro-2&download=1',one,302);
});
for(const [key,reason] of [['per_minute','minute'],['per_hour','hour'],['per_day','day']]){
  test('Janela móvel '+key,async()=>{
    await reset();await save({gap_seconds:0,[key]:1});
    await status(file,one,302);
    const r=await call('book-download?id=livro-1&download=1',one);
    assert.equal((await r.json()).reason,reason);
    await engine.exec("UPDATE rate_limit_counters SET grants='[[1,\"livro-0\"]]' WHERE kind='download'");
    await status(file,one,302);
  });
}
test('Bloqueio progressivo separado da leitura, histórico e desbloqueio',async()=>{
  await reset();await save({gap_seconds:0,per_book:1,strikes:2,read_minute:1});
  await status(file,one,302);
  await status(file,one,429);
  assert.equal((await (await call(file,one)).json()).reason,'blocked');
  await status(path,one,302);await status(path,one,429);
  const panel=await info();
  assert.ok(panel.accounts.find(u=>u.id===userId).download_block);
  assert.ok(panel.events.some(e=>e.reason==='blocked'));
  await reset();await status(file,one,302);
});
test('Isenção, reativação, pausa e padrões',async()=>{
  await change({action:'exempt',userId});await status(file,one,302);await status(file,one,302);
  await change({action:'enforce',userId});await status(file,one,302);await status(file,one,429);
  await save({enabled:false});await status(file,one,302);
  await change({action:'restore'});assert.deepEqual((await info()).settings,settings);
});
test('Piloto assinado também exige cota, sem consultar o Worker',async()=>{
  const {generateKeyPairSync}=await import('node:crypto');
  const {pilotKey,pilotId}=await import('../../backend/storage/pdf-pilot.js');
  process.env.PDF_PROXY_TEST_PRIVATE_KEY=generateKeyPairSync('ec',{namedCurve:'prime256v1'})
    .privateKey.export({format:'der',type:'pkcs8'}).toString('base64');
  await engine.query("INSERT INTO storage_assets VALUES (8,'coritan','configured-pdf-bucket',$1,'','verified',null)",[pilotKey]);
  await engine.query("INSERT INTO books(id,title,pdf_asset_id) VALUES($1,'Piloto',8)",[pilotId]);
  await reset();await save({per_day:1});
  const issue=mode=>call('book-download?id='+pilotId,one,null,{'X-PDF-Mode':mode});
  assert.ok((await (await issue('download')).json()).ticket);
  assert.equal((await issue('download')).status,429);
  assert.ok((await (await issue('read')).json()).ticket);
});

test('Limpeza periódica' ,async()=>{
  await engine.exec("UPDATE rate_limit_counters SET updated_at=now()-interval '26 hours';UPDATE rate_limit_events SET created_at=now()-interval '31 days';SELECT pdf_limit_cleanup()");
  assert.equal((await info()).events.length,0);
  assert.equal((await info()).accounts.find(u=>u.id===userId).downloads,0);
});
