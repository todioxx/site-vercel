import { api } from '/api-client.js';
import * as pdfjsLib from '/vendor/pdfjs/pdf.min.mjs';

// PDF.js fica hospedado no próprio site (frontend/vendor/pdfjs), sem depender de CDN.
pdfjsLib.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs';

const $ = selector => document.querySelector(selector);
const params = new URLSearchParams(location.search);
const bookId = params.get('bookId');
const stage = $('#stage');
const canvas = $('#pageCanvas');
const context = canvas.getContext('2d');
const STATUS_LABELS = { quero_ler: 'Quero ler', lendo: 'Lendo', lido: 'Lido', abandonado: 'Abandonado' };
const SAVE_DELAY = 1500; // espera a pessoa parar de virar páginas antes de salvar
const MAX_PAGE_WIDTH = 900;
const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3];

let pdf = null;
let book = null;
let entry = null; // linha da estante (status e progresso)
let pageNumber = 1;
let zoomIndex = ZOOM_STEPS.indexOf(1);
let renderTask = null;
let savedPage = null;
let saveTimer = null;
let notes = [];
let renderVersion=0, displayedPage=0, turning=false, gesture=null, marking=false;
let bookmarks=[], highlights={}, localKey='';
const paper=$('#paper'), layer=$('#highlightLayer');
function readLocal(key,fallback){try{return JSON.parse(localStorage.getItem(key))??fallback;}catch{return fallback;}}
function writeLocal(key,value){try{localStorage.setItem(key,JSON.stringify(value));}catch{setSaveState('Não foi possível salvar neste dispositivo.');}}
function drawHighlights(){
  layer.replaceChildren();
  for(const h of highlights[displayedPage]||[]){
    const mark=element('i','',undefined,layer);
    Object.assign(mark.style,{left:h.x*100+'%',top:h.y*100+'%',width:h.w*100+'%',height:h.h*100+'%',background:h.color});
  }
}
function refreshBookmarks(){
  const marked=bookmarks.includes(pageNumber);
  $('#bookmarkToggle').textContent=marked?'★':'☆';
  $('#bookmarkToggle').setAttribute('aria-pressed',String(marked));
  const list=$('#bookmarkList');list.replaceChildren(new Option('Ir para página…',''));
  for(const n of [...bookmarks].sort((a,b)=>a-b))list.add(new Option('Página '+n,String(n)));
}

function element(tag, className, value, parent) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value !== undefined) node.textContent = value;
  if (parent) parent.append(node);
  return node;
}
function setMessage(text, link) {
  const box = $('#readerMessage');
  box.replaceChildren();
  if (!text) return;
  element('span', '', text, box);
  if (link) {
    box.append(' ');
    const anchor = element('a', '', link.label, box);
    anchor.href = link.href;
    anchor.target = '_blank';
    anchor.rel = 'noopener';
  }
}
function setSaveState(text) { $('#saveState').textContent = text; }
function setNotesStatus(text, error = false) {
  const status = $('#notesStatus');
  status.textContent = text;
  status.classList.toggle('error', error);
}
function dateLabel(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
}
function fileUrl(value) {
  const url = String(value || '').trim();
  return /^https?:\/\//i.test(url) ? url : '';
}

/* ---------- Página e renderização ---------- */

async function render() {
  if (!pdf) return;
  const number = pageNumber, version=++renderVersion;
  renderTask?.cancel();
  const page = await pdf.getPage(number);
  if (version!==renderVersion || number !== pageNumber) return; // a pessoa já mudou de página
  const base = page.getViewport({ scale: 1 });
  const available = Math.min(stage.clientWidth - 32, MAX_PAGE_WIDTH);
  const viewport = page.getViewport({ scale: (available / base.width) * ZOOM_STEPS[zoomIndex] });
  const ratio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(12000000 / (viewport.width * viewport.height)));
  const buffer=document.createElement('canvas');
  buffer.width=Math.floor(viewport.width*ratio);buffer.height=Math.floor(viewport.height*ratio);
  const task = page.render({ canvasContext: buffer.getContext('2d'), viewport, transform: ratio === 1 ? null : [ratio, 0, 0, ratio, 0, 0] });
  renderTask = task;
  try {
    await task.promise;
    if(version!==renderVersion)return false;
    canvas.width=buffer.width;canvas.height=buffer.height;
    canvas.style.width=Math.floor(viewport.width)+'px';canvas.style.height=Math.floor(viewport.height)+'px';
    context.drawImage(buffer,0,0);
    displayedPage=number;canvas.hidden=false;paper.hidden=false;
    paper.classList.toggle('zoomed',ZOOM_STEPS[zoomIndex]>1);
    drawHighlights();if(ZOOM_STEPS[zoomIndex]<=1){if(number<pdf.numPages)preview(number+1);if(number>1)preview(number-1);}return true;
  } catch (error) {
    if (error?.name !== 'RenderingCancelledException') console.error(error);
  } finally {
    if (renderTask === task) renderTask = null;
  }
}

