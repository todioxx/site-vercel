import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { db } from '../../lib/db.js';
import { json, method, readBody } from '../../lib/http.js';
import { allow, clientIp } from '../../lib/rate-limit.js';
export default async function handler(req,res){
 if(!method(req,res,['POST']))return;
 try{
  const b=await readBody(req),username=String(b.username||'').trim().toLowerCase(),email=String(b.email||'').trim().toLowerCase(),password=String(b.password||''),confirmPassword=String(b.confirmPassword||'');
  if(!await allow(db(),res,'registerIp',clientIp(req)))return;
  if(!/^[a-z0-9][a-z0-9._-]{2,29}$/.test(username))return json(res,400,{message:'O usuário deve ter de 3 a 30 caracteres e usar apenas letras, números, ponto, hífen ou underline.'});
  if(!/^\S+@\S+\.\S+$/.test(email))return json(res,400,{message:'Informe um e-mail válido.'});
  if(password.length<8)return json(res,400,{message:'A senha deve ter pelo menos 8 caracteres.'});
  if(password!==confirmPassword)return json(res,400,{message:'A confirmação de senha não corresponde.'});
  const sql=db(),exists=await sql`SELECT id FROM users WHERE email=${email} OR username=${username} LIMIT 1`;
  if(exists.length)return json(res,409,{message:'Este usuário ou e-mail já está cadastrado.'});
  const id=randomUUID(),passwordHash=await bcrypt.hash(password,12),role=email===String(process.env.ADMIN_EMAIL||'').toLowerCase()?'admin':'member';
  await sql`INSERT INTO users(id,username,email,password_hash,role,status) VALUES(${id},${username},${email},${passwordHash},${role},'pending_approval')`;
  return json(res,201,{state:'OWNER_APPROVAL_REQUIRED',message:'Seu cadastro foi recebido. Aguarde a aprovação do administrador.'});
 }catch(e){console.error(e);return json(res,500,{message:'Não foi possível criar sua conta.'});}
}
