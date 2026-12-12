import {getProvider} from './registry.js';
import {deleteAllBackblazeVersions} from './providers/backblaze-versions.js';
export async function cleanupStagingForHash(sql,sha256){
 const rows=await sql`SELECT provider,object_key,reservation_token FROM storage_staging_objects WHERE sha256=${sha256} AND cleanup_finished_at IS NULL`;
 const result={completed:0,failed:0};
 for(const a of rows){
  try{
   if(a.provider==='backblaze')await deleteAllBackblazeVersions(a.object_key);
   else{const p=getProvider(a.provider);if(await p.stat(a.object_key)){const r=await fetch(p.sign('DELETE',a.object_key,60),{method:'DELETE',redirect:'error',signal:AbortSignal.timeout(10000)});if(!r.ok&&r.status!==404)throw Error('Staging delete failed');}if(await p.stat(a.object_key))throw Error('Staging object still exists');}
   await sql`UPDATE storage_staging_objects SET cleanup_finished_at=now(),cleanup_error=NULL WHERE provider=${a.provider} AND object_key=${a.object_key}`;
   await sql`DELETE FROM storage_upload_reservations WHERE sha256=${sha256} AND owner_token=${a.reservation_token} AND NOT EXISTS(SELECT 1 FROM storage_operations o JOIN storage_assets x ON x.id=o.asset_id WHERE x.sha256=${sha256} AND o.state IN ('requested','running'))`;
   result.completed++;
  }catch(e){await sql`UPDATE storage_staging_objects SET cleanup_error='Book deletion staging cleanup not confirmed' WHERE provider=${a.provider} AND object_key=${a.object_key}`;result.failed++;}
 }
 return result;
}
export async function cleanupStaging(sql){
 const rows=await sql`SELECT provider,object_key,sha256 FROM storage_staging_cleanup_candidates
 WHERE cleanup_finished_at IS NULL AND (cleanup_started_at IS NULL OR cleanup_started_at<now()-interval '15 minutes')
 ORDER BY eligible_at LIMIT 2`;
 const result={completed:0,failed:0,skipped:0};
 for(const a of rows){
  if(!/^staging\/[a-f0-9-]{36}\/[a-f0-9]{64}\.pdf$/.test(a.object_key)) {result.skipped++;continue;}
  const claim=await sql`SELECT claim_staging_cleanup(${a.provider},${a.object_key},${a.sha256}) AS ok`;
  if(!claim[0]?.ok){result.skipped++;continue;}
  try{
   const p=getProvider(a.provider);
   if(a.provider==='backblaze')await deleteAllBackblazeVersions(a.object_key);
   else if(await p.stat(a.object_key)){
    const r=await fetch(p.sign('DELETE',a.object_key,60),{method:'DELETE',redirect:'error',signal:AbortSignal.timeout(8000)});
    if(!r.ok&&r.status!==404)throw Error('Delete failed');
   }
   if(await p.stat(a.object_key))throw Error('Object still visible');
   await sql`UPDATE storage_staging_objects SET cleanup_finished_at=now(),cleanup_error=NULL WHERE provider=${a.provider} AND object_key=${a.object_key}`;
   result.completed++;
  }catch{
   await sql`UPDATE storage_staging_objects SET cleanup_error='Active object cleanup not confirmed' WHERE provider=${a.provider} AND object_key=${a.object_key}`;
   result.failed++;
  }
 }
 return result;
}
