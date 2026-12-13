import {createHash,randomUUID} from 'node:crypto';
import { readPhysical, deletePhysical, listGitHubObjects, deleteUnlinkedPhysical, hashPhysicalObject } from '../../storage/physical.js';
import { recoverMigration } from '../../storage/recovery.js';
import { executeOperation } from '../../storage/executor.js';
import { cleanupStaging } from '../../storage/staging-cleanup.js';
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
    if(req.method==='GET'&&req.query?.action==='cover-download'){
      const bookId=String(req.query?.bookId||'');
      const assetId=String(req.query?.assetId||'');
      if(!bookId||bookId.length>128||!/^\d{1,18}$/.test(assetId))return json(res,400,{message:'Livro ou ativo inválido.'});
      const rows=await sql`SELECT a.*,b.title FROM books b
        JOIN storage_assets a ON a.id=b.cover_asset_id
        WHERE b.id=${bookId} AND a.id=${assetId}::bigint
          AND a.provider='github' AND a.bucket='todioxx/assets-site'
          AND a.object_key LIKE 'book-covers/%'
          AND a.status='verified' AND a.deletion_started_at IS NULL`;
      const asset=rows[0];
      if(!asset)return json(res,404,{message:'Capa ativa não encontrada ou não verificada.'});
      const extension=String(asset.object_key.split('.').pop()||'jpg').toLowerCase();
      const mime=({jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',gif:'image/gif'})[extension];
      if(!mime)return json(res,415,{message:'Formato de capa não suportado para download.'});
      const bytes=await readPhysical(asset);
      const safeTitle=String(asset.title||'capa').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9_-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,100)||'capa';
      res.setHeader('Content-Type',mime);
      res.setHeader('Content-Length',String(bytes.length));
      res.setHeader('Content-Disposition','attachment; filename="'+safeTitle+'.'+extension+'"');
      res.setHeader('Cache-Control','private, no-store');
      return res.end(bytes);
    }
    if(req.method==='GET'&&req.query?.action==='physical-list'){
      const provider=String(req.query?.provider||'');
      let objects=[],bucket,pages=1,truncated=false;
      if(provider==='coritan'){
        const storage=(await import('../../storage/registry.js')).getProvider(provider);
        let token=null;pages=0;
        do{const page=await storage.listObjects(token,1000);objects.push(...page.objects);pages++;token=page.isTruncated?page.nextContinuationToken:null;if(pages>=100)throw Error('Listagem excedeu o limite de segurança de 100 páginas.');if(page.isTruncated&&!token)throw Error('Coritan informou mais páginas sem continuation token.');}while(token);
        bucket=process.env.CORITAN_BUCKET_NAME;
      }else if(provider==='github'){
        const result=await listGitHubObjects('todioxx/livros');objects.push(...result.objects);truncated=result.truncated;
        const covers=await listGitHubObjects('todioxx/assets-site');objects.push(...covers.objects.map(o=>({...o,key:'assets-site/'+o.key})));truncated=truncated||covers.truncated;
        bucket='todioxx/livros + todioxx/assets-site';
      }else return json(res,400,{message:'Provedor físico inválido.'});
      return json(res,200,{provider,bucket,objects,pages,total:objects.length,truncated,readOnly:true,generatedAt:new Date().toISOString()});
    }
    if(req.method==='POST'){
      const body=await readBody(req);
      if(body.action==='coritan-connectivity-test'){
        if(body.confirm!==true)return json(res,400,{message:'Confirmação explícita necessária.'});
        const provider=(await import('../../storage/registry.js')).getProvider('coritan');
        const knownKey='PDFs/fogo-e-sangue--0d62300346ca29c0f3f548091bafc201938714551579028a675169cbfcc758df--99f608d2cf3c45c6bdd21784ca80f63d.pdf';
        const result={provider:'coritan',checks:[],temporaryObject:null};
        try{
          const existing=await provider.stat(knownKey);
          result.checks.push({stage:'HEAD arquivo conhecido',ok:!!existing,status:existing?'200':'404',size:existing?.size||null});
          if(!existing)return json(res,409,{...result,message:'O PDF conhecido não foi encontrado no Coritan; teste de escrita cancelado.'});
        }catch(e){result.checks.push({stage:'HEAD arquivo conhecido',ok:false,error:String(e?.message||e).slice(0,220)});return json(res,502,{...result,message:'Falha no HEAD autenticado do Coritan.'});}
        const bytes=Buffer.from('%PDF-1.4\\n% Todiox Coritan connectivity test\\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\\n2 0 obj<</Type/Pages/Count 0/Kids[]>>endobj\\ntrailer<</Root 1 0 R>>\\n%%EOF\\n','utf8');
        const sha=createHash('sha256').update(bytes).digest('hex');
        const key='PDFs/diagnostico-coritan--'+sha+'--'+randomUUID().replace(/-/g,'')+'.pdf';
        result.temporaryObject=key;
        let created=false;
        try{
          const put=await fetch(provider.sign('PUT',key,300,new Date(),null,true),{method:'PUT',headers:{'Content-Type':'application/pdf','If-None-Match':'*','Content-Length':String(bytes.length)},body:bytes,redirect:'error',signal:AbortSignal.timeout(30000)});
          result.checks.push({stage:'PUT temporário assinado',ok:put.ok,status:put.status});
          if(!put.ok)throw Error('PUT HTTP '+put.status);
          created=true;
          const get=await fetch(provider.sign('GET',key,300),{redirect:'error',signal:AbortSignal.timeout(30000)});
          if(!get.ok)throw Error('GET HTTP '+get.status);
          const received=Buffer.from(await get.arrayBuffer());
          const getSha=createHash('sha256').update(received).digest('hex');
          result.checks.push({stage:'GET e SHA-256',ok:getSha===sha&&received.length===bytes.length,status:get.status,size:received.length,shaMatches:getSha===sha});
          if(getSha!==sha||received.length!==bytes.length)throw Error('Conteúdo recebido diverge do enviado.');
        }catch(e){
          result.checks.push({stage:'PUT/GET temporário',ok:false,error:String(e?.message||e).slice(0,240)});
        }finally{
          try{
            const head=await provider.stat(key);
            if(head){
              const del=await fetch(provider.sign('DELETE',key,300),{method:'DELETE',redirect:'error',signal:AbortSignal.timeout(30000)});
              const gone=del.ok&&!await provider.stat(key);
              result.checks.push({stage:'DELETE e confirmação',ok:gone,status:del.status});
              if(!gone)result.checks.push({stage:'Limpeza',ok:false,error:'Objeto temporário pode continuar no bucket; caminho: '+key});
            }else result.checks.push({stage:'DELETE e confirmação',ok:true,status:'já ausente'});
          }catch(e){result.checks.push({stage:'DELETE e confirmação',ok:false,error:String(e?.message||e).slice(0,220),key});}
        }
        const ok=result.checks.every(x=>x.ok);
        return json(res,ok?200:502,{...result,success:ok,message:ok?'Conexão S3 autenticada, PUT, GET, SHA-256 e exclusão temporária confirmados.':'Teste não concluído. Confira cada etapa; o PDF original não foi alterado.'});
      }
      if(body.action==='physical-hash'){
        if(body.confirm!==true)return json(res,400,{message:'Confirmação explícita necessária.'});
        const provider=String(body.provider||''),key=String(body.key||'');
        if(!['coritan','github'].includes(provider)||!key)return json(res,400,{message:'Provedor ou caminho inválido.'});
        let exists=false;
        if(provider==='coritan'){
          const p=(await import('../../storage/registry.js')).getProvider('coritan');
          exists=!!(await p.stat(key));
        }else{
          const bucket=key.startsWith('assets-site/')?'todioxx/assets-site':'todioxx/livros';
          const path=key.startsWith('assets-site/')?key.slice('assets-site/'.length):key;
          const result=await listGitHubObjects(bucket);
          exists=result.objects.some(o=>o.key===path);
        }
        if(!exists)return json(res,404,{message:'Objeto não encontrado fisicamente. Atualize o radar.'});
        const result=await hashPhysicalObject(provider,key);
        return json(res,200,{...result,message:'SHA-256 calculado lendo o conteúdo físico; nenhum arquivo foi alterado.'});
      }
      if(body.action==='physical-delete-unlinked'){
        if(body.confirm!==true)return json(res,400,{message:'Confirmação explícita necessária.'});
        const provider=String(body.provider||''),key=String(body.key||''),expected=String(body.expectedKey||'');
        if(!['coritan','github'].includes(provider)||!key||key!==expected)return json(res,400,{message:'Confirmação do caminho físico inválida.'});
        const bucket=provider==='coritan'?'configured-pdf-bucket':(key.startsWith('assets-site/')?'todioxx/assets-site':'todioxx/livros');
        const normalizedKey=provider==='github'&&bucket==='todioxx/assets-site'?key.slice('assets-site/'.length):key;
        const refs=await sql`SELECT id FROM storage_assets WHERE provider=${provider} AND bucket=${bucket} AND object_key=${normalizedKey} LIMIT 1`;
        if(refs.length)return json(res,409,{message:'Exclusão bloqueada: existe um ativo cadastrado no Neon para este endereço.'});
        const urlRefs=await sql`SELECT id,title FROM books WHERE (COALESCE(download_url,'') LIKE ${'%'+normalizedKey+'%'} OR COALESCE(cover_url,'') LIKE ${'%'+normalizedKey+'%'}) LIMIT 1`;
        if(urlRefs.length)return json(res,409,{message:'Exclusão bloqueada: o endereço ainda aparece no catálogo ('+urlRefs[0].title+').' });
        if(provider==='coritan'){
          const sha=(key.match(/--([a-f0-9]{64})--[a-f0-9]{32}\\.pdf$/i)||[])[1];
          if(sha){
            const active=await sql`SELECT id FROM storage_operations WHERE expected_sha256=${sha} AND state IN ('requested','running') LIMIT 1`;
            if(active.length)return json(res,409,{message:'Exclusão bloqueada: existe operação ativa para este SHA-256.'});
            const reservation=await sql`SELECT sha256 FROM storage_upload_reservations WHERE sha256=${sha} AND expires_at>now() LIMIT 1`;
            if(reservation.length)return json(res,409,{message:'Exclusão bloqueada: existe reserva de upload ativa para este SHA-256.'});
          }
        }
        const listed=provider==='coritan'
          ? await (async()=>{const p=(await import('../../storage/registry.js')).getProvider('coritan');return p.stat(key);})()
          : await (async()=>{const bucketName=bucket;const result=await listGitHubObjects(bucketName);return result.objects.find(o=>o.key===normalizedKey)||null;})();
        if(!listed)return json(res,404,{message:'Objeto não encontrado no servidor; atualize o radar.'});
        const result=await deleteUnlinkedPhysical(provider,key);
        console.warn('[storage-physical-delete]',{admin:user.id||user.username||'admin',provider,bucket,key,deleted:true,at:new Date().toISOString()});
        return json(res,200,{...result,message:'Objeto físico excluído e ausência confirmada. O Neon não possuía vínculo para este endereço.'});
      }
      if(body.action==='reservation-cancel'){
        if(body.confirm!==true)return json(res,400,{message:'Confirmação explícita necessária.'});
        const sha=String(body.sha256||''),token=String(body.ownerToken||'');
        if(!/^[a-f0-9]{64}$/.test(sha)||!/^[a-f0-9-]{36}$/.test(token))return json(res,400,{message:'Identificação da reserva inválida.'});
        const active=await sql`SELECT o.id FROM storage_operations o JOIN storage_assets a ON a.id=o.asset_id WHERE a.sha256=${sha} AND o.state IN ('requested','running') LIMIT 1`;
        if(active.length)return json(res,409,{message:'Reserva preservada: existe uma operação de armazenamento ativa (#'+active[0].id+').' });
        const row=await sql`DELETE FROM storage_upload_reservations WHERE sha256=${sha} AND owner_token=${token} RETURNING sha256`;
        if(!row.length)return json(res,404,{message:'A reserva já expirou, foi liberada ou mudou de proprietário.'});
        await sql`UPDATE storage_staging_objects SET eligible_at=now() WHERE sha256=${sha} AND reservation_token=${token} AND cleanup_finished_at IS NULL`;
        return json(res,200,{ok:true,message:'Reserva cancelada. O temporário associado ficou elegível para limpeza imediata.'});
      }
      if(body.action==='staging-cleanup-manual'){
        if(body.confirm!==true)return json(res,400,{message:'Confirmação explícita necessária.'});
        const result=await cleanupStaging(sql);
        return json(res,200,{...result,manual:true,message:'Limpeza manual de temporários concluída. Confira o resultado e atualize o inventário.'});
      }
      if(body.action==='replica-cleanup-request'){
        if(body.confirm!==true)return json(res,400,{message:'Confirmação explícita necessária.'});
        const rid=String(body.replicaId||'');if(!/^\d{1,18}$/.test(rid))return json(res,400,{message:'Réplica inválida.'});
        const rows=await sql`INSERT INTO storage_replica_cleanup_operations(replica_id,asset_id,expected_sha256)
          SELECT r.id,r.asset_id,a.sha256 FROM storage_replicas r JOIN storage_assets a ON a.id=r.asset_id
          WHERE r.id=${rid}::bigint AND r.state='retired'
         
          AND a.status='verified' AND a.deletion_started_at IS NULL
          AND NOT (r.provider=a.provider AND r.bucket=a.bucket AND r.object_key=a.object_key)
          AND EXISTS(SELECT 1 FROM storage_replicas v WHERE v.asset_id=a.id AND v.provider=a.provider AND v.bucket=a.bucket AND v.object_key=a.object_key AND v.state='verified')
          AND NOT EXISTS(SELECT 1 FROM storage_upload_reservations u WHERE u.sha256=a.sha256 AND u.expires_at>now())
          AND NOT EXISTS(SELECT 1 FROM storage_operations o WHERE o.asset_id=a.id AND o.state IN ('requested','running'))
          AND NOT EXISTS(SELECT 1 FROM storage_replica_cleanup_operations q WHERE q.replica_id=r.id AND q.state IN ('requested','running','completed'))
          ON CONFLICT DO NOTHING RETURNING id,state`;
        return json(res,rows.length?202:409,{message:rows.length?'Exclusão de réplica solicitada; aguardando execução confirmada.':'Réplica ainda não elegível ou já possui solicitação.',operation:rows[0]||null});
      }
      if(body.action==='replica-cleanup-execute'){
        if(body.confirm!==true)return json(res,400,{message:'Confirmação explícita necessária.'});
        const oid=String(body.operationId||'');if(!/^\d{1,18}$/.test(oid))return json(res,400,{message:'Operação inválida.'});
        const claimed=await sql`UPDATE storage_replica_cleanup_operations SET state='running',started_at=now() WHERE id=${oid}::bigint AND state='requested' RETURNING *`;
        if(!claimed.length)return json(res,409,{message:'Solicitação indisponível ou já iniciada.'});
        const op=claimed[0];
        try{
          const rows=await sql`SELECT r.*,a.sha256,a.size_bytes,a.status AS asset_status,a.provider AS active_provider,a.bucket AS active_bucket,a.object_key AS active_key,a.deletion_started_at
            FROM storage_replicas r JOIN storage_assets a ON a.id=r.asset_id
            WHERE r.id=${op.replica_id} AND r.state='retired'
            AND a.sha256=${op.expected_sha256} AND a.status='verified' AND a.deletion_started_at IS NULL
            AND NOT (r.provider=a.provider AND r.bucket=a.bucket AND r.object_key=a.object_key)
            AND EXISTS(SELECT 1 FROM storage_replicas v WHERE v.asset_id=a.id AND v.provider=a.provider AND v.bucket=a.bucket AND v.object_key=a.object_key AND v.state='verified')
            AND NOT EXISTS(SELECT 1 FROM storage_upload_reservations u WHERE u.sha256=a.sha256 AND u.expires_at>now())
            AND NOT EXISTS(SELECT 1 FROM storage_operations o WHERE o.asset_id=a.id AND o.state IN ('requested','running'))
            AND NOT EXISTS(SELECT 1 FROM storage_replica_cleanup_operations q WHERE q.asset_id=a.id AND q.id<>${op.id} AND q.state='running')`;
          const r=rows[0];if(!r)throw Error('Proteções de elegibilidade não satisfeitas.');
          const target={...r,provider:r.provider,bucket:r.bucket,object_key:r.object_key,sha256:r.sha256,size_bytes:r.size_bytes};
          await deletePhysical(target);
          const gone=await sql`UPDATE storage_replicas SET state='deleted' WHERE id=${r.id} AND state='retired' RETURNING id`;
          if(!gone.length)throw Error('Exclusão física feita, mas registro não foi atualizado; requer reconciliação.');
          await sql`UPDATE storage_replica_cleanup_operations SET state='completed',finished_at=now(),error_message=NULL WHERE id=${op.id}`;
          return json(res,200,{state:'completed',replicaId:r.id,provider:r.provider,objectKey:r.object_key,message:'Réplica excluída e confirmada; cópia principal preservada.'});
        }catch(e){
          await sql`UPDATE storage_replica_cleanup_operations SET state='failed',finished_at=now(),error_message='cleanup: execução não concluída; requer auditoria' WHERE id=${op.id}`;
          return json(res,409,{message:e.message});
        }
      }
      if(body.action==='cleanup-physical-audit-preview'){
        if(process.env.VERCEL_ENV!=='preview'||body.confirm!==true)return json(res,403,{message:'Auditoria física disponível somente no Preview.'});
        const assetId=String(body.assetId||'');
        if(!/^\d{1,18}$/.test(assetId))return json(res,400,{message:'Selecione um arquivo verificado para auditar.'});
        const assets=await sql`SELECT * FROM storage_assets WHERE id=${assetId}::bigint AND status='verified' AND deletion_started_at IS NULL`;
        const a=assets[0];if(!a)return json(res,409,{message:'Ativo principal indisponível ou não verificado.'});
        const refs=await sql`SELECT count(*)::int AS count FROM books WHERE pdf_asset_id=${a.id} OR cover_asset_id=${a.id}`;
        const reservations=await sql`SELECT count(*)::int AS count FROM storage_upload_reservations WHERE sha256=${a.sha256} AND expires_at>now()`;
        const activeOps=await sql`SELECT count(*)::int AS count FROM storage_operations WHERE asset_id=${a.id} AND state IN ('requested','running')`;
        const activeReplica=await sql`SELECT count(*)::int AS count FROM storage_replicas WHERE asset_id=${a.id} AND provider=${a.provider} AND bucket=${a.bucket} AND object_key=${a.object_key} AND state='verified'`;
        const bookRows=await sql`SELECT string_agg(title, ', ' ORDER BY title) AS titles FROM books WHERE pdf_asset_id=${a.id} OR cover_asset_id=${a.id}`;
        const base={assetId:Number(a.id),bookTitles:bookRows[0]?.titles||'Sem livro vinculado',activeProvider:a.provider,activeKey:a.object_key,sha256:a.sha256,sizeBytes:Number(a.size_bytes),bookReferences:refs[0].count,reservations:Number(reservations[0].count),activeOperations:Number(activeOps[0].count),activeReplicaVerified:Number(activeReplica[0].count)>0};
        if(!base.activeReplicaVerified||base.reservations||base.activeOperations||base.bookReferences<1)return json(res,409,{message:'Auditoria bloqueada: '+(!base.activeReplicaVerified?'cópia principal sem réplica verificada. ':base.reservations?'há reserva de upload ativa. ':base.activeOperations?'há operação de armazenamento em andamento. ':'arquivo sem vínculo com livro.'),base});
        try{await readPhysical(a);}catch{return json(res,409,{message:'A cópia principal falhou na verificação física de SHA-256/tamanho.',base});}
        const replicas=await sql`SELECT * FROM storage_replicas WHERE asset_id=${a.id} AND state='retired' ORDER BY retired_at`;
        const checks=[];
        for(const r of replicas){
          const item={replicaId:r.id,provider:r.provider,bucket:r.bucket,objectKey:r.object_key,retiredAt:r.retired_at,ageEligible:true,activeObject:r.provider===a.provider&&r.bucket===a.bucket&&r.object_key===a.object_key};
          if(item.activeObject){item.physical='blocked_active_object';item.reason='É a cópia principal';}
          else{try{const copy={...a,provider:r.provider,bucket:r.bucket,object_key:r.object_key};await readPhysical(copy);item.physical='verified';item.reason=item.ageEligible?'Bytes conferidos; carência cumprida':'Bytes conferidos; aguardando carência de 24 horas';}catch{item.physical='failed';item.reason='Objeto ausente ou SHA-256/tamanho divergente';}}
          checks.push(item);
        }
        return json(res,200,{mode:'read-only-physical-audit',base,replicas:checks,physicalDeletion:false,realDatesChanged:false});
      }
      if(body.action==='cleanup-accelerated-preview'){
        if(process.env.VERCEL_ENV!=='preview'||body.confirm!==true)return json(res,403,{message:'Simulação acelerada disponível somente no Preview.'});
        const rows=await sql`SELECT r.id AS replica_id,r.asset_id,r.provider,r.bucket,r.object_key,r.retired_at,
          a.provider AS active_provider,a.bucket AS active_bucket,a.object_key AS active_object_key,a.sha256,a.status AS asset_status,
          (SELECT string_agg(b.title, ', ' ORDER BY b.title) FROM books b WHERE b.pdf_asset_id=a.id OR b.cover_asset_id=a.id) AS book_titles,
          (SELECT count(*)::int FROM books b WHERE b.pdf_asset_id=a.id OR b.cover_asset_id=a.id) AS book_references,
          EXISTS(SELECT 1 FROM storage_replicas v WHERE v.asset_id=a.id AND v.provider=a.provider AND v.bucket=a.bucket AND v.object_key=a.object_key AND v.state='verified') AS active_replica_verified,
          NOT EXISTS(SELECT 1 FROM storage_operations o WHERE o.asset_id=a.id AND o.state IN ('requested','running')) AS no_operation_in_progress,
          (r.provider IS DISTINCT FROM a.provider OR r.bucket IS DISTINCT FROM a.bucket OR r.object_key IS DISTINCT FROM a.object_key) AS is_not_active
          FROM storage_replicas r JOIN storage_assets a ON a.id=r.asset_id
          WHERE r.asset_id=186 AND r.state='retired' ORDER BY r.retired_at`;
        const simulated=rows.map(r=>({...r,simulated_age_eligible:true,simulated_eligible:r.asset_status==='verified'&&r.active_replica_verified&&r.no_operation_in_progress&&r.is_not_active,real_retired_at:r.retired_at,simulation:'Relógio acelerado apenas para auditoria; nenhuma data foi alterada e nenhuma exclusão foi executada.'}));
        return json(res,200,{mode:'preview-only',assetId:186,simulatedGraceHours:24,realDatesChanged:false,physicalDeletion:false,replicas:simulated});
      }
      if(['recovery-test-fail','recovery-test-run','recovery-test-stuck','recovery-test-run-stuck'].includes(body.action)){
        if(process.env.VERCEL_ENV!=='preview'||process.env.STORAGE_EXECUTOR_ENABLED!=='true'||body.confirm!==true)return json(res,403,{message:'Teste indisponível.'});
        const asset=await sql`SELECT id FROM storage_assets WHERE id=186 AND sha256='0e35bc621a63041724441629a6235a205cc2bc9fb3a1170257fa50127bcaa232' AND status='verified' AND deletion_started_at IS NULL AND EXISTS(SELECT 1 FROM books WHERE pdf_asset_id=186)`;
        if(!asset.length)return json(res,409,{message:'Arquivo de teste indisponível.'});
        if(body.action==='recovery-test-stuck'){
          const rows=await sql`UPDATE storage_operations SET state='running',started_at=now()-interval '16 minutes',error_message='Preview recovery test: simulated stale running' WHERE id=${String(body.operationId||'0')}::bigint AND asset_id=186 AND action='migrate' AND destination='coritan' AND state='requested' AND EXISTS(SELECT 1 FROM storage_assets WHERE id=186 AND provider='backblaze') RETURNING id`;
          return json(res,rows.length?200:409,{message:rows.length?'Operação marcada como running obsoleta para teste.':'Operação de teste indisponível ou provedor atual não é Backblaze.'});
        }
        if(body.action==='recovery-test-run-stuck'){
          const stale=await sql`UPDATE storage_operations SET state='failed',finished_at=now()-interval '16 minutes',error_message='Preview recovery test: simulated stale running' WHERE id=${String(body.operationId||'0')}::bigint AND asset_id=186 AND action='migrate' AND destination='coritan' AND state='running' AND started_at<now()-interval '15 minutes' RETURNING id`;
          if(!stale.length)return json(res,409,{message:'Nenhuma operação travada elegível.'});
          const retry=await recoverMigration(sql,{testAssetId:186});
          if(!retry.operationId)return json(res,409,{message:'Recuperação não elegível.'});
          try{return json(res,200,{...retry,execution:await executeOperation(sql,retry.operationId)});}catch(e){return json(res,409,{message:e.message});}
        }
        if(body.action==='recovery-test-fail'){
          const rows=await sql`UPDATE storage_operations SET state='failed',finished_at=now()-interval '16 minutes',error_message='Preview recovery test: simulated failure before copy' WHERE id=${String(body.operationId||'0')}::bigint AND asset_id=186 AND action='migrate' AND destination='backblaze' AND state='requested' RETURNING id`;
          return json(res,rows.length?200:409,{message:rows.length?'Falha simulada; origem preservada.':'Operação de teste indisponível.'});
        }
        const latest=await sql`SELECT id FROM storage_operations WHERE asset_id=186 AND state='failed' AND error_message IN ('Preview recovery test: simulated failure before copy','Preview recovery test: simulated stale running') AND id=(SELECT max(id) FROM storage_operations WHERE asset_id=186)`;
        if(!latest.length)return json(res,409,{message:'Nenhuma falha simulada elegível.'});
        const retry=await recoverMigration(sql,{testAssetId:186});
        if(!retry.operationId)return json(res,409,{message:'Recuperação não elegível.'});
        try{return json(res,200,{...retry,execution:await executeOperation(sql,retry.operationId)});}catch(e){return json(res,409,{message:e.message});}
      }
      if(body.action==='execute'){
        const id=String(body.operationId||'');
        if(!/^\d{1,18}$/.test(id)||body.confirm!==true)return json(res,400,{message:'Confirmação inválida.'});
        let migrationOnlyEnabled=false;
        if(process.env.STORAGE_MIGRATION_EXECUTOR_ENABLED==='true'){
          const pending=await sql`SELECT o.action,o.destination,a.provider AS source_provider
            FROM storage_operations o JOIN storage_assets a ON a.id=o.asset_id
            WHERE o.id=${id}::bigint AND o.state='requested'`;
          migrationOnlyEnabled=pending[0]?.action==='migrate'
            &&pending[0]?.source_provider==='github'
            &&pending[0]?.destination==='coritan';
        }
        if(process.env.STORAGE_EXECUTOR_ENABLED!=='true'&&!migrationOnlyEnabled)return json(res,503,{message:'Executor desativado. Para permitir somente migrações GitHub → Coritan, habilite STORAGE_MIGRATION_EXECUTOR_ENABLED=true no ambiente desejado. Exclusões continuam bloqueadas.'});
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
      return json(res,202,{id:rows[0].id,state:'requested',message:(process.env.STORAGE_EXECUTOR_ENABLED==='true'||process.env.STORAGE_MIGRATION_EXECUTOR_ENABLED==='true'&&action==='migrate'&&destination==='coritan')?'Solicitação registrada. Execute a operação na fila.':'Solicitação registrada. Executor físico ainda não habilitado.'});
    }
    const recovery=await sql`SELECT * FROM storage_recovery_audit LIMIT 200`;
    const retired=await sql`SELECT r.*,b.titles AS book_titles FROM storage_retired_replica_audit r LEFT JOIN LATERAL (SELECT string_agg(title, ', ' ORDER BY title) AS titles FROM books WHERE pdf_asset_id=r.asset_id OR cover_asset_id=r.asset_id) b ON true LIMIT 200`;
    const cleanupPreview=await sql`SELECT r.id AS replica_id,r.asset_id,r.provider,r.bucket,r.object_key,r.state,r.retired_at,
      a.provider AS active_provider,a.bucket AS active_bucket,a.object_key AS active_object_key,a.sha256,a.status AS asset_status,
      (SELECT string_agg(b.title, ', ' ORDER BY b.title) FROM books b WHERE b.pdf_asset_id=a.id OR b.cover_asset_id=a.id) AS book_titles,
      (SELECT count(*)::int FROM books b WHERE b.pdf_asset_id=a.id OR b.cover_asset_id=a.id) AS book_references,
      true AS age_eligible,
      EXISTS(SELECT 1 FROM storage_replicas v WHERE v.asset_id=a.id AND v.provider=a.provider AND v.bucket=a.bucket AND v.object_key=a.object_key AND v.state='verified') AS active_replica_verified,
      EXISTS(SELECT 1 FROM storage_operations o WHERE o.asset_id=a.id AND o.state IN ('requested','running')) AS operation_in_progress,
      (r.provider IS DISTINCT FROM a.provider OR r.bucket IS DISTINCT FROM a.bucket OR r.object_key IS DISTINCT FROM a.object_key) AS is_not_active,
      CASE WHEN false THEN 'Aguardando carência de 24 horas'
           WHEN a.status<>'verified' THEN 'Arquivo principal não verificado'
           WHEN NOT EXISTS(SELECT 1 FROM storage_replicas v WHERE v.asset_id=a.id AND v.provider=a.provider AND v.bucket=a.bucket AND v.object_key=a.object_key AND v.state='verified') THEN 'Cópia principal sem réplica verificada'
           WHEN EXISTS(SELECT 1 FROM storage_operations o WHERE o.asset_id=a.id AND o.state IN ('requested','running')) THEN 'Existe operação em andamento'
           WHEN r.provider=a.provider AND r.bucket=a.bucket AND r.object_key=a.object_key THEN 'É a cópia principal'
           ELSE 'Elegível para revisão; exclusão ainda exige confirmação' END AS preview_reason
      FROM storage_replicas r JOIN storage_assets a ON a.id=r.asset_id
      WHERE r.state='retired' ORDER BY r.retired_at LIMIT 500`;
    const operations=await sql`SELECT id,asset_id,action,destination,state,requested_at,error_message FROM storage_operations ORDER BY id DESC LIMIT 200`;
    const allReplicas=await sql`SELECT r.id AS replica_id,r.asset_id,r.provider,r.bucket,r.object_key,r.state,r.verified_at,r.retired_at,a.sha256,a.size_bytes,(SELECT string_agg(b.title, ', ' ORDER BY b.title) FROM books b WHERE b.pdf_asset_id=a.id OR b.cover_asset_id=a.id) AS book_titles FROM storage_replicas r JOIN storage_assets a ON a.id=r.asset_id ORDER BY r.asset_id DESC,r.id`;
    const replicaCleanupOperations=await sql`SELECT id,replica_id,asset_id,state,requested_at,error_message FROM storage_replica_cleanup_operations ORDER BY id DESC LIMIT 100`;
    const providers=await sql`SELECT provider,count(*)::int AS files,coalesce(sum(size_bytes) FILTER(WHERE status='verified'),0)::text AS bytes,count(*) FILTER(WHERE size_bytes IS NULL AND status='verified')::int AS unknown_size,count(*) FILTER(WHERE status='verified')::int AS verified,count(*) FILTER(WHERE status='missing')::int AS missing,count(*) FILTER(WHERE reference_count=0)::int AS unlinked FROM storage_asset_audit GROUP BY provider ORDER BY provider`;
    const assets=await sql`SELECT a.id,a.provider,a.bucket,a.object_key,a.sha256,a.size_bytes,a.status,a.reference_count,(SELECT string_agg(b.title, ', ' ORDER BY b.title) FROM books b WHERE b.pdf_asset_id=a.id OR b.cover_asset_id=a.id) AS book_titles,(SELECT coalesce(json_agg(json_build_object('id',b.id,'title',b.title,'cover_url',b.cover_url,'download_url',b.download_url,'pdf_asset_id',b.pdf_asset_id,'cover_asset_id',b.cover_asset_id,'pdf_provider',pdf.provider,'pdf_bucket',pdf.bucket,'pdf_key',pdf.object_key,'pdf_sha256',pdf.sha256,'cover_provider',cover.provider,'cover_bucket',cover.bucket,'cover_key',cover.object_key,'cover_sha256',cover.sha256) ORDER BY b.title),'[]'::json) FROM books b LEFT JOIN storage_assets pdf ON pdf.id=b.pdf_asset_id LEFT JOIN storage_assets cover ON cover.id=b.cover_asset_id WHERE b.pdf_asset_id=a.id OR b.cover_asset_id=a.id) AS linked_books,q.eligible_at,s.deletion_started_at FROM storage_asset_audit a JOIN storage_assets s ON s.id=a.id LEFT JOIN storage_cleanup_queue q ON q.asset_id=a.id ORDER BY a.id DESC LIMIT 2000`;
    await sql`DELETE FROM storage_upload_reservations u WHERE u.expires_at<=now()
      AND NOT EXISTS(SELECT 1 FROM storage_operations o JOIN storage_assets a ON a.id=o.asset_id WHERE a.sha256=u.sha256 AND o.state IN ('requested','running'))
      AND NOT EXISTS(SELECT 1 FROM storage_staging_objects s WHERE s.sha256=u.sha256 AND s.cleanup_finished_at IS NULL)`;
    const reservations=await sql`SELECT u.sha256,u.owner_token,u.expires_at,CASE WHEN u.expires_at<=now() THEN 'expired' ELSE 'active' END AS reservation_state,(SELECT a.provider FROM storage_assets a WHERE a.sha256=u.sha256 AND a.object_key LIKE 'PDFs/%' LIMIT 1) AS provider,(SELECT a.object_key FROM storage_assets a WHERE a.sha256=u.sha256 AND a.object_key LIKE 'PDFs/%' LIMIT 1) AS object_key,(SELECT string_agg(b.title, ', ' ORDER BY b.title) FROM books b JOIN storage_assets a ON a.id=b.pdf_asset_id WHERE a.sha256=u.sha256) AS book_titles,EXISTS(SELECT 1 FROM storage_operations o JOIN storage_assets a ON a.id=o.asset_id WHERE a.sha256=u.sha256 AND o.state IN ('requested','running')) AS active_operation FROM storage_upload_reservations u
      WHERE EXISTS(SELECT 1 FROM storage_staging_objects s WHERE s.sha256=u.sha256)
         OR EXISTS(SELECT 1 FROM storage_assets a WHERE a.sha256=u.sha256 AND a.object_key LIKE 'PDFs/%')
         OR NOT EXISTS(SELECT 1 FROM storage_assets a WHERE a.sha256=u.sha256 AND a.object_key LIKE 'book-covers/%')
      ORDER BY u.expires_at DESC LIMIT 200`;
    const totals=await sql`SELECT count(*)::int AS files,count(*) FILTER(WHERE sha256 IS NOT NULL)::int AS hashed,(SELECT count(*)::int FROM storage_cleanup_queue) AS queued,(SELECT count(*)::int FROM storage_upload_reservations WHERE expires_at>now()) AS reserved FROM storage_assets`;
    return json(res,200,{recoveryTestEnabled:process.env.VERCEL_ENV==='preview'&&process.env.STORAGE_EXECUTOR_ENABLED==='true',providers,assets,allReplicas,operations,recovery,retired,cleanupPreview,replicaCleanupOperations,reservations,totals:totals[0],generatedAt:new Date().toISOString()});
  }catch(error){if(error.code==='40001')return json(res,409,{message:'Arquivo reservado por upload ou operação concorrente. Aguarde a liberação.'});console.error('Storage inventory failed',error);return json(res,500,{message:'Não foi possível consultar o inventário.'});}
}