function updateControls() {
  const total = pdf?.numPages || 0;
  $('#pageInput').value = pageNumber;
  $('#pageInput').max = total || 1;
  $('#pageTotal').textContent = '/ ' + (total || '—');
  $('#prevPage').disabled = !pdf || pageNumber <= 1;
  $('#nextPage').disabled = !pdf || pageNumber >= total;
  $('#mobilePrev').disabled=!pdf||pageNumber<=1;$('#mobileNext').disabled=!pdf||pageNumber>=total;$('#mobileFit').disabled=!pdf;
  $('#zoomLabel').textContent = Math.round(ZOOM_STEPS[zoomIndex] * 100) + '%';
  $('#zoomOut').disabled = !pdf || zoomIndex === 0;
  $('#zoomIn').disabled = !pdf || zoomIndex === ZOOM_STEPS.length - 1;
  const percent = total ? Math.round((pageNumber / total) * 100) : 0;
  $('#progressFill').style.width = percent + '%';
  document.querySelector('.reader-progress').setAttribute('aria-valuenow', String(percent));
  $('#finishBox').hidden = !total || pageNumber < total || entry?.status === 'lido';
  $('#notePageLabel').textContent = 'Na página ' + pageNumber;
  refreshBookmarks();
  $('#readingEstimate').textContent=total?'Restam '+Math.max(0,total-pageNumber)+' páginas · cerca de '+Math.ceil(Math.max(0,total-pageNumber)*2)+' min (estimativa de 2 min/página)':'';
  document.querySelectorAll('.reader-note').forEach(node => {
    node.classList.toggle('current', Number(node.dataset.page) === pageNumber);
  });
}

