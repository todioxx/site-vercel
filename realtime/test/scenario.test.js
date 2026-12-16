import test from 'node:test';
import assert from 'node:assert/strict';
import { sceneDecision, loadSignedScene } from '../src/scene-state.js';
import { freshDraft, paintTile } from '../../frontend/clube/engine/editor-model.js';
test('cache do Worker reaproveita a versão e não aceita voltar por passe antigo',()=>{
 assert.equal(sceneDecision('12','12'),'reuse');
 assert.equal(sceneDecision('12','13'),'load');
 assert.equal(sceneDecision('12','11'),'reject');
 assert.equal(sceneDecision('12','0'),'reject');
 assert.equal(sceneDecision('12','NaN'),'reject');
});
test('Worker consulta cenário assinado e usa colisão publicada', async()=>{
 const env={WORLD_SCENARIO_API_URL:'http://127.0.0.1:3000/api/world/scenarios'};
 const claims={channel:'development',sceneVersion:'12'};
 const scene=freshDraft();paintTile(scene,'biblioteca',10,7,'T');
 const result=await loadSignedScene(env,claims,'pass',async(url,options)=>{
   assert.equal(url,env.WORLD_SCENARIO_API_URL);
   assert.equal(options.headers.Authorization,'Bearer pass');
   assert.equal(options.redirect,'error');
   return Response.json({channel:'development',active:{id:'12',scenario:scene}});
 });
 assert.equal(result.id,'12');
 assert.ok(!result.scene.layout.isWalkable(10*16+8,7*16+8));
 for(const body of [{channel:'production',active:{id:'12',scenario:scene}},{channel:'development',active:{id:'13',scenario:scene}}]){
   await assert.rejects(loadSignedScene(env,claims,'pass',async()=>Response.json(body)),/mismatch/);
 }
});

test('diagnostica resposta HTTP do endpoint sem expor o passe',async()=>{
 const env={WORLD_SCENARIO_API_URL:'https://example.com/api/world/scenarios'};
 await assert.rejects(loadSignedScene(env,{channel:'production',sceneVersion:'1'},'secret-pass',async()=>new Response(null,{status:401})),/HTTP 401/);
 await assert.rejects(loadSignedScene({}, {}, 'pass'),/endpoint or pass missing/);
});
