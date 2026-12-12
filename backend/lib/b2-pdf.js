import { createHash, createHmac } from 'node:crypto';
const hash = s => createHash('sha256').update(s).digest('hex');
const hmac = (k,s) => createHmac('sha256',k).update(s).digest();
const enc = s => encodeURIComponent(s).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());
export const validKey = key => /^PDFs\/[a-f0-9]{64}\.pdf$/.test(key);
export function signedPdf(method,key,seconds=900,now=new Date(),attachmentName=null) {
  if(!validKey(key)) throw new Error('Invalid PDF key');
  const {B2_ENDPOINT:endpoint,B2_REGION:region,B2_BUCKET_NAME:bucket,B2_KEY_ID:id,B2_APPLICATION_KEY:secret}=process.env;
  if(!endpoint||!region||!bucket||!id||!secret) throw new Error('B2 configuration missing');
  const host=new URL(endpoint.includes('://')?endpoint:'https://'+endpoint);
  if(host.protocol!=='https:'||host.hostname!=='s3.'+region+'.backblazeb2.com'||host.pathname!=='/'||host.search||host.hash||host.username||host.password||host.port) throw new Error('Invalid B2 endpoint');
  const date=now.toISOString().replace(/[:-]|\.\d{3}/g,'');
  const day=date.slice(0,8),scope=day+'/'+region+'/s3/aws4_request';
  const path='/'+[bucket,...key.split('/')].map(enc).join('/');
  const headers=method==='PUT'?'content-type;host':'host';
  const params={'X-Amz-Algorithm':'AWS4-HMAC-SHA256','X-Amz-Credential':id+'/'+scope,'X-Amz-Date':date,'X-Amz-Expires':String(seconds),'X-Amz-SignedHeaders':headers};
  if(method==='GET'&&attachmentName) params['response-content-disposition']='attachment; filename="'+attachmentName+'"';
  const query=Object.keys(params).sort().map(k=>enc(k)+'='+enc(params[k])).join('&');
  const canonical=[method,path,query,(method==='PUT'?'content-type:application/pdf\n':'')+'host:'+host.host+'\n',headers,'UNSIGNED-PAYLOAD'].join('\n');
  const signing=hmac(hmac(hmac(hmac('AWS4'+secret,day),region),'s3'),'aws4_request');
  const signature=hmac(signing,'AWS4-HMAC-SHA256\n'+date+'\n'+scope+'\n'+hash(canonical)).toString('hex');
  return host.origin+path+'?'+query+'&X-Amz-Signature='+signature;
}
export function storedKey(value) {
  try {const u=new URL(value);const key=u.searchParams.get('key');return u.pathname==='/api/pdf-file'&&validKey(key||'')?key:null;}catch{return null;}
}
