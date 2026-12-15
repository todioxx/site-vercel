// Coritan PDF streaming proxy. Signed tickets bind each read to one object key.
const site='https://site-vercel-vert.vercel.app';
const allowedOrigins=new Set([site,'http://localhost:3000','http://127.0.0.1:3000']);
const pilotResource='PDFs/o-mundo-de-gelo-e-fogo--2863c47861b751592a0debfcbbff774a4934c4de0e1e4c8a67f8fccfde96fcba--b9a2dbff85d74374a440deb461416b0e.pdf';
function headersFor(origin){
  const h=new Headers({
    'Cache-Control':'private, no-store, no-transform',
    'Referrer-Policy':'no-referrer',
    'X-Content-Type-Options':'nosniff',
    'Vary':'Origin',
    'Access-Control-Expose-Headers':'Content-Range, Accept-Ranges, Content-Length'
  });
  if(origin&&allowedOrigins.has(origin))h.set('Access-Control-Allow-Origin',origin);
  return h;
}
function reject(status=401,origin){
  return Response.json({error:status===401?'Unauthorized':status===416?'Invalid range':'Unavailable'},{status,headers:headersFor(origin)});
}
function decodeKey(encoded){
  if(!/^[A-Za-z0-9_-]{1,700}$/.test(encoded))return null;
  try{
    const base64=encoded.replace(/-/g,'+').replace(/_/g,'/');
    const padded=base64+'='.repeat((4-base64.length%4)%4);
    const value=atob(padded);
    return new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(value,c=>c.charCodeAt(0)));
  }catch{return null;}
}
function validResource(key){
  return typeof key==='string'&&key.length<=512&&
    /^PDFs\/[A-Za-z0-9._-]+\.pdf$/.test(key)&&
    !key.includes('..')&&!key.includes('\\');
}
let verifyKeyPromise;
async function verifyTicket(mode,auth){
  const match=/^Bearer ([0-9]{13})\.([A-Za-z0-9_-]+)\.([A-Za-z0-9+/]{86}==)$/.exec(auth||'');
  if(!match)return null;
  const [,stamp,encoded,signature]=match;
  const resource=decodeKey(encoded);
  if(!validResource(resource))return null;
  const age=Date.now()-Number(stamp);
  if(age < -3000 || age>(mode==='download'?5000:30000))return null;
  const pub={kty:'EC',crv:'P-256',x:'YoX5wss5wBaun7CFsRHMZTgpQUKZXe8YsV-fp4bDm_Y',y:'Lcu8rHOzHhaAIA4ZldoyYGQB9iOt_iAnjS_Ez87qBCA'};
  try{
    verifyKeyPromise ||= crypto.subtle.importKey('jwk',pub,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
    const verifyKey=await verifyKeyPromise;
    const target='biblioteca-proxy:'+mode+':v1:'+stamp+':'+resource;
    const bytes=Uint8Array.from(atob(signature),c=>c.charCodeAt(0));
    const valid=await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},verifyKey,bytes,new TextEncoder().encode(target));
    if(valid)return {stamp,resource};
  }catch{}
  // During rollout, accept the old pilot-only ticket format.
  const legacy=/^Bearer ([0-9]{13})\.([A-Za-z0-9+/]{86}==)$/.exec(auth||'');
  if(!legacy||mode==='download')return null;
  const legacyAge=Date.now()-Number(legacy[1]);
  if(legacyAge < -3000 || legacyAge>30000)return null;
  try{
    verifyKeyPromise ||= crypto.subtle.importKey('jwk',pub,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
    const verifyKey=await verifyKeyPromise;
    const target='biblioteca-proxy:'+mode+':v1:'+legacy[1]+':'+pilotResource;
    const bytes=Uint8Array.from(atob(legacy[2]),c=>c.charCodeAt(0));
    if(await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},verifyKey,bytes,new TextEncoder().encode(target))){
      return {stamp:legacy[1],resource:pilotResource};
    }
  }catch{}
  return null;
}
export default {
  async fetch(request,env){
    const url=new URL(request.url),origin=request.headers.get('Origin');
    const h=headersFor(origin);
    if(url.search||(origin&&!allowedOrigins.has(origin)))return reject(401,origin);
    const mode=url.pathname==='/teste'?'test':url.pathname==='/leitura'?'read':url.pathname==='/baixar'?'download':null;
    if(!mode)return reject(401,origin);
    if(request.method==='OPTIONS'&&mode==='read'&&origin&&allowedOrigins.has(origin)){
      h.set('Access-Control-Allow-Methods','GET, OPTIONS');
      h.set('Access-Control-Allow-Headers','Authorization, Range');
      h.set('Access-Control-Max-Age','600');
      return new Response(null,{status:204,headers:h});
    }
    let auth=request.headers.get('Authorization');
    if(mode==='download'){
      if(request.method!=='POST'||origin!==site||
         !request.headers.get('Content-Type')?.startsWith('application/x-www-form-urlencoded'))return reject(401,origin);
      const size=Number(request.headers.get('Content-Length'));
      if(!size||size>512)return reject(401,origin);
      auth='Bearer '+new URLSearchParams(await request.text()).get('ticket');
    }else if(request.method!=='GET')return reject(401,origin);
    const grant=await verifyTicket(mode,auth);
    if(!grant)return reject(401,origin);
    const resource=grant.resource;
    const {CORITAN_BUCKET_NAME:bucket,CORITAN_REGION:region,CORITAN_ENDPOINT:endpoint,
      CORITAN_ACCESS_KEY_ID:id,CORITAN_SECRET_ACCESS_KEY:secret}=env;
    if(!bucket||!id||!secret||region!=='iad'||endpoint!=='https://s3.iad.coritan.com:7337')return reject(503,origin);
    try{
      const enc=new TextEncoder();
      const hex=bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
      const hash=async str=>hex(await crypto.subtle.digest('SHA-256',enc.encode(str)));
      const mac=async(key,str)=>crypto.subtle.sign('HMAC',await crypto.subtle.importKey('raw',key,{name:'HMAC',hash:'SHA-256'},false,['sign']),enc.encode(str));
      const date=new Date().toISOString().replace(/[:-]|\.\d{3}/g,'');
      const day=date.slice(0,8),scope=day+'/'+region+'/s3/aws4_request';
      const path='/'+encodeURIComponent(bucket)+'/'+resource.split('/').map(encodeURIComponent).join('/');
      const host=new URL(endpoint).host,payload=await hash('');
      const signedHeaders='host;x-amz-content-sha256;x-amz-date';
      const canonical=['GET',path,'','host:'+host+'\nx-amz-content-sha256:'+payload+'\nx-amz-date:'+date+'\n',signedHeaders,payload].join('\n');
      let signingKey=enc.encode('AWS4'+secret);
      for(const part of [day,region,'s3','aws4_request'])signingKey=await mac(signingKey,part);
      const signature=hex(await mac(signingKey,['AWS4-HMAC-SHA256',date,scope,await hash(canonical)].join('\n')));
      const range=mode==='test'?'bytes=0-4':mode==='read'?request.headers.get('Range'):null;
      let bounds;
      if(mode==='read'){
        bounds=/^bytes=(\d{1,12})-(\d{1,12})$/.exec(range||'');
        if(!bounds||+bounds[2]<+bounds[1]||+bounds[2]- +bounds[1]>=4194304)return reject(416,origin);
      }
      const upstream={'x-amz-date':date,'x-amz-content-sha256':payload,'Accept-Encoding':'identity',
        Authorization:'AWS4-HMAC-SHA256 Credential='+id+'/'+scope+', SignedHeaders='+signedHeaders+', Signature='+signature};
      if(range)upstream.Range=range;
      const response=await fetch(endpoint+path,{redirect:'manual',cache:'no-store',headers:upstream});
      const contentRange=response.headers.get('Content-Range')||'';
      if(mode==='test'&&response.status===206&&contentRange.startsWith('bytes 0-4/')){
        return Response.json({result:await response.text()==='%PDF-'?'pdf_range_ok':'invalid',status:206},{headers:h});
      }
      const chunk=/^bytes (\d+)-(\d+)\/(\d+)$/.exec(contentRange);
      if(mode==='download'?response.status!==200:
        mode!=='read'||response.status!==206||!chunk||chunk[1]!==bounds[1]||
        +chunk[2]!==Math.min(+bounds[2],+chunk[3]-1)){
        await response.body?.cancel();
        return reject(response.status===416?416:502,origin);
      }
      h.set('Content-Type','application/pdf');
      if(mode==='read'){
        h.set('Content-Range',contentRange);h.set('Accept-Ranges','bytes');
      }else h.set('Content-Disposition','attachment; filename="livro.pdf"');
      if(response.headers.has('Content-Length'))h.set('Content-Length',response.headers.get('Content-Length'));
      return new Response(response.body,{status:response.status,headers:h});
    }catch{return reject(502,origin);}
  }
};
