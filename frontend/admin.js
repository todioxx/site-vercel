import { api } from '/api-client.js';
const form=document.querySelector('#book-form'), list=document.querySelector('#books'), notice=document.querySelector('#notice');
const say=(message)=>{notice.textContent=message;};
const descriptionInput=form.elements.description;
const descriptionLabel=descriptionInput.closest('label');
const descriptionCounter=document.createElement('small');
descriptionCounter.id='description-count';
descriptionCounter.textContent='(0 caracteres)';
descriptionCounter.style.cssText='font-weight:400;opacity:.7;margin-left:4px';
descriptionLabel.insertBefore(descriptionCounter,descriptionInput);
function updateDescriptionCount(){
  const count=Array.from(descriptionInput.value).length;
  descriptionCounter.textContent='('+count+' '+(count===1?'caractere':'caracteres')+')';
}
descriptionInput.addEventListener('input',updateDescriptionCount);
const pdfInput=form.elements.pdfFile, pagesInput=form.elements.pages, pdfPageStatus=document.querySelector('#pdf-page-status');
const storageLabel=document.createElement('label');
storageLabel.textContent='Local de armazenamento do PDF';
const storage=document.createElement('select');
storage.add(new Option('GitHub — livros','github'));
storage.add(new Option('Blackblaze B2 — privado','b2'));
storage.add(new Option('Coritan — privado','coritan'));
const storageNames={github:'GitHub',b2:'Blackblaze B2',coritan:'Coritan'};
storageLabel.append(storage);
pdfInput.closest('label').after(storageLabel);
function isB2(value){try{return new URL(value).pathname==='/api/pdf-file';}catch{return false;}}
let pdfPageCountPromise=null;
const reservationTokens=new Map();
function reservationToken(hash){
  if(!reservationTokens.has(hash)){
    const key='storage-reservation:'+hash;
    let token;
    try{token=sessionStorage.getItem(key);}catch{}
    if(!/^[a-f0-9-]{36}$/.test(token||''))token=crypto.randomUUID();
    try{sessionStorage.setItem(key,token);}catch{}
    reservationTokens.set(hash,token);
  }
  return reservationTokens.get(hash);
}
async function githubUploadBody(file,kind,id){const sha256=await digestHex('SHA-256',await file.arrayBuffer());return {assetType:kind,sha256,bookId:id||'',reservationToken:reservationToken(sha256)};}
const MAX_GITHUB_PDF_BYTES=50*1000*1000,MAX_PRIVATE_PDF_BYTES=120*1024*1024;
const validationStatus=document.createElement('p');
validationStatus.setAttribute('role','status');
pdfPageStatus.after(validationStatus);
function checkPdfSize(file,destination=storage.value){const limit=destination==='github'?MAX_GITHUB_PDF_BYTES:MAX_PRIVATE_PDF_BYTES;const label=destination==='github'?'50 MB':'120 MiB';if(file.size>limit)throw new Error('PDF acima do limite preventivo de '+label+'. Comprima o arquivo antes de enviar.');}
async function blobHash(bytes){const prefix=new TextEncoder().encode('blob '+bytes.length+'\\0'.replace('\\0','\0'));const joined=new Uint8Array(prefix.length+bytes.length);joined.set(prefix);joined.set(bytes,prefix.length);return digestHex('SHA-1',joined);}
async function findAsset(file,kind,books,id){
  const repo=kind==='pdf'?'todioxx/livros':'todioxx/assets-site';
  const folder=kind==='pdf'?'PDFs/':'book-covers/';
  const field=kind==='pdf'?'downloadUrl':'coverUrl';
  const authorization=await api('/api/admin/github-upload-token',{method:'POST',body:await githubUploadBody(file,kind,id)});
  if(!authorization?.token||authorization.repository!==repo)throw new Error('Autorização de arquivo inválida.');
  const response=await fetch('https://api.github.com/repos/'+repo+'/git/trees/main?recursive=1',{headers:{Authorization:'Bearer '+authorization.token,Accept:'application/vnd.github+json'},signal:AbortSignal.timeout(30000)});
  const tree=await response.json();if(!response.ok||tree.truncated||!Array.isArray(tree.tree))throw new Error('Não foi possível verificar duplicidades de '+kind+'. Nenhum envio iniciado.');
  const sha=await blobHash(new Uint8Array(await file.arrayBuffer()));
  const matches=tree.tree.filter(x=>x.type==='blob'&&x.path.startsWith(folder)&&x.sha===sha&&x.size===file.size);
  const urls=matches.map(x=>'https://raw.githubusercontent.com/'+repo+'/main/'+gitPath(x.path));
  const used=books.find(b=>String(b.id)!==String(id)&&urls.includes(b[field]));
  if(used)throw new Error('Arquivo '+kind+' já vinculado a '+used.title+'. Nenhum envio iniciado.');
  return matches.length?{path:matches[0].path,url:urls[0],filename:matches[0].path.split('/').pop(),reused:true}:null;
}
async function validateImage(file){await inspectCover(file);const url=URL.createObjectURL(file);try{const img=new Image();img.src=url;await img.decode();if(!img.naturalWidth||!img.naturalHeight)throw new Error('Dimensões inválidas.');return img.naturalWidth+' × '+img.naturalHeight;}finally{URL.revokeObjectURL(url);}}

const MAX_COVER_BYTES=2.5*1024*1024, COVER_CACHE_KEY='todiox.uploaded-covers.assets-site.v2';
const uploadedCoverCache=new Map();
try{
  const saved=JSON.parse(localStorage.getItem(COVER_CACHE_KEY)||'{}');
  for(const [key,value] of Object.entries(saved)){
    if(value&&typeof value.url==='string'&&typeof value.path==='string')uploadedCoverCache.set(key,value);
  }
}catch{}

function rememberCover(key,value){
  uploadedCoverCache.set(key,value);
  while(uploadedCoverCache.size>30)uploadedCoverCache.delete(uploadedCoverCache.keys().next().value);
  try{localStorage.setItem(COVER_CACHE_KEY,JSON.stringify(Object.fromEntries(uploadedCoverCache)));}catch{}
}

