import { currentUser } from '../../lib/auth.js';
import { db } from '../../lib/db.js';
import { json, method, readBody } from '../../lib/http.js';
import { validateDraft, layoutFor } from '../../../frontend/clube/engine/editor-model.js';
import { SPAWN, DESTINATIONS } from '../../../frontend/clube/map.js';
export function validatePublication(raw){
 const draft=validateDraft(raw),layout=layoutFor(draft);
 for(const p of [SPAWN,...Object.values(DESTINATIONS)])if(!layout.isWalkable(p.x,p.y))throw new Error('Entrada ou destino bloqueado.');
 return draft;
}
export default async function handler(req,res){
 if(!method(req,res,['GET','POST']))return;
 res.setHeader('Cache-Control','private, no-store');
 try{
 const user=await currentUser(req);if(!user)return json(res,401,{message:'Entre para continuar.'});
 const sql=db();
 if(req.method==='GET'){
 const [active]=await sql`SELECT id::text AS id,scenario,created_at FROM club_scenario_versions ORDER BY id DESC LIMIT 1`;
 if(user.role!=='admin')return json(res,200,{active:active||null});
 const versions=await sql`SELECT id::text AS id,created_at FROM club_scenario_versions ORDER BY id DESC LIMIT 50`;
 return json(res,200,{active:active||null,versions});
 }
 if(user.role!=='admin')return json(res,403,{message:'Apenas administradores podem publicar.'});
 const body=await readBody(req);let raw=body.scenario;
 if(body.restore!==undefined){
 if(!/^\d{1,18}$/.test(String(body.restore)))return json(res,400,{message:'Versão inválida.'});
 const [old]=await sql`SELECT scenario FROM club_scenario_versions WHERE id=${String(body.restore)}::bigint`;
 if(!old)return json(res,404,{message:'Versão não encontrada.'});raw=old.scenario;
 }
 let scenario;try{scenario=validatePublication(raw);}catch(e){return json(res,400,{message:e.message});}
 if(JSON.stringify(scenario).length>250000)return json(res,400,{message:'Cenário muito grande.'});
 const [active]=await sql`INSERT INTO club_scenario_versions(scenario,published_by) VALUES(${JSON.stringify(scenario)}::jsonb,${user.id}) RETURNING id::text AS id,scenario,created_at`;
 return json(res,201,{active});
 }catch(e){console.error(e);return json(res,500,{message:'Não foi possível acessar as versões do cenário.'});}
}
