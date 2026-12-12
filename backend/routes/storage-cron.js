import {timingSafeEqual} from 'node:crypto';
import {db} from '../lib/db.js';
import {json,method} from '../lib/http.js';
import {cleanupStaging} from '../storage/staging-cleanup.js';
import {executeOperation} from '../storage/executor.js';
import {recoverMigration} from '../storage/recovery.js';
export default async function handler(req,res){
 if(!method(req,res,['GET']))return;
 res.setHeader('Cache-Control','no-store');
 const secret=process.env.CRON_SECRET;
 const actual=Buffer.from(String(req.headers.authorization||''));
 const expected=Buffer.from('Bearer '+(secret||''));
 if(!secret||actual.length!==expected.length||!timingSafeEqual(actual,expected))return json(res,401,{message:'Unauthorized'});
 try{
  const sql=db();
  const recovery=await sql`SELECT count(*)::int AS count FROM storage_recovery_review`;
  const candidates=await sql`SELECT count(*)::int AS count FROM storage_staging_cleanup_candidates WHERE cleanup_finished_at IS NULL`;
  const enabled=process.env.VERCEL_ENV==='production'&&process.env.STORAGE_STAGING_CLEANUP_ENABLED==='true';
  const recoveryEnabled=process.env.VERCEL_ENV==='production'&&process.env.STORAGE_RECOVERY_ENABLED==='true'&&process.env.STORAGE_EXECUTOR_ENABLED==='true';
  let retry=null;
  if(recoveryEnabled){
   try{
    const stale=await sql`UPDATE storage_operations SET state='failed',finished_at=now(),error_message='Recovery: execution expired' WHERE action='migrate' AND state='running' AND started_at<now()-interval '15 minutes' RETURNING id`;
    retry=await recoverMigration(sql);
    retry.expired=stale.length;
    if(retry.operationId){try{retry.execution=await executeOperation(sql,retry.operationId);}catch{retry.execution={state:'failed_or_unavailable'};}}
   }catch{retry={error:'Recovery deferred'};}
  }
  const cleanup=enabled&&!retry?.operationId?await cleanupStaging(sql):null;
  return json(res,200,{retry,enabled,candidates:candidates[0].count,recovery:recovery[0].count,cleanup});
 }catch{return json(res,503,{message:'Maintenance failed'});}
}
