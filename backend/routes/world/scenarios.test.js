import test from 'node:test';
import assert from 'node:assert/strict';
import { createScenarioHandler } from './scenarios.js';
import { freshDraft } from '../../../frontend/clube/engine/editor-model.js';
import { createWorldToken, worldTokenSecret } from '../../lib/world-token.js';
const env={VERCEL_ENV:'development', WORLD_TOKEN_SECRET:'segredo-teste-mais-de-trinta-e-dois'};
function response(){return {status(code){this.code=code;return this;},setHeader(){return this;},end(body){this.body=JSON.parse(body);}};}
function dbMock(run=()=>[]){const calls=[];const sql=(parts,...args)=>{const query=parts.join('?');calls.push({query,args});return Promise.resolve(run(query,args));};return {calls,dbFn:()=>sql};}
const admin={id:'admin',role:'admin'};
test('anônimo não lê e membro não publica',async()=>{
 const db=dbMock();
 for(const [user,method,code] of [[null,'GET',401],[{id:'user',role:'member'},'POST',403]]){
   const res=response();await createScenarioHandler({...db,env,currentUserFn:async()=>user})({method,headers:{},body:{}},res);
   assert.equal(res.code,code);
 }
 assert.equal(db.calls.length,0);
});
test('publicação validada utiliza somente canal atual; restauração não cruza canais',async()=>{
 const scene=freshDraft();
 const db=dbMock((query)=>query.includes('INSERT')?[{id:'2',scenario:scene}]:[]);
 const handler=createScenarioHandler({...db,env,currentUserFn:async()=>admin});
 let res=response();await handler({method:'POST',headers:{},body:{scenario:scene}},res);
 assert.equal(res.code,201);assert.equal(db.calls[0].args.at(-1),'development');
 res=response();await handler({method:'POST',headers:{},body:{restore:'1'}},res);
 assert.equal(res.code,404);assert.deepEqual(db.calls.at(-1).args,['development','1']);
});
test('Worker só lê versão assinada, nunca escolhe o canal ou id pela URL',async()=>{
 const db=dbMock(()=>[{id:'20',scenario:freshDraft()}]);
 const handler=createScenarioHandler({...db,env,currentUserFn:async()=>null});
 const claims={sub:'user',room:'biblioteca',channel:'development',sceneVersion:'20'};
 const pass=await createWorldToken(worldTokenSecret(env.WORLD_TOKEN_SECRET,'development'),claims);
 let res=response();await handler({method:'GET',headers:{authorization:'Bearer '+pass},query:{id:'999',channel:'production'}},res);
 assert.equal(res.code,200);assert.deepEqual(db.calls[0].args,['development','20']);
 const forged=await createWorldToken(env.WORLD_TOKEN_SECRET,{...claims,channel:'production'});
 res=response();await handler({method:'GET',headers:{authorization:'Bearer '+forged}},res);assert.equal(res.code,401);
});
