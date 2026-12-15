import {allowPdf} from '../lib/pdf-limits.js';
import {pilotKey, openProtectedBook} from '../storage/pdf-pilot.js';
import { reserveHash } from '../storage/reservations.js';
import { currentUser } from '../lib/auth.js';
import { db } from '../lib/db.js';
import { json, method, readBody } from '../lib/http.js';
import { validKey } from '../storage/registry.js';
import { preparePdf, downloadPdf, pdfReference } from '../storage/manager.js';
import { cleanupStagingForHash } from '../storage/staging-cleanup.js';
export default async function handler(req,res){
  if(!method(req,res,['GET','POST']))return;
  res.setHeader('Cache-Control','private, no-store');
  try{
    const user=await currentUser(req);
    if(!user)return json(res,401,{message:'Entre para acessar o PDF.'});
    if(req.method==='POST'){
      if(user.role!=='admin')return json(res,403,{message:'Acesso restrito ao administrador.'});
      const body=await readBody(req);
      const sql=db();
      if(body.cancel===true){
        const sha256=String(body.sha256||''),token=String(body.reservationToken||'');
        if(!/^[a-f0-9]{64}$/.test(sha256)||!/^[a-f0-9-]{36}$/.test(token))return json(res,400,{message:'Identificação de reserva inválida.'});
        const active=await sql`SELECT 1 FROM storage_operations o JOIN storage_assets a ON a.id=o.asset_id WHERE a.sha256=${sha256} AND o.state IN ('requested','running') LIMIT 1`;
        if(active.length)return json(res,409,{message:'Existe uma operação ativa para este arquivo; a reserva foi preservada.'});
        const released=await sql`DELETE FROM storage_upload_reservations WHERE sha256=${sha256} AND owner_token=${token} RETURNING sha256`;
        const stagingCleanup=await cleanupStagingForHash(sql,sha256);
        return json(res,200,{ok:true,released:released.length>0,stagingCleanup,message:released.length?'Envio cancelado, reserva liberada e temporários associados processados.':'Reserva já liberada; temporários associados verificados.'});
      }
      const key='PDFs/'+String(body.sha256||'')+'.pdf';
      if(!validKey(key))return json(res,400,{message:'Identificador inválido.'});
      const provider=body.provider ?? 'backblaze';
      if(!['backblaze','coritan'].includes(provider))return json(res,400,{message:'Provedor inválido.'});
      const matches=await sql`SELECT b.id,b.title,a.provider FROM books b JOIN storage_assets a ON a.id=b.pdf_asset_id WHERE a.sha256=${String(body.sha256)} AND b.id IS DISTINCT FROM ${String(body.bookId||'')} LIMIT 1`;
      if(matches.length)return json(res,409,{message:'PDF já vinculado a outro livro: '+matches[0].title});
      const token=String(body.reservationToken||'');
      if(!/^[a-f0-9-]{36}$/.test(token))return json(res,400,{message:'Reserva inválida.'});
      if(!await reserveHash(sql,String(body.sha256),token)){
        const active=await sql`SELECT o.id,o.state FROM storage_operations o JOIN storage_assets a ON a.id=o.asset_id WHERE a.sha256=${String(body.sha256)} AND o.state IN ('requested','running') ORDER BY o.id DESC LIMIT 1`;
        const held=await sql`SELECT owner_token,expires_at FROM storage_upload_reservations WHERE sha256=${String(body.sha256)} AND expires_at>now() LIMIT 1`;
        if(active.length)return json(res,409,{code:'active_storage_operation',message:'Este arquivo está bloqueado pela operação de armazenamento #'+active[0].id+' ('+active[0].state+'). Aguarde a conclusão ou recuperação da operação.'});
        if(held.length)return json(res,409,{code:'upload_reservation_held',message:'Este PDF já está reservado por outro envio até '+new Date(held[0].expires_at).toLocaleString('pt-BR')+'. Se o envio anterior foi abandonado, cancele a reserva no Gerenciador de Armazenamento.'});
        return json(res,409,{code:'upload_reservation_conflict',message:'Não foi possível obter a reserva deste PDF. Atualize o Gerenciador de Armazenamento e tente novamente.'});
      }
      const staging='staging/'+token+'/'+body.sha256+'.pdf';
      const staged=await sql`INSERT INTO storage_staging_objects(provider,object_key,sha256,reservation_token,eligible_at)
        VALUES(${provider},${staging},${body.sha256},${token},now())
        ON CONFLICT(provider,object_key) DO UPDATE SET eligible_at=GREATEST(storage_staging_objects.eligible_at,EXCLUDED.eligible_at)
        WHERE storage_staging_objects.cleanup_started_at IS NULL RETURNING object_key`;
      if(!staged.length)return json(res,409,{message:'Reserva antiga em limpeza. Reinicie o envio com uma nova reserva.'});
      const prepared=await preparePdf(provider,body.sha256,token,body.finalize===true,sql,body.title||'livro');
      if(body.finalize===true&&prepared.exists){
        const stagingCleanup=await cleanupStagingForHash(sql,String(body.sha256));
        return json(res,200,{...prepared,stagingCleanup});
      }
      return json(res,200,prepared);
    }
    if(req.query?.download==='1'){
      return json(res,403,{code:'downloads_disabled',message:'Downloads estão desativados. Use a leitura online.'});
    }
    const key=String(req.query?.key||'');
    const provider=req.query?.provider ?? 'backblaze';
    if(!['backblaze','coritan'].includes(provider))return json(res,400,{message:'Provedor inválido.'});
    if(!validKey(key))return json(res,400,{message:'PDF inválido.'});
    const sql=db();
    const canonical='https://site-vercel-vert.vercel.app/api/pdf-file?key='+encodeURIComponent(key)+(provider==='coritan'?'&provider=coritan':'');
    const books=await sql`SELECT id,title FROM books WHERE (published=true OR ${user.role==='admin'}) AND download_url=${canonical} LIMIT 1`;
    const book=books[0];
    if(!book)return json(res,404,{message:'PDF não encontrado.'});
    if(provider==='coritan' && key===pilotKey) return openProtectedBook(res,req.query?.download==='1');
    if(req.query?.download!==undefined && !['0','1'].includes(req.query.download))return json(res,400,{message:'Modo inválido.'});
    const filename=req.query?.download==='1' ? (String(book.title||'livro').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9_-]+/g,'-').slice(0,120)||'livro')+'.pdf' : null;
    if(!await allowPdf(sql,res,user.id,book.id,filename?'download':'read'))return;
    const url=downloadPdf(provider,key,filename);
    if(filename && req.headers['x-pdf-response']==='json')return json(res,200,{url,attachment:true});
    res.setHeader('Location',url);
    res.statusCode=302;return res.end();
  }catch(error){ console.error('[pdf-file] Storage/API failure:',error); return json(res,503,{message:'Não foi possível acessar o armazenamento. Confira a configuração.'}); }
}
