import test from 'node:test';
import assert from 'node:assert/strict';
import { freshDraft, paintTile } from './editor-model.js';
import { runtimeScene, validSceneId, validatePublication } from './published-scene.js';
import { objectIndex, defaultProperties, setProperties } from './objects.js';
import { checkMove } from '../../../realtime/src/rules.js';
import { createWorldToken, readWorldToken, worldTokenSecret } from '../../../backend/lib/world-token.js';
import { scenarioChannel, localRealtimeUrl, activeScenario, scenarioById } from '../../../backend/lib/world-scenario.js';

test('sem publicações mantém a biblioteca original e colisões',()=>{
 const r=runtimeScene(null);
 assert.equal(r.tables.size,4);
 assert.ok(r.seats.size>0);
 assert.ok(r.layout.isWalkable(248,312));
 assert.ok(r.objects.find(o=>o.id==='1'));
});
test('a versão publicada leva novas mesas, ações, colisões e NPC ao runtime',()=>{
 const draft=freshDraft();
 assert.ok(paintTile(draft,'biblioteca',10,7,'T'));
 assert.ok(paintTile(draft,'biblioteca',20,7,'p'));
 const placed=objectIndex(draft,'biblioteca').at(20,7);
 setProperties(draft,placed,{...defaultProperties(placed),name:'Planta interativa',collision:false,interactive:true,action:'message',message:'Olá'});
 draft.npcs.push({id:'n1',area:'biblioteca',name:'Bibliotecária',x:15,y:8,left:15,right:16,top:8,bottom:8,cells:[{x:15,y:8},{x:16,y:8}],action:'walk',trigger:'click',speech:'Olá!',interval:5});
 const r=runtimeScene(draft);
 assert.equal(r.tables.size,5);
 assert.ok(r.tables.has('biblioteca:10:7:T'));
 assert.equal(r.objects.find(o=>o.id===placed.id).action.message,'Olá');
 assert.ok(r.layout.isWalkable(20*16+8,7*16+8));
 assert.ok(!r.layout.isWalkable(10*16+8,7*16+8));
 assert.equal(checkMove({x:9*16+8,y:7*16+8},{x:10*16+8,y:7*16+8},200,r.layout.isWalkable),false);
 assert.equal(r.draft.npcs[0].name,'Bibliotecária');
});
test('bloquear ponto de entrada ou colocar NPC dentro de parede impede publicação',()=>{
 const blocked=freshDraft();paintTile(blocked,'biblioteca',16,20,'#');
 assert.throws(()=>validatePublication(blocked),/bloqueado/);
 const npc=freshDraft();npc.npcs.push({id:'n',area:'biblioteca',name:'NPC',x:0,y:0,left:0,right:0,top:0,bottom:0,action:'idle',trigger:'click',speech:'Oi',interval:5});
 assert.throws(()=>validatePublication(npc),/posição bloqueada/);
});
test('limites de versão BigInt e ambiente são estritos',()=>{
 for(const id of ['0','1','9223372036854775807'])assert.ok(validSceneId(id));
 for(const id of ['-1','01','9223372036854775808','x',1])assert.equal(validSceneId(id),false);
 assert.equal(scenarioChannel({VERCEL_ENV:'production'}),'production');
 assert.equal(scenarioChannel({VERCEL_ENV:'preview'}),'development');
 assert.equal(scenarioChannel({VERCEL_ENV:'production',WORLD_SCENARIO_LOCAL:'1'}),'development');
 assert.equal(scenarioChannel({NODE_ENV:'production'}),'development');
 assert.equal(localRealtimeUrl({WORLD_REALTIME_URL:'https://prod.workers.dev'}),null);
 assert.equal(localRealtimeUrl({WORLD_REALTIME_LOCAL_URL:'http://127.0.0.1:8787'}),'http://127.0.0.1:8787');
});
test('token local não é aceito pela chave de produção',async()=>{
 const secret='segredo-para-teste-com-mais-de-32-caracteres';
 const local=worldTokenSecret(secret,'development');
 const claims={sub:'user',room:'biblioteca',sceneVersion:'23',channel:'development'};
 const token=await createWorldToken(local,claims,1000);
 assert.equal(await readWorldToken(secret,token,1001),null);
 assert.equal((await readWorldToken(local,token,1001)).sceneVersion,'23');
});
test('consultas de publicação sempre usam canal, versão exata e não caem em produção',async()=>{
 const calls=[];const sql=(query,...args)=>{calls.push({query:query.join('?'),args});return Promise.resolve([]);};
 assert.equal(await activeScenario(sql,'development'),null);
 assert.equal(await scenarioById(sql,'development','123'),null);
 assert.match(calls[0].query,/WHERE channel=\?/);
 assert.deepEqual(calls[1].args,['development','123']);
});
