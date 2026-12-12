import { currentUser } from '../../lib/auth.js';
import { db } from '../../lib/db.js';
import { json, method } from '../../lib/http.js';
export default async function handler(req,res){
  if(!method(req,res,['GET']))return;
  res.setHeader('Cache-Control','private, no-store');
  try{
    const user=await currentUser(req);
    if(!user||user.role!=='admin')return json(res,403,{message:'Acesso restrito ao administrador.'});
    const sql=db();
    const providers=await sql`SELECT provider,count(*)::int AS files,coalesce(sum(size_bytes),0)::text AS bytes,count(*) FILTER(WHERE size_bytes IS NULL)::int AS unknown_size,count(*) FILTER(WHERE status='verified')::int AS verified,count(*) FILTER(WHERE reference_count=0)::int AS unlinked FROM storage_asset_audit GROUP BY provider ORDER BY provider`;
    const assets=await sql`SELECT a.id,a.provider,a.bucket,a.object_key,a.sha256,a.size_bytes,a.status,a.reference_count,q.eligible_at,s.deletion_started_at FROM storage_asset_audit a JOIN storage_assets s ON s.id=a.id LEFT JOIN storage_cleanup_queue q ON q.asset_id=a.id ORDER BY a.id DESC LIMIT 2000`;
    const totals=await sql`SELECT count(*)::int AS files,count(*) FILTER(WHERE sha256 IS NOT NULL)::int AS hashed,(SELECT count(*)::int FROM storage_cleanup_queue) AS queued,(SELECT count(*)::int FROM storage_upload_reservations WHERE expires_at>now()) AS reserved FROM storage_assets`;
    return json(res,200,{providers,assets,totals:totals[0],generatedAt:new Date().toISOString()});
  }catch(error){console.error('Storage inventory failed',error);return json(res,500,{message:'Não foi possível consultar o inventário.'});}
}
