import {currentUser} from '../lib/auth.js';
import {db} from '../lib/db.js';
import {json,method} from '../lib/http.js';
import {downloadPdf} from '../storage/manager.js';
export default async function handler(req,res){
 if(!method(req,res,['GET']))return;
 res.setHeader('Cache-Control','private, no-store');
 try{
  const user=await currentUser(req);
  if(!user)return json(res,401,{message:'Entre para acessar o PDF.'});
  const id=String(req.query?.id||'');
  if(!id||id.length>128)return json(res,400,{message:'Livro inválido.'});
  const sql=db();
  const rows=await sql`SELECT b.title,a.provider,a.bucket,a.object_key,a.sha256 FROM books b JOIN storage_assets a ON a.id=b.pdf_asset_id WHERE b.id=${id} AND (b.published OR ${user.role==='admin'}) AND a.status='verified' AND a.deletion_started_at IS NULL`;
  const a=rows[0];if(!a)return json(res,404,{message:'PDF indisponível.'});
  let url;
  if(a.provider==='github'&&a.bucket==='todioxx/livros'&&/^PDFs\/[a-zA-Z0-9._-]+\.pdf$/.test(a.object_key))url='https://raw.githubusercontent.com/todioxx/livros/main/'+a.object_key;
  else if(['backblaze','coritan'].includes(a.provider)&&a.bucket==='configured-pdf-bucket'&&(a.object_key==='PDFs/'+a.sha256+'.pdf'||new RegExp('^PDFs/[a-z0-9]+(?:-[a-z0-9]+)*--'+a.sha256+'--[a-f0-9]{32}[.]pdf){
   const name=req.query?.download==='1'?(String(a.title).normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9_-]+/g,'-').slice(0,120)||'livro')+'.pdf':null;
   url=downloadPdf(a.provider,a.object_key,name);
  }else return json(res,409,{message:'Localização inválida.'});
  res.setHeader('Location',url);res.statusCode=302;return res.end();
 }catch{return json(res,503,{message:'Armazenamento indisponível.'});}
}
).test(a.object_key)||a.provider==='backblaze'&&new RegExp('^PDFs/'+a.sha256+'-[a-f0-9]{32}[.]pdf){
   const name=req.query?.download==='1'?(String(a.title).normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9_-]+/g,'-').slice(0,120)||'livro')+'.pdf':null;
   url=downloadPdf(a.provider,a.object_key,name);
  }else return json(res,409,{message:'Localização inválida.'});
  res.setHeader('Location',url);res.statusCode=302;return res.end();
 }catch{return json(res,503,{message:'Armazenamento indisponível.'});}
}
).test(a.object_key))){
   const name=req.query?.download==='1'?(String(a.title).normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9_-]+/g,'-').slice(0,120)||'livro')+'.pdf':null;
   url=downloadPdf(a.provider,a.object_key,name);
  }else return json(res,409,{message:'Localização inválida.'});
  res.setHeader('Location',url);res.statusCode=302;return res.end();
 }catch{return json(res,503,{message:'Armazenamento indisponível.'});}
}