// Cylindrical paper curl, drawn locally in narrow texture strips.
let curl=null, previewCache=new Map();
function preview(n){
  const key=n+':'+canvas.width+':'+canvas.height;
  if(previewCache.has(key))return previewCache.get(key);
  const ratio=Math.min(1,1400/Math.max(canvas.width,canvas.height));const w=Math.max(1,Math.round(canvas.width*ratio)),h=Math.max(1,Math.round(canvas.height*ratio));
  const promise=(async()=>{const p=await pdf.getPage(n),base=p.getViewport({scale:1}),v=p.getViewport({scale:w/base.width});const c=document.createElement('canvas');c.width=w;c.height=h;await p.render({canvasContext:c.getContext('2d'),viewport:v}).promise;return c;})().catch(()=>null);
  previewCache.set(key,promise);while(previewCache.size>4)previewCache.delete(previewCache.keys().next().value);return promise;
}
function beginCurl(direction){
  const target=pageNumber+direction;if(target<1||target>pdf.numPages)return null;
  const front=document.createElement('canvas');const ratio=Math.min(1,1400/Math.max(canvas.width,canvas.height));front.width=Math.max(1,Math.round(canvas.width*ratio));front.height=Math.max(1,Math.round(canvas.height*ratio));front.getContext('2d').drawImage(canvas,0,0,front.width,front.height);
  const surface=element('canvas','reader-curl',undefined,paper);
  const scale=Math.min(1,1400/front.width);surface.width=Math.round(front.width*scale);surface.height=Math.round(front.height*scale);
  surface.style.cssText='position:absolute;inset:0;width:100%;height:100%;z-index:5;pointer-events:none;border-radius:0;box-shadow:none;background:transparent';
  const state={direction,target,front,surface,next:null,p:0};
  preview(target).then(next=>{state.next=next;if(curl===state)paintCurl(state,state.p);});
  curl=state;return state;
}
function paintCurl(c,p){
  c.p=Math.max(0,Math.min(1,p));const {surface,front,direction,next}=c;
  const ctx=surface.getContext('2d'),w=surface.width,h=surface.height;
  ctx.clearRect(0,0,w,h);ctx.save();
  if(direction<0){ctx.translate(w,0);ctx.scale(-1,1);}
  // Draw textures without mirroring their text on the previous-page gesture.
  function texture(img,sx,sw,dx,dw,reverse=false){
    if(sw<=0||dw<=0||sx>=w)return;sw=Math.min(sw,w-sx);
    ctx.save();if((direction<0)!==reverse){ctx.translate(dx+dw,0);ctx.scale(-1,1);dx=0;}
    ctx.drawImage(img,(direction<0?1-(sx+sw)/w:sx/w)*img.width,0,sw/w*img.width,img.height,dx,0,dw,h);ctx.restore();
  }
  ctx.fillStyle='#f5f0e6';ctx.fillRect(0,0,w,h);
  if(next)texture(next,0,w,0,w);else texture(front,0,w,0,w);
  const radius=Math.max(1,w*.13*Math.sin(Math.PI*c.p)),edge=w*(1-c.p),fold=Math.max(0,edge-radius);
  if(fold>0)texture(front,0,fold,0,fold);
  const shadow=ctx.createLinearGradient(fold,0,Math.min(w,fold+radius*2+1),0);shadow.addColorStop(0,'rgba(0,0,0,.42)');shadow.addColorStop(1,'rgba(0,0,0,0)');ctx.fillStyle=shadow;ctx.fillRect(fold,0,Math.min(w-fold,radius*2),h);
  const length=Math.min(w-fold,Math.PI*radius),strips=48;
  for(let i=0;i<strips;i++){
    const t=i/strips,u=(i+1)/strips,theta=t*length/radius,theta2=u*length/radius;
    const x1=fold+radius*Math.sin(theta),x2=fold+radius*Math.sin(theta2),left=Math.min(x1,x2),width=Math.abs(x2-x1)+.7;
    if(theta<Math.PI/2)texture(front,fold+t*length,(u-t)*length,left,width);
    else{ctx.fillStyle='#eee7d7';ctx.fillRect(left,0,width,h);ctx.globalAlpha=.13;texture(front,fold+t*length,(u-t)*length,left,width,true);ctx.globalAlpha=1;}
    ctx.fillStyle='rgba(0,0,0,'+(Math.abs(Math.sin(theta))*.24)+')';ctx.fillRect(left,0,width,h);
    ctx.fillStyle='rgba(255,255,255,'+(Math.max(0,Math.cos(theta))*.15)+')';ctx.fillRect(left,0,width,h);
  }
  ctx.restore();
}
function settle(c,to){
  return new Promise(resolve=>{const from=c.p,start=performance.now(),duration=180+Math.abs(to-from)*340;function frame(now){const t=Math.min(1,(now-start)/duration),ease=1-Math.pow(1-t,3);try{paintCurl(c,from+(to-from)*ease);}catch(error){console.warn('Page curl fallback',error);resolve();return;}if(t<1)requestAnimationFrame(frame);else resolve();}requestAnimationFrame(frame);});
}
function removeCurl(c){c?.surface.remove();if(curl===c)curl=null;}
function effects(){return $('#flipEnabled').checked;}
async function goTo(number,active=null){
  if(!pdf||turning)return;
  const target=Math.min(Math.max(1,Math.round(Number(number))||1),pdf.numPages);
  if(target===pageNumber&&!canvas.hidden){updateControls();return;}
  const previous=pageNumber;turning=true;
  let c=active;
  try{
    if(!c&&!canvas.hidden&&effects()&&Math.abs(target-previous)===1)c=beginCurl(Math.sign(target-previous));
    if(c){paintCurl(c,c.p);await settle(c,1);}
    pageNumber=target;updateControls();
    if(!await render()){pageNumber=previous;updateControls();await render();return;}
    stage.scrollTo({top:0,left:0});scheduleSave();
    setMessage('');
  }catch(error){pageNumber=previous;updateControls();setMessage('Não foi possível abrir a página. Tente novamente.');}
  finally{removeCurl(c);turning=false;}
}
paper.addEventListener('pointerdown',e=>{
  if(e.pointerType==='touch'||!pdf||turning||!e.isPrimary||e.button!==0||(!marking&&ZOOM_STEPS[zoomIndex]>1))return;
  gesture={id:e.pointerId,x:e.clientX,y:e.clientY};paper.setPointerCapture(e.pointerId);
});
paper.addEventListener('pointermove',e=>{
  if(!gesture||gesture.id!==e.pointerId||marking||!effects())return;
  const dx=e.clientX-gesture.x,dy=e.clientY-gesture.y;
  if(!curl&&(Math.abs(dx)<9||Math.abs(dx)<Math.abs(dy)*1.2))return;
  const d=dx<0?1:-1;
  if(curl&&curl.direction!==d)removeCurl(curl);
  const c=curl||beginCurl(d);if(c)paintCurl(c,Math.min(.98,Math.abs(dx)/Math.max(1,paper.clientWidth)*1.35));
});
paper.addEventListener('pointerup',async e=>{
  if(!gesture||gesture.id!==e.pointerId)return;
  const g=gesture;gesture=null;
  const dx=e.clientX-g.x,dy=e.clientY-g.y;
  if(marking){
    const r=paper.getBoundingClientRect(),clamp=v=>Math.max(0,Math.min(1,v));
    const x=clamp((Math.min(g.x,e.clientX)-r.left)/r.width),y=clamp((Math.min(g.y,e.clientY)-r.top)/r.height);
    const w=clamp((Math.max(g.x,e.clientX)-r.left)/r.width)-x,h=clamp((Math.max(g.y,e.clientY)-r.top)/r.height)-y;
    if(w>.005&&h>.003){(highlights[displayedPage]??=[]).push({x,y,w,h,color:$('#highlightColor').value});writeLocal(localKey+':highlights',highlights);drawHighlights();}
  }else if(Math.abs(dx)>Math.min(90,paper.clientWidth*.22)&&Math.abs(dx)>Math.abs(dy)*1.25){goTo(pageNumber+(dx<0?1:-1),curl);}
  else if(curl){const c=curl;turning=true;await settle(c,0);removeCurl(c);turning=false;}
});
paper.addEventListener('pointercancel',async()=>{gesture=null;if(curl&&!turning){const c=curl;turning=true;await settle(c,0);removeCurl(c);turning=false;}});
// Touch gestures are handled separately from mouse pointers.
let mobileGesture=null,lastTap=0,lastTapX=0,lastTapY=0;
const touchDistance=(a,b)=>Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);
function zoomAt(index,x,y){
  if(!pdf||turning)return;
  const rect=paper.getBoundingClientRect(),fx=(x-rect.left)/rect.width,fy=(y-rect.top)/rect.height;
  zoomIndex=Math.max(0,Math.min(ZOOM_STEPS.length-1,index));updateControls();
  render().then(ok=>{if(!ok)return;const next=paper.getBoundingClientRect();stage.scrollLeft+=next.left+fx*next.width-x;stage.scrollTop+=next.top+fy*next.height-y;});
}
paper.addEventListener('touchstart',e=>{
  if(!pdf||turning)return;
  if(e.touches.length===2){
    e.preventDefault();removeCurl(curl);const [a,b]=e.touches;
    mobileGesture={mode:'pinch',distance:Math.max(1,touchDistance(a,b)),ratio:1,x:(a.clientX+b.clientX)/2,y:(a.clientY+b.clientY)/2,index:zoomIndex};
    return;
  }
  if(e.touches.length!==1)return;
  const t=e.touches[0];mobileGesture={mode:marking?'mark':'pending',x:t.clientX,y:t.clientY,left:stage.scrollLeft,top:stage.scrollTop,edgeLeft:stage.scrollLeft<=3,edgeRight:stage.scrollLeft>=stage.scrollWidth-stage.clientWidth-3};
},{passive:false});
paper.addEventListener('touchmove',e=>{
  const g=mobileGesture;if(!g||turning)return;
  if(g.mode==='pinch'){
    if(e.touches.length!==2)return;e.preventDefault();
    g.ratio=Math.max(.5/ZOOM_STEPS[g.index],Math.min(3/ZOOM_STEPS[g.index],touchDistance(e.touches[0],e.touches[1])/g.distance));
    const rect=paper.getBoundingClientRect();if(!g.origin)g.origin=((g.x-rect.left)/rect.width*100)+'% '+((g.y-rect.top)/rect.height*100)+'%';
    paper.style.transformOrigin=g.origin;paper.style.transform='scale('+g.ratio+')';return;
  }
  if(e.touches.length!==1)return;
  e.preventDefault();const t=e.touches[0],dx=t.clientX-g.x,dy=t.clientY-g.y;
  if(g.mode==='mark')return;
  if(g.mode==='pending'&&Math.hypot(dx,dy)>9){
    const horizontal=Math.abs(dx)>Math.abs(dy)*1.3;
    g.mode=horizontal&&(ZOOM_STEPS[zoomIndex]<=1||(dx<0?g.edgeRight:g.edgeLeft))?'turn':'pan';
  }
  if(g.mode==='pan'){stage.scrollLeft=g.left-dx;stage.scrollTop=g.top-dy;}
  if(g.mode==='turn'&&effects()){
    const d=dx<0?1:-1;if(curl&&curl.direction!==d)removeCurl(curl);
    const c=curl||beginCurl(d);if(c)paintCurl(c,Math.min(.98,Math.abs(dx)/stage.clientWidth*1.35));
  }
},{passive:false});
async function finishTouch(e,cancel=false){
  const g=mobileGesture;if(!g)return;
  if(g.mode==='pinch'){
    if(e.touches.length>=2&&!cancel)return;
    mobileGesture=null;paper.style.transform='';paper.style.transformOrigin='';
    if(!cancel){const target=ZOOM_STEPS[g.index]*g.ratio;let i=ZOOM_STEPS.reduce((best,v,j)=>Math.abs(v-target)<Math.abs(ZOOM_STEPS[best]-target)?j:best,g.index);zoomAt(i,g.x,g.y);}return;
  }
  mobileGesture=null;const t=e.changedTouches[0];if(!t)return;
  const dx=t.clientX-g.x,dy=t.clientY-g.y;
  if(!cancel&&g.mode==='turn'&&Math.abs(dx)>Math.min(75,stage.clientWidth*.2)&&Math.abs(dx)>Math.abs(dy)*1.2){goTo(pageNumber+(dx<0?1:-1),curl);return;}
  if(curl){const c=curl;turning=true;await settle(c,0);removeCurl(c);turning=false;}
  if(cancel)return;
  if(g.mode==='mark'){
    const r=paper.getBoundingClientRect(),clamp=v=>Math.max(0,Math.min(1,v));
    const x=clamp((Math.min(g.x,t.clientX)-r.left)/r.width),y=clamp((Math.min(g.y,t.clientY)-r.top)/r.height);
    const w=clamp((Math.max(g.x,t.clientX)-r.left)/r.width)-x,h=clamp((Math.max(g.y,t.clientY)-r.top)/r.height)-y;
    if(w>.005&&h>.003){(highlights[displayedPage]??=[]).push({x,y,w,h,color:$('#highlightColor').value});writeLocal(localKey+':highlights',highlights);drawHighlights();}
  }else if(g.mode==='pending'){
    const now=Date.now();if(now-lastTap<320&&Math.hypot(t.clientX-lastTapX,t.clientY-lastTapY)<35){e.preventDefault();lastTap=0;zoomAt(ZOOM_STEPS.indexOf(ZOOM_STEPS[zoomIndex]>1?1:2),t.clientX,t.clientY);}else{lastTap=now;lastTapX=t.clientX;lastTapY=t.clientY;}
  }
}
paper.addEventListener('touchend',e=>finishTouch(e),{passive:false});
paper.addEventListener('touchcancel',e=>finishTouch(e,true),{passive:false});
$('#mobilePrev').onclick=()=>goTo(pageNumber-1);
$('#mobileNext').onclick=()=>goTo(pageNumber+1);
$('#mobileFit').onclick=()=>{const r=stage.getBoundingClientRect();zoomAt(ZOOM_STEPS.indexOf(1),r.left+r.width/2,r.top+r.height/2);};
$('#readerOptions').onclick=()=>{const menu=$('#readerMenu');menu.hidden=!menu.hidden;$('#readerOptions').setAttribute('aria-expanded',String(!menu.hidden));};
$('#readerTheme').onchange=e=>{document.body.dataset.theme=e.target.value;writeLocal('todiox:reader-theme',e.target.value);};
$('#flipEnabled').onchange=e=>writeLocal('todiox:reader-flip',e.target.checked);
$('#bookmarkToggle').onclick=()=>{if(!pdf)return;bookmarks=bookmarks.includes(pageNumber)?bookmarks.filter(n=>n!==pageNumber):[...bookmarks,pageNumber];writeLocal(localKey+':bookmarks',bookmarks);refreshBookmarks();};
$('#bookmarkList').onchange=e=>{if(e.target.value)goTo(Number(e.target.value));};
$('#highlightMode').onclick=()=>{marking=!marking;paper.classList.toggle('marking',marking);$('#highlightMode').setAttribute('aria-pressed',String(marking));};
$('#clearHighlights').onclick=()=>{if(pdf&&confirm('Remover os destaques desta página?')){delete highlights[displayedPage];writeLocal(localKey+':highlights',highlights);drawHighlights();}};
$('#fullscreenReader').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}catch{setSaveState('Tela cheia indisponível neste navegador.');}};
$('#exportNotes').onclick=()=>{const body=[book?.title||'Livro',...notes.map(n=>(n.page?'Página '+n.page:'Geral')+'\n'+n.body)].join('\n\n');const url=URL.createObjectURL(new Blob([body],{type:'text/plain;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='anotacoes-cartellibro.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
let searchVersion=0;
$('#pdfSearchForm').onsubmit=async e=>{
  e.preventDefault();if(!pdf)return;
  const query=$('#pdfSearch').value.trim().toLocaleLowerCase('pt-BR');if(!query)return;
  const version=++searchVersion,results=$('#pdfSearchResults');results.replaceChildren();
  const status=element('span','', 'Buscando…',results);let count=0;
  try{for(let n=1;n<=pdf.numPages;n++){if(version!==searchVersion)return;const p=await pdf.getPage(n);const content=await p.getTextContent();if(version!==searchVersion)return;if(content.items.map(i=>i.str||'').join(' ').toLocaleLowerCase('pt-BR').includes(query)){count++;const btn=element('button','', 'Página '+n,results);btn.type='button';btn.onclick=()=>goTo(n);}status.textContent='Buscando '+n+'/'+pdf.numPages+'…';}status.textContent=count?count+' páginas encontradas':'Nenhum resultado (PDF digitalizado pode não ter texto).';}catch{if(version===searchVersion)status.textContent='Não foi possível concluir a busca.';}
};
/* ---------- Progresso e estante ---------- */

function scheduleSave() {
  clearTimeout(saveTimer);
  if (pageNumber === savedPage) return;
  saveTimer = setTimeout(saveProgress, SAVE_DELAY);
}
async function saveProgress() {
  saveTimer = null;
  const page = pageNumber;
  if (!pdf || page === savedPage) return;
  try {
    const result = await api('/api/favorites', { method: 'PATCH', body: { bookId, currentPage: page, pageCount: pdf.numPages } });
    savedPage = page;
    entry = result.entry;
    $('#shelfStatus').value = entry?.status || '';
    setSaveState('Progresso salvo · página ' + page);
  } catch (error) {
    setSaveState(error.message || 'Não foi possível salvar o progresso.');
  }
}
// Ao fechar a aba ou trocar de app, salva na hora (keepalive deixa a requisição terminar).
function saveOnExit() {
  if (!pdf || pageNumber === savedPage) return;
  clearTimeout(saveTimer);
  fetch('/api/favorites', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ bookId, currentPage: pageNumber, pageCount: pdf.numPages }),
    credentials: 'same-origin',
    keepalive: true
  }).catch(() => {});
  savedPage = pageNumber;
}
async function saveStatus(status) {
  const select = $('#shelfStatus');
  select.disabled = true;
  try {
    const result = await api('/api/favorites', { method: 'PATCH', body: { bookId, status: status || null } });
    entry = result.entry;
    select.value = entry?.status || '';
    setSaveState(status ? 'Estante: ' + STATUS_LABELS[status] : 'Status removido da estante');
  } catch (error) {
    select.value = entry?.status || '';
    setSaveState(error.message || 'Não foi possível atualizar a estante.');
  } finally {
    select.disabled = false;
    updateControls();
  }
}

/* ---------- Anotações ---------- */

function sortNotes() {
  notes.sort((a, b) => (a.page ?? 0) - (b.page ?? 0) || Number(a.id) - Number(b.id));
}
function renderNotes() {
  const list = $('#notesList');
  list.replaceChildren();
  $('#notesCount').textContent = notes.length;
  if (!notes.length) {
    element('p', 'reader-notes-empty', 'Nenhuma anotação ainda. O que você escrever aqui fica salvo só para você, junto com a página.', list);
    return;
  }
  notes.forEach(note => {
    const card = element('article', 'reader-note' + (note.page === pageNumber ? ' current' : ''), undefined, list);
    card.dataset.page = note.page ?? '';
    const meta = element('div', 'reader-note-meta', undefined, card);
    const chip = element('button', 'reader-note-page', note.page ? 'Pág. ' + note.page : 'Geral', meta);
    chip.type = 'button';
    if (note.page && pdf) chip.onclick = () => goTo(note.page);
    else chip.disabled = true;
    element('time', '', dateLabel(note.updatedAt || note.createdAt), meta);
    element('p', '', note.body, card);
    const actions = element('div', 'reader-note-actions', undefined, card);
    const edit = element('button', '', 'Editar', actions);
    edit.type = 'button';
    edit.onclick = async () => {
      const updated = prompt('Edite sua anotação:', note.body);
      if (updated === null || !updated.trim()) return;
      try {
        const result = await api('/api/notes', { method: 'PATCH', body: { id: note.id, body: updated } });
        Object.assign(note, result.note);
        renderNotes();
      } catch (error) { setNotesStatus(error.message, true); }
    };
    const remove = element('button', 'danger', 'Excluir', actions);
    remove.type = 'button';
    remove.onclick = async () => {
      if (!confirm('Excluir esta anotação?')) return;
      try {
        await api('/api/notes', { method: 'DELETE', body: { id: note.id } });
        notes = notes.filter(item => item !== note);
        renderNotes();
      } catch (error) { setNotesStatus(error.message, true); }
    };
  });
}
async function loadNotes() {
  try {
    const data = await api('/api/notes?bookId=' + encodeURIComponent(bookId));
    notes = data.notes || [];
    sortNotes();
    renderNotes();
  } catch (error) { setNotesStatus(error.message || 'Não foi possível carregar suas anotações.', true); }
}
function toggleNotes(open) {
  const panel = $('#notesPanel');
  const show = open ?? panel.hidden;
  panel.hidden = !show;
  $('#notesToggle').setAttribute('aria-expanded', String(show));
  if (show) $('#noteBody').focus({ preventScroll: true });
  render(); // a largura da área de leitura muda
}
$('#noteForm').onsubmit = async event => {
  event.preventDefault();
  const input = $('#noteBody');
  const button = event.submitter;
  if (!input.value.trim()) return;
  button.disabled = true;
  try {
    const page = pdf && $('#noteOnPage').checked ? pageNumber : null;
    const result = await api('/api/notes', { method: 'POST', body: { bookId, page, body: input.value } });
    notes.push(result.note);
    sortNotes();
    renderNotes();
    input.value = '';
    setNotesStatus('Anotação salva.');
  } catch (error) { setNotesStatus(error.message, true); }
  finally { button.disabled = false; }
};

/* ---------- Eventos ---------- */

$('#prevPage').onclick = () => goTo(pageNumber - 1);
$('#nextPage').onclick = () => goTo(pageNumber + 1);
$('#pageInput').onchange = event => goTo(event.target.value);
$('#zoomOut').onclick = () => { zoomIndex = Math.max(0, zoomIndex - 1); updateControls(); render(); };
$('#zoomIn').onclick = () => { zoomIndex = Math.min(ZOOM_STEPS.length - 1, zoomIndex + 1); updateControls(); render(); };
$('#shelfStatus').onchange = event => saveStatus(event.target.value);
$('#markRead').onclick = () => { $('#shelfStatus').value = 'lido'; saveStatus('lido'); };
$('#notesToggle').onclick = () => toggleNotes();
$('#notesClose').onclick = () => toggleNotes(false);
document.addEventListener('keydown', event => {
  if (!pdf || event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.target.closest('input, textarea, select')) return;
  if (['ArrowRight', 'PageDown'].includes(event.key)) { event.preventDefault(); goTo(pageNumber + 1); }
  if (['ArrowLeft', 'PageUp'].includes(event.key)) { event.preventDefault(); goTo(pageNumber - 1); }
  if (event.key === 'Home') { event.preventDefault(); goTo(1); }
  if (event.key === 'End') { event.preventDefault(); goTo(pdf.numPages); }
});
let resizeTimer = null;
window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(render, 150); });
window.addEventListener('pagehide', saveOnExit);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveOnExit(); });

/* ---------- Início ---------- */

async function start() {
  try {
    const session=await api('/api/me');
    const uid=session.user?.id||session.id;
    localKey='todiox:reader:'+String(uid||'local')+':'+bookId;
    bookmarks=readLocal(localKey+':bookmarks',[]);highlights=readLocal(localKey+':highlights',{});
    $('#readerTheme').value=readLocal('todiox:reader-theme','dark');document.body.dataset.theme=$('#readerTheme').value;
    $('#flipEnabled').checked=readLocal('todiox:reader-flip',!matchMedia('(prefers-reduced-motion: reduce)').matches);
    document.body.classList.add('ok');
  } catch {
    location.replace('/login.html?returnTo=' + encodeURIComponent(location.pathname + location.search));
    return;
  }
  if (!bookId) { setMessage('Livro não informado.'); return; }
  try {
    const [catalog, shelf] = await Promise.all([
      api('/api/books?id=' + encodeURIComponent(bookId)),
      api('/api/favorites')
    ]);
    book = (catalog.books || []).find(item => item.id === bookId);
    entry = (shelf.shelf || []).find(item => item.bookId === bookId) || null;
  } catch (error) {
    setMessage(error.message || 'Não foi possível carregar o livro.');
    return;
  }
  if (!book) { $('#bookTitle').textContent = 'Livro não encontrado'; setMessage('Este livro não existe ou não está mais publicado.'); return; }

  $('#bookTitle').textContent = book.title;
  $('#bookAuthor').textContent = book.author || '';
  document.title = book.title + ' — Cartellibro';
  $('#shelfStatus').value = entry?.status || '';
  if (params.get('notes') === '1') toggleNotes(true);
  loadNotes();

  const url = book.stableDownloadUrl ? '/api/book-download?id='+encodeURIComponent(bookId) : fileUrl(book.downloadUrl);
  if (!url) {
    $('#noteOnPage').checked = false;
    $('#noteOnPage').disabled = true;
    setMessage('Este livro ainda não tem um arquivo para leitura no site. Suas anotações continuam disponíveis ao lado.');
    return;
  }
  try {
    let loading;
    const source = book.protectedPdf
      ? await (await import('/protected-pdf.js')).protectedSource(bookId, pdfjsLib, (cause) => {
          setMessage(cause?.retryAfter ? cause.message : 'Leitura interrompida. Verifique sua conexão e reabra o livro.', {href: location.href, label:'Reabrir'});
          loading?.destroy().catch(() => {});
        })
      : {url};
    loading = pdfjsLib.getDocument({
      ...source,
      standardFontDataUrl: '/vendor/pdfjs/standard_fonts/',
      wasmUrl: '/vendor/pdfjs/wasm/',
      isEvalSupported: false
    });
    // Livros grandes demoram a baixar: mostra a porcentagem enquanto carrega.
    loading.onProgress = ({ loaded, total }) => {
      if (total) setMessage('Carregando livro… ' + Math.min(99, Math.round((loaded / total) * 100)) + '%');
    };
    pdf = await loading.promise;
  } catch (error) {
    console.error(error);
    $('#noteOnPage').checked = false;
    $('#noteOnPage').disabled = true;
    if (error.status === 429) {
      setMessage(error.retryAfter ? error.message : 'Muitas solicitações de leitura. Aguarde antes de reabrir o livro.');
      return;
    }
    if (book.protectedPdf) {
      setMessage('Não foi possível abrir o PDF protegido. Confira seu login e tente novamente.', {href: location.href, label: 'Reabrir'});
      return;
    }
    setMessage('Não foi possível abrir este arquivo no leitor. Ele pode não ser um PDF ou o servidor onde está hospedado não permite a leitura por outros sites.', { href: url, label: 'Abrir o arquivo original' });
    return;
  }

  const requested = Math.round(Number(params.get('page')))||0;
  savedPage = entry?.currentPage || null;
  pageNumber = Math.min(Math.max(1, requested || savedPage || 1), pdf.numPages);
  setMessage('');
  canvas.hidden = true;
  $('#pageInput').disabled = false;
  updateControls();
  renderNotes(); // agora as páginas das anotações são clicáveis
  await render();
  if (!requested && savedPage > 1) setSaveState('Continuando da página ' + pageNumber);
  scheduleSave(); // abrir o livro já registra a página (e coloca em "Lendo")
  stage.focus({ preventScroll: true });
}
start();
