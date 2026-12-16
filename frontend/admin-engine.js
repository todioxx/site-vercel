import { transformObject } from './clube/engine/editor-model.js';
import { npcStep, validateNpcs } from './clube/engine/npcs.js';
import { api } from './api-client.js';
import { TILE, WALK_SPEED } from './clube/map.js';
import { renderMap } from './clube/tiles.js';
import { avatarSprite, seatedAvatarSprite, SPRITE_H, SPRITE_W } from './clube/avatar.js';
import { DEFAULT_AVATAR } from './clube/avatar-data.js';
import { BLOCKING_TILES } from './clube/engine/tile-world.js';
import { PALETTE, AREAS, freshDraft, validateDraft, layoutFor, lineCells, paintTile, eraseObject, previewSpawn, createHistory } from './clube/engine/editor-model.js';

import { objectIndex, propertiesFor, setProperties, defaultProperties, GENRE_AUTO, booksForObject, resolveAction, portalSpawn, isSeatTile, seatPosition } from './clube/engine/objects.js';

const $ = id => document.getElementById(id);
async function start() {
  let user;
  try { ({user}=await api('/api/me')); }
  catch { $('auth-status').textContent='Entre com uma conta de administrador para abrir o editor.'; return; }
  if(user?.role!=='admin'){ $('auth-status').textContent='O editor é exclusivo da administração.'; return; }

  // A chave anterior é mantida para recuperar e migrar rascunhos v1 automaticamente.
  const key='cartellibro:engine:draft:v1:'+user.id;
  const say=text=>{$('notice').textContent=text;};
  let initial=freshDraft(), initialNotice='';
  try{
    const saved=localStorage.getItem(key);
    if(saved) {initial=validateDraft(JSON.parse(saved));initialNotice='Rascunho recuperado deste navegador.';}
  }catch{initialNotice='Não foi possível recuperar o rascunho. O mapa original foi aberto.';}
  const history=createHistory(initial);
  const canvas=$('map'),ctx=canvas.getContext('2d');
  let area='biblioteca', selected='.', layout, image, stroke=null, preview=null, frame=0, keys=new Set(), lastFrame=0;
  let hover=null, ghost=null;
  let tool='paint', picked=null, index=null, catalogPromise=null, catalog=null, dialogVersion=0;
  const labels=Object.fromEntries(PALETTE.flatMap(([,items])=>items.map(([id,name,color])=>[id,{name,color}])));
    for(const char of 'ABCDTXYZ')labels[char]={name:'ABCD'.includes(char)?'Mesa '+char:'Mesa (2×2)',color:'#b88550'};
  const movement={ArrowUp:[0,-1],KeyW:[0,-1],ArrowDown:[0,1],KeyS:[0,1],ArrowLeft:[-1,0],KeyA:[-1,0],ArrowRight:[1,0],KeyD:[1,0]};
  const offset=()=>area==='jardim'?layout.gardenOffset:0;
  function select(char){
    selected=char;picked=null;setTool('paint');
    document.querySelectorAll('.piece').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tile===char)));
    $('selection').textContent=labels[char].name;$('swatch').style.background=labels[char].color;
    $('selection-rule').textContent=BLOCKING_TILES.includes(char)?'Bloqueia caminhada':'Área caminhável';
    if(image)render();
  }

  function setTool(mode){
    if(marking){marking=null;markDrag=null;markHover=null;markBar.hidden=true;markBar.style.display='none';}transformMode=null;npcMode=false;tool=mode;hover=null;ghost=null;
    $('select-object').setAttribute('aria-pressed',String(mode==='select'));
    $('paint-tool').setAttribute('aria-pressed',String(mode==='paint'));
    $('erase-tool').setAttribute('aria-pressed',String(mode==='erase'));
    canvas.classList.toggle('selecting',mode==='select');canvas.classList.toggle('erasing',mode==='erase');
    if(mode==='paint'){
      picked=null;$('object-form').hidden=true;
      $('object-hint').textContent='Use a ferramenta Selecionar objeto e clique no cenário.';
      $('object-hint').hidden=false;
      document.querySelectorAll('.piece').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tile===selected)));
    }else if(mode==='erase'){
      picked=null;showProperties(null);$('object-hint').textContent='Clique em um objeto para apagar a peça inteira.';
      $('selection').textContent='Borracha';$('selection-rule').textContent='Desfazer recupera o objeto';
      document.querySelectorAll('.piece').forEach(b=>b.setAttribute('aria-pressed','false'));
    }else{
      document.querySelectorAll('.piece').forEach(b=>b.setAttribute('aria-pressed','false'));
      if(!picked){showProperties(null);$('object-hint').textContent='Clique em um objeto do mapa para editar suas propriedades.';}
    }
  }
  $('select-object').addEventListener('click',()=>{finish();stopPreview();setTool('select');render();});
  $('paint-tool').addEventListener('click',()=>{finish();stopPreview();select(selected);});
  $('erase-tool').addEventListener('click',()=>{finish();stopPreview();setTool('erase');render();say('Borracha ativa: clique no objeto que deseja remover.');});

  function getCatalog(){
    if(catalog)return Promise.resolve(catalog);
    if(!catalogPromise)catalogPromise=api('/api/books').then(data=>{
      catalog=(Array.isArray(data.books)?data.books:[]).filter(b=>b&&typeof b.id==='string').map(b=>({
        id:b.id,title:String(b.title||'Sem título'),author:String(b.author||''),genre:String(b.genre||'').trim()||'Outros',coverUrl:b.coverUrl
      }));
      return catalog;
    }).catch(error=>{catalogPromise=null;throw error;});
    return catalogPromise;
  }
  function option(value,label){const el=document.createElement('option');el.value=value;el.textContent=label;return el;}
  function setOptions(el,entries,value){
    el.replaceChildren(...entries.map(([id,label])=>option(id,label)));
    if(!entries.some(([id])=>id===value))el.append(option(value,value||'Não selecionado'));
    el.value=value;
  }
  function updateCatalogFields(){
    if(!picked||!$('object-interactive').checked)return;
    const action=$('object-action').value;
    if(action!=='books'&&action!=='discussion')return;
    const id=picked.id,field=action==='books'?'genre':'book';
    const status=$(field+'-status');
    status.textContent=catalog?'':'Consultando o catálogo…';
    getCatalog().then(books=>{
      if(picked?.id!==id||$('object-action').value!==action||!$('object-interactive').checked)return;
      if(action==='books'){
        const choices=[['','Todos os livros']];
        if(/^[1-8]$/.test(picked.char))choices.unshift([GENRE_AUTO,'Automático (estante original)']);
        const genres=[...new Set(books.map(b=>b.genre))].sort((a,b)=>a.localeCompare(b,'pt-BR'));
        setOptions($('object-genre'),choices.concat(genres.map(g=>[g,g])),$('object-genre').value);
        status.textContent=genres.length+' gêneros disponíveis';
      }else{
        const choices=[['','Escolher ao iniciar']];
        const sorted=[...books].sort((a,b)=>a.title.localeCompare(b.title,'pt-BR'));
        setOptions($('object-book'),choices.concat(sorted.map(b=>[b.id,b.title+(b.author?' — '+b.author:'')])),$('object-book').value);
        status.textContent=books.length+' livros publicados';
      }
    }).catch(()=>{if(picked?.id===id&&$('object-action').value===action)status.textContent='Catálogo indisponível. Troque de ação e volte para tentar novamente.';});
  }
  function syncFields(){
    const action=$('object-action').value,enabled=$('object-interactive').checked;
    $('action-fields').hidden=!enabled;
    for(const [field,type] of [['genre','books'],['book','discussion'],['destination','portal'],['message','message'],['sit','sit']])$(field+'-field').hidden=action!==type;
    if(enabled)updateCatalogFields();
  }
  function showProperties(object){
    picked=object;
    if(!object){
      $('object-form').hidden=true;$('object-hint').hidden=false;
      $('object-hint').textContent='Não há objeto nesse ladrilho. Selecione uma peça do cenário.';
      $('selection').textContent='Nenhum objeto';$('selection-rule').textContent='';$('swatch').style.background='#38343f';return;
    }
    const p=propertiesFor(history.draft,object);
    $('object-hint').hidden=true;$('object-form').hidden=false;
    $('selection').textContent=p.name||labels[object.char].name;$('swatch').style.background=labels[object.char].color;
    $('selection-rule').textContent=(p.collision?'Com colisão':'Sem colisão')+(p.interactive?' · Interativo':' · Decoração');
    $('object-coordinates').textContent='Coluna '+(object.x+1)+' · Linha '+(object.y+1)+' · '+object.cells.length+' ladrilho(s)';
    $('object-name').value=p.name;
    $('object-collision').checked=p.collision;$('object-interactive').checked=p.interactive;
    $('sit-option').hidden=!isSeatTile(object.char);$('sit-option').disabled=!isSeatTile(object.char);
    $('object-action').value=p.action;$('object-destination').value=p.destination;$('object-message').value=p.message;
    const genres=[['','Todos os livros']];
    if(/^[1-8]$/.test(object.char))genres.unshift([GENRE_AUTO,'Automático (estante original)']);
    setOptions($('object-genre'),genres,p.genre);setOptions($('object-book'),[['','Escolher ao iniciar']],p.bookId);
    syncFields();
  }
  $('object-action').addEventListener('change',syncFields);$('object-interactive').addEventListener('change',syncFields);
  $('object-form').addEventListener('submit',event=>{
    event.preventDefault();if(!picked)return;
    const before=history.snapshot();
    try{
      setProperties(history.draft,picked,{name:$('object-name').value,collision:$('object-collision').checked,interactive:$('object-interactive').checked,
        action:$('object-action').value,genre:$('object-genre').value,bookId:$('object-book').value,destination:$('object-destination').value,message:$('object-message').value});
      history.commit(before);rebuild();say('Propriedades aplicadas ao rascunho. Salve para preservar.');
    }catch(error){say(error.message);}
  });
  $('reset-object').addEventListener('click',()=>{
    if(!picked)return;const before=history.snapshot();
    setProperties(history.draft,picked,defaultProperties(picked));history.commit(before);rebuild();say('Propriedades originais restauradas.');
  });

  const dialog=$('action-dialog'),content=$('action-content');
  function closeDialog(){dialogVersion++;if(dialog.open)dialog.close();}
  $('close-action').addEventListener('click',closeDialog);
  dialog.addEventListener('close',()=>{dialogVersion++;if(preview)canvas.focus({preventScroll:true});});
  function paragraph(text){const el=document.createElement('p');el.textContent=text;return el;}
  function bookCard(book){
    const card=document.createElement('a');card.className='preview-book';card.href='/reader.html?bookId='+encodeURIComponent(book.id);card.target='_blank';card.rel='noopener noreferrer';
    let cover;
    try{const url=new URL(book.coverUrl,location.origin);if(book.coverUrl&&['https:','http:'].includes(url.protocol))cover=url.href;}catch{}
    if(cover){const img=document.createElement('img');img.src=cover;img.alt='';img.loading='lazy';img.referrerPolicy='no-referrer';card.append(img);}
    else{const empty=document.createElement('div');empty.className='no-cover';empty.textContent='Sem capa';card.append(empty);}
    const name=document.createElement('strong');name.textContent=book.title;
    const author=document.createElement('span');author.textContent=book.author;card.append(name,author);return card;
  }
  function standUp(){
    if(!preview?.seat)return false;
    const {stand}=preview.seat;
    preview.x=stand.x;preview.y=stand.y;preview.seat=null;preview.walk=0;
    say('Você levantou da cadeira.');render();return true;
  }
  async function activate(object){
    if(!preview||dialog.open)return;
    const action=resolveAction(history.draft,object);
    if(!action)return;
    keys.clear();preview.walk=0;
    if(action.type==='sit'){
      if(preview.seat?.id===object.id){standUp();return;}
      const seat=seatPosition(layout,object);
      if(!seat){say('Esta cadeira precisa de espaço livre ao lado para levantar.');return;}
      standUp();preview.seat=seat;preview.x=seat.x;preview.y=seat.y;preview.dir=seat.dir;
      say('Você está sentado. Clique na cadeira novamente ou use WASD/setas para levantar.');render();return;
    }
    standUp();
    if(action.type==='portal'){
      const spawn=portalSpawn(layout,action.destination);
      if(!spawn){say('O destino não possui espaço livre para o avatar.');return;}
      area=spawn.area;preview={x:spawn.x,y:spawn.y,dir:'down',walk:0};picked=null;showProperties(null);syncArea();rebuild();
      $('viewport').scrollTo({left:Math.max(0,spawn.x*Number($('zoom').value)-$('viewport').clientWidth/2),top:Math.max(0,(spawn.y-offset()*TILE)*Number($('zoom').value)-$('viewport').clientHeight/2)});
      say('Portal testado: '+action.destination+'.');return;
    }
    $('action-title').textContent=action.name;
    content.replaceChildren(paragraph(action.type==='message'?(action.message||'Nenhuma mensagem configurada.'):'Carregando catálogo…'));
    const ticket=++dialogVersion;dialog.showModal();
    if(action.type==='message')return;
    try{
      const books=await getCatalog();
      if(!dialog.open||dialogVersion!==ticket)return;
      if(action.type==='books'){
        const list=booksForObject(books,object,action);
        content.replaceChildren(paragraph(list.length+' livro(s) nesta estante. Selecione um para abrir a leitura.'));
        const grid=document.createElement('div');grid.className='preview-books';content.append(grid);
        let index=0;const more=document.createElement('button');more.type='button';more.className='preview-more';more.textContent='Mostrar mais livros';
        function append(){for(const book of list.slice(index,index+24))grid.append(bookCard(book));index+=24;more.hidden=index>=list.length;}
        append();more.addEventListener('click',append);content.append(more);
        if(!list.length)grid.append(paragraph('Nenhum livro corresponde ao gênero escolhido.'));
      }else{
        content.replaceChildren(paragraph('Prévia da discussão literária. Nenhuma conversa é criada no multiplayer.'));
        const select=document.createElement('select');
        select.setAttribute('aria-label','Livro da discussão');
        const sorted=[...books].sort((a,b)=>a.title.localeCompare(b.title,'pt-BR'));
        setOptions(select,[['','Escolha um livro']].concat(sorted.map(b=>[b.id,b.title])),action.bookId);
        const detail=document.createElement('div');detail.className='discussion-preview';
        function showBook(){const book=books.find(b=>b.id===select.value);detail.replaceChildren(paragraph(book?'Discussão sobre: '+book.title:'Escolha um livro para testar a mesa.'),paragraph('Aqui os participantes entrariam na sala de discussão após a publicação do mapa.'));}
        select.addEventListener('change',showBook);content.append(select,detail);showBook();
      }
    }catch{if(dialog.open&&dialogVersion===ticket)content.replaceChildren(paragraph('Não foi possível consultar os livros. Feche e tente novamente.'));}
  }
  function interactNear(){
    if(!preview||dialog.open)return;
    if(preview.seat){standUp();return;}
    let target=null,best=TILE*1.4;
    for(const object of index.objects){
      if(!propertiesFor(history.draft,object).interactive)continue;
      for(const {x,y} of object.cells){
        const tx=x*TILE,ty=(y+offset())*TILE;
        const d=Math.hypot(preview.x-Math.max(tx,Math.min(preview.x,tx+TILE)),preview.y-Math.max(ty,Math.min(preview.y,ty+TILE)));
        if(d<best){best=d;target=object;}
      }
    }
    if(target)activate(target);else say('Aproxime-se de um objeto interativo ou clique nele para testar.');
  }
  for(const [name,items] of PALETTE){
    const title=document.createElement('h3');title.textContent=name;
    const collection=document.createElement('div');collection.className='pieces';
    for(const [char,label,color] of items){
      const button=document.createElement('button');button.type='button';button.className='piece';button.dataset.tile=char;
      const swatch=document.createElement('span');swatch.style.background=color;swatch.setAttribute('aria-hidden','true');
      const text=document.createElement('span');text.textContent=label;button.append(swatch,text);
      button.addEventListener('click',()=>{finish();stopPreview();select(char);});
      collection.append(button);
    }
    $('palette').append(title,collection);
  }

  function updateHistory(){
    $('undo').disabled=!history.canUndo;$('redo').disabled=!history.canRedo;
  }
  function zoom(){
    const z=Number($('zoom').value);canvas.style.width=canvas.width*z+'px';canvas.style.height=canvas.height*z+'px';
    $('zoom-value').textContent=Math.round(z*100)+'%';if(image)render();
  }
  let npcMode=false,npcAnchor=null,npcSelected=null;
  const npcStates=new Map();
  const bubbleLayer=document.createElement('div');bubbleLayer.style.cssText='position:absolute;inset:0;pointer-events:none;z-index:3';
  const mapWrap=document.createElement('div');mapWrap.style.cssText='position:relative;width:max-content;height:max-content';canvas.before(mapWrap);mapWrap.append(canvas,bubbleLayer);
  const bubbles=new Map();
  function drawBubble(n,st){
    if(!n.speech.trim())return;
    let b=bubbles.get(n.id);if(!b){b=document.createElement('div');b.style.cssText='position:absolute;transform:translate(-50%,-100%);background:#fff;color:#24212b;border:1px solid #d5d0db;border-radius:12px;padding:7px 12px;font:500 14px/1.4 system-ui,sans-serif;max-width:260px;width:max-content;white-space:pre-wrap;overflow-wrap:anywhere;box-shadow:0 3px 10px #0004;text-align:center';const tail=document.createElement('span');tail.style.cssText='position:absolute;left:calc(50% - 5px);bottom:-5px;width:9px;height:9px;background:white;transform:rotate(45deg);border-right:1px solid #d5d0db;border-bottom:1px solid #d5d0db';const label=document.createElement('span');b.append(label,tail);bubbleLayer.append(b);bubbles.set(n.id,b);}
    const z=Number($('zoom').value),lines=n.speech.split('\n').filter(Boolean);
    b.firstChild.textContent=preview&&st.until>performance.now()?lines[st.line%Math.max(1,lines.length)]||'':'•••';
    b.style.left=st.x*z+'px';b.style.top=Math.max(24,(st.y-SPRITE_H-6)*z)+'px';b.hidden=false;
  }
  const npcList=document.createElement('dialog');npcList.style.cssText='width:min(480px,90vw);max-height:75vh;overflow:auto';
  document.body.append(npcList);
  function showNpcList(){
    npcList.replaceChildren();const title=document.createElement('h2');title.textContent='NPCs do cenário';npcList.append(title);
    const add=document.createElement('button');add.textContent='+ Adicionar NPC';add.onclick=()=>{npcList.close();npcAnchor=null;npcSelected=null;setTool('select');npcMode=true;say('Clique em um piso livre para adicionar NPC.');};npcList.append(add);
    for(const n of history.draft.npcs){const b=document.createElement('button');b.style.cssText='display:block;width:100%;text-align:left;margin:8px 0;padding:12px';b.textContent=n.name+' · '+n.area+' · '+(n.action==='walk'?'Caminhando':'Parado');b.onclick=()=>{npcList.close();area=n.area;syncArea();setTool('select');npcMode=true;rebuild();openNpc(n);};npcList.append(b);}
    const close=document.createElement('button');close.textContent='Fechar';close.onclick=()=>npcList.close();npcList.append(close);npcList.showModal();
  }
  let marking=null,markDrag=null,markHover=null;
  const markBar=document.createElement('div');markBar.hidden=true;markBar.style.cssText='margin:8px 0;display:none;gap:6px;flex-wrap:wrap';
  $('palette').prepend(markBar);
  for(const [label,fn] of [['Concluir área',()=>finishMark(true)],['Cancelar área',()=>finishMark(false)],['Limpar blocos',()=>{if(marking){marking.cells=new Map([[marking.n.x+','+marking.n.y,{x:marking.n.x,y:marking.n.y}]]);render();}}]]){const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=fn;markBar.append(b);}
  function finishMark(save){if(!marking)return;const {n,cells}=marking;marking=null;markDrag=null;markHover=null;markBar.style.display='none';markBar.hidden=true;const list=[...cells.values()];openNpc(save?{...n,cells:list,left:Math.min(...list.map(c=>c.x)),right:Math.max(...list.map(c=>c.x)),top:Math.min(...list.map(c=>c.y)),bottom:Math.max(...list.map(c=>c.y))}:n);render();}
  function rectangle(a,b){const list=[];for(let y=Math.min(a.y,b.y);y<=Math.max(a.y,b.y);y++)for(let x=Math.min(a.x,b.x);x<=Math.max(a.x,b.x);x++)if(inside({x,y})&&layout.isWalkable(x*TILE+8,(y+offset())*TILE+8))list.push({x,y});return list;}
  const npcButton=document.createElement('button');npcButton.type='button';npcButton.textContent='NPCs: adicionar / editar';$('palette').prepend(npcButton);
  const npcDialog=document.createElement('dialog');
  npcDialog.innerHTML='<form method="dialog"><h2>Configurar NPC</h2><label>Nome <input name="name" maxlength="80" required></label><label>Ação <select name="action"><option value="idle">Parado</option><option value="walk">Caminhar</option></select></label><label>Gatilho <select name="trigger"><option value="click">Clique</option><option value="near">Proximidade</option><option value="auto">Automático</option></select></label><label>Falas (uma por linha)<textarea name="speech" maxlength="2000"></textarea></label><label>Intervalo em segundos <input name="interval" type="number" min="3" max="120" required></label><button value="save">Salvar</button><button value="area" type="button">Marcar área</button><button value="delete" type="button">Excluir</button><button value="cancel" formnovalidate>Cancelar</button></form>';
  document.body.append(npcDialog);
  const nf=npcDialog.querySelector('form');
  nf.style.cssText='display:grid;gap:12px;min-width:260px';for(const el of nf.querySelectorAll('label'))el.style.display='grid';
  function openNpc(n){npcSelected=n;for(const k of ['name','action','trigger','speech','interval'])nf.elements[k].value=n[k];npcDialog.returnValue='';npcDialog.showModal();}
  npcButton.onclick=()=>{finish();stopPreview();showNpcList();};
  npcDialog.addEventListener('close',()=>{if(npcDialog.returnValue!=='save'||!npcSelected)return;const before=history.snapshot();try{const n={...npcSelected};for(const k of ['name','action','trigger','speech'])n[k]=nf.elements[k].value;n.interval=Number(nf.elements.interval.value);const list=history.draft.npcs.filter(a=>a.id!==n.id).concat(n);history.draft.npcs=validateNpcs(list,history.draft);npcSelected=n;history.commit(before);rebuild();}catch(e){say(e.message);}});
  nf.querySelector('[value=delete]').onclick=()=>{const before=history.snapshot();history.draft.npcs=history.draft.npcs.filter(n=>n.id!==npcSelected.id);npcDialog.close('cancel');npcSelected=null;history.commit(before);rebuild();};
  nf.querySelector('[value=area]').onclick=()=>{const n={...npcSelected};for(const k of ['name','action','trigger','speech'])n[k]=nf.elements[k].value;n.interval=Number(nf.elements.interval.value);npcDialog.close('cancel');npcAnchor=null;marking={n,cells:new Map((n.cells||rectangle({x:n.left,y:n.top},{x:n.right,y:n.bottom})).map(c=>[c.x+','+c.y,c]))};marking.cells.set(n.x+','+n.y,{x:n.x,y:n.y});markBar.hidden=false;markBar.style.display='flex';say('Clique para alternar blocos ou arraste para adicionar uma área. Conclua quando terminar.');render();};
  function npcClick(p){
   if(npcAnchor==='start'){npcAnchor=p;return true;}
   if(npcAnchor){const n=npcSelected;const next={...n,left:Math.min(p.x,npcAnchor.x,n.x),right:Math.max(p.x,npcAnchor.x,n.x),top:Math.min(p.y,npcAnchor.y,n.y),bottom:Math.max(p.y,npcAnchor.y,n.y)};npcAnchor=null;openNpc(next);return true;}
   const existing=history.draft.npcs.find(n=>n.area===area&&n.x===p.x&&n.y===p.y);
   if(existing){openNpc(existing);return true;}
   if(!layout.isWalkable(p.x*TILE+8,(p.y+offset())*TILE+8)){say('Escolha um piso livre.');return true;}
   openNpc({id:crypto.randomUUID(),area,x:p.x,y:p.y,left:p.x,right:p.x,top:p.y,bottom:p.y,name:'Bibliotecário',action:'idle',trigger:'click',speech:'Bem-vindo à biblioteca!',interval:10});return true;
  }
  let transformMode=null;
  const transformBar=document.createElement('div');transformBar.style.cssText='display:flex;flex-wrap:wrap;gap:6px;margin:8px 0';
  for(const [mode,label] of [['move','Mover'],['duplicate','Duplicar'],['rotate','Girar 90°']]){
    const b=document.createElement('button');b.type='button';b.textContent=label;transformBar.append(b);
    b.onclick=()=>{if(preview||!picked){say('Selecione um objeto primeiro.');return;}transformMode=mode;if(mode==='rotate'){applyTransform({x:picked.x,y:picked.y});}else say('Clique no destino para '+label.toLowerCase()+'.');};
  }
  $('object-form').before(transformBar);
  function applyTransform(p){
    if(!picked||!transformMode)return;
    const before=history.snapshot(),mode=transformMode;transformMode=null;
    if(!transformObject(history.draft,picked,p.x,p.y,mode)){say('Posição inválida ou ocupada.');render();return;}
    history.commit(before);picked=null;showProperties(null);rebuild();say('Objeto atualizado. Use Desfazer para reverter.');
  }
  function render(){
    for(const b of bubbles.values())b.hidden=true;
    ctx.clearRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(image,0,0);
    if(hover&&ghost&&tool==='paint'&&!preview&&!stroke){
      if(ghost.image){ctx.save();ctx.globalAlpha=.65;ctx.drawImage(ghost.image,0,0);ctx.restore();}
      const size=selected==='T'?2:1;
      ctx.fillStyle=ghost.valid?'#65e6a222':'#ff444455';ctx.strokeStyle=ghost.valid?'#65e6a2':'#ff6666';ctx.lineWidth=1;
      ctx.fillRect(hover.x*TILE,hover.y*TILE,size*TILE,size*TILE);
      ctx.strokeRect(hover.x*TILE+.5,hover.y*TILE+.5,size*TILE-1,size*TILE-1);
    }
    if($('collision').checked){
      ctx.fillStyle='#ef44445e';
      for(let y=0;y<canvas.height/TILE;y++)for(let x=0;x<layout.width;x++){
        if(layout.isBlockingTile(x,y+offset()))ctx.fillRect(x*TILE,y*TILE,TILE,TILE);
      }
    }
    if($('grid').checked&&!preview){
      ctx.strokeStyle='#ffffff24';ctx.lineWidth=.5;ctx.beginPath();
      for(let x=0;x<=canvas.width;x+=TILE){ctx.moveTo(x,0);ctx.lineTo(x,canvas.height);}
      for(let y=0;y<=canvas.height;y+=TILE){ctx.moveTo(0,y);ctx.lineTo(canvas.width,y);}
      ctx.stroke();
    }
    if(tool==='select'&&picked&&!preview){
      ctx.fillStyle='#f4c98635';ctx.strokeStyle='#ffe0a3';ctx.lineWidth=1.2;
      for(const {x,y} of picked.cells){ctx.fillRect(x*TILE,y*TILE,TILE,TILE);ctx.strokeRect(x*TILE+.6,y*TILE+.6,TILE-1.2,TILE-1.2);}
    }
    for(const n of history.draft.npcs.filter(n=>n.area===area)){
      let st=npcStates.get(n.id);if(!st){st={x:n.x*TILE+8,y:n.y*TILE+8,dir:'down',line:0,last:0,until:0};npcStates.set(n.id,st);}
      if(!preview){st.x=n.x*TILE+8;st.y=n.y*TILE+8;ctx.strokeStyle='#65e6a2';for(const c of n.cells||rectangle({x:n.left,y:n.top},{x:n.right,y:n.bottom}))ctx.strokeRect(c.x*TILE+.5,c.y*TILE+.5,TILE-1,TILE-1);}
      ctx.drawImage(avatarSprite(DEFAULT_AVATAR,st.dir,0),Math.round(st.x-SPRITE_W/2),Math.round(st.y-SPRITE_H+1));
      drawBubble(n,st);
    }
    if(marking&&!preview){ctx.fillStyle='#65e6a255';ctx.strokeStyle='#65e6a2';for(const c of marking.cells.values()){ctx.fillRect(c.x*TILE,c.y*TILE,TILE,TILE);ctx.strokeRect(c.x*TILE+.5,c.y*TILE+.5,TILE-1,TILE-1);}if(markHover){ctx.fillStyle='#a0ffbd88';for(const c of rectangle(markDrag||markHover,markHover))ctx.fillRect(c.x*TILE,c.y*TILE,TILE,TILE);}}
    if(preview){
      const y=preview.y-offset()*TILE;
      ctx.fillStyle='#0008';ctx.fillRect(preview.x-5,y-1,10,3);
      const sprite=preview.seat?seatedAvatarSprite(DEFAULT_AVATAR,preview.dir):avatarSprite(DEFAULT_AVATAR,preview.dir,preview.walk?[1,0,2,0][Math.floor(preview.walk*8)%4]:0);
      ctx.drawImage(sprite,Math.round(preview.x-SPRITE_W/2),Math.round(y-SPRITE_H+1));
    }
  }
  function updateGhost(p){
    if(!inside(p)||preview||stroke||tool!=='paint'){hover=null;ghost=null;return;}
    if(hover?.x===p.x&&hover?.y===p.y&&ghost)return;
    hover=p;
    const draft=history.snapshot(),valid=paintTile(draft,area,p.x,p.y,selected);
    ghost={valid,image:valid?renderMap(area,layoutFor(draft)):null};
  }
  function rebuild(){
    ghost=null;npcStates.clear();
    layout=layoutFor(history.draft);index=objectIndex(history.draft,area);image=renderMap(area,layout);
    if(picked&&!preview){picked=index.objects.find(o=>o.id===picked.id)||null;showProperties(picked);}
    if(canvas.width!==image.width||canvas.height!==image.height){canvas.width=image.width;canvas.height=image.height;zoom();}
    ctx.imageSmoothingEnabled=false;
    const rows=history.draft[area], count=rows.length*layout.width;
    let blocked=0;for(let y=0;y<rows.length;y++)for(let x=0;x<layout.width;x++)if(layout.isBlockingTile(x,y+offset()))blocked++;
    const name=area==='jardim'?'Jardim':'Biblioteca e rua';
    $('area-title').textContent=name;$('stat-area').textContent=area==='jardim'?'Jardim':'Biblioteca';
    $('dimensions').textContent=layout.width+' × '+rows.length+' ladrilhos';
    $('stat-tiles').textContent=count;$('stat-blocked').textContent=blocked;$('stat-free').textContent=count-blocked;
    if(hover)updateGhost(hover);
    render();updateHistory();
  }
  function cell(e){
    const rect=canvas.getBoundingClientRect();
    return {x:Math.floor((e.clientX-rect.left)*canvas.width/rect.width/TILE),y:Math.floor((e.clientY-rect.top)*canvas.height/rect.height/TILE)};
  }
  function inside(p){return p.x>=0&&p.y>=0&&p.x<layout.width&&p.y<history.draft[area].length;}
  function paint(p){
    if(!stroke||!inside(p))return;
    const cells=lineCells(stroke.last||p,p);
    if(selected==='T'&&stroke.last)return;
    stroke.last=p;
    let accepted=true;for(const c of cells)if(!paintTile(history.draft,area,c.x,c.y,selected))accepted=false;
    if(!accepted&&selected==='T')say('A mesa precisa de uma área livre de 2×2. Nenhum objeto foi removido.');
    rebuild();
  }
  function finish(){
    if(!stroke)return;
    const before=stroke.before;stroke=null;
    if(history.commit(before))say('Alterações no rascunho. Salve para continuar depois.');
    ghost=null;if(hover)updateGhost(hover);render();updateHistory();
  }
  canvas.addEventListener('pointerdown',e=>{
    if(e.button!==0||stroke)return;
    const p=cell(e);if(!inside(p))return;
    canvas.focus({preventScroll:true});
    if(preview){
      const object=index.at(p.x,p.y);
      const npc=history.draft.npcs.find(n=>{const st=npcStates.get(n.id);return n.area===area&&st&&Math.floor(st.x/TILE)===p.x&&Math.floor(st.y/TILE)===p.y;});if(npc){const st=npcStates.get(npc.id);st.line++;st.until=performance.now()+4000;render();return;}
      if(object&&propertiesFor(history.draft,object).interactive){activate(object);return;}
      const x=p.x*TILE+8,y=(p.y+offset())*TILE+8;
      if(layout.isWalkable(x,y)){standUp();preview.x=x;preview.y=y;render();}
      return;
    }
    if(transformMode&&!preview){applyTransform(p);return;}
    if(npcMode&&!preview){npcClick(p);return;}
    if(tool==='select'){showProperties(index.at(p.x,p.y));render();return;}
    if(tool==='erase'){
      const before=history.snapshot(),object=index.at(p.x,p.y);
      if(eraseObject(history.draft,area,p.x,p.y)){history.commit(before);rebuild();say((object?labels[object.char].name:'Objeto')+' removido. Use Desfazer para recuperar.');}
      else say('Não há objeto para apagar nesse ponto.');
      return;
    }
    stroke={id:e.pointerId,before:history.snapshot(),last:null};
    canvas.setPointerCapture(e.pointerId);paint(p);
  });
  canvas.addEventListener('pointerdown',e=>{if(!marking)return;e.stopImmediatePropagation();e.preventDefault();const p=cell(e);if(!inside(p))return;markDrag=p;markHover=p;canvas.setPointerCapture(e.pointerId);render();},true);
  canvas.addEventListener('pointerup',e=>{if(!marking||!markDrag)return;e.stopImmediatePropagation();const p=cell(e);if(inside(p)){const same=p.x===markDrag.x&&p.y===markDrag.y;for(const c of rectangle(markDrag,p)){const k=c.x+','+c.y;if(same&&marking.cells.has(k)&&!(c.x===marking.n.x&&c.y===marking.n.y))marking.cells.delete(k);else marking.cells.set(k,c);}}markDrag=null;markHover=null;render();},true);
  canvas.addEventListener('pointercancel',()=>{markDrag=null;markHover=null;render();});
  canvas.addEventListener('pointermove',e=>{if(marking){markHover=inside(cell(e))?cell(e):null;render();return;}
    const p=cell(e);
    if(inside(p))$('position').textContent='Coluna '+(p.x+1)+' · Linha '+(p.y+1)+' · '+labels[history.draft[area][p.y][p.x]].name;
    if(transformMode&&picked&&!preview&&inside(p)){render();const draft=history.snapshot(),ok=transformObject(draft,picked,p.x,p.y,transformMode);if(ok){ctx.save();ctx.globalAlpha=.65;ctx.drawImage(renderMap(area,layoutFor(draft)),0,0);ctx.restore();}ctx.strokeStyle=ok?'#65e6a2':'#ff6666';for(const c of picked.cells)ctx.strokeRect((p.x+c.x-picked.x)*TILE+.5,(p.y+c.y-picked.y)*TILE+.5,TILE-1,TILE-1);return;}
    if(stroke?.id===e.pointerId)paint(p);
    else if(!preview&&tool==='paint'){updateGhost(p);render();}
  });
  canvas.addEventListener('pointerleave',()=>{hover=null;ghost=null;if(!preview)render();});
  for(const type of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(type,e=>{if(stroke?.id===e.pointerId)finish();});
  function stopPreview(){
    if(!preview)return;
    cancelAnimationFrame(frame);preview=null;keys.clear();closeDialog();$('object-form').inert=false;
    canvas.classList.remove('testing');$('preview').textContent='▶ Testar caminhada';$('preview').setAttribute('aria-pressed','false');
    say('Modo edição.');render();
  }
  function loop(now){
    if(!preview)return;
    const dt=Math.min(.05,Math.max(0,(now-lastFrame)/1000));lastFrame=now;
    if(dialog.open){keys.clear();frame=requestAnimationFrame(loop);return;}
    let vx=0,vy=0;for(const code of keys){const [dx,dy]=movement[code];vx+=dx;vy+=dy;}
    const n=Math.hypot(vx,vy);
    if(n&&preview.seat)standUp();
    const beforeX=preview.x,beforeY=preview.y;
    if(n){
      vx/=n;vy/=n;
      preview.dir=Math.abs(vx)>Math.abs(vy)?(vx>0?'right':'left'):(vy>0?'down':'up');
      const step=WALK_SPEED*dt,x=preview.x+vx*step,y=preview.y+vy*step;
      const lower=offset()*TILE,upper=lower+canvas.height;
      if(layout.isWalkable(x,preview.y))preview.x=x;
      if(y>=lower+3&&y<upper-3&&layout.isWalkable(preview.x,y))preview.y=y;
    }
    preview.walk=Math.hypot(preview.x-beforeX,preview.y-beforeY)>.01?preview.walk+dt:0;
    for(const n of history.draft.npcs.filter(n=>n.area===area)){const st=npcStates.get(n.id);if(!st)continue;npcStep(n,st,layout,offset(),dt);if((n.trigger==='auto'||n.trigger==='near'&&Math.hypot(st.x-preview.x,st.y+offset()*TILE-preview.y)<48)&&now-st.last>=n.interval*1000){st.line++;st.last=now;st.until=now+4000;}}
    render();frame=requestAnimationFrame(loop);
  }
  $('preview').addEventListener('click',()=>{
    finish();
    if(preview){stopPreview();return;}
    const spawn=previewSpawn(layout,area);if(!spawn){say('Não há espaço livre para testar a caminhada.');return;}
    hover=null;ghost=null;preview={...spawn,dir:'down',walk:0};keys.clear();lastFrame=performance.now();$('object-form').inert=true;
    $('preview').textContent='■ Voltar à edição';$('preview').setAttribute('aria-pressed','true');
    canvas.classList.add('testing');canvas.focus({preventScroll:true});
    say('Teste isolado: WASD/setas para andar, E ou clique para testar objeto.');
    frame=requestAnimationFrame(loop);
  });
  function undo(redo=false){finish();stopPreview();if(redo?history.redo():history.undo()){rebuild();say(redo?'Alteração refeita.':'Alteração desfeita.');}}
  $('undo').addEventListener('click',()=>undo());$('redo').addEventListener('click',()=>undo(true));
  window.addEventListener('keydown',e=>{
    if(dialog.open||e.target.matches?.('input, textarea, select'))return;
    if(preview&&e.code==='KeyE'){e.preventDefault();if(!e.repeat)interactNear();return;}
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();undo(e.shiftKey);return;}
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='y'){e.preventDefault();undo(true);return;}
    if(preview&&movement[e.code]&&!e.ctrlKey&&!e.metaKey){e.preventDefault();keys.add(e.code);}
    if(e.key==='Escape'){transformMode=null;stopPreview();render();}
  });
  window.addEventListener('keyup',e=>keys.delete(e.code));window.addEventListener('blur',()=>keys.clear());
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stopPreview();});
  function syncArea(){document.querySelectorAll('[data-area]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.area===area)));}
  document.querySelectorAll('[data-area]').forEach(button=>button.addEventListener('click',()=>{
    finish();stopPreview();if(!AREAS.includes(button.dataset.area))return;
    area=button.dataset.area;picked=null;syncArea();if(tool==='select')showProperties(null);else if(tool==='erase')setTool('erase');else select(selected);
    rebuild();$('viewport').scrollTo(0,0);
  }));
  $('zoom').addEventListener('input',zoom);
  $('grid').addEventListener('change',render);$('collision').addEventListener('change',render);
  $('save').addEventListener('click',()=>{finish();try{localStorage.setItem(key,JSON.stringify(history.draft));say('Rascunho salvo neste navegador. Nenhum deploy.');}catch{say('Não foi possível salvar no navegador. Exporte o JSON para guardar a cópia.');}});
  const publish=document.createElement('button');publish.type='button';publish.textContent='Publicar cenário';$('save').after(publish);
  const versions=document.createElement('button');versions.type='button';versions.textContent='Versões publicadas';publish.after(versions);
  const publicationDialog=document.createElement('dialog');document.body.append(publicationDialog);
  publish.onclick=async()=>{finish();stopPreview();if(!confirm('Publicar este cenário no ambiente atual? Jogadores receberão a nova versão ao entrar ou reconectar.'))return;publish.disabled=true;try{const d=await api('/api/world/scenarios',{method:'POST',body:{scenario:history.snapshot()}});say('Versão '+d.active.id+' publicada em '+(d.channel==='development'?'desenvolvimento':'produção')+'. Reabra o minijogo para testar.');}catch(e){say(e.message);}finally{publish.disabled=false;}};
  versions.onclick=async()=>{try{const d=await api('/api/world/scenarios');publicationDialog.replaceChildren(paragraph('Versões publicadas no ambiente atual (desenvolvimento e produção são independentes).'));
    if(d.active){const load=document.createElement('button');load.textContent='Carregar última versão no editor';load.onclick=()=>{if(!confirm('Substituir o rascunho atual?'))return;finish();stopPreview();history.replace(d.active.scenario);rebuild();publicationDialog.close();};publicationDialog.append(load);}
    for(const v of d.versions){const row=document.createElement('p');row.textContent='Versão '+v.id+' · '+new Date(v.created_at).toLocaleString('pt-BR')+' ';const b=document.createElement('button');b.textContent='Restaurar como nova versão';b.onclick=async()=>{if(!confirm('Restaurar esta versão como nova publicação?'))return;b.disabled=true;try{const d=await api('/api/world/scenarios',{method:'POST',body:{restore:v.id}});say('Versão '+d.active.id+' restaurada. Reabra o minijogo.');publicationDialog.close();}catch(e){say(e.message);}finally{b.disabled=false;}};row.append(b);publicationDialog.append(row);}
    const close=document.createElement('button');close.textContent='Fechar';close.onclick=()=>publicationDialog.close();publicationDialog.append(close);publicationDialog.showModal();
  }catch(e){say(e.message);}};
  $('export').addEventListener('click',()=>{
    finish();const url=URL.createObjectURL(new Blob([JSON.stringify(history.draft,null,2)],{type:'application/json'}));
    const a=document.createElement('a');a.href=url;a.download='cartellibro-mapa-v3.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);say('Cópia do mapa exportada.');
  });
  $('import').addEventListener('click',()=>$('file').click());
  $('file').addEventListener('change',async()=>{
    const file=$('file').files[0];$('file').value='';if(!file)return;
    try{if(file.size>4*1024*1024)throw new Error('Arquivo acima de 4 MB.');
      const next=validateDraft(JSON.parse(await file.text()));finish();stopPreview();history.replace(next);rebuild();say('Mapa importado; salve o rascunho se desejar.');
    }catch(error){say('Importação recusada: '+error.message);}
  });
  $('reset').addEventListener('click',()=>{if(!confirm('Restaurar o mapa original? Você pode desfazer esta ação.'))return;
    finish();stopPreview();history.replace(freshDraft());rebuild();say('Mapa original restaurado. Salve para substituir o rascunho.');});
  $('auth-status').hidden=true;$('editor').hidden=false;select('.');rebuild();zoom();say(initialNotice||'Edite e teste o mapa sem mudar a sala online.');
}
start().catch(error=>{$('auth-status').hidden=false;$('auth-status').textContent='Não foi possível abrir o editor.';console.error(error);});
