import { currentUser } from '../lib/auth.js';
import { db } from '../lib/db.js';
import { json, method, readBody } from '../lib/http.js';
import { signedPdf, validKey, storedKey } from '../lib/b2-pdf.js';
export default async function handler(req,res){
  if(!method(req,res,['GET','POST']))return;
  res.setHeader('Cache-Control','private, no-store');
  try{
    const user=await currentUser(req);
    if(!user)return json(res,401,{message:'Entre para acessar o PDF.'});
    if(req.method==='POST'){
      if(user.role!=='admin')return json(res,403,{message:'Acesso restrito ao administrador.'});
      const body=await readBody(req),key='PDFs/'+String(body.sha256||'')+'.pdf';
      if(!validKey(key))return json(res,400,{message:'Identificador inválido.'});
      const existing=await fetch(signedPdf('HEAD',key),{method:'HEAD'});
      if(!existing.ok&&existing.status!==404)return json(res,502,{message:'Não foi possível consultar o Blackblaze.'});
      return json(res,200,{key,exists:existing.ok,uploadUrl:existing.ok?null:signedPdf('PUT',key,1800)});
    }
    const key=String(req.query?.key||'');
    if(!validKey(key))return json(res,400,{message:'PDF inválido.'});
    const sql=db();
    const books=await sql`SELECT title, download_url FROM books WHERE (published=true OR ${user.role==='admin'}) AND download_url LIKE ${'%/api/pdf-file?key=%'}`;
    const book=books.find(b=>storedKey(b.download_url)===key);
    if(!book)return json(res,404,{message:'PDF não encontrado.'});
    const filename=req.query?.download==='1' ? (String(book.title||'livro').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9_-]+/g,'-').slice(0,120)||'livro')+'.pdf' : null;
    res.setHeader('Location',signedPdf('GET',key,3600,new Date(),filename));
    res.statusCode=302;return res.end();
  }catch{ return json(res,503,{message:'Não foi possível acessar o Blackblaze B2. Confira a configuração.'}); }
}
