import {createHash,createSign,createPrivateKey,randomUUID} from 'node:crypto';
import {getProvider} from './registry.js';
import {deleteAllBackblazeVersions} from './providers/backblaze-versions.js';
const repos={'todioxx/livros':1482793226,'todioxx/assets-site':1485307705};
const hash=b=>createHash('sha256').update(b).digest('hex');
function validate(a){
 if(a.provider==='github'){if(!Object.hasOwn(repos,a.bucket)||!(a.bucket==='todioxx/livros'?/^PDFs\/[a-zA-Z0-9._-]+\.pdf$/:/^book-covers\/[a-zA-Z0-9._-]+\.(jpg|jpeg|png|gif|webp)$/i).test(a.object_key))throw Error('Invalid GitHub location');}
 else if(!['backblaze','coritan'].includes(a.provider)||a.bucket!=='configured-pdf-bucket'||!(a.object_key==='PDFs/'+a.sha256+'.pdf'||new RegExp('^PDFs/[a-z0-9]+(?:-[a-z0-9]+)*--'+a.sha256+'--[a-f0-9]{32}\\.pdf$').test(a.object_key)||(a.provider==='backblaze'&&new RegExp('^PDFs/'+a.sha256+'-[a-f0-9]{32}\\.pdf$').test(a.object_key))))throw Error('Invalid S3 location');
}
async function github(a){
 const now=Math.floor(Date.now()/1000),enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
 const jwt=enc({alg:'RS256',typ:'JWT'})+'.'+enc({iat:now-30,exp:now+480,iss:process.env.GITHUB_APP_ID});
 const pem=(process.env.GITHUB_APP_PRIVATE_KEY||'').trim().replace(/^['"]|['"]$/g,'').replace(/\\r\\n/g,'\n').replace(/\\n/g,'\n').replace(/\r\n/g,'\n');
 if(!pem||!process.env.GITHUB_APP_ID||!process.env.GITHUB_APP_INSTALLATION_ID)throw Error('GitHub credentials missing');
 const key=createPrivateKey({key:pem,format:'pem',type:pem.includes('-----BEGIN RSA PRIVATE KEY-----')?'pkcs1':'pkcs8'});
 const signature=createSign('RSA-SHA256').update(jwt).sign(key,'base64url');
 const r=await fetch('https://api.github.com/app/installations/'+encodeURIComponent(process.env.GITHUB_APP_INSTALLATION_ID)+'/access_tokens',{method:'POST',headers:{Authorization:'Bearer '+jwt+'.'+signature,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','Content-Type':'application/json'},body:JSON.stringify({repository_ids:[repos[a.bucket]],permissions:{contents:'write'}}),signal:AbortSignal.timeout(10000)});
 const d=await r.json();if(!r.ok||!d.token||!Array.isArray(d.repositories)||d.repositories.length!==1||!d.repositories.some(x=>Number(x.id)===repos[a.bucket]&&x.full_name===a.bucket)||d.permissions?.contents!=='write'||!Object.entries(d.permissions).every(([k,v])=>(k==='contents'&&v==='write')||(k==='metadata'&&v==='read'))||!(Date.parse(d.expires_at)>Date.now()))throw Error('GitHub authorization failed');
 return {url:'https://api.github.com/repos/'+a.bucket+'/contents/'+a.object_key.split('/').map(encodeURIComponent).join('/'),headers:{Authorization:'Bearer '+d.token,Accept:'application/vnd.github+json','Content-Type':'application/json'}};
}
async function readResponse(r,max){if(!r.ok||!r.body)throw Error('Read failed: '+r.status);const chunks=[];let size=0;const reader=r.body.getReader();try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max)throw Error('Size limit');chunks.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});}return Buffer.concat(chunks);}

export async function hashPhysicalObject(provider,key){
 if(typeof key!=='string'||!key||key.length>1024||key.startsWith('/')||key.includes('..')||key.includes(String.fromCharCode(92)))throw Error('Invalid physical object key');
 let response,max;
 if(provider==='github'){
  let bucket,path;
  if(key.startsWith('assets-site/')){bucket='todioxx/assets-site';path=key.slice('assets-site/'.length);}
  else{bucket='todioxx/livros';path=key;}
  const allowed=bucket==='todioxx/livros'?/^PDFs[/].+[.]pdf$/i:/^book-covers[/].+[.](?:jpe?g|png|gif|webp|avif)$/i;
  if(!allowed.test(path))throw Error('GitHub key outside approved book asset folders');
  const g=await github({bucket,object_key:path});
  response=await fetch(g.url+'?ref=main',{headers:{...g.headers,Accept:'application/vnd.github.raw+json'},redirect:'error',signal:AbortSignal.timeout(120000)});
  max=path.startsWith('PDFs/')?50*1000*1000:2.5*1024*1024;
 }else if(provider==='coritan'){
  if(!/^PDFs[/][a-z0-9-]+--[a-f0-9]{64}--[a-f0-9]{32}[.]pdf$/i.test(key))throw Error('Coritan key outside approved PDF namespace');
  response=await fetch(getProvider('coritan').sign('GET',key,300),{redirect:'error',signal:AbortSignal.timeout(120000)});
  max=120*1024*1024;
 }else throw Error('Provider not supported for on-demand hashing');
 if(!response.ok||!response.body)throw Error('Physical read failed: '+response.status);
 const digest=createHash('sha256');let size=0;
 const reader=response.body.getReader();
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max)throw Error('File exceeds on-demand hash size limit');digest.update(value);}}
 catch(e){await reader.cancel().catch(()=>{});throw e;}
 return {provider,key,sha256:digest.digest('hex'),sizeBytes:size,verified:true};
}
export async function readPhysical(a){
 validate(a);const max=a.object_key.startsWith('PDFs/')?(a.provider==='github'?50*1000*1000:120*1024*1024):2.5*1024*1024;
 let r;if(a.provider==='github'){const g=await github(a);r=await fetch(g.url+'?ref=main',{headers:{...g.headers,Accept:'application/vnd.github.raw+json'},redirect:'error',signal:AbortSignal.timeout(120000)});}else r=await fetch(getProvider(a.provider).sign('GET',a.object_key,300),{redirect:'error',signal:AbortSignal.timeout(120000)});
 const b=await readResponse(r,max);if(hash(b)!==a.sha256||b.length!==Number(a.size_bytes))throw Error('Content integrity mismatch');return b;
}
export async function copyPhysical(a,destination,sql,operationId){
 if(!['github','backblaze','coritan'].includes(destination))throw Error('Invalid destination');
 if(destination==='backblaze'&&process.env.STORAGE_B2_MIGRATION_ENABLED!=='true')throw Error('Backblaze migration disabled until validated');
 const bytes=await readPhysical(a);const slug=String(a.title||'livro').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,80).replace(/-+$/,'')||'livro';
 const target={...a,provider:destination,bucket:destination==='github'?'todioxx/livros':'configured-pdf-bucket',object_key:destination==='github'?'PDFs/'+a.sha256+'.pdf':'PDFs/'+slug+'--'+a.sha256+'--'+randomUUID().replace(/-/g,'')+'.pdf'};validate(target);
 if(destination!=='github'){if(!sql||!operationId)throw Error('Missing write journal');await sql`INSERT INTO storage_write_candidates(provider,object_key,sha256,operation_id) VALUES(${destination},${target.object_key},${a.sha256},${operationId})`;}
 if(destination==='github'){const g=await github(target);const check=await fetch(g.url+'?ref=main',{headers:g.headers,signal:AbortSignal.timeout(10000)});if(check.status===404){const r=await fetch(g.url,{method:'PUT',headers:g.headers,body:JSON.stringify({message:'Verified storage migration',content:bytes.toString('base64'),branch:'main'}),signal:AbortSignal.timeout(120000)});if(!r.ok)throw Error('GitHub copy failed');}else if(!check.ok)throw Error('GitHub destination check failed');}
 else{const p=getProvider(destination);const exists=await p.stat(target.object_key);if(destination==='backblaze'&&exists)throw Error('Unique key collision');if(!exists){const conditional=destination!=='backblaze';const r=await fetch(p.sign('PUT',target.object_key,300,new Date(),null,conditional),{method:'PUT',headers:{'Content-Type':'application/pdf',...(conditional?{'If-None-Match':'*'}:{})},body:bytes,redirect:'error',signal:AbortSignal.timeout(120000)});if(!r.ok&&!(conditional&&r.status===412))throw Error('S3 copy failed');}}
 await readPhysical(target);if(destination!=='github')await sql`UPDATE storage_write_candidates SET verified_at=now() WHERE provider=${destination} AND object_key=${target.object_key} AND operation_id=${operationId}`;return target;
}
export async function deletePhysical(a){
 validate(a);await readPhysical(a);
 if(a.provider==='github'){const g=await github(a);const r=await fetch(g.url+'?ref=main',{headers:g.headers,signal:AbortSignal.timeout(10000)});const d=await r.json();if(!r.ok||d.path!==a.object_key||!d.sha)throw Error('GitHub identity check failed');const bytes=await readPhysical(a);const blob=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');if(blob!==d.sha)throw Error('GitHub blob changed');const del=await fetch(g.url,{method:'DELETE',headers:g.headers,body:JSON.stringify({message:'Remove verified retired asset',sha:d.sha,branch:'main'}),signal:AbortSignal.timeout(10000)});if(!del.ok)throw Error('GitHub delete failed');const check=await fetch(g.url+'?ref=main',{headers:g.headers,signal:AbortSignal.timeout(10000)});if(check.status!==404)throw Error('GitHub deletion not confirmed');}
 else if(a.provider==='backblaze'){await deleteAllBackblazeVersions(a.object_key);}
 else{const p=getProvider(a.provider);const r=await fetch(p.sign('DELETE',a.object_key,300),{method:'DELETE',redirect:'error',signal:AbortSignal.timeout(10000)});if(!r.ok||await p.stat(a.object_key))throw Error('S3 deletion not confirmed');}
}


export async function deleteUnlinkedPhysical(provider,key){
 if(typeof key!=='string'||!key||key.length>1024||key.startsWith('/')||key.includes('..')||key.includes(String.fromCharCode(92)))throw Error('Invalid physical object key');
 if(provider==='coritan'){
  if(!/^PDFs[/][a-z0-9-]+--[a-f0-9]{64}--[a-f0-9]{32}[.]pdf$/i.test(key))throw Error('Coritan key is outside the approved PDF namespace');
  const p=getProvider('coritan');
  const before=await p.stat(key);if(!before)throw Error('Object no longer exists');
  const response=await fetch(p.sign('DELETE',key,300),{method:'DELETE',redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error('Coritan delete failed: '+response.status);
  if(await p.stat(key))throw Error('Coritan deletion could not be confirmed');
  return {provider,bucket:process.env.CORITAN_BUCKET_NAME,key,deleted:true};
 }
 if(provider==='github'){
  let bucket,path;
  if(key.startsWith('assets-site/')){bucket='todioxx/assets-site';path=key.slice('assets-site/'.length);}
  else{bucket='todioxx/livros';path=key;}
  const allowed=bucket==='todioxx/livros'?/^PDFs[/][A-Za-z0-9._-]+[.]pdf$/:/^book-covers[/][A-Za-z0-9._-]+[.](?:jpe?g|png|gif|webp|avif)$/i;
  if(!allowed.test(path))throw Error('GitHub key is outside approved book asset folders');
  const g=await github({bucket,object_key:path});
  const check=await fetch(g.url+'?ref=main',{headers:g.headers,signal:AbortSignal.timeout(15000)});
  const item=await check.json();if(!check.ok||item.path!==path||!item.sha)throw Error('GitHub object identity check failed');
  const response=await fetch(g.url,{method:'DELETE',headers:g.headers,body:JSON.stringify({message:'Remove unlinked physical asset via Todiox admin radar',sha:item.sha,branch:'main'}),signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error('GitHub delete failed: '+response.status);
  const after=await fetch(g.url+'?ref=main',{headers:g.headers,signal:AbortSignal.timeout(15000)});
  if(after.status!==404)throw Error('GitHub deletion could not be confirmed');
  return {provider,bucket,key:path,deleted:true};
 }
 throw Error('Direct orphan deletion is not enabled for this provider');
}

export async function listGitHubObjects(bucket){
 if(!Object.hasOwn(repos,bucket))throw Error('Unknown GitHub repository');
 const g=await github({bucket,object_key:bucket==='todioxx/livros'?'PDFs/index.pdf':'book-covers/index.jpg'});
 const url=g.url.replace(/\/contents\/.*$/,'/git/trees/main?recursive=1');
 const response=await fetch(url,{headers:{...g.headers,Accept:'application/vnd.github+json'},redirect:'error',signal:AbortSignal.timeout(30000)});
 if(!response.ok)throw Error('GitHub tree listing failed: '+response.status);
 const tree=await response.json();
 if(!Array.isArray(tree.tree))throw Error('GitHub returned an invalid tree listing');
 const isBookFile=x=>x.type==='blob'&&(bucket==='todioxx/livros'
   ? /^PDFs\/.+\.pdf$/i.test(x.path)
   : /^book-covers\/.+\.(?:jpe?g|png|gif|webp|avif)$/i.test(x.path));
 return {objects:tree.tree.filter(isBookFile).map(x=>({key:x.path,size:x.size??null,sha:x.sha??null,lastModified:null,etag:null})),truncated:!!tree.truncated,bucket};
}
