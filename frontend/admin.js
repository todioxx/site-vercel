import { api } from '/api-client.js';
const form=document.querySelector('#book-form'), list=document.querySelector('#books'), notice=document.querySelector('#notice');
const say=(message)=>{notice.textContent=message;};
const pdfInput=form.elements.pdfFile, pagesInput=form.elements.pages, pdfPageStatus=document.querySelector('#pdf-page-status');
let pdfPageCountPromise=null;
async function countPdfPages(file){
  if(!file)return null;
  if(file.size<5)throw new Error('O arquivo PDF está vazio ou inválido.');
  const signature=new Uint8Array(await file.slice(0,5).arrayBuffer());
  if(String.fromCharCode(...signature)!=='%PDF-')throw new Error('O arquivo selecionado não parece ser um PDF válido.');
  const pdfjs=await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
  const bytes=await file.arrayBuffer();
  const document=await pdfjs.getDocument({data:bytes}).promise;
  return document.numPages;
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
    pdfPageStatus.textContent='Não foi possível contar as páginas automaticamente. Informe o número manualmente.';
    throw error;
  });
  pdfPageCountPromise.catch(()=>{});
});
function reset(){form.reset();form.elements.id.value='';form.elements.genre.value='Outros';form.elements.sortOrder.value='0';pdfPageCountPromise=null;pdfPageStatus.textContent='';}
function edit(book){for(const key of ['id','title','author','genre','year','pages','sortOrder','description','coverUrl','downloadUrl'])form.elements[key].value=book[key]??'';form.elements.published.value=String(book.published!==false);form.scrollIntoView({behavior:'smooth'});}
function fileToBase64(file){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]||'');reader.onerror=()=>reject(new Error('Não foi possível ler o arquivo.'));reader.readAsDataURL(file);});}
async function uploadPdfDirect(file){
  const maxBytes=70*1024*1024;
  if(file.size>maxBytes)throw new Error('O PDF deve ter no máximo 70 MB por envio.');
  if(file.size<5)throw new Error('O arquivo PDF está vazio ou inválido.');
  const signature=new Uint8Array(await file.slice(0,5).arrayBuffer());
  if(String.fromCharCode(...signature)!=='%PDF-')throw new Error('O arquivo selecionado não parece ser um PDF válido.');
  say('Preparando autorização segura para o GitHub…');
  const authorization=await api('/api/admin/github-upload-token',{method:'POST'});
  const contentBase64=await fileToBase64(file);
  const dot=file.name.lastIndexOf('.');
  const baseName=dot>0?file.name.slice(0,dot):file.name;
  const cleanBase=baseName.normalize('NFKD').replace(/[\\u0300-\\u036f]/g,'').toLowerCase()
    .replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,100)||'livro';
  say('Enviando PDF diretamente ao GitHub…');
  const headers={Authorization:'Bearer '+authorization.token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','Content-Type':'application/json'};
  let result=null, filename='', path='';
  for(let attempt=1;attempt<=100;attempt++){
    filename=cleanBase+(attempt===1?'':'-'+attempt)+'.pdf';
    path='PDFs/'+filename;
    const response=await fetch('https://api.github.com/repos/todioxx/livros/contents/'+path.split('/').map(encodeURIComponent).join('/'),{
      method:'PUT',headers,
      body:JSON.stringify({message:'Adicionar PDF: '+filename,content:contentBase64,branch:'main'})
    });
    result=await response.json().catch(()=>({}));
    if(response.ok)break;
    const isNameConflict=response.status===422&&(String(result.message||'').toLowerCase().includes('sha')||String(result.message||'').toLowerCase().includes('already exists'));
    if(isNameConflict&&attempt<100)continue;
    throw new Error(response.status===401||response.status===403?'O GitHub recusou a autorização. Confira a instalação do GitHub App e tente novamente.':response.status===409?'O repositório mudou durante o envio. Tente novamente.':result.message||'Não foi possível enviar o PDF ao GitHub.');
  }
  if(!result?.content?.path)throw new Error('Não foi possível definir um nome disponível para o PDF.');
  const url=result.content?.download_url||'https://raw.githubusercontent.com/todioxx/livros/main/'+path.split('/').map(encodeURIComponent).join('/');
  return {url,path,filename};
}
async function load(){try{const {books}=await api('/api/admin/books');list.textContent='';if(!books.length){list.textContent='Nenhum livro cadastrado.';return;}for(const book of books){const card=document.createElement('article');card.className='admin-card';const title=document.createElement('h3');title.textContent=book.title;const meta=document.createElement('p');meta.textContent=book.author+' · '+book.genre+' · '+(book.published?'Publicado':'Oculto');const actions=document.createElement('div');actions.className='admin-actions';const editButton=document.createElement('button');editButton.className='secondary';editButton.textContent='Editar';editButton.onclick=()=>edit(book);const del=document.createElement('button');del.className='secondary danger';del.textContent='Excluir';del.onclick=async()=>{if(!confirm('Excluir “'+book.title+'”? Os favoritos associados a este livro também serão removidos.'))return;try{await api('/api/admin/books',{method:'DELETE',body:{id:book.id}});say('Livro excluído.');await load();}catch(e){say(e.message);}};actions.append(editButton,del);card.append(title,meta,actions);list.append(card);}}catch(e){list.textContent='';say(e.message);if(e.message.includes('administrador'))location.replace('/');}}
form.onsubmit=async e=>{e.preventDefault();const data=Object.fromEntries(new FormData(form));delete data.coverFile;delete data.pdfFile;data.published=data.published==='true';data.sortOrder=Number(data.sortOrder||0);try{const pdfFile=form.elements.pdfFile.files[0];if(pdfFile){if(pdfPageCountPromise){try{await pdfPageCountPromise;}catch(error){if(!pagesInput.value)throw error;}}if(!pagesInput.value)throw new Error('Informe a quantidade de páginas antes de salvar.');data.pages=pagesInput.value;const uploadedPdf=await uploadPdfDirect(pdfFile);data.downloadUrl=uploadedPdf.url;}const file=form.elements.coverFile.files[0];if(file){if(file.size>2.5*1024*1024)throw new Error('A capa deve ter no máximo 2,5 MB.');say('Enviando capa ao GitHub…');const contentBase64=await fileToBase64(file);const uploaded=await api('/api/admin/book-covers',{method:'POST',body:{fileName:file.name,mimeType:file.type,contentBase64}});data.coverUrl=uploaded.url;}say('Salvando livro…');await api('/api/admin/books',{method:data.id?'PATCH':'POST',body:data});say('Livro salvo com sucesso.');reset();await load();}catch(e){say(e.message);}};
document.querySelector('#clear').onclick=reset;
load();
