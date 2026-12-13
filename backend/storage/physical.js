import {createHash,createSign,createPrivateKey,randomUUID} from 'node:crypto';
import {getProvider} from './registry.js';
import {deleteAllBackblazeVersions} from './providers/backblaze-versions.js';
const repos={'todioxx/livros':1482793226,'todioxx/assets-site':1485307705};
const hash=b=>createHash('sha256').update(b).digest('hex');
function validate(a){
 if(a.provider==='github'){if(!Object.hasOwn(repos,a.bucket)||!(a.bucket==='todioxx/livros'?/^PDFs\/[a-zA-Z0-9._-]+\.pdf$/:/^book-covers\/[a-zA-Z0-9._-]+\.(jpg|jpeg|png|gif|webp)$/i).test(a.object_key))throw Error('Invalid GitHub location');}
 else if(!['backblaze','coritan'].includes(a.provider)||a.bucket!=='configured-pdf-bucket'||!(a.object_key==='PDFs/'+a.sha256+'.pdf'||new RegExp('^PDFs/[a-z0-9]+(?:-[a-z0-9]+)*--'+a.sha256+'--[a-f0-9]{32}[.]pdf$').test(a.object_key)||a.provider==='backblaze'&&new RegExp('^PDFs/'+a.sha256+'-[a-f0-9]{32}[.]pdf$').test(a.object_key)))throw Error('Invalid S3 location');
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
export async function readPhysical(a){
 validate(a);const max=a.object_key.startsWith('PDFs/')?(a.provider==='github'?50*1000*1000:120*1024*1024):2.5*1024*1024;
 let r;if(a.provider==='github'){const g=await github(a);r=await fetch(g.url+'?ref=main',{headers:{...g.headers,Accept:'application/vnd.github.raw+json'},redirect:'error',signal:AbortSignal.timeout(120000)});}else r=await fetch(getProvider(a.provider).sign('GET',a.object_key,300),{redirect:'error',signal:AbortSignal.timeout(20000)});
 const b=await readResponse(r,max);if(hash(b)!==a.sha256||b.length!==Number(a.size_bytes))throw Error('Content integrity mismatch');return b;
}
export async function copyPhysical(a,destination,sql,operationId){
 if(!['github','backblaze','coritan'].includes(destination))throw Error('Invalid destination');
 if(destination==='backblaze'&&process.env.STORAGE_B2_MIGRATION_ENABLED!=='true')throw Error('Backblaze migration disabled until validated');
 const bytes=await readPhysical(a);const target={...a,provider:destination,bucket:destination==='github'?'todioxx/livros':'configured-pdf-bucket',object_key:'PDFs/'+a.sha256+(destination==='backblaze'?'-'+randomUUID().replace(/-/g,''):'')+'.pdf'};validate(target);
 if(destination==='backblaze'){if(!sql||!operationId)throw Error('Missing write journal');await sql`INSERT INTO storage_write_candidates(provider,object_key,sha256,operation_id) VALUES(${destination},${target.object_key},${a.sha256},${operationId})`;}
 if(destination==='github'){const g=await github(target);const check=await fetch(g.url+'?ref=main',{headers:g.headers,signal:AbortSignal.timeout(10000)});if(check.status===404){const r=await fetch(g.url,{method:'PUT',headers:g.headers,body:JSON.stringify({message:'Verified storage migration',content:bytes.toString('base64'),branch:'main'}),signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error('GitHub copy failed');}else if(!check.ok)throw Error('GitHub destination check failed');}
 else{const p=getProvider(destination);const exists=await p.stat(target.object_key);if(destination==='backblaze'&&exists)throw Error('Unique key collision');if(!exists){const conditional=destination!=='backblaze';const r=await fetch(p.sign('PUT',target.object_key,300,new Date(),null,conditional),{method:'PUT',headers:{'Content-Type':'application/pdf',...(conditional?{'If-None-Match':'*'}:{})},body:bytes,redirect:'error',signal:AbortSignal.timeout(20000)});if(!r.ok&&!(conditional&&r.status===412))throw Error('S3 copy failed');}}
 await readPhysical(target);if(destination==='backblaze')await sql`UPDATE storage_write_candidates SET verified_at=now() WHERE provider=${destination} AND object_key=${target.object_key}`;return target;
}
export async function deletePhysical(a){
 validate(a);await readPhysical(a);
 if(a.provider==='github'){const g=await github(a);const r=await fetch(g.url+'?ref=main',{headers:g.headers,signal:AbortSignal.timeout(10000)});const d=await r.json();if(!r.ok||d.path!==a.object_key||!d.sha)throw Error('GitHub identity check failed');const bytes=await readPhysical(a);const blob=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');if(blob!==d.sha)throw Error('GitHub blob changed');const del=await fetch(g.url,{method:'DELETE',headers:g.headers,body:JSON.stringify({message:'Remove verified retired asset',sha:d.sha,branch:'main'}),signal:AbortSignal.timeout(10000)});if(!del.ok)throw Error('GitHub delete failed');const check=await fetch(g.url+'?ref=main',{headers:g.headers,signal:AbortSignal.timeout(10000)});if(check.status!==404)throw Error('GitHub deletion not confirmed');}
 else if(a.provider==='backblaze'){await deleteAllBackblazeVersions(a.object_key);}
 else{const p=getProvider(a.provider);const r=await fetch(p.sign('DELETE',a.object_key,300),{method:'DELETE',redirect:'error',signal:AbortSignal.timeout(10000)});if(!r.ok||await p.stat(a.object_key))throw Error('S3 deletion not confirmed');}
}
).test(a.object_key)||a.provider==='backblaze'&&new RegExp('^PDFs/'+a.sha256+'-[a-f0-9]{32}[.]pdfthrow Error('Invalid S3 location');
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
export async function readPhysical(a){
 validate(a);const max=a.object_key.startsWith('PDFs/')?(a.provider==='github'?50*1000*1000:120*1024*1024):2.5*1024*1024;
 let r;if(a.provider==='github'){const g=await github(a);r=await fetch(g.url+'?ref=main',{headers:{...g.headers,Accept:'application/vnd.github.raw+json'},redirect:'error',signal:AbortSignal.timeout(120000)});}else r=await fetch(getProvider(a.provider).sign('GET',a.object_key,300),{redirect:'error',signal:AbortSignal.timeout(20000)});
 const b=await readResponse(r,max);if(hash(b)!==a.sha256||b.length!==Number(a.size_bytes))throw Error('Content integrity mismatch');return b;
}
export async function copyPhysical(a,destination,sql,operationId){
 if(!['github','backblaze','coritan'].includes(destination))throw Error('Invalid destination');
 if(destination==='backblaze'&&process.env.STORAGE_B2_MIGRATION_ENABLED!=='true')throw Error('Backblaze migration disabled until validated');
 const bytes=await readPhysical(a);const target={...a,provider:destination,bucket:destination==='github'?'todioxx/livros':'configured-pdf-bucket',object_key:'PDFs/'+a.sha256+(destination==='backblaze'?'-'+randomUUID().replace(/-/g,''):'')+'.pdf'};validate(target);
 if(destination==='backblaze'){if(!sql||!operationId)throw Error('Missing write journal');await sql`INSERT INTO storage_write_candidates(provider,object_key,sha256,operation_id) VALUES(${destination},${target.object_key},${a.sha256},${operationId})`;}
 if(destination==='github'){const g=await github(target);const check=await fetch(g.url+'?ref=main',{headers:g.headers,signal:AbortSignal.timeout(10000)});if(check.status===404){const r=await fetch(g.url,{method:'PUT',headers:g.headers,body:JSON.stringify({message:'Verified storage migration',content:bytes.toString('base64'),branch:'main'}),signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error('GitHub copy failed');}else if(!check.ok)throw Error('GitHub destination check failed');}
 else{const p=getProvider(destination);const exists=await p.stat(target.object_key);if(destination==='backblaze'&&exists)throw Error('Unique key collision');if(!exists){const conditional=destination!=='backblaze';const r=await fetch(p.sign('PUT',target.object_key,300,new Date(),null,conditional),{method:'PUT',headers:{'Content-Type':'application/pdf',...(conditional?{'If-None-Match':'*'}:{})},body:bytes,redirect:'error',signal:AbortSignal.timeout(20000)});if(!r.ok&&!(conditional&&r.status===412))throw Error('S3 copy failed');}}
 await readPhysical(target);if(destination==='backblaze')await sql`UPDATE storage_write_candidates SET verified_at=now() WHERE provider=${destination} AND object_key=${target.object_key}`;return target;
}
export async function deletePhysical(a){
 validate(a);await readPhysical(a);
 if(a.provider==='github'){const g=await github(a);const r=await fetch(g.url+'?ref=main',{headers:g.headers,signal:AbortSignal.timeout(10000)});const d=await r.json();if(!r.ok||d.path!==a.object_key||!d.sha)throw Error('GitHub identity check failed');const bytes=await readPhysical(a);const blob=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');if(blob!==d.sha)throw Error('GitHub blob changed');const del=await fetch(g.url,{method:'DELETE',headers:g.headers,body:JSON.stringify({message:'Remove verified retired asset',sha:d.sha,branch:'main'}),signal:AbortSignal.timeout(10000)});if(!del.ok)throw Error('GitHub delete failed');const check=await fetch(g.url+'?ref=main',{headers:g.headers,signal:AbortSignal.timeout(10000)});if(check.status!==404)throw Error('GitHub deletion not confirmed');}
 else if(a.provider==='backblaze'){await deleteAllBackblazeVersions(a.object_key);}
 else{const p=getProvider(a.provider);const r=await fetch(p.sign('DELETE',a.object_key,300),{method:'DELETE',redirect:'error',signal:AbortSignal.timeout(10000)});if(!r.ok||await p.stat(a.object_key))throw Error('S3 deletion not confirmed');}
}
).test(a.object_key)))throw Error('Invalid S3 location');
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
export async function readPhysical(a){
 validate(a);const max=a.object_key.startsWith('PDFs/')?(a.provider==='github'?50*1000*1000:120*1024*1024):2.5*1024*1024;
 let r;if(a.provider==='github'){const g=await github(a);r=await fetch(g.url+'?ref=main',{headers:{...g.headers,Accept:'application/vnd.github.raw+json'},redirect:'error',signal:AbortSignal.timeout(120000)});}else r=await fetch(getProvider(a.provider).sign('GET',a.object_key,300),{redirect:'error',signal:AbortSignal.timeout(20000)});
 const b=await readResponse(r,max);if(hash(b)!==a.sha256||b.length!==Number(a.size_bytes))throw Error('Content integrity mismatch');return b;
}
export async function copyPhysical(a,destination,sql,operationId){
 if(!['github','backblaze','coritan'].includes(destination))throw Error('Invalid destination');
 if(destination==='backblaze'&&process.env.STORAGE_B2_MIGRATION_ENABLED!=='true')throw Error('Backblaze migration disabled until validated');
 const bytes=await readPhysical(a);const target={...a,provider:destination,bucket:destination==='github'?'todioxx/livros':'configured-pdf-bucket',object_key:'PDFs/'+a.sha256+(destination==='backblaze'?'-'+randomUUID().replace(/-/g,''):'')+'.pdf'};validate(target);
 if(destination==='backblaze'){if(!sql||!operationId)throw Error('Missing write journal');await sql`INSERT INTO storage_write_candidates(provider,object_key,sha256,operation_id) VALUES(${destination},${target.object_key},${a.sha256},${operationId})`;}
 if(destination==='github'){const g=await github(target);const check=await fetch(g.url+'?ref=main',{headers:g.headers,signal:AbortSignal.timeout(10000)});if(check.status===404){const r=await fetch(g.url,{method:'PUT',headers:g.headers,body:JSON.stringify({message:'Verified storage migration',content:bytes.toString('base64'),branch:'main'}),signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error('GitHub copy failed');}else if(!check.ok)throw Error('GitHub destination check failed');}
 else{const p=getProvider(destination);const exists=await p.stat(target.object_key);if(destination==='backblaze'&&exists)throw Error('Unique key collision');if(!exists){const conditional=destination!=='backblaze';const r=await fetch(p.sign('PUT',target.object_key,300,new Date(),null,conditional),{method:'PUT',headers:{'Content-Type':'application/pdf',...(conditional?{'If-None-Match':'*'}:{})},body:bytes,redirect:'error',signal:AbortSignal.timeout(20000)});if(!r.ok&&!(conditional&&r.status===412))throw Error('S3 copy failed');}}
 await readPhysical(target);if(destination==='backblaze')await sql`UPDATE storage_write_candidates SET verified_at=now() WHERE provider=${destination} AND object_key=${target.object_key}`;return target;
}
export async function deletePhysical(a){
 validate(a);await readPhysical(a);
 if(a.provider==='github'){const g=await github(a);const r=await fetch(g.url+'?ref=main',{headers:g.headers,signal:AbortSignal.timeout(10000)});const d=await r.json();if(!r.ok||d.path!==a.object_key||!d.sha)throw Error('GitHub identity check failed');const bytes=await readPhysical(a);const blob=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');if(blob!==d.sha)throw Error('GitHub blob changed');const del=await fetch(g.url,{method:'DELETE',headers:g.headers,body:JSON.stringify({message:'Remove verified retired asset',sha:d.sha,branch:'main'}),signal:AbortSignal.timeout(10000)});if(!del.ok)throw Error('GitHub delete failed');const check=await fetch(g.url+'?ref=main',{headers:g.headers,signal:AbortSignal.timeout(10000)});if(check.status!==404)throw Error('GitHub deletion not confirmed');}
 else if(a.provider==='backblaze'){await deleteAllBackblazeVersions(a.object_key);}
 else{const p=getProvider(a.provider);const r=await fetch(p.sign('DELETE',a.object_key,300),{method:'DELETE',redirect:'error',signal:AbortSignal.timeout(10000)});if(!r.ok||await p.stat(a.object_key))throw Error('S3 deletion not confirmed');}
}
