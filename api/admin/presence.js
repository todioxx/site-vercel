import { currentUser } from '../../lib/auth.js';
import { db } from '../../lib/db.js';
import { json, method } from '../../lib/http.js';

export default async function handler(req,res){
  if(!method(req,res,['GET'])) return;
  try{
    const admin=await currentUser(req);
    if(!admin||admin.role!=='admin') return json(res,403,{message:'Acesso restrito ao administrador.'});
    const sql=db();
    const users=await sql`
      SELECT u.id,u.username,u.role,MAX(s.last_seen_at) AS "lastSeenAt",
        COALESCE(MAX(s.last_seen_at)>=now()-interval '60 seconds',false) AS online
      FROM users u
      LEFT JOIN sessions s ON s.user_id=u.id AND s.expires_at>now()
      WHERE u.status='approved'
      GROUP BY u.id
      ORDER BY online DESC, "lastSeenAt" DESC NULLS LAST, u.username ASC
    `;
    const onlineCount=users.filter(user=>user.online).length;
    return json(res,200,{users,onlineCount,checkedAt:new Date().toISOString()});
  }catch(error){
    console.error(error);
    return json(res,500,{message:'Não foi possível consultar a presença dos usuários.'});
  }
}