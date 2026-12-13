import { signS3, validKey, listS3Objects } from './providers/s3.js';

const definitions = Object.freeze({
  backblaze: () => ({
    endpoint: process.env.B2_ENDPOINT, region: process.env.B2_REGION,
    bucket: process.env.B2_BUCKET_NAME, id: process.env.B2_KEY_ID,
    secret: process.env.B2_APPLICATION_KEY,
    expectedHost: 's3.' + process.env.B2_REGION + '.backblazeb2.com'
  }),
  coritan: () => ({
    endpoint: process.env.CORITAN_ENDPOINT, region: process.env.CORITAN_REGION,
    bucket: process.env.CORITAN_BUCKET_NAME, id: process.env.CORITAN_ACCESS_KEY_ID,
    secret: process.env.CORITAN_SECRET_ACCESS_KEY,
    expectedHost: 's3.iad.coritan.com:7337'
  })
});
export function getProvider(name) {
  if (!Object.hasOwn(definitions, name)) throw new Error('Unknown storage provider');
  const config = definitions[name]();
  return Object.freeze({
    name,\n    listObjects: async (token,limit) => { if(name!=='coritan')throw Error('Physical listing is currently enabled for Coritan only'); return listS3Objects(config,token,limit); },
    sign: (method,key,seconds,now,attachmentName,createOnly) => signS3(config,method,key,seconds,now,attachmentName,createOnly),
    async stat(key) {
      const response = await fetch(signS3(config,'HEAD',key),{method:'HEAD',redirect:'error',signal:AbortSignal.timeout(10000)});
      if(response.status===404) return null;
      if(!response.ok) throw new Error('Storage stat failed: '+response.status);
      return {size:response.headers.get('content-length'),etag:response.headers.get('etag')};
    }
  });
}
export { validKey };
