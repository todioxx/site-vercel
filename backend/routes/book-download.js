import {allowPdf} from '../lib/pdf-limits.js';
import {pilotKey, pilotId, openProtectedBook} from '../storage/pdf-pilot.js';
import {sign} from 'node:crypto';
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
    if(req.query?.download==='1' || req.headers['x-pdf-mode']==='download'){
      return json(res,403,{code:'downloads_disabled',message:'Downloads estão desativados. Use a leitura online.'});
    }
    const id=String(req.query?.id||'');
    if(!id||id.length>128)return json(res,400,{message:'Livro inválido.'});
    const sql=db();
    const rows=await sql`SELECT b.title,a.provider,a.bucket,a.object_key,a.sha256
      FROM books b JOIN storage_assets a ON a.id=b.pdf_asset_id
      WHERE b.id=${id} AND (b.published OR ${user.role==='admin'})
      AND a.status='verified' AND a.deletion_started_at IS NULL`;
    const a=rows[0];
    if(!a)return json(res,404,{message:'PDF indisponível.'});
    if(req.query?.proxy==='teste'){
      if(id!==pilotId)return json(res,404,{message:'Teste indisponível.'});
      if(!await allowPdf(sql,res,user.id,id,'read'))return;
      return await checkProxy(res,a);
    }
    const mode=req.headers['x-pdf-mode'];
    if(a.provider==='coritan' && a.object_key===pilotKey){
      if(id!==pilotId || a.bucket!=='configured-pdf-bucket')return json(res,404,{message:'PDF indisponível.'});
      if(!mode)return openProtectedBook(res,req.query?.download==='1');
      if(mode!=='read' && mode!=='download')return json(res,400,{message:'Modo inválido.'});
      if(!await allowPdf(sql,res,user.id,id,mode))return;
      const ticket=signTicket(a,mode);
      return json(res,200,{ticket});
    }
    if(mode)return json(res,409,{message:'Reabra o livro no catálogo.'});
    if(req.query?.download!==undefined && !['0','1'].includes(req.query.download))return json(res,400,{message:'Modo inválido.'});
    const kind=req.query?.download==='1'?'download':'read';
    let url;
    if(a.provider==='github'&&a.bucket==='todioxx/livros'&&/^PDFs\/[a-zA-Z0-9._-]+\.pdf$/.test(a.object_key)){
      if(!await allowPdf(sql,res,user.id,id,kind))return;
      url='https://raw.githubusercontent.com/todioxx/livros/main/'+a.object_key;
    }else if(['backblaze','coritan'].includes(a.provider)&&a.bucket==='configured-pdf-bucket'){
      const hybrid=new RegExp('^PDFs/[a-z0-9]+(?:-[a-z0-9]+)*--'+a.sha256+'--[a-f0-9]{32}\\.pdf$');
      const legacy=a.object_key==='PDFs/'+a.sha256+'.pdf'||
        (a.provider==='backblaze'&&new RegExp('^PDFs/'+a.sha256+'-[a-f0-9]{32}\\.pdf$').test(a.object_key));
      if(!(hybrid.test(a.object_key)||legacy))return json(res,409,{message:'Localização inválida.'});
      const name=req.query?.download==='1'
        ? (String(a.title).normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9_-]+/g,'-').slice(0,120)||'livro')+'.pdf'
        : null;
      if(!await allowPdf(sql,res,user.id,id,kind))return;
      url=downloadPdf(a.provider,a.object_key,name);
    }else{
      return json(res,409,{message:'Localização inválida.'});
    }
    if(kind==='download' && req.headers['x-pdf-response']==='json')return json(res,200,{url,attachment:a.provider!=='github'});
    res.setHeader('Location',url);
    res.statusCode=302;
    return res.end();
  }catch(error){
    console.error('[book-download] Failed:',error);
    return json(res,503,{message:'Armazenamento indisponível.'});
  }
}

function signTicket(asset,mode){
  const key=process.env.PDF_PROXY_TEST_PRIVATE_KEY;
  if(!key)throw new Error('Missing signing key');
  const stamp=String(Date.now());
  const signature=sign('sha256',Buffer.from('biblioteca-proxy:'+mode+':v1:'+stamp+':'+asset.object_key),{
    key:Buffer.from(key,'base64'),format:'der',type:'pkcs8',dsaEncoding:'ieee-p1363'
  }).toString('base64');
  return stamp+'.'+signature;
}

async function checkProxy(res,asset){
  if(asset.provider!=='coritan'||asset.object_key!==pilotKey)return json(res,503,{message:'Teste indisponível.'});
  const endpoint='https://biblioteca-proxy.todiox0811.workers.dev/teste';
  const probe=headers=>fetch(endpoint,{headers,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12000)});
  const [anonymous,authorized]=await Promise.all([
    probe({}),probe({Authorization:'Bearer '+signTicket(asset,'test')})
  ]);
  const result=await authorized.json();
  const ok=anonymous.status===401 && authorized.ok && result.status===206 && result.result==='pdf_range_ok';
  return json(res,ok?200:502,{
    teste:ok?'Aprovado':'Falhou',
    acessoSemAssinatura:anonymous.status,
    workerAutorizado:authorized.status,
    leituraParcial:result.status===206 && result.result==='pdf_range_ok' ? '206 - PDF confirmado' : 'Não confirmada'
  });
}
