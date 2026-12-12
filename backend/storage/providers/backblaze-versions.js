import {Buffer} from 'node:buffer';

async function authorize(){
 const id=process.env.B2_KEY_ID,secret=process.env.B2_APPLICATION_KEY;
 if(!id||!secret)throw new Error('Backblaze credentials unavailable for version cleanup');
 const response=await fetch('https://api.backblazeb2.com/b2api/v3/b2_authorize_account',{headers:{Authorization:'Basic '+Buffer.from(id+':'+secret).toString('base64')},signal:AbortSignal.timeout(15000)});
 const data=await response.json().catch(()=>({}));
 if(!response.ok||!data.authorizationToken||!data.apiUrl)throw new Error('Backblaze authorization for version cleanup failed');
 return data;
}
export async function deleteAllBackblazeVersions(objectKey){
 if(!/^(?:PDFs\/[a-f0-9]{64}(?:-[a-f0-9]{32})?\.pdf|staging\/[a-f0-9-]{36}\/[a-f0-9]{64}\.pdf)$/.test(objectKey))throw new Error('Invalid Backblaze object key for version cleanup');
 const auth=await authorize();
 const headers={Authorization:auth.authorizationToken,'Content-Type':'application/json'};
 const buckets=await fetch(auth.apiUrl+'/b2api/v3/b2_list_buckets',{method:'POST',headers,body:JSON.stringify({accountId:auth.accountId,bucketName:process.env.B2_BUCKET_NAME}),signal:AbortSignal.timeout(15000)});
 const bucketData=await buckets.json().catch(()=>({}));
 const bucket=bucketData.buckets?.find(x=>x.bucketName===process.env.B2_BUCKET_NAME);
 if(!buckets.ok||!bucket)throw new Error('Backblaze bucket not found for version cleanup');
 let startFileId,deleted=0,rounds=0;
 while(rounds++<20){
  const payload={bucketId:bucket.bucketId,startFileName:objectKey,maxFileCount:1000};
  if(startFileId)payload.startFileId=startFileId;
  const listed=await fetch(auth.apiUrl+'/b2api/v3/b2_list_file_versions',{method:'POST',headers,body:JSON.stringify(payload),signal:AbortSignal.timeout(15000)});
  const data=await listed.json().catch(()=>({}));
  if(!listed.ok)throw new Error('Backblaze version listing failed');
  const matches=(data.files||[]).filter(x=>x.fileName===objectKey);
  if(!matches.length)break;
  for(const file of matches){
   const removed=await fetch(auth.apiUrl+'/b2api/v3/b2_delete_file_version',{method:'POST',headers,body:JSON.stringify({fileName:file.fileName,fileId:file.fileId}),signal:AbortSignal.timeout(15000)});
   if(!removed.ok)throw new Error('Backblaze historical version deletion failed');
   deleted++;
  }
  startFileId=data.nextFileId;
  if(!data.nextFileName||data.nextFileName!==objectKey||!startFileId)break;
 }
 const verify=await fetch(auth.apiUrl+'/b2api/v3/b2_list_file_versions',{method:'POST',headers,body:JSON.stringify({bucketId:bucket.bucketId,startFileName:objectKey,maxFileCount:1000}),signal:AbortSignal.timeout(15000)});
 const v=await verify.json().catch(()=>({}));
 if(!verify.ok||(v.files||[]).some(x=>x.fileName===objectKey))throw new Error('Backblaze historical versions remain');
 return {deletedVersions:deleted};
}
