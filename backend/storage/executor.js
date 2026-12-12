import {copyPhysical,deletePhysical} from './physical.js';
export async function executeOperation(sql,id){
 const rows=await sql`UPDATE storage_operations SET state='running',started_at=now() WHERE id=${id}::bigint AND state='requested' RETURNING *`;
 if(!rows.length)throw Error('Operação indisponível ou já iniciada.');
 const op=rows[0];let stage='source_lookup';
 try{
  const assets=await sql`SELECT * FROM storage_assets WHERE id=${op.asset_id} AND sha256=${op.expected_sha256} AND status='verified'`;
  const a=assets[0];if(!a)throw Error('Identidade do arquivo divergente.');
  if(op.action==='migrate'){
   if(a.deletion_started_at||a.provider===op.destination)throw Error('Origem indisponível.');
   stage='physical_copy';const target=await copyPhysical(a,op.destination,sql,op.id);
   stage='database_switch';const result=await sql`SELECT finish_storage_migration(${op.id}::bigint,${target.provider},${target.bucket},${target.object_key}) AS ok`;
   if(!result[0]?.ok)throw Error('Troca não confirmada; origem preservada.');
  }else{
   // S3 requires conditional deletion and version-aware verification before enabling.
   if(a.provider!=='github')throw Error('Exclusão S3 bloqueada até validação de versões e condições.');
   const claim=await sql`SELECT claim_storage_cleanup(${a.id}::bigint) AS ok`;
   if(!claim[0]?.ok)throw Error('Arquivo não elegível para exclusão.');
   await deletePhysical(a);
   await sql`WITH retired AS (UPDATE storage_assets SET status='missing' WHERE id=${a.id} RETURNING id), replicas AS (UPDATE storage_replicas SET state='deleted' WHERE asset_id=${a.id} AND provider=${a.provider} AND bucket=${a.bucket} AND object_key=${a.object_key}), queue AS (DELETE FROM storage_cleanup_queue WHERE asset_id=${a.id}) UPDATE storage_operations SET state='completed',finished_at=now() WHERE id=${op.id}`;
  }
  return {state:'completed'};
 }catch(error){
  const known=['GitHub credentials missing','GitHub authorization failed','Backblaze migration disabled until validated','Invalid GitHub location','Invalid S3 location','Content integrity mismatch','Missing write journal','Unique key collision','S3 copy failed','GitHub copy failed','GitHub destination check failed'];
  const reason=known.includes(error?.message)?error.message:'Falha não classificada';
  const detail=stage+': '+reason;
  console.error('Storage operation failed',{id:op.id,stage,reason,code:/^[A-Z0-9_]{1,40}$/.test(error?.code||'')?error.code:undefined});
  await sql`UPDATE storage_operations SET state='failed',finished_at=now(),error_message=${detail} WHERE id=${op.id} AND state='running'`;
  throw Error('Operação interrompida: '+detail+'. Consulte o inventário antes de repetir.');
 }
}