async function digestHex(algorithm,bytes){
  if(!crypto.subtle)throw new Error('Este navegador não oferece a validação criptográfica necessária para enviar a capa.');
  const digest=await crypto.subtle.digest(algorithm,bytes);
  return [...new Uint8Array(digest)].map(byte=>byte.toString(16).padStart(2,'0')).join('');
}

async function inspectCover(file){
  if(file.size>MAX_COVER_BYTES)throw new Error('A capa deve ter no máximo 2,5 MB.');
  if(file.size<12)throw new Error('A imagem selecionada está vazia ou é inválida.');
  const bytes=new Uint8Array(await file.arrayBuffer());
  const starts=(signature)=>signature.every((byte,index)=>bytes[index]===byte);
  let extension='';
  if(starts([0xff,0xd8,0xff]))extension='jpg';
  else if(starts([137,80,78,71,13,10,26,10]))extension='png';
  else if(bytes[0]===82&&bytes[1]===73&&bytes[2]===70&&bytes[3]===70&&bytes[8]===87&&bytes[9]===69&&bytes[10]===66&&bytes[11]===80)extension='webp';
  else if(['GIF87a','GIF89a'].includes(String.fromCharCode(...bytes.subarray(0,6))))extension='gif';
  if(!extension)throw new Error('O conteúdo não corresponde a uma imagem JPG, PNG, WEBP ou GIF válida.');
  return {bytes,extension};
}

function gitPath(path){return path.split('/').map(encodeURIComponent).join('/');}
function rawCoverUrl(path){return 'https://raw.githubusercontent.com/todioxx/assets-site/main/'+gitPath(path);}

async function inspectExistingCover(token,path,expectedSha,size){
  const response=await fetch('https://api.github.com/repos/todioxx/assets-site/contents/'+gitPath(path)+'?ref=main',{
    headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'}
  });
  if(response.status===404)return {exists:false};
  const data=await response.json().catch(()=>({}));
  if(!response.ok){
    if(response.status===401||response.status===403)throw new Error('O GitHub recusou a autorização para confirmar o envio da capa. Tente solicitar uma nova autorização.');
    throw new Error('Não foi possível confirmar se a capa já chegou ao GitHub. A tentativa foi preservada para evitar uma cópia duplicada.');
  }
  return {exists:true,matches:data.size===size&&data.sha===expectedSha};
}

function coverTitleSlug(title){
  const slug=String(title||'livro').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,80).replace(/-+$/,'');
  return slug||'livro';
}

