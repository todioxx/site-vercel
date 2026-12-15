import { mountSurprise } from './editorial-surprise.js?v=1';
import { mountPortal } from './editorial-portal.js';
import { DEFAULT_CAROUSEL } from './editorial-config.js';
import { api } from './api-client.js';
import { wrapIndex,cardPosition,cardAppearance,dragProgress,releaseDelta } from './editorial-motion.js';

const root=document.querySelector('#editorial-banner');
const make=(tag,cls,text,parent)=>{const el=document.createElement(tag);el.className=cls||'';el.textContent=text||'';parent?.append(el);return el};
const button=(cls,text,parent,click)=>{const el=make('button',cls,text,parent);el.type='button';el.onclick=click;return el};
const initials=name=>name.split(/\s+/).filter(Boolean).map(s=>s[0]).slice(0,2).join('');
function portrait(author,parent,cls){
  const box=make('div',cls,'',parent);
  box.textContent=initials(author.name);
  if(author.photo){
    const img=make('img','','',box);img.alt=author.name;img.draggable=false;img.referrerPolicy='no-referrer';
    img.onload=()=>{for(const node of [...box.childNodes])if(node!==img)node.remove()};
    img.onerror=()=>img.remove();img.src=author.photo;
  }
  return box;
}

async function init(){
  let config=DEFAULT_CAROUSEL;
  try { const result=await api('/api/carousel');if(Array.isArray(result.config?.slides))config=result.config; }
  catch(error){console.warn('Carrossel: utilizando os destaques padrão.',error.message);}
  const pages=config.slides.filter(s=>s.enabled), authors=config.authors||[];
  const featured=[...authors];
  for(let i=featured.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[featured[i],featured[j]]=[featured[j],featured[i]];}
  featured.splice(3);
  const count=pages.length;
  if(!count){root.hidden=true;return;}
  let active=Math.max(0,pages.findIndex(page=>page.id==='authors'));
  let progress=0, animation=0, dragging=null, suppressClick=false, direction=1;
  const mod=n=>wrapIndex(n,count);
  const viewport=make('div','editorial-flow','',root);
  viewport.setAttribute('aria-roledescription','carrossel');
  viewport.setAttribute('aria-label','Descoberta literária');
  viewport.tabIndex=0;
  const controls=make('div','editorial-controls','',root);
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const cards=pages.map((page,i)=>{
    const stage=make('article','editorial-stage editorial-slide-'+page.id,'',viewport);
    const content=make('div','editorial-content','',stage);
    const preview=button('editorial-preview-hit',page.preview,stage,()=>goTo(i));
    preview.setAttribute('aria-label','Ir para '+page.preview);
    return {stage,content,preview,page,detail:false};
  });

  const normalize = value => String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
  function renderShelf(i,author){
    const {stage,content}=cards[i];
    stage.className='editorial-stage editorial-slide-authors editorial-shelf-stage';
    content.replaceChildren();
    const shelf=make('div','editorial-shelf','',content);
    button('editorial-action','← Sobre o autor',shelf,()=>renderCard(i,author));
    make('h2','',author.name,shelf);
    const grid=make('div','editorial-book-grid','',shelf);
    const fill=()=>{
      if(!grid.isConnected)return;
      grid.replaceChildren();
      const catalog=window.todioxEditorialCatalog;
      if(!catalog){make('p','','Carregando catálogo…',grid);return;}
      const matches=catalog.books.filter(b=>normalize(b.author)===normalize(author.name));
      for(let i=matches.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[matches[i],matches[j]]=[matches[j],matches[i]];}
      for(const book of matches.slice(0,3)){
        const btn=button('editorial-book','',grid,()=>catalog.open(book.id));
        if(book.cover){const img=make('img','','',btn);img.src=book.cover;img.alt=book.title;img.draggable=false;img.onerror=()=>img.remove();}
        make('span','',book.title,btn);
      }
      if(!matches.length)make('p','','Nenhuma obra deste autor no catálogo.',grid);
    };
    fill();
    if(!window.todioxEditorialCatalog)window.addEventListener('todiox-catalog-ready',fill,{once:true});
    if(!reduced.matches)shelf.animate([{opacity:0,transform:'translateY(12px) scale(.98)'},{opacity:1,transform:'none'}],{duration:320,easing:'ease-out'});
    shelf.querySelector('button')?.focus({preventScroll:true});
  }
  function renderCard(i,author=null){
    const {stage,content,page}=cards[i];
    cards[i].detail=!!author;
    content.replaceChildren();
    stage.className='editorial-stage editorial-slide-'+page.id+(author?' editorial-detail':'');
    stage.style.backgroundImage=(!author&&page.background)?'linear-gradient(90deg,#0006,#0003),url('+JSON.stringify(page.background)+')':'';
    if(author){
      portrait(author,content,'editorial-portrait');
      const bio=make('div','editorial-bio','',content);
      const back=button('editorial-action','← Outros autores',bio,()=>renderCard(i));
      make('h2','',author.name,bio);
      make('p','editorial-meta',[author.years,author.country,author.genre].filter(Boolean).join(' · '),bio);
      make('p','editorial-biography',author.bio,bio);
      button('editorial-action editorial-primary',page.button,bio,()=>{
        renderShelf(i,author);
      });
      back.focus({preventScroll:true});
      return;
    }
    const panel=make('div','editorial-glass','',content);
    if(page.id==='authors')make('div','editorial-eyebrow','DESCOBERTA LITERÁRIA',panel);
    make('h2','',page.title,panel);
    if(page.description)make('p','',page.description,panel);
    if(page.id==='authors'){
      const grid=make('div','editorial-authors','',panel);
      if(!authors.length)make('p','','Nenhum autor em destaque ainda.',grid);
      for(const a of featured){
        const btn=button('editorial-author','',grid,()=>renderCard(i,a));
        portrait(a,btn,'editorial-avatar');make('span','',a.name,btn);make('small','editorial-author-meta',a.genre||a.country,btn);
      }
      const credit=make('a','editorial-credit','Imagem: Yair Haklai / Wikimedia Commons · CC BY-SA 4.0',content);credit.href='https://commons.wikimedia.org/wiki/File:Interior_of_the_Old_Library,_Trinity_College,_Dublin.jpg';credit.target='_blank';credit.rel='noopener noreferrer';credit.hidden=page.background!==DEFAULT_CAROUSEL.slides.find(s=>s.id==='authors').background;
    }else if(page.id==='infinite'){
      const link=make('a','editorial-action',page.button,panel);link.href='/infinite.html';link.draggable=false;mountPortal(content,link);
    }else{
      const btn=button('editorial-action',page.button,panel,()=>{});
      if(!page.background){stage.style.backgroundImage='linear-gradient(90deg,#120e0bd9,#21170b55),url('+JSON.stringify(DEFAULT_CAROUSEL.slides.find(s=>s.id==='authors').background)+')';const credit=make('a','editorial-credit','Imagem: Yair Haklai / Wikimedia Commons · CC BY-SA 4.0',content);credit.href='https://commons.wikimedia.org/wiki/File:Interior_of_the_Old_Library,_Trinity_College,_Dublin.jpg';credit.target='_blank';credit.rel='noopener noreferrer';}
      mountSurprise(content,btn,page.button);
    }
  }
  cards.forEach((_,i)=>renderCard(i));
  const prev=button('editorial-arrow','‹',controls,()=>settle(-1));
  prev.setAttribute('aria-label','Destaque anterior');
  const dots=pages.map((page,i)=>{
    const dot=button('editorial-dot','',controls,()=>goTo(i));dot.setAttribute('aria-label',page.preview);return dot;
  });
  const next=button('editorial-arrow','›',controls,()=>settle(1));
  next.setAttribute('aria-label','Próximo destaque');
  controls.hidden=count===1;

  const spacing=()=>Math.max(75,viewport.clientWidth*(viewport.clientWidth<600?.35:.31));
  function paint(){
    const step=spacing();
    for(let i=0;i<count;i++){
      const {stage,content,preview}=cards[i], pos=cardPosition(i,active,count,progress,direction);
      const {scale,opacity,contentOpacity,labelOpacity,zIndex}=cardAppearance(pos);
      content.style.opacity=contentOpacity;
      preview.style.opacity=labelOpacity;
      stage.style.transform='translate3d(calc(-50% + '+(pos*step)+'px),0,0) scale('+scale+')';
      stage.style.opacity=String(opacity);
      stage.style.zIndex=String(zIndex);
      stage.dataset.side=pos<0?'left':'right';
      stage.style.visibility=opacity<.015?'hidden':'visible';
    }
  }
  function sync(){
    cards.forEach(({stage,content,preview},i)=>{
      const isActive=i===active;
      stage.dataset.active=String(isActive);
      content.inert=!isActive;
      preview.hidden=isActive;
      preview.tabIndex=-1;
      dots[i].setAttribute('aria-pressed',String(isActive));
    });
    paint();
  }
  function settle(delta){
    if(count<2||animation)return;
    if(delta)direction=Math.sign(delta);
    const start=progress,target=delta,begin=performance.now(),duration=reduced.matches?0:Math.max(180,340*Math.abs(target-start));
    function finish(){
      if(delta){
        const old=active;active=mod(active+delta);
        if(cards[old].detail)renderCard(old);
      }
      progress=0;animation=0;sync();
    }
    if(!duration){finish();return;}
    const tick=now=>{
      const t=Math.min(1,(now-begin)/duration);
      progress=start+(target-start)*(1-Math.pow(1-t,3));
      paint();
      if(t<1)animation=requestAnimationFrame(tick);else finish();
    };
    animation=requestAnimationFrame(tick);
  }
  function goTo(i){
    if(i===active||animation||dragging)return;
    const delta=mod(i-active);settle(delta>count/2?delta-count:delta);
  }
  viewport.addEventListener('pointerdown',e=>{
    if(count<2||animation||dragging||!e.isPrimary||e.button!==0)return;
    suppressClick=false;
    dragging={id:e.pointerId,x:e.clientX,y:e.clientY,lastX:e.clientX,lastTime:performance.now(),velocity:0,moved:false};
  });
  viewport.addEventListener('pointermove',e=>{
    const d=dragging;if(!d||d.id!==e.pointerId)return;
    const dx=e.clientX-d.x,dy=e.clientY-d.y;
    if(!d.moved){
      if(Math.abs(dy)>10&&Math.abs(dy)>Math.abs(dx)){dragging=null;return;}
      if(Math.abs(dx)<7||Math.abs(dx)<Math.abs(dy))return;
      d.moved=true;suppressClick=true;viewport.classList.add('is-dragging');viewport.setPointerCapture(e.pointerId);
    }
    e.preventDefault();
    const now=performance.now(),elapsed=now-d.lastTime;
    if(elapsed>0){d.velocity=(e.clientX-d.lastX)/elapsed;d.lastX=e.clientX;d.lastTime=now;}
    direction=dx<0?1:-1;
    progress=dragProgress(dx,spacing());paint();
  });
  function release(e,cancel=false){
    const d=dragging;if(!d||d.id!==e.pointerId)return;
    dragging=null;
    viewport.classList.remove('is-dragging');
    if(viewport.hasPointerCapture(e.pointerId))viewport.releasePointerCapture(e.pointerId);
    if(!d.moved)return;
    settle(releaseDelta(progress,d.velocity,performance.now()-d.lastTime,cancel));
  }
  window.addEventListener('pointerup',e=>release(e));
  window.addEventListener('pointercancel',e=>release(e,true));
  viewport.addEventListener('lostpointercapture',e=>release(e,true));
  viewport.addEventListener('dragstart',e=>e.preventDefault());
  viewport.addEventListener('click',e=>{
    if(suppressClick&&e.detail!==0){e.preventDefault();e.stopImmediatePropagation();suppressClick=false;}
  },true);
  root.addEventListener('keydown',e=>{
    if(!['ArrowLeft','ArrowRight'].includes(e.key))return;
    e.preventDefault();e.stopPropagation();settle(e.key==='ArrowLeft'?-1:1);
  });
  if('ResizeObserver' in window)new ResizeObserver(paint).observe(viewport);
  sync();
}

if(root)init().catch(error=>{console.error(error);root.hidden=true});
