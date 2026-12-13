import { createHash, createHmac } from 'node:crypto';
const hash = s => createHash('sha256').update(s).digest('hex');
const hmac = (k,s) => createHmac('sha256',k).update(s).digest();
const enc = s => encodeURIComponent(s).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());
export const validKey = key => /^(?:PDFs\/[a-f0-9]{64}(?:-[a-f0-9]{32})?|PDFs\/[a-z0-9]+(?:-[a-z0-9]+)*--[a-f0-9]{64}--[a-f0-9]{32})\.pdf$/.test(key);
export function signS3(config,method,key,seconds=900,now=new Date(),attachmentName=null,createOnly=false) {
  if(!validKey(key)&&!(/^staging\/[a-f0-9-]{36}\/[a-f0-9]{64}\.pdf$/.test(key)&&['GET','PUT','HEAD','DELETE'].includes(method))) throw new Error('Invalid PDF key');
  const {endpoint,region,bucket,id,secret,expectedHost}=config;
  if(!endpoint||!region||!bucket||!id||!secret||!expectedHost) throw new Error('Storage configuration missing');
  const host=new URL(endpoint.includes('://')?endpoint:'https://'+endpoint);
  if(host.protocol!=='https:'||host.host!==expectedHost||host.pathname!=='/'||host.search||host.hash||host.username||host.password) throw new Error('Invalid storage endpoint');
  if(!['GET','PUT','HEAD','DELETE'].includes(method)||!Number.isInteger(seconds)||seconds<1||seconds>3600) throw new Error('Invalid signing request');
  const date=now.toISOString().replace(/[:-]|\.\d{3}/g,'');
  const day=date.slice(0,8),scope=day+'/'+region+'/s3/aws4_request';
  const path='/'+[bucket,...key.split('/')].map(enc).join('/');
  const headers=method==='PUT'?(createOnly?'content-type;host;if-none-match':'content-type;host'):'host';
  const params={'X-Amz-Algorithm':'AWS4-HMAC-SHA256','X-Amz-Credential':id+'/'+scope,'X-Amz-Date':date,'X-Amz-Expires':String(seconds),'X-Amz-SignedHeaders':headers};
  if(method==='GET'&&attachmentName) params['response-content-disposition']='attachment; filename="'+attachmentName+'"';
  const query=Object.keys(params).sort().map(k=>enc(k)+'='+enc(params[k])).join('&');
  const canonical=[method,path,query,(method==='PUT'?'content-type:application/pdf\n':'')+'host:'+host.host+'\n'+(method==='PUT'&&createOnly?'if-none-match:*\n':''),headers,'UNSIGNED-PAYLOAD'].join('\n');
  const signing=hmac(hmac(hmac(hmac('AWS4'+secret,day),region),'s3'),'aws4_request');
  const signature=hmac(signing,'AWS4-HMAC-SHA256\n'+date+'\n'+scope+'\n'+hash(canonical)).toString('hex');
  return host.origin+path+'?'+query+'&X-Amz-Signature='+signature;
}
