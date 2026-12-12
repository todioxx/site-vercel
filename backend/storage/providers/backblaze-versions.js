import {Buffer} from 'node:buffer';

async function b2Request(base,endpoint,token,payload){
 const response=await fetch(base+'/b2api/v4/'+endpoint,{method:'POST',headers:{Authorization:token,'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(20000)});
 const data=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error('Backblaze '+endpoint+' failed ('+response.status+'): '+String(data.code||'api_error')+' '+String(data.message||''));
 return data;
}

async function authorize(){
 const id=process.env.B2_KEY_ID,secret=process.env.B2_APPLICATION_KEY;
 if(!id||!secret)throw new Error('Backblaze credentials unavailable for version cleanup');
 const response=await fetch('https://api.backblazeb2.com/b2api/v4/b2_authorize_account',{headers:{Authorization:'Basic '+Buffer.from(id+':'+secret).toString('base64')},signal:AbortSignal.timeout(15000)});
 const data=await response.json().catch(()=>({}));
 if(!response.ok||!data.authorizationToken||!data.apiInfo?.storageApi?.apiUrl)throw new Error('Backblaze authorization failed ('+response.status+'): '+String(data.code||'api_error')+' '+String(data.message||'missing storageApi.apiUrl'));
 const allowed=data.apiInfo.storageApi.allowed||{};
 const capabilities=allowed.capabilities||[];
 if(!capabilities.includes('deleteFiles')||!capabilities.includes('listFiles'))throw new Error('Backblaze application key requires listFiles and deleteFiles capabilities');
 const allowedBuckets=allowed.buckets||[];
 const bucket=allowedBuckets.find(x=>x.name===process.env.B2_BUCKET_NAME);
 if(!bucket?.id)throw new Error('Backblaze key is not authorized for configured bucket '+String(process.env.B2_BUCKET_NAME));
 return {apiUrl:data.apiInfo.storageApi.apiUrl,token:data.authorizationToken,bucketId:bucket.id};
}

export async function deleteAllBackblazeVersions(objectKey){
 if(!/^(?:PDFs\\/[a-f0-9]{64}(?:-[a-f0-9]{32})?\\.pdf|staging\\/[a-f0-9-]{36}\\/[a-f0-9]{64}\\.pdf)$/.test(objectKey))throw new Error('Invalid Backblaze object key for version cleanup');
 const auth=await authorize();
 let deleted=0;
 for(let round=0;round<20;round++){
  const data=await b2Request(auth.apiUrl,'b2_list_file_versions',auth.token,{bucketId:auth.bucketId,startFileName:objectKey,maxFileCount:1000});
  const matches=(data.files||[]).filter(x=>x.fileName===objectKey);
  if(!matches.length)break;
  for(const file of matches){
   if(!file.fileId||!file.fileName)throw new Error('Backblaze returned an incomplete version identity');
   await b2Request(auth.apiUrl,'b2_delete_file_version',auth.token,{fileName:file.fileName,fileId:file.fileId});
   deleted++;
  }
  if(round===19)throw new Error('Backblaze version cleanup exceeded safety iteration limit');
 }
 const verify=await b2Request(auth.apiUrl,'b2_list_file_versions',auth.token,{bucketId:auth.bucketId,startFileName:objectKey,maxFileCount:1000});
 if((verify.files||[]).some(x=>x.fileName===objectKey))throw new Error('Backblaze historical versions remain');
 return {deletedVersions:deleted};
}
