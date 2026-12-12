import {readPhysical} from './physical.js';
export async function recoverMigration(sql){
 const rows=await sql`SELECT o.id AS operation_id,o.destination,a.* FROM storage_operations o JOIN storage_assets a ON a.id=o.asset_id
 WHERE o.state='failed' AND o.action='migrate' AND o.finished_at<now()-interval '15 minutes'
 AND o.expected_sha256=a.sha256 AND a.status='verified' AND a.deletion_started_at IS NULL AND a.provider<>o.destination
 AND EXISTS(SELECT 1 FROM books WHERE pdf_asset_id=a.id)
 AND NOT EXISTS(SELECT 1 FROM storage_operations n WHERE n.asset_id=a.id AND n.id>o.id)
 ORDER BY o.id LIMIT 1`;
 const a=rows[0];if(!a)return {queued:0};
 if(a.destination==='backblaze'&&process.env.STORAGE_B2_MIGRATION_ENABLED!=='true')return {queued:0,blocked:true};
 await readPhysical(a);
 const queued=await sql`INSERT INTO storage_operations(asset_id,action,destination,expected_sha256)
 SELECT a.id,'migrate',o.destination,a.sha256 FROM storage_assets a JOIN storage_operations o ON o.asset_id=a.id
 WHERE o.id=${a.operation_id} AND o.state='failed' AND a.provider=${a.provider} AND a.object_key=${a.object_key}
 AND a.sha256=${a.sha256} AND a.status='verified' AND a.deletion_started_at IS NULL
 AND EXISTS(SELECT 1 FROM books WHERE pdf_asset_id=a.id)
 AND NOT EXISTS(SELECT 1 FROM storage_operations n WHERE n.asset_id=a.id AND n.id>o.id)
 AND (SELECT count(*) FROM storage_operations n WHERE n.asset_id=a.id AND n.action='migrate' AND n.state='failed')<3
 ON CONFLICT DO NOTHING RETURNING id`;
 return {queued:queued.length};
}
