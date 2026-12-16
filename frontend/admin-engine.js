import { api } from './api-client.js';
import { TILE, WALK_SPEED } from './clube/map.js';
import { renderMap } from './clube/tiles.js';
import { avatarSprite, SPRITE_H, SPRITE_W } from './clube/avatar.js';
import { DEFAULT_AVATAR } from './clube/avatar-data.js';
import { BLOCKING_TILES } from './clube/engine/tile-world.js';
import { PALETTE, AREAS, freshDraft, validateDraft, layoutFor, lineCells, paintTile, previewSpawn, createHistory } from './clube/engine/editor-model.js';

const $ = id => document.getElementById(id);
async function start() {
  let user;
  try { ({user}=await api('/api/me')); }
  catch { $('auth-status').textContent='Entre com uma conta de administrador para abrir o editor.'; return; }
  if(user?.role!=='admin'){ $('auth-status').textContent='O editor é exclusivo da administração.'; return; }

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
  const labels=Object.fromEntries(PALETTE.flatMap(([,items])=>items.map(([id,name,color])=>[id,{name,color}])));
  const movement={ArrowUp:[0,-1],KeyW:[0,-1],ArrowDown:[0,1],KeyS:[0,1],ArrowLeft:[-1,0],KeyA:[-1,0],ArrowRight:[1,0],KeyD:[1,0]};
  const offset=()=>area==='jardim'?layout.gardenOffset:0;
  function select(char){
    selected=char;
    document.querySelectorAll('.piece').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tile===char)));
    $('selection').textContent=labels[char].name;$('swatch').style.background=labels[char].color;
    $('selection-rule').textContent=BLOCKING_TILES.includes(char)?'Bloqueia caminhada':'Área caminhável';
  }
  for(const [name,items] of PALETTE){
    const title=document.createElement('h3');title.textContent=name;
    const collection=document.createElement('div');collection.className='pieces';
    for(const [char,label,color] of items){
      const button=document.createElement('button');button.type='button';button.className='piece';button.dataset.tile=char;
      const swatch=document.createElement('span');swatch.style.background=color;swatch.setAttribute('aria-hidden','true');
      const text=document.createElement('span');text.textContent=label;button.append(swatch,text);
      button.addEventListener('click',()=>{stopPreview();select(char);});
      collection.append(button);
    }
    $('palette').append(title,collection);
  }

  function updateHistory(){
    $('undo').disabled=!history.canUndo;$('redo').disabled=!history.canRedo;
  }
  function zoom(){
    const z=Number($('zoom').value);canvas.style.width=canvas.width*z+'px';canvas.style.height=canvas.height*z+'px';
    $('zoom-value').textContent=Math.round(z*100)+'%';
  }
  function render(){
    ctx.clearRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(image,0,0);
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
    if(preview){
      const y=preview.y-offset()*TILE;
      ctx.fillStyle='#0008';ctx.fillRect(preview.x-5,y-1,10,3);
      const sprite=avatarSprite(DEFAULT_AVATAR,preview.dir,preview.walk?[1,0,2,0][Math.floor(preview.walk*8)%4]:0);
      ctx.drawImage(sprite,Math.round(preview.x-SPRITE_W/2),Math.round(y-SPRITE_H+1));
    }
  }
  function rebuild(){
    layout=layoutFor(history.draft);image=renderMap(area,layout);
    if(canvas.width!==image.width||canvas.height!==image.height){canvas.width=image.width;canvas.height=image.height;zoom();}
    ctx.imageSmoothingEnabled=false;
    const rows=history.draft[area], count=rows.length*layout.width;
    let blocked=0;for(let y=0;y<rows.length;y++)for(let x=0;x<layout.width;x++)if(layout.isBlockingTile(x,y+offset()))blocked++;
    const name=area==='jardim'?'Jardim':'Biblioteca e rua';
    $('area-title').textContent=name;$('stat-area').textContent=area==='jardim'?'Jardim':'Biblioteca';
    $('dimensions').textContent=layout.width+' × '+rows.length+' ladrilhos';
    $('stat-tiles').textContent=count;$('stat-blocked').textContent=blocked;$('stat-free').textContent=count-blocked;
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
    if(/^[A-D]$/.test(selected)&&stroke.last)return;
    stroke.last=p;
    for(const c of cells)paintTile(history.draft,area,c.x,c.y,selected);
    rebuild();
  }
  function finish(){
    if(!stroke)return;
    const before=stroke.before;stroke=null;
    if(history.commit(before))say('Alterações no rascunho. Salve para continuar depois.');
    updateHistory();
  }
  canvas.addEventListener('pointerdown',e=>{
    if(e.button!==0||stroke)return;
    const p=cell(e);if(!inside(p))return;
    canvas.focus({preventScroll:true});
    if(preview){
      const x=p.x*TILE+8,y=(p.y+offset())*TILE+8;
      if(layout.isWalkable(x,y)){preview.x=x;preview.y=y;render();}
      return;
    }
    stroke={id:e.pointerId,before:history.snapshot(),last:null};
    canvas.setPointerCapture(e.pointerId);paint(p);
  });
  canvas.addEventListener('pointermove',e=>{
    const p=cell(e);
    if(inside(p))$('position').textContent='Coluna '+(p.x+1)+' · Linha '+(p.y+1)+' · '+labels[history.draft[area][p.y][p.x]].name;
    if(stroke?.id===e.pointerId)paint(p);
  });
  for(const type of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(type,e=>{if(stroke?.id===e.pointerId)finish();});
  function stopPreview(){
    if(!preview)return;
    cancelAnimationFrame(frame);preview=null;keys.clear();
    canvas.classList.remove('testing');$('preview').textContent='▶ Testar caminhada';$('preview').setAttribute('aria-pressed','false');
    say('Modo edição.');render();
  }
  function loop(now){
    if(!preview)return;
    const dt=Math.min(.05,Math.max(0,(now-lastFrame)/1000));lastFrame=now;
    let vx=0,vy=0;for(const code of keys){const [dx,dy]=movement[code];vx+=dx;vy+=dy;}
    const n=Math.hypot(vx,vy);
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
    render();frame=requestAnimationFrame(loop);
  }
  $('preview').addEventListener('click',()=>{
    finish();
    if(preview){stopPreview();return;}
    const spawn=previewSpawn(layout,area);if(!spawn){say('Não há espaço livre para testar a caminhada.');return;}
    preview={...spawn,dir:'down',walk:0};keys.clear();lastFrame=performance.now();
    $('preview').textContent='■ Voltar à edição';$('preview').setAttribute('aria-pressed','true');
    canvas.classList.add('testing');canvas.focus({preventScroll:true});
    say('Teste isolado: use WASD ou setas. Nenhuma conexão multiplayer.');
    frame=requestAnimationFrame(loop);
  });
  function undo(redo=false){finish();stopPreview();if(redo?history.redo():history.undo()){rebuild();say(redo?'Alteração refeita.':'Alteração desfeita.');}}
  $('undo').addEventListener('click',()=>undo());$('redo').addEventListener('click',()=>undo(true));
  window.addEventListener('keydown',e=>{
    if(e.target.matches?.('input, textarea, select'))return;
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();undo(e.shiftKey);return;}
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='y'){e.preventDefault();undo(true);return;}
    if(preview&&movement[e.code]&&!e.ctrlKey&&!e.metaKey){e.preventDefault();keys.add(e.code);}
    if(e.key==='Escape')stopPreview();
  });
  window.addEventListener('keyup',e=>keys.delete(e.code));window.addEventListener('blur',()=>keys.clear());
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stopPreview();});
  document.querySelectorAll('[data-area]').forEach(button=>button.addEventListener('click',()=>{
    finish();stopPreview();if(!AREAS.includes(button.dataset.area))return;
    area=button.dataset.area;document.querySelectorAll('[data-area]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.area===area)));
    rebuild();$('viewport').scrollTo(0,0);
  }));
  $('zoom').addEventListener('input',zoom);
  $('grid').addEventListener('change',render);$('collision').addEventListener('change',render);
  $('save').addEventListener('click',()=>{finish();try{localStorage.setItem(key,JSON.stringify(history.draft));say('Rascunho salvo neste navegador. Nenhum deploy.');}catch{say('Não foi possível salvar no navegador. Exporte o JSON para guardar a cópia.');}});
  $('export').addEventListener('click',()=>{
    finish();const url=URL.createObjectURL(new Blob([JSON.stringify(history.draft,null,2)],{type:'application/json'}));
    const a=document.createElement('a');a.href=url;a.download='cartellibro-mapa-v1.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);say('Cópia do mapa exportada.');
  });
  $('import').addEventListener('click',()=>$('file').click());
  $('file').addEventListener('change',async()=>{
    const file=$('file').files[0];$('file').value='';if(!file)return;
    try{if(file.size>65536)throw new Error('Arquivo acima de 64 KB.');
      const next=validateDraft(JSON.parse(await file.text()));finish();stopPreview();history.replace(next);rebuild();say('Mapa importado; salve o rascunho se desejar.');
    }catch(error){say('Importação recusada: '+error.message);}
  });
  $('reset').addEventListener('click',()=>{if(!confirm('Restaurar o mapa original? Você pode desfazer esta ação.'))return;
    finish();stopPreview();history.replace(freshDraft());rebuild();say('Mapa original restaurado. Salve para substituir o rascunho.');});
  $('auth-status').hidden=true;$('editor').hidden=false;select('.');rebuild();zoom();say(initialNotice||'Edite e teste o mapa sem mudar a sala online.');
}
start().catch(error=>{$('auth-status').hidden=false;$('auth-status').textContent='Não foi possível abrir o editor.';console.error(error);});
