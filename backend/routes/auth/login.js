import bcrypt from 'bcryptjs';
import { db } from '../../lib/db.js';
import { json, method, readBody } from '../../lib/http.js';
import { createSession } from '../../lib/auth.js';
import { allow, clientIp } from '../../lib/rate-limit.js';
export default async function handler(req,res){
 if(!method(req,res,['POST']))return;
 try{
  const b=await readBody(req),username=String(b.username||'').trim().toLowerCase(),password=String(b.password||''),sql=db();
  if(!await allow(sql,res,'loginIp',clientIp(req)))return;
  if(username&&!await allow(sql,res,'loginUser',username))return;
  const rows=await sql`SELECT id,password_hash,status FROM users WHERE username=${username} LIMIT 1`,user=rows[0];
  if(!user||!await bcrypt.compare(password,user.password_hash))return json(res,401,{state:'FAILURE',message:'Usuário ou senha incorretos.'});
  if(user.status==='pending_email')return json(res,200,{state:'EMAIL_VERIFICATION_REQUIRED',message:'Confirme seu e-mail antes de entrar.'});
  if(user.status==='rejected')return json(res,200,{state:'ACCESS_REJECTED',message:'Sua solicitação de acesso foi rejeitada. Entre em contato com o administrador.'});
  if(user.status!=='approved')return json(res,200,{state:'OWNER_APPROVAL_REQUIRED',message:'Seu cadastro aguarda aprovação.'});
  await createSession(res,user.id);return json(res,200,{state:'SUCCESS'});
 }catch(e){console.error(e);return json(res,500,{message:'Não foi possível entrar.'});}
}
