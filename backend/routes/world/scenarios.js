import { currentUser } from '../../lib/auth.js';
import { db } from '../../lib/db.js';
import { json, method, readBody } from '../../lib/http.js';
import { validatePublication, validSceneId } from '../../../frontend/clube/engine/published-scene.js';
import { scenarioChannel, activeScenario, scenarioById } from '../../lib/world-scenario.js';
import { readWorldToken, worldTokenSecret } from '../../lib/world-token.js';
export { validatePublication };
export function createScenarioHandler({currentUserFn=currentUser,dbFn=db,env=process.env}={}){
 return async function handler(req,res){
 if(!method(req,res,['GET','POST']))return;
 res.setHeader('Cache-Control','private, no-store');
 try{
 const channel=scenarioChannel(env),sql=dbFn();
 // O Worker pode buscar somente a versão exata autorizada pelo passe assinado.
 const bearer=req.headers.authorization;
 if(req.method==='GET' && bearer){
   const claims=await readWorldToken(worldTokenSecret(env.WORLD_TOKEN_SECRET,channel),String(bearer).replace(/^Bearer /,''));
   if(!claims || claims.room!=='biblioteca' || claims.channel!==channel || !validSceneId(claims.sceneVersion) || claims.sceneVersion==='0')return json(res,401,{message:'Passe inválido.'});
   const active=await scenarioById(sql,channel,claims.sceneVersion);
   return active?json(res,200,{active,channel}):json(res,404,{message:'Versão não encontrada.'});
 }
 const user=await currentUserFn(req);if(!user)return json(res,401,{message:'Entre para continuar.'});
 if(req.method==='GET'){
 const active=await activeScenario(sql,channel);
 if(user.role!=='admin')return json(res,200,{active,channel});
 const versions=await sql`SELECT id::text AS id,created_at FROM club_scenario_versions WHERE channel=${channel} ORDER BY id DESC LIMIT 50`;
 return json(res,200,{active,versions,channel});
 }
 if(user.role!=='admin')return json(res,403,{message:'Apenas administradores podem publicar.'});
 const body=await readBody(req);let raw=body.scenario;
 if(body.restore!==undefined){
 if(!validSceneId(String(body.restore))||String(body.restore)==='0')return json(res,400,{message:'Versão inválida.'});
 const old=await scenarioById(sql,channel,String(body.restore));
 if(!old)return json(res,404,{message:'Versão não encontrada.'});raw=old.scenario;
 }
 let scenario;try{scenario=validatePublication(raw);}catch(e){return json(res,400,{message:e.message});}
 const [active]=await sql`INSERT INTO club_scenario_versions(scenario,published_by,channel) VALUES(${JSON.stringify(scenario)}::jsonb,${user.id},${channel}) RETURNING id::text AS id,scenario,created_at`;
 return json(res,201,{active,channel});
 }catch(e){console.error(e);return json(res,500,{message:'Não foi possível acessar as versões do cenário.'});}
}

}
export default createScenarioHandler();
