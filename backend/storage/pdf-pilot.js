// Regras compartilhadas para PDFs da Coritan encaminhados ao Worker.
export function isProxyCoritanAsset(asset){
  if(asset?.provider!=='coritan'||asset.bucket!=='configured-pdf-bucket')return false;
  const sha=String(asset.sha256||'');
  const key=String(asset.object_key||'');
  if(!/^[a-f0-9]{64}$/.test(sha))return false;
  const hybrid=new RegExp('^PDFs/[a-z0-9]+(?:-[a-z0-9]+)*--'+sha+'--[a-f0-9]{32}\\.pdf$');
  return hybrid.test(key)||key==='PDFs/'+sha+'.pdf';
}
export function openProtectedBook(res,bookId){
  res.setHeader('Location','/reader.html?bookId='+encodeURIComponent(String(bookId)));
  res.statusCode=302;
  return res.end();
}
