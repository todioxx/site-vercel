import { randomUUID, createHash } from 'node:crypto';
import { getProvider } from '../../storage/registry.js';
import { executeOperation } from '../../storage/executor.js';
import { currentUser } from '../../lib/auth.js';
import { db } from '../../lib/db.js';
import { json, method, readBody } from '../../lib/http.js';
export default async function handler(req,res){
  if(!method(req,res,['GET','POST']))return;
  res.setHeader('Cache-Control','private, no-store');
  try{
    const user=await currentUser(req);
    if(!user||user.role!=='admin')return json(res,403,{message:'Acesso restrito ao administrador.'});
    const sql=db();
    if(req.method==='POST'){
      const body=await readBody(req);
      if(body.action==='conditional-probe'){
        if(process.env.VERCEL_ENV!=='preview'||body.confirm!==true||!['backblaze','coritan'].includes(body.provider))return json(res,400,{message:'Teste permitido somente em Preview com confirmação.'});
        const key='staging/'+randomUUID()+'/'+createHash('sha256').update('conditional probe').digest('hex')+'.pdf';
        const result={provider:body.provider,key,first:null,second:null,intact:false,versionUnchanged:null,cleanup:false};
        try{
          const p=getProvider(body.provider);
          const request=(method,bytes)=>fetch(p.sign(method,key,60,new Date(),null,method==='PUT'),{method,redirect:'error',signal:AbortSignal.timeout(6500),...(method==='PUT'?{headers:{'Content-Type':'application/pdf','If-None-Match':'*'},body:bytes}:{})});
          if(await p.stat(key))return json(res,409,{message:'Probe collision'});
          const original='%PDF-1.4\nconditional probe original\n';
          try{
            const first=await request('PUT',original);result.first=first.status;
            if(!first.ok)return json(res,409,result);
            const before=first.headers.get('x-amz-version-id');
            const second=await request('PUT','%PDF-1.4\nconditional probe replacement\n');result.second=second.status;
            const read=await request('GET');
            result.intact=read.ok&&(await read.text())===original;
            const after=read.headers.get('x-amz-version-id');
            result.versionUnchanged=before&&after?before===after:null;
          }finally{
            const removed=await request('DELETE');
            result.cleanup=removed.ok&&!(await p.stat(key));
          }
          return json(res,200,result);
        }catch{return json(res,409,{...result,message:'Probe failed; check isolated key for cleanup.'});}
      }
      if(body.action==='execute'){
        const id=String(body.operationId||'');
        if(!/^\d{1,18}$/.test(id)||body.confirm!==true)return json(res,400,{message:'Confirmação inválida.'});
        if(process.env.STORAGE_EXECUTOR_ENABLED!=='true')return json(res,503,{message:'Executor desativado até validação operacional.'});
        try{return json(res,200,await executeOperation(sql,id));}catch(e){return json(res,409,{message:e.message});}
      }
      const id=String(body.assetId||''),action=body.action,destination=body.destination||null,hash=String(body.confirmHash||'');
      if(!/^\d{1,18}$/.test(id)||! /^[a-f0-9]{64}$/.test(hash)||!['migrate','delete'].includes(action))return json(res,400,{message:'Confirmação inválida.'});
      if(action==='migrate'&&!['backblaze','coritan','github'].includes(destination)||action==='delete'&&destination!==null)return json(res,400,{message:'Destino inválido.'});
      const rows=await sql`INSERT INTO storage_operations(asset_id,action,destination,expected_sha256)
      SELECT a.id,${action},${destination},a.sha256 FROM storage_assets a
      WHERE a.id=${id}::bigint AND a.sha256=${hash} AND a.status='verified' AND a.deletion_started_at IS NULL
      AND ((${action}='migrate' AND a.provider<>${destination} AND a.object_key LIKE 'PDFs/%' AND EXISTS(SELECT 1 FROM books WHERE pdf_asset_id=a.id))
      OR (${action}='delete' AND EXISTS(SELECT 1 FROM storage_cleanup_queue q WHERE q.asset_id=a.id AND q.eligible_at<=now()) AND NOT EXISTS(SELECT 1 FROM books WHERE pdf_asset_id=a.id OR cover_asset_id=a.id)))
      ON CONFLICT DO NOTHING RETURNING id`;
      if(!rows.length)return json(res,409,{message:'Operação não elegível ou já solicitada.'});
      return json(res,202,{id:rows[0].id,state:'requested',message:'Solicitação registrada. Executor físico ainda não habilitado.'});
    }
    const recovery=await sql`SELECT * FROM storage_recovery_audit LIMIT 200`;
    const retired=await sql`SELECT * FROM storage_retired_replica_audit LIMIT 200`;
    const operations=await sql`SELECT id,asset_id,action,destination,state,requested_at FROM storage_operations ORDER BY id DESC LIMIT 200`;
    const providers=await sql`SELECT provider,count(*)::int AS files,coalesce(sum(size_bytes),0)::text AS bytes,count(*) FILTER(WHERE size_bytes IS NULL)::int AS unknown_size,count(*) FILTER(WHERE status='verified')::int AS verified,count(*) FILTER(WHERE reference_count=0)::int AS unlinked FROM storage_asset_audit GROUP BY provider ORDER BY provider`;
    const assets=await sql`SELECT a.id,a.provider,a.bucket,a.object_key,a.sha256,a.size_bytes,a.status,a.reference_count,q.eligible_at,s.deletion_started_at FROM storage_asset_audit a JOIN storage_assets s ON s.id=a.id LEFT JOIN storage_cleanup_queue q ON q.asset_id=a.id ORDER BY a.id DESC LIMIT 2000`;
    const totals=await sql`SELECT count(*)::int AS files,count(*) FILTER(WHERE sha256 IS NOT NULL)::int AS hashed,(SELECT count(*)::int FROM storage_cleanup_queue) AS queued,(SELECT count(*)::int FROM storage_upload_reservations WHERE expires_at>now()) AS reserved FROM storage_assets`;
    return json(res,200,{providers,assets,operations,recovery,retired,totals:totals[0],generatedAt:new Date().toISOString()});
  }catch(error){console.error('Storage inventory failed',error);return json(res,500,{message:'Não foi possível consultar o inventário.'});}
}
