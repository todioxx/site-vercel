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
      const requests=await sql`SELECT id,username,status,role,created_at AS "createdAt" FROM users WHERE status='pending_approval' ORDER BY created_at DESC`;
      const allUsers=await sql`SELECT id,username,status,role,created_at AS "createdAt" FROM users WHERE status='approved' ORDER BY created_at DESC`;
      const userStats=await sql`SELECT COUNT(*)::int AS total,COUNT(*) FILTER (WHERE role='admin')::int AS admins,COUNT(*) FILTER (WHERE role='member')::int AS members FROM users`;
      return json(res,200,{users:requests,allUsers,userStats:userStats[0]||{total:0,admins:0,members:0},currentUserId:admin.id});
    }
    const b=await readBody(req);
    if(!b.userId) return json(res,400,{message:'Informe o usuário.'});

    if(b.action==='delete'||b.status==='rejected'){
      if(String(b.userId)===String(admin.id)) return json(res,400,{message:'Você não pode excluir sua própria conta por esta tela.'});
      const target=await sql`SELECT id,role FROM users WHERE id=${b.userId} LIMIT 1`;
      if(!target.length) return json(res,404,{message:'Usuário não encontrado.'});
      if(target[0].role==='admin'){
        const otherAdmins=await sql`SELECT COUNT(*)::int AS total FROM users WHERE role='admin' AND id<>${b.userId}`;
        if(!otherAdmins[0]?.total) return json(res,400,{message:'Não é possível excluir o último administrador.'});
      }
      const deleted=await sql`DELETE FROM users WHERE id=${b.userId} RETURNING id`;
      if(!deleted.length) return json(res,404,{message:'Usuário não encontrado.'});
      return json(res,200,{ok:true,deleted:true});
    }

    if(b.action==='toggle-role'){
      if(String(b.userId)===String(admin.id)) return json(res,400,{message:'Você não pode alterar seu próprio nível de acesso.'});
      const target=await sql`SELECT id,role FROM users WHERE id=${b.userId} LIMIT 1`;
      if(!target.length) return json(res,404,{message:'Usuário não encontrado.'});
      const nextRole=target[0].role==='admin'?'member':'admin';
      if(nextRole==='member'){
        const otherAdmins=await sql`SELECT COUNT(*)::int AS total FROM users WHERE role='admin' AND id<>${b.userId}`;
        if(!otherAdmins[0]?.total) return json(res,400,{message:'É necessário manter pelo menos um administrador.'});
      }
      await sql`UPDATE users SET role=${nextRole} WHERE id=${b.userId}`;
      return json(res,200,{ok:true,role:nextRole});
    }

    if(b.status!=='approved') return json(res,400,{message:'Ação inválida.'});
    await sql`UPDATE users SET status='approved' WHERE id=${b.userId} AND status='pending_approval'`;
    return json(res,200,{ok:true});
  } catch(e) {
    console.error(e);
    return json(res,500,{message:'Erro ao gerenciar usuários.'});
  }
}