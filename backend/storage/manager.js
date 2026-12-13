import {createHash,randomUUID} from 'node:crypto';
import { getProvider, validKey } from './registry.js';

export function pdfReference(value) {
  try {
    const url = new URL(value);
    if (url.origin !== 'https://site-vercel-vert.vercel.app' || url.username || url.password || url.hash || url.pathname !== '/api/pdf-file') return null;
    const key = url.searchParams.get('key');
    const provider = url.searchParams.get('provider') ?? 'backblaze';
    if (!validKey(key || '') || !['backblaze','coritan'].includes(provider)) return null;
    const canonical='https://site-vercel-vert.vercel.app/api/pdf-file?key='+encodeURIComponent(key)+(provider==='coritan'?'&provider=coritan':'');
    if(value!==canonical)return null;
    return { provider, key };
  } catch { return null; }
}
export async function preparePdf(provider, sha256, token, finalize=false,sql=null,title='livro') {
  let key = 'PDFs/' + String(sha256 || '') + '.pdf';
  if (!validKey(key)) throw new Error('Invalid PDF hash');
  const storage = getProvider(provider);
  if(!/^[a-f0-9-]{36}$/.test(token))throw Error('Invalid reservation');
  const staging='staging/'+token+'/'+sha256+'.pdf';
  async function verified(objectKey){
    const r=await fetch(storage.sign('GET',objectKey,300),{redirect:'error',signal:AbortSignal.timeout(120000)});
    if(!r.ok||!r.body)throw Error('PDF unavailable');
    const reader=r.body.getReader(),chunks=[];let size=0;
    try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>120*1024*1024)throw Error('PDF too large');chunks.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});}
    const bytes=Buffer.concat(chunks);
    if(bytes.subarray(0,5).toString()!=='%PDF-'||createHash('sha256').update(bytes).digest('hex')!==sha256)throw Error('PDF integrity mismatch');
    return bytes;
  }
  if(!finalize)return {provider,key,exists:false,uploadUrl:storage.sign('PUT',staging,1800)};
  if(provider==='backblaze'&&sql){
    const candidates=await sql`SELECT object_key FROM storage_write_candidates
      WHERE provider=${provider} AND sha256=${sha256} AND reservation_token=${token} AND verified_at IS NOT NULL
      AND object_key ~ ${'^PDFs/[a-z0-9]+(?:-[a-z0-9]+)*--'+sha256+'--[a-f0-9]{32}[.]pdf
  const slug=String(title||'livro').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,80).replace(/-+$/,'')||'livro';
  key='PDFs/'+slug+'--'+sha256+'--'+randomUUID().replaceAll('-','')+'.pdf';
  if(provider==='backblaze'){
    if(!sql)throw Error('Missing write journal');
    if(await storage.stat(key))throw Error('Unexpected B2 key collision');
    await sql`INSERT INTO storage_write_candidates(provider,object_key,sha256,reservation_token) VALUES(${provider},${key},${sha256},${token})`;
  }
  const r=await fetch(storage.sign('PUT',key,300,new Date(),null,provider!=='backblaze'),{method:'PUT',headers:{'Content-Type':'application/pdf',...(provider==='backblaze'?{}:{'If-None-Match':'*'})},body:bytes,redirect:'error',signal:AbortSignal.timeout(120000)});
  if(!r.ok&&(provider==='backblaze'||r.status!==412))throw Error('Conditional promotion failed');
  await verified(key);
  if(provider==='backblaze')await sql`UPDATE storage_write_candidates SET verified_at=now() WHERE provider=${provider} AND object_key=${key}`;
  return {provider,key,exists:true,uploadUrl:null};
}
export function downloadPdf(provider,key,filename=null) {
  return getProvider(provider).sign('GET',key,3600,new Date(),filename);
}
}
      ORDER BY created_at DESC LIMIT 5`;
    for(const candidate of candidates){
      try{
        await verified(candidate.object_key);
        return {provider,key:candidate.object_key,exists:true,uploadUrl:null,reused:true};
      }catch(error){
        if(!String(error.message||error).includes('404')&&!String(error.message||error).includes('PDF unavailable'))throw error;
      }
    }
  }
  const bytes=await verified(staging);
  const slug=String(title||'livro').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,80).replace(/-+$/,'')||'livro';
  key='PDFs/'+slug+'--'+sha256+'--'+randomUUID().replaceAll('-','')+'.pdf';
  if(provider==='backblaze'){
    if(!sql)throw Error('Missing write journal');
    if(await storage.stat(key))throw Error('Unexpected B2 key collision');
    await sql`INSERT INTO storage_write_candidates(provider,object_key,sha256,reservation_token) VALUES(${provider},${key},${sha256},${token})`;
  }
  const r=await fetch(storage.sign('PUT',key,300,new Date(),null,provider!=='backblaze'),{method:'PUT',headers:{'Content-Type':'application/pdf',...(provider==='backblaze'?{}:{'If-None-Match':'*'})},body:bytes,redirect:'error',signal:AbortSignal.timeout(120000)});
  if(!r.ok&&(provider==='backblaze'||r.status!==412))throw Error('Conditional promotion failed');
  await verified(key);
  if(provider==='backblaze')await sql`UPDATE storage_write_candidates SET verified_at=now() WHERE provider=${provider} AND object_key=${key}`;
  return {provider,key,exists:true,uploadUrl:null};
}
export function downloadPdf(provider,key,filename=null) {
  return getProvider(provider).sign('GET',key,3600,new Date(),filename);
}