async function uploadCoverDirect(file,title,id){
  const {bytes,extension}=await inspectCover(file);
  const sha256=await digestHex('SHA-256',bytes);
  const slug=coverTitleSlug(title);
  const key=slug+'-'+sha256+'.'+extension;
  const cached=uploadedCoverCache.get(key);
  if(cached?.state==='uploaded')return cached;
  say('Preparando autorização segura para o GitHub…');
  const authorization=await api('/api/admin/github-upload-token',{method:'POST',body:await githubUploadBody(file,'cover',id)});
  if(!authorization?.token||authorization.repository!=='todioxx/assets-site')throw new Error('A autorização temporária não corresponde ao repositório de capas esperado.');

  const prefix=new TextEncoder().encode('blob '+bytes.length+'\0');
  const gitBytes=new Uint8Array(prefix.length+bytes.length);
  gitBytes.set(prefix);gitBytes.set(bytes,prefix.length);
  const expectedBlobSha=await digestHex('SHA-1',gitBytes);
  const path='book-covers/'+slug+'-'+sha256.slice(0,10)+'.'+extension;
  const existing=await inspectExistingCover(authorization.token,path,expectedBlobSha,bytes.length);
  if(existing.exists){
    if(!existing.matches)throw new Error('Já existe um arquivo com esse identificador, mas o conteúdo não corresponde. Nenhum arquivo foi sobrescrito.');
    const uploaded={path,url:rawCoverUrl(path),state:'uploaded'};rememberCover(key,uploaded);return uploaded;
  }

  const headers={Authorization:'Bearer '+authorization.token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','Content-Type':'application/json'};
  const contentBase64=await fileToBase64(file);
  say('Enviando capa diretamente para todioxx/assets-site…');
  let response;
  try{
    response=await fetch('https://api.github.com/repos/todioxx/assets-site/contents/'+gitPath(path),{
      method:'PUT',headers,
      body:JSON.stringify({message:'Adicionar capa de livro',content:contentBase64,branch:'main'})
    });
  }catch{
    throw new Error('Não foi possível confirmar a resposta do GitHub. A capa usa um caminho determinístico; tente salvar novamente para verificar o resultado sem criar uma cópia duplicada.');
  }
  const result=await response.json().catch(()=>({}));
  if(response.ok){
    if(result.content?.path!==path||result.content?.sha!==expectedBlobSha){
      throw new Error('O GitHub respondeu, mas não foi possível validar o arquivo enviado.');
    }
    const uploaded={path,url:rawCoverUrl(path),state:'uploaded'};rememberCover(key,uploaded);return uploaded;
  }
  if(response.status===401||response.status===403)throw new Error('O GitHub recusou a autorização temporária. Confira o acesso do GitHub App ao assets-site.');
  if(response.status===409||response.status===422){
    const afterConflict=await inspectExistingCover(authorization.token,path,expectedBlobSha,bytes.length);
    if(afterConflict.exists&&afterConflict.matches){
      const uploaded={path,url:rawCoverUrl(path),state:'uploaded'};rememberCover(key,uploaded);return uploaded;
    }
    throw new Error('O GitHub encontrou um conflito no envio da capa. Nenhum arquivo existente foi sobrescrito; tente novamente.');
  }
  throw new Error(result.message||'O GitHub não aceitou o envio da capa. Tente novamente.');
}

async function countPdfPages(file){
  if(!file)return null;
  checkPdfSize(file,storage.value);
  if(file.size<5)throw new Error('O arquivo PDF está vazio ou inválido.');
  const signature=new Uint8Array(await file.slice(0,5).arrayBuffer());
  if(String.fromCharCode(...signature)!=='%PDF-')throw new Error('O arquivo selecionado não parece ser um PDF válido.');
  const pdfjs=await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
  const bytes=await file.arrayBuffer();
  const task=pdfjs.getDocument({data:bytes});
  task.onPassword=()=>{task.destroy().catch(()=>{});};
  try{const doc=await task.promise;if(!doc.numPages)throw new Error('PDF sem páginas.');return doc.numPages;}finally{await task.destroy();}
}
pdfInput.addEventListener('change',()=>{
  const file=pdfInput.files[0];
  pdfPageCountPromise=null;
  if(!file){pdfPageStatus.textContent='';return;}
  pagesInput.value='';
  pdfPageStatus.textContent='Contando páginas do PDF…';
  pdfPageCountPromise=countPdfPages(file).then(total=>{
    pagesInput.value=String(total);
    pdfPageStatus.textContent=total+' página(s) identificada(s). Você pode ajustar esse número se necessário.';
    return total;
  }).catch(error=>{
    pdfPageStatus.textContent='PDF não aprovado: '+error.message;
    throw error;
  });
  pdfPageCountPromise.catch(()=>{});
});
function reset(){form.reset();storage.value='github';form.elements.id.value='';form.elements.genre.value='Outros';form.elements.sortOrder.value='0';pdfPageCountPromise=null;pdfPageStatus.textContent='';updateDescriptionCount();}
function edit(book){storage.value=isB2(book.downloadUrl)?(new URL(book.downloadUrl).searchParams.get('provider')==='coritan'?'coritan':'b2'):'github';for(const key of ['id','title','author','genre','year','pages','sortOrder','description','coverUrl','downloadUrl'])form.elements[key].value=book[key]??'';form.elements.published.value=String(book.published!==false);updateDescriptionCount();form.scrollIntoView({behavior:'smooth'});}
function fileToBase64(file){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]||'');reader.onerror=()=>reject(new Error('Não foi possível ler o arquivo.'));reader.readAsDataURL(file);});}
async function inspectExistingPdf(token,path,expectedSha,size){
  const response=await fetch('https://api.github.com/repos/todioxx/livros/contents/'+path.split('/').map(encodeURIComponent).join('/')+'?ref=main',{
    headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'}
  });
  if(response.status===404)return {exists:false};
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error('Não foi possível confirmar se o PDF já foi enviado. A tentativa foi interrompida para evitar duplicação.');
  return {exists:true,matches:data.size===size&&data.sha===expectedSha};
}
let pdfUploadActive=false, pdfUploadRequest=null, pdfUploadCancelled=false, pdfReservation=null;
const pdfProgress=document.createElement('div');
pdfProgress.hidden=true;
const pdfMeter=document.createElement('progress');
pdfMeter.max=100;pdfMeter.style.width='100%';
const pdfDetail=document.createElement('p');
pdfDetail.setAttribute('role','status');
const pdfCancel=document.createElement('button');
pdfCancel.type='button';pdfCancel.className='secondary';pdfCancel.textContent='Cancelar envio do PDF';
pdfCancel.onclick=async()=>{
  pdfUploadCancelled=true;pdfUploadRequest?.abort();pdfCancel.disabled=true;pdfDetail.textContent='Cancelando envio e liberando reserva…';
  const pending=pdfReservation;
  if(pending){try{const result=await api('/api/pdf-file',{method:'POST',body:{cancel:true,sha256:pending.sha256,reservationToken:pending.token}});pdfDetail.textContent=result.message||'Envio cancelado.';pdfReservation=null;}catch(error){pdfDetail.textContent='Transferência interrompida, mas não foi possível liberar a reserva: '+error.message;}}
  else pdfDetail.textContent='Transferência interrompida. Nenhuma reserva foi criada nesta etapa.';
};
pdfProgress.append(pdfMeter,pdfDetail,pdfCancel);
pdfPageStatus.after(pdfProgress);
function pdfPut(url,headers,body,provider='GitHub'){
  return new Promise((resolve,reject)=>{
    const xhr=new XMLHttpRequest();pdfUploadRequest=xhr;
    xhr.open('PUT',url);xhr.timeout=30*60*1000;
    for(const [key,value] of Object.entries(headers))xhr.setRequestHeader(key,value);
    const started=performance.now();
    xhr.upload.onprogress=e=>{
      if(!e.lengthComputable)return;
      const speed=e.loaded/Math.max(1,(performance.now()-started)/1000);
      const percent=Math.min(100,Math.floor(e.loaded/e.total*100));
      pdfMeter.value=percent;
      pdfDetail.textContent=percent+'% · '+(speed/1e6).toFixed(2)+' MB/s · '+Math.ceil((e.total-e.loaded)/Math.max(1,speed))+' s restantes';
    };
    xhr.upload.onload=()=>{pdfMeter.value=100;pdfDetail.textContent='Transferência concluída. Aguardando processamento de '+provider+'…';};
    xhr.onload=()=>{let result={};try{result=JSON.parse(xhr.responseText);}catch{}resolve({status:xhr.status,ok:xhr.status>=200&&xhr.status<300,result});};
    xhr.onerror=()=>reject(new Error('Falha de rede durante o envio.'));
    xhr.ontimeout=()=>reject(new Error('Tempo limite de envio atingido.'));
    xhr.onabort=()=>reject(new Error('Envio cancelado.'));
    xhr.onloadend=()=>{if(pdfUploadRequest===xhr)pdfUploadRequest=null;};
    if(pdfUploadCancelled){reject(new Error('Envio cancelado.'));return;}
    xhr.send(body);
  });
}
async function uploadPrivatePdf(file,books,id,destination,title){
  const provider=destination==='b2'?'backblaze':'coritan';
  const name=storageNames[destination];
  const sha256=await digestHex('SHA-256',await file.arrayBuffer());
  const token=reservationToken(sha256);pdfReservation={sha256,token};
  const key='PDFs/'+sha256+'.pdf';
  let finalKey=key;
  if(books.some(b=>String(b.id)!==String(id)&&isB2(b.downloadUrl)&&new URL(b.downloadUrl).searchParams.get('key')===key))throw new Error('PDF já vinculado a outro livro.');
  say('Preparando envio ao '+name+'…');
  const auth=await api('/api/pdf-file',{method:'POST',body:{sha256,provider,bookId:id||'',reservationToken:token,title}});
  if(auth.key!==key||auth.provider!==provider)throw new Error('Autorização de armazenamento inválida.');
  if(pdfUploadCancelled)throw new Error('Envio cancelado.');
  if(!auth.exists){
    const response=await pdfPut(auth.uploadUrl,{'Content-Type':'application/pdf'},file,name);
    if(!response.ok)throw new Error(name+' recusou o envio: HTTP '+response.status);
    const verified=await api('/api/pdf-file',{method:'POST',body:{sha256,provider,bookId:id||'',reservationToken:token,title,finalize:true}});
    if(!verified.exists||!new RegExp('^PDFs/[a-z0-9]+(?:-[a-z0-9]+)*--'+sha256+'--[a-f0-9]{32}[.]pdf$').test(verified.key)||verified.provider!==provider)throw new Error('PDF não confirmado no '+name+'.');
    finalKey=verified.key;
  }
  const url='https://site-vercel-vert.vercel.app/api/pdf-file?key='+encodeURIComponent(finalKey)+(provider==='coritan'?'&provider=coritan':'');
  return {url,filename:finalKey.split('/').pop(),reused:auth.exists};
}
async function uploadPdfDirect(file,id){
  checkPdfSize(file);
  if(file.size<5)throw new Error('O arquivo PDF está vazio ou inválido.');
  const bytes=new Uint8Array(await file.arrayBuffer());
  if(String.fromCharCode(...bytes.subarray(0,5))!=='%PDF-')throw new Error('O arquivo selecionado não parece ser um PDF válido.');
  const gitPrefix=new TextEncoder().encode('blob '+bytes.length+'\0');
  const gitBytes=new Uint8Array(gitPrefix.length+bytes.length);
  gitBytes.set(gitPrefix);gitBytes.set(bytes,gitPrefix.length);
  const expectedBlobSha=await digestHex('SHA-1',gitBytes);
  say('Preparando autorização segura para o GitHub…');
  const uploadAuthBody=await githubUploadBody(file,'pdf',id);pdfReservation={sha256:uploadAuthBody.sha256,token:uploadAuthBody.reservationToken};
  const authorization=await api('/api/admin/github-upload-token',{method:'POST',body:uploadAuthBody});
  if(!authorization?.token||authorization.repository!=='todioxx/livros')throw new Error('A autorização temporária não corresponde ao repositório de PDFs esperado.');
  const contentBase64=await fileToBase64(file);
  const retryKey='pending-pdf:'+expectedBlobSha;
  let pendingName=sessionStorage.getItem(retryKey);
  if(!/^\d{13}\.pdf$/.test(pendingName||''))pendingName=null;
  say('Enviando PDF diretamente ao GitHub…');
  const headers={Authorization:'Bearer '+authorization.token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','Content-Type':'application/json'};
  for(let attempt=1;attempt<=3;attempt++){
    if(pdfUploadCancelled)throw new Error('Envio cancelado.');
    const filename=pendingName||Array.from(crypto.getRandomValues(new Uint8Array(13)),n=>String(n%10)).join('')+'.pdf';
    const isRetry=Boolean(pendingName);
    pendingName=null;
    const path='PDFs/'+filename;
    const existing=await inspectExistingPdf(authorization.token,path,expectedBlobSha,bytes.length);
    if(existing.exists){
      if(isRetry&&existing.matches){
        const url='https://raw.githubusercontent.com/todioxx/livros/main/'+path.split('/').map(encodeURIComponent).join('/');
        return {url,path,filename,reused:true};
      }
      continue;
    }
    sessionStorage.setItem(retryKey,filename);
    let response;
    try{
      response=await pdfPut('https://api.github.com/repos/todioxx/livros/contents/'+gitPath(path),headers,JSON.stringify({message:'Adicionar PDF: '+filename,content:contentBase64,branch:'main'}));
    }catch(error){
      if(pdfUploadCancelled)throw new Error('Envio cancelado. O próximo envio verificará se o arquivo chegou ao GitHub.');
      const afterNetworkError=await inspectExistingPdf(authorization.token,path,expectedBlobSha,bytes.length);
      if(afterNetworkError.exists&&afterNetworkError.matches){
        const url='https://raw.githubusercontent.com/todioxx/livros/main/'+path.split('/').map(encodeURIComponent).join('/');
        return {url,path,filename,reused:true};
      }
      throw new Error('Não foi possível confirmar a resposta do GitHub. Tente salvar novamente; o sistema verificará o PDF antes de criar outro arquivo.');
    }
    const result=response.result;
    if(response.ok&&result.content?.path===path){
      const url=result.content.download_url||'https://raw.githubusercontent.com/todioxx/livros/main/'+path.split('/').map(encodeURIComponent).join('/');
      return {url,path,filename,reused:false};
    }
    if(response.status===409||response.status===422){
      const conflict=await inspectExistingPdf(authorization.token,path,expectedBlobSha,bytes.length);
      if(conflict.exists&&conflict.matches)return {url:'https://raw.githubusercontent.com/todioxx/livros/main/'+gitPath(path),path,filename,reused:true};
      if(conflict.exists){sessionStorage.removeItem(retryKey);continue;}
      throw new Error('GitHub HTTP '+response.status+': '+(result.message||'Envio rejeitado')+(Array.isArray(result.errors)?' — '+JSON.stringify(result.errors):'')+' . Nenhuma nova tentativa automática.');
    }
    throw new Error(response.status===401||response.status===403?'O GitHub recusou a autorização. Confira a instalação do GitHub App e tente novamente.':result.message||'Não foi possível enviar o PDF ao GitHub.');
  }
  throw new Error('Não foi possível encontrar um nome seguro para o PDF sem sobrescrever outro arquivo.');
}
const bookSearch=document.querySelector('#book-search'), genreFilter=document.querySelector('#book-genre-filter'), bookResults=document.querySelector('#books-results');
let catalogBooks=[];

function normalizeText(value){return String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR').trim();}

function coverImageUrl(value){
  if(value&&typeof value==='object'&&!Array.isArray(value)){
    value=typeof value.url==='string'?value.url:typeof value.id==='string'?value.id:'';
  }
  if(typeof value!=='string')return '';
  value=value.trim();
  if(!value)return '';

  const wix=value.match(/^wix:image:\/\/v1\/([A-Za-z0-9._~-]+)(?:\/[^#]*)?(?:#.*)?$/i);
  if(wix)return 'https://static.wixstatic.com/media/'+encodeURIComponent(wix[1]);
  if(/^wix:image:\/\//i.test(value))return '';

  if(/^https:\/\//i.test(value)){
    try{
      const url=new URL(value);
      if(url.protocol!=='https:'||!url.hostname||url.username||url.password)return '';
      return value;
    }catch{return '';}
  }

  if(/^[A-Za-z0-9][A-Za-z0-9._~-]{0,255}$/.test(value))
    return 'https://static.wixstatic.com/media/'+encodeURIComponent(value);
  return '';
}

function refreshGenreOptions(){
  const selected=genreFilter.value;
  const genres=[...new Set(catalogBooks.map(book=>String(book.genre||'Outros').trim()||'Outros'))]
    .sort((a,b)=>a.localeCompare(b,'pt-BR',{sensitivity:'base'}));
  genreFilter.replaceChildren(new Option('Todos os gêneros',''));
  genres.forEach(genre=>genreFilter.add(new Option(genre,genre)));
  if(genres.includes(selected))genreFilter.value=selected;
}

function renderBooks(){
  const query=normalizeText(bookSearch.value), selectedGenre=genreFilter.value;
  const visibleBooks=catalogBooks.filter(book=>{
    const matchesText=!query||normalizeText(book.title+' '+book.author).includes(query);
    const matchesGenre=!selectedGenre||(String(book.genre||'Outros').trim()||'Outros')===selectedGenre;
    return matchesText&&matchesGenre;
  });
  list.replaceChildren();
  list.setAttribute('aria-busy','false');
  if(!visibleBooks.length){
    list.textContent=catalogBooks.length?'Nenhum livro encontrado com esses filtros.':'Nenhum livro cadastrado.';
  }
  bookResults.textContent=catalogBooks.length
    ?visibleBooks.length+' de '+catalogBooks.length+(catalogBooks.length===1?' livro':' livros')
    :'';

  visibleBooks.forEach(book=>{
    const item=document.createElement('div');
    item.className='admin-book-item';
    const card=document.createElement('button');
    card.type='button';
    card.className='card admin-book-card';
    card.setAttribute('aria-label','Editar '+book.title+(book.author?' — '+book.author:''));
    card.onclick=()=>edit(book);
    const coverUrl=coverImageUrl(book.coverUrl);
    if(coverUrl){
      const cover=document.createElement('img');
      cover.src=coverUrl;
      cover.alt='Capa de '+book.title;
      cover.loading='lazy';
      cover.decoding='async';
      cover.onerror=()=>cover.remove();
      card.append(cover);
    }
    const title=document.createElement('b');
    title.textContent=book.title||'Sem título';
    const author=document.createElement('span');
    author.textContent=book.author||'';
    card.append(title,author);

    const meta=document.createElement('p');
    meta.className='admin-book-meta';
    meta.textContent=(book.genre||'Outros')+' · '+(book.published?'Publicado':'Oculto');
    const actions=document.createElement('div');
    actions.className='admin-actions';
    const editButton=document.createElement('button');
    editButton.type='button';
    editButton.className='secondary';
    editButton.textContent='Editar';
    editButton.onclick=()=>edit(book);
    const deleteButton=document.createElement('button');
    deleteButton.type='button';
    deleteButton.className='secondary danger';
    deleteButton.textContent='Excluir';
    deleteButton.onclick=async()=>{
      if(!confirm('Excluir “'+book.title+'”? Os favoritos associados a este livro também serão removidos.'))return;
      try{
        const result=await api('/api/admin/books',{method:'DELETE',body:{id:book.id}});
        const removed=(result.cleanup||[]).filter(x=>x.state==='physically_deleted').length;
        const pending=(result.cleanup||[]).filter(x=>x.state==='cleanup_pending'||x.state==='queued_for_review').length;
        const shared=(result.cleanup||[]).filter(x=>x.state==='shared_preserved').length;
        say('Livro excluído do catálogo. Arquivos apagados: '+removed+'. Pendentes de revisão: '+pending+'. Compartilhados preservados: '+shared+'.');
        await load();
      }catch(error){say(error.message);}
    };
    actions.append(editButton,deleteButton);
    item.append(card,meta,actions);
    list.append(item);
  });
}

bookSearch.addEventListener('input',renderBooks);
genreFilter.addEventListener('change',renderBooks);

async function load(){
  try{
    const {books}=await api('/api/admin/books');
    catalogBooks=Array.isArray(books)?books:[];
    refreshGenreOptions();
    renderBooks();
  }catch(error){
    list.textContent='';
    list.setAttribute('aria-busy','false');
    bookResults.textContent='';
    say(error.message);
    if(error.message.includes('administrador'))location.replace('/');
  }
}
form.onsubmit=async e=>{
  e.preventDefault();
  if(pdfUploadActive)return;
  const data=Object.fromEntries(new FormData(form));
  delete data.coverFile;delete data.pdfFile;
  data.published=data.published==='true';data.sortOrder=Number(data.sortOrder||0);
  const isEditing=Boolean(data.id);const destination=storage.value;storage.disabled=true;
  let uploadedCover=null,uploadedPdf=null;
  pdfUploadActive=true;pdfUploadCancelled=false;
  const submitButtons=[...form.querySelectorAll('button[type=submit],input[type=submit]')];
  submitButtons.forEach(b=>b.disabled=true);
  try{
    const pdfFile=form.elements.pdfFile.files[0];
    const coverFile=form.elements.coverFile.files[0];
    validationStatus.textContent='Validando cadastro, capa e PDF antes de enviar…';
    if(!String(data.title||'').trim()||!String(data.author||'').trim())throw new Error('Informe título e autor.');
    if(!coverFile&&!String(data.coverUrl||'').trim())throw new Error('Informe uma capa.');
    if(!pdfFile&&!String(data.downloadUrl||'').trim())throw new Error('Informe um PDF.');
    if(pdfFile){checkPdfSize(pdfFile,destination);data.pages=String(await countPdfPages(pdfFile));pagesInput.value=data.pages;}
    const dimensions=coverFile?await validateImage(coverFile):'';
    const {books}=await api('/api/admin/books');
    if(!Array.isArray(books))throw new Error('Não foi possível verificar o catálogo.');
    const existingPdf=pdfFile&&destination==='github'?await findAsset(pdfFile,'pdf',books,data.id):null;
    const existingCover=coverFile?await findAsset(coverFile,'cover',books,data.id):null;
    for(const field of ['coverUrl','downloadUrl']){if((field==='coverUrl'?coverFile:pdfFile))continue;if(books.some(b=>String(b.id)!==String(data.id)&&b[field]===data[field]))throw new Error('Endereço já vinculado a outro livro.');}
    validationStatus.textContent='Validação aprovada. '+(dimensions?'Capa '+dimensions+'. ':'')+(pdfFile?data.pages+' páginas. ':'')+'Enviando PDF antes da capa.';
    if(pdfFile){
      pdfProgress.hidden=false;pdfMeter.value=0;pdfCancel.disabled=false;pdfDetail.textContent='Preparando PDF…';
      uploadedPdf=destination!=='github'?await uploadPrivatePdf(pdfFile,books,data.id,destination,data.title):existingPdf||await uploadPdfDirect(pdfFile,data.id);
      pdfCancel.disabled=true;pdfDetail.textContent='PDF confirmado no '+storageNames[destination]+'.';
      data.downloadUrl=uploadedPdf.url;
      form.elements.downloadUrl.value=uploadedPdf.url;
    }
    if(coverFile){
      uploadedCover=existingCover||await uploadCoverDirect(coverFile,data.title,data.id);
      data.coverUrl=uploadedCover.url;form.elements.coverUrl.value=uploadedCover.url;
    }
    say('Salvando livro…');
    await api('/api/admin/books',{method:isEditing?'PATCH':'POST',body:data});
    if(uploadedPdf&&pdfReservation){
      try{await api('/api/pdf-file',{method:'POST',body:{cancel:true,sha256:pdfReservation.sha256,reservationToken:pdfReservation.token}});}
      catch(error){console.warn('PDF reservation release deferred to expiry:',error);}
    }
    if(uploadedPdf){pdfReservation=null;
      for(let i=sessionStorage.length-1;i>=0;i--){
        const key=sessionStorage.key(i);
        if(key?.startsWith('pending-pdf:')&&sessionStorage.getItem(key)===uploadedPdf.filename)sessionStorage.removeItem(key);
      }
    }
    validationStatus.textContent='Arquivos vinculados ao cadastro.';
    say('Livro salvo com sucesso.');
    if(isEditing){
      pdfInput.value='';form.elements.coverFile.value='';pdfPageCountPromise=null;pdfPageStatus.textContent='';
    }else reset();
    await load();
  }catch(error){
    validationStatus.textContent='Operação interrompida. '+error.message;
    if(uploadedCover||uploadedPdf){
      const sent=[];
      if(uploadedCover)sent.push('capa');
      if(uploadedPdf)sent.push(uploadedPdf.reused?'PDF já existente':'PDF');
      say('O envio de '+sent.join(' e ')+' ao armazenamento escolhido foi concluído, mas o cadastro não foi salvo: '+error.message+' Tente novamente com os mesmos arquivos; o sistema verifica os hashes no destino e reutiliza arquivos sem vínculo. Nenhum arquivo é excluído automaticamente.');
    }else say(error.message);
  }finally{
    pdfUploadActive=false;storage.disabled=false;pdfCancel.disabled=true;if(!pdfUploadCancelled)pdfReservation=null;submitButtons.forEach(b=>b.disabled=false);
  }
};
document.querySelector('#clear').onclick=reset;
load();
).test(verified.key)||verified.provider!==provider)throw new Error('PDF não confirmado no '+name+'.');
    finalKey=verified.key;
  }
  const url='https://site-vercel-vert.vercel.app/api/pdf-file?key='+encodeURIComponent(finalKey)+(provider==='coritan'?'&provider=coritan':'');
  return {url,filename:finalKey.split('/').pop(),reused:auth.exists};
}
async function uploadPdfDirect(file,id){
  checkPdfSize(file);
  if(file.size<5)throw new Error('O arquivo PDF está vazio ou inválido.');
  const bytes=new Uint8Array(await file.arrayBuffer());
  if(String.fromCharCode(...bytes.subarray(0,5))!=='%PDF-')throw new Error('O arquivo selecionado não parece ser um PDF válido.');
  const gitPrefix=new TextEncoder().encode('blob '+bytes.length+'\0');
  const gitBytes=new Uint8Array(gitPrefix.length+bytes.length);
  gitBytes.set(gitPrefix);gitBytes.set(bytes,gitPrefix.length);
  const expectedBlobSha=await digestHex('SHA-1',gitBytes);
  say('Preparando autorização segura para o GitHub…');
  const uploadAuthBody=await githubUploadBody(file,'pdf',id);pdfReservation={sha256:uploadAuthBody.sha256,token:uploadAuthBody.reservationToken};
  const authorization=await api('/api/admin/github-upload-token',{method:'POST',body:uploadAuthBody});
  if(!authorization?.token||authorization.repository!=='todioxx/livros')throw new Error('A autorização temporária não corresponde ao repositório de PDFs esperado.');
  const contentBase64=await fileToBase64(file);
  const retryKey='pending-pdf:'+expectedBlobSha;
  let pendingName=sessionStorage.getItem(retryKey);
  if(!/^\d{13}\.pdf$/.test(pendingName||''))pendingName=null;
  say('Enviando PDF diretamente ao GitHub…');
  const headers={Authorization:'Bearer '+authorization.token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','Content-Type':'application/json'};
  for(let attempt=1;attempt<=3;attempt++){
    if(pdfUploadCancelled)throw new Error('Envio cancelado.');
    const filename=pendingName||Array.from(crypto.getRandomValues(new Uint8Array(13)),n=>String(n%10)).join('')+'.pdf';
    const isRetry=Boolean(pendingName);
    pendingName=null;
    const path='PDFs/'+filename;
    const existing=await inspectExistingPdf(authorization.token,path,expectedBlobSha,bytes.length);
    if(existing.exists){
      if(isRetry&&existing.matches){
        const url='https://raw.githubusercontent.com/todioxx/livros/main/'+path.split('/').map(encodeURIComponent).join('/');
        return {url,path,filename,reused:true};
      }
      continue;
    }
    sessionStorage.setItem(retryKey,filename);
    let response;
    try{
      response=await pdfPut('https://api.github.com/repos/todioxx/livros/contents/'+gitPath(path),headers,JSON.stringify({message:'Adicionar PDF: '+filename,content:contentBase64,branch:'main'}));
    }catch(error){
      if(pdfUploadCancelled)throw new Error('Envio cancelado. O próximo envio verificará se o arquivo chegou ao GitHub.');
      const afterNetworkError=await inspectExistingPdf(authorization.token,path,expectedBlobSha,bytes.length);
      if(afterNetworkError.exists&&afterNetworkError.matches){
        const url='https://raw.githubusercontent.com/todioxx/livros/main/'+path.split('/').map(encodeURIComponent).join('/');
        return {url,path,filename,reused:true};
      }
      throw new Error('Não foi possível confirmar a resposta do GitHub. Tente salvar novamente; o sistema verificará o PDF antes de criar outro arquivo.');
    }
    const result=response.result;
    if(response.ok&&result.content?.path===path){
      const url=result.content.download_url||'https://raw.githubusercontent.com/todioxx/livros/main/'+path.split('/').map(encodeURIComponent).join('/');
      return {url,path,filename,reused:false};
    }
    if(response.status===409||response.status===422){
      const conflict=await inspectExistingPdf(authorization.token,path,expectedBlobSha,bytes.length);
      if(conflict.exists&&conflict.matches)return {url:'https://raw.githubusercontent.com/todioxx/livros/main/'+gitPath(path),path,filename,reused:true};
      if(conflict.exists){sessionStorage.removeItem(retryKey);continue;}
      throw new Error('GitHub HTTP '+response.status+': '+(result.message||'Envio rejeitado')+(Array.isArray(result.errors)?' — '+JSON.stringify(result.errors):'')+' . Nenhuma nova tentativa automática.');
    }
    throw new Error(response.status===401||response.status===403?'O GitHub recusou a autorização. Confira a instalação do GitHub App e tente novamente.':result.message||'Não foi possível enviar o PDF ao GitHub.');
  }
  throw new Error('Não foi possível encontrar um nome seguro para o PDF sem sobrescrever outro arquivo.');
}
const bookSearch=document.querySelector('#book-search'), genreFilter=document.querySelector('#book-genre-filter'), bookResults=document.querySelector('#books-results');
let catalogBooks=[];

function normalizeText(value){return String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR').trim();}

function coverImageUrl(value){
  if(value&&typeof value==='object'&&!Array.isArray(value)){
    value=typeof value.url==='string'?value.url:typeof value.id==='string'?value.id:'';
  }
  if(typeof value!=='string')return '';
  value=value.trim();
  if(!value)return '';

  const wix=value.match(/^wix:image:\/\/v1\/([A-Za-z0-9._~-]+)(?:\/[^#]*)?(?:#.*)?$/i);
  if(wix)return 'https://static.wixstatic.com/media/'+encodeURIComponent(wix[1]);
  if(/^wix:image:\/\//i.test(value))return '';

  if(/^https:\/\//i.test(value)){
    try{
      const url=new URL(value);
      if(url.protocol!=='https:'||!url.hostname||url.username||url.password)return '';
      return value;
    }catch{return '';}
  }

  if(/^[A-Za-z0-9][A-Za-z0-9._~-]{0,255}$/.test(value))
    return 'https://static.wixstatic.com/media/'+encodeURIComponent(value);
  return '';
}

function refreshGenreOptions(){
  const selected=genreFilter.value;
  const genres=[...new Set(catalogBooks.map(book=>String(book.genre||'Outros').trim()||'Outros'))]
    .sort((a,b)=>a.localeCompare(b,'pt-BR',{sensitivity:'base'}));
  genreFilter.replaceChildren(new Option('Todos os gêneros',''));
  genres.forEach(genre=>genreFilter.add(new Option(genre,genre)));
  if(genres.includes(selected))genreFilter.value=selected;
}

function renderBooks(){
  const query=normalizeText(bookSearch.value), selectedGenre=genreFilter.value;
  const visibleBooks=catalogBooks.filter(book=>{
    const matchesText=!query||normalizeText(book.title+' '+book.author).includes(query);
    const matchesGenre=!selectedGenre||(String(book.genre||'Outros').trim()||'Outros')===selectedGenre;
    return matchesText&&matchesGenre;
  });
  list.replaceChildren();
  list.setAttribute('aria-busy','false');
  if(!visibleBooks.length){
    list.textContent=catalogBooks.length?'Nenhum livro encontrado com esses filtros.':'Nenhum livro cadastrado.';
  }
  bookResults.textContent=catalogBooks.length
    ?visibleBooks.length+' de '+catalogBooks.length+(catalogBooks.length===1?' livro':' livros')
    :'';

  visibleBooks.forEach(book=>{
    const item=document.createElement('div');
    item.className='admin-book-item';
    const card=document.createElement('button');
    card.type='button';
    card.className='card admin-book-card';
    card.setAttribute('aria-label','Editar '+book.title+(book.author?' — '+book.author:''));
    card.onclick=()=>edit(book);
    const coverUrl=coverImageUrl(book.coverUrl);
    if(coverUrl){
      const cover=document.createElement('img');
      cover.src=coverUrl;
      cover.alt='Capa de '+book.title;
      cover.loading='lazy';
      cover.decoding='async';
      cover.onerror=()=>cover.remove();
      card.append(cover);
    }
    const title=document.createElement('b');
    title.textContent=book.title||'Sem título';
    const author=document.createElement('span');
    author.textContent=book.author||'';
    card.append(title,author);

    const meta=document.createElement('p');
    meta.className='admin-book-meta';
    meta.textContent=(book.genre||'Outros')+' · '+(book.published?'Publicado':'Oculto');
    const actions=document.createElement('div');
    actions.className='admin-actions';
    const editButton=document.createElement('button');
    editButton.type='button';
    editButton.className='secondary';
    editButton.textContent='Editar';
    editButton.onclick=()=>edit(book);
    const deleteButton=document.createElement('button');
    deleteButton.type='button';
    deleteButton.className='secondary danger';
    deleteButton.textContent='Excluir';
    deleteButton.onclick=async()=>{
      if(!confirm('Excluir “'+book.title+'”? Os favoritos associados a este livro também serão removidos.'))return;
      try{
        const result=await api('/api/admin/books',{method:'DELETE',body:{id:book.id}});
        const removed=(result.cleanup||[]).filter(x=>x.state==='physically_deleted').length;
        const pending=(result.cleanup||[]).filter(x=>x.state==='cleanup_pending'||x.state==='queued_for_review').length;
        const shared=(result.cleanup||[]).filter(x=>x.state==='shared_preserved').length;
        say('Livro excluído do catálogo. Arquivos apagados: '+removed+'. Pendentes de revisão: '+pending+'. Compartilhados preservados: '+shared+'.');
        await load();
      }catch(error){say(error.message);}
    };
    actions.append(editButton,deleteButton);
    item.append(card,meta,actions);
    list.append(item);
  });
}

bookSearch.addEventListener('input',renderBooks);
genreFilter.addEventListener('change',renderBooks);

async function load(){
  try{
    const {books}=await api('/api/admin/books');
    catalogBooks=Array.isArray(books)?books:[];
    refreshGenreOptions();
    renderBooks();
  }catch(error){
    list.textContent='';
    list.setAttribute('aria-busy','false');
    bookResults.textContent='';
    say(error.message);
    if(error.message.includes('administrador'))location.replace('/');
  }
}
form.onsubmit=async e=>{
  e.preventDefault();
  if(pdfUploadActive)return;
  const data=Object.fromEntries(new FormData(form));
  delete data.coverFile;delete data.pdfFile;
  data.published=data.published==='true';data.sortOrder=Number(data.sortOrder||0);
  const isEditing=Boolean(data.id);const destination=storage.value;storage.disabled=true;
  let uploadedCover=null,uploadedPdf=null;
  pdfUploadActive=true;pdfUploadCancelled=false;
  const submitButtons=[...form.querySelectorAll('button[type=submit],input[type=submit]')];
  submitButtons.forEach(b=>b.disabled=true);
  try{
    const pdfFile=form.elements.pdfFile.files[0];
    const coverFile=form.elements.coverFile.files[0];
    validationStatus.textContent='Validando cadastro, capa e PDF antes de enviar…';
    if(!String(data.title||'').trim()||!String(data.author||'').trim())throw new Error('Informe título e autor.');
    if(!coverFile&&!String(data.coverUrl||'').trim())throw new Error('Informe uma capa.');
    if(!pdfFile&&!String(data.downloadUrl||'').trim())throw new Error('Informe um PDF.');
    if(pdfFile){checkPdfSize(pdfFile,destination);data.pages=String(await countPdfPages(pdfFile));pagesInput.value=data.pages;}
    const dimensions=coverFile?await validateImage(coverFile):'';
    const {books}=await api('/api/admin/books');
    if(!Array.isArray(books))throw new Error('Não foi possível verificar o catálogo.');
    const existingPdf=pdfFile&&destination==='github'?await findAsset(pdfFile,'pdf',books,data.id):null;
    const existingCover=coverFile?await findAsset(coverFile,'cover',books,data.id):null;
    for(const field of ['coverUrl','downloadUrl']){if((field==='coverUrl'?coverFile:pdfFile))continue;if(books.some(b=>String(b.id)!==String(data.id)&&b[field]===data[field]))throw new Error('Endereço já vinculado a outro livro.');}
    validationStatus.textContent='Validação aprovada. '+(dimensions?'Capa '+dimensions+'. ':'')+(pdfFile?data.pages+' páginas. ':'')+'Enviando PDF antes da capa.';
    if(pdfFile){
      pdfProgress.hidden=false;pdfMeter.value=0;pdfCancel.disabled=false;pdfDetail.textContent='Preparando PDF…';
      uploadedPdf=destination!=='github'?await uploadPrivatePdf(pdfFile,books,data.id,destination):existingPdf||await uploadPdfDirect(pdfFile,data.id);
      pdfCancel.disabled=true;pdfDetail.textContent='PDF confirmado no '+storageNames[destination]+'.';
      data.downloadUrl=uploadedPdf.url;
      form.elements.downloadUrl.value=uploadedPdf.url;
    }
    if(coverFile){
      uploadedCover=existingCover||await uploadCoverDirect(coverFile,data.title,data.id);
      data.coverUrl=uploadedCover.url;form.elements.coverUrl.value=uploadedCover.url;
    }
    say('Salvando livro…');
    await api('/api/admin/books',{method:isEditing?'PATCH':'POST',body:data});
    if(uploadedPdf&&pdfReservation){
      try{await api('/api/pdf-file',{method:'POST',body:{cancel:true,sha256:pdfReservation.sha256,reservationToken:pdfReservation.token}});}
      catch(error){console.warn('PDF reservation release deferred to expiry:',error);}
    }
    if(uploadedPdf){pdfReservation=null;
      for(let i=sessionStorage.length-1;i>=0;i--){
        const key=sessionStorage.key(i);
        if(key?.startsWith('pending-pdf:')&&sessionStorage.getItem(key)===uploadedPdf.filename)sessionStorage.removeItem(key);
      }
    }
    validationStatus.textContent='Arquivos vinculados ao cadastro.';
    say('Livro salvo com sucesso.');
    if(isEditing){
      pdfInput.value='';form.elements.coverFile.value='';pdfPageCountPromise=null;pdfPageStatus.textContent='';
    }else reset();
    await load();
  }catch(error){
    validationStatus.textContent='Operação interrompida. '+error.message;
    if(uploadedCover||uploadedPdf){
      const sent=[];
      if(uploadedCover)sent.push('capa');
      if(uploadedPdf)sent.push(uploadedPdf.reused?'PDF já existente':'PDF');
      say('O envio de '+sent.join(' e ')+' ao armazenamento escolhido foi concluído, mas o cadastro não foi salvo: '+error.message+' Tente novamente com os mesmos arquivos; o sistema verifica os hashes no destino e reutiliza arquivos sem vínculo. Nenhum arquivo é excluído automaticamente.');
    }else say(error.message);
  }finally{
    pdfUploadActive=false;storage.disabled=false;pdfCancel.disabled=true;if(!pdfUploadCancelled)pdfReservation=null;submitButtons.forEach(b=>b.disabled=false);
  }
};
document.querySelector('#clear').onclick=reset;
load();
