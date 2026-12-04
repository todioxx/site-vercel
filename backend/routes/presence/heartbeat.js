import { currentUser } from '../../lib/auth.js';
import { db } from '../../lib/db.js';
import { json, method } from '../../lib/http.js';

export default async function handler(req,res){
  if(!method(req,res,['POST'])) return;
  try{
    const user=await currentUser(req);
    if(!user) return json(res,401,{message:'Entre para continuar.'});
    const sql=db();
    await sql`UPDATE sessions SET last_seen_at=now() WHERE user_id=${user.id} AND expires_at>now()`;
    return json(res,200,{ok:true});
  }catch(error){
    console.error(error);
    return json(res,500,{message:'Não foi possível atualizar sua presença.'});
  }
}