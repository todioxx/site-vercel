import { currentUser } from '../../lib/auth.js';
import { db } from '../../lib/db.js';
import { json, method, readBody } from '../../lib/http.js';

export default async function handler(req,res){
  if(!method(req,res,['GET','PATCH'])) return;
  try {
    const admin=await currentUser(req);
    if(!admin||admin.role!=='admin') return json(res,403,{message:'Acesso restrito ao administrador.'});
    const sql=db();
    if(req.method==='GET'){
      const users=await sql`SELECT id,email,first_name AS "firstName",last_name AS "lastName",status,role,created_at AS "createdAt" FROM users ORDER BY created_at DESC`;
      const requests=users.filter(user=>['pending_approval','rejected'].includes(user.status));
      return json(res,200,{users:requests,allUsers:users});
    }
    const b=await readBody(req);
    if(!['approved','rejected'].includes(b.status)||!b.userId) return json(res,400,{message:'Informe usuário e status válido.'});
    await sql`UPDATE users SET status=${b.status} WHERE id=${b.userId} AND status IN ('pending_approval','rejected')`;
    return json(res,200,{ok:true});
  } catch(e) {
    console.error(e);
    return json(res,500,{message:'Erro ao gerenciar usuários.'});
  }
}
