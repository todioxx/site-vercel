import { getProvider, validKey } from './registry.js';

export function pdfReference(value) {
  try {
    const url = new URL(value);
    if (url.origin !== 'https://site-vercel-vert.vercel.app' || url.username || url.password || url.hash || url.pathname !== '/api/pdf-file') return null;
    const key = url.searchParams.get('key');
    const provider = url.searchParams.get('provider') ?? 'backblaze';
    if (!validKey(key || '') || !['backblaze','coritan'].includes(provider)) return null;
    const canonical='https://site-vercel-vert.vercel.app/api/pdf-file?key=PDFs%2F'+key.slice(5)+(provider==='coritan'?'&provider=coritan':'');
    if(value!==canonical)return null;
    return { provider, key };
  } catch { return null; }
}
export async function preparePdf(provider, sha256) {
  const key = 'PDFs/' + String(sha256 || '') + '.pdf';
  if (!validKey(key)) throw new Error('Invalid PDF hash');
  const storage = getProvider(provider);
  const existing = await storage.stat(key);
  return { provider, key, exists: existing !== null, uploadUrl: existing ? null : storage.sign('PUT',key,1800) };
}
export function downloadPdf(provider,key,filename=null) {
  return getProvider(provider).sign('GET',key,3600,new Date(),filename);
}
