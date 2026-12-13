import { createHash } from 'node:crypto';
import { getProvider } from './registry.js';
import { pdfReference } from './manager.js';

export async function verifyAsset(url,kind){
  const u=new URL(url);
  let provider,bucket,key,source;
  const ref=kind==='pdf'&&u.origin==='https://site-vercel-vert.vercel.app'&&pdfReference(url);
  if(ref){
    provider=ref.provider;bucket='configured-pdf-bucket';key=ref.key;
    source=getProvider(provider).sign('GET',key,300);
  }else{
    const repo=kind==='pdf'?'livros':'assets-site';
    const folder=kind==='pdf'?'PDFs':'book-covers';
    const pattern=kind==='pdf'?/^[a-z0-9][a-z0-9._-]*\.pdf$/i:/^[a-z0-9][a-z0-9._-]*\.(jpg|jpeg|png|webp|gif)$/i;
    const parts=u.pathname.split('/');
    if(u.origin!=='https://raw.githubusercontent.com'||u.username||u.password||u.search||u.hash||parts.length!==6||parts[1]!=='todioxx'||parts[2]!==repo||parts[3]!=='main'||parts[4]!==folder||!pattern.test(parts[5]))throw new Error('Endereço de armazenamento não autorizado.');
    provider='github';bucket='todioxx/'+repo;key=folder+'/'+parts[5];source=u.href;
  }
  const max=kind==='pdf'?(ref?(120*1024*1024):(50*1000*1000)):2.5*1024*1024;
  const response=await fetch(source,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(120000)});
  if(!response.ok||!response.body)throw new Error('Arquivo indisponível para verificação.');
  const hash=createHash('sha256');let size=0;let prefix=Buffer.alloc(0);
  const reader=response.body.getReader();
  try{
    while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max)throw new Error('Arquivo excede limite.');hash.update(value);if(prefix.length<16)prefix=Buffer.concat([prefix,Buffer.from(value.subarray(0,16-prefix.length))]);}
  }finally{await reader.cancel().catch(()=>{});}
  const sha256=hash.digest('hex');
  if(kind==='pdf'&&(prefix.subarray(0,5).toString()!=='%PDF-'||(ref&&!(key==='PDFs/'+sha256+'.pdf'||new RegExp('^PDFs/[a-z0-9]+(?:-[a-z0-9]+)*--'+sha256+'--[a-f0-9]{32}[.]pdfthrow new Error('PDF inválido ou hash divergente.');
  if(kind==='cover'&&!(prefix[0]===255&&prefix[1]===216&&prefix[2]===255||prefix.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||/^GIF8[79]a$/.test(prefix.subarray(0,6).toString())||prefix.subarray(0,4).toString()==='RIFF'&&prefix.subarray(8,12).toString()==='WEBP'))throw new Error('Capa inválida.');
  return {provider,bucket,key,sha256,size};
}
).test(key)||provider==='backblaze'&&new RegExp('^PDFs/'+sha256+'-[a-f0-9]{32}[.]pdfthrow new Error('PDF inválido ou hash divergente.');
  if(kind==='cover'&&!(prefix[0]===255&&prefix[1]===216&&prefix[2]===255||prefix.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||/^GIF8[79]a$/.test(prefix.subarray(0,6).toString())||prefix.subarray(0,4).toString()==='RIFF'&&prefix.subarray(8,12).toString()==='WEBP'))throw new Error('Capa inválida.');
  return {provider,bucket,key,sha256,size};
}
).test(key)))))throw new Error('PDF inválido ou hash divergente.');
  if(kind==='cover'&&!(prefix[0]===255&&prefix[1]===216&&prefix[2]===255||prefix.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||/^GIF8[79]a$/.test(prefix.subarray(0,6).toString())||prefix.subarray(0,4).toString()==='RIFF'&&prefix.subarray(8,12).toString()==='WEBP'))throw new Error('Capa inválida.');
  return {provider,bucket,key,sha256,size};
}
