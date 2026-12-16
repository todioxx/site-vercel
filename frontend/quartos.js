import { ROOM_ITEMS, paintRoom } from './clube/engine/private-room.js';
import { createTileWorld } from './clube/engine/tile-world.js';
import { renderMap } from './clube/tiles.js';
import { avatarSprite } from './clube/avatar.js';
import { DEFAULT_AVATAR } from './clube/avatar-data.js';
import {api} from './api-client.js';
const $=id=>document.getElementById(id),status=$('status');
let current=null,own=true,mode='view',brush='1',base=null,layout=null,player=null,avatar=DEFAULT_AVATAR,dirty=false;
const canvas=$('roomMap'),ctx=canvas.getContext('2d');
function render(){if(!base)return;ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(base,0,0);if(player&&mode==='walk')ctx.drawImage(avatarSprite(avatar,player.dir,0),Math.round(player.x-8),Math.round(player.y-24));}
function rebuild(){layout=createTileWorld({rows:current.rows,gardenRows:[],gardenOffset:current.rows.length});base=renderMap('biblioteca',layout);canvas.width=base.width;canvas.height=base.height;render();}
function draw(room){current={...room,rows:[...room.rows]};dirty=false;mode='view';player=null;$('roomTitle').textContent=room.name;$('editRoom').hidden=!own;$('furniture').hidden=true;$('saveRoom').hidden=true;rebuild();}
for(const [item,label] of Object.entries(ROOM_ITEMS)){const b=document.createElement('button');b.type='button';b.className='club-pill';b.textContent=item==='.'?'Borracha / piso':label;b.onclick=()=>{brush=item;status.textContent='Selecionado: '+label;};$('furniture').append(b);}
$('editRoom').onclick=()=>{if(!own)return;mode='edit';player=null;$('furniture').hidden=false;$('saveRoom').hidden=false;render();};
$('walkRoom').onclick=()=>{if(!current)return;mode='walk';player={x:88,y:104,dir:'up'};$('furniture').hidden=true;canvas.tabIndex=0;canvas.focus();render();status.textContent='Use WASD ou as setas para caminhar.';};
$('ownRoom').onclick=()=>{if(!dirty||confirm('Descartar decoração não salva?'))load();};
$('saveRoom').onclick=async()=>{if(!own||!current)return;try{await api('/api/world/rooms',{method:'POST',body:{action:'layout',rows:current.rows}});dirty=false;status.textContent='Decoração salva.';}catch(e){status.textContent=e.message;}};
function cell(e){const r=canvas.getBoundingClientRect();return{x:Math.floor((e.clientX-r.left)*canvas.width/r.width/16),y:Math.floor((e.clientY-r.top)*canvas.height/r.height/16)};}
canvas.addEventListener('pointermove',e=>{if(mode!=='edit'||!own)return;render();const {x,y}=cell(e),next=paintRoom(current.rows,x,y,brush);if(next){const ghost=renderMap('biblioteca',createTileWorld({rows:next,gardenRows:[],gardenOffset:next.length}));ctx.save();ctx.globalAlpha=.65;ctx.drawImage(ghost,0,0);ctx.restore();}ctx.strokeStyle=next?'#65e6a2':'#ff6666';ctx.strokeRect(x*16+.5,y*16+.5,15,15);});
canvas.addEventListener('pointerleave',render);
canvas.addEventListener('click',e=>{if(mode!=='edit'||!own)return;const {x,y}=cell(e),next=paintRoom(current.rows,x,y,brush);if(next){current.rows=next;dirty=true;rebuild();}});
const keys=new Set(),dirs={ArrowUp:[0,-1,'up'],KeyW:[0,-1,'up'],ArrowDown:[0,1,'down'],KeyS:[0,1,'down'],ArrowLeft:[-1,0,'left'],KeyA:[-1,0,'left'],ArrowRight:[1,0,'right'],KeyD:[1,0,'right']};
canvas.addEventListener('keydown',e=>{if(mode==='walk'&&dirs[e.code]){e.preventDefault();keys.add(e.code);}});window.addEventListener('keyup',e=>keys.delete(e.code));canvas.addEventListener('blur',()=>keys.clear());let last=0;function tick(now){const dt=Math.min(.05,(now-last)/1000);last=now;if(mode==='walk'&&player&&keys.size){let x=0,y=0;for(const k of keys){const d=dirs[k];x+=d[0];y+=d[1];player.dir=d[2];}const n=Math.hypot(x,y)||1,dx=x/n*72*dt,dy=y/n*72*dt;if(layout.isWalkable(player.x+dx,player.y))player.x+=dx;if(layout.isWalkable(player.x,player.y+dy))player.y+=dy;render();}requestAnimationFrame(tick);}requestAnimationFrame(tick);api('/api/avatar').then(d=>{if(d.avatar)avatar=d.avatar;}).catch(()=>{});

async function load(){try{const d=await api('/api/world/rooms');own=true;draw(d.room);$('rename').elements.name.value=d.room.name;$('guests').replaceChildren();$('invited').replaceChildren();for(const g of d.guests){const li=document.createElement('li'),b=document.createElement('button');li.textContent=g.username+' ';b.textContent='Revogar';b.onclick=()=>change({action:'revoke',username:g.username});li.append(b);$('guests').append(li);}for(const r of d.invited){const li=document.createElement('li'),b=document.createElement('button');b.textContent=r.name+' — '+r.username;b.onclick=async()=>{if(dirty&&!confirm('Descartar decoração não salva?'))return;try{const d=await api('/api/world/rooms?owner='+encodeURIComponent(r.ownerId));own=false;draw(d.room);status.textContent='Prévia do quarto autorizado. Nenhuma sessão multiplayer iniciada.';}catch(e){status.textContent=e.message;}};li.append(b);$('invited').append(li);}status.textContent='Seu quarto é privado por padrão.';}catch(e){status.textContent=e.message;}}
async function change(body){try{await api('/api/world/rooms',{method:'POST',body});await load();}catch(e){status.textContent=e.message;}}
$('rename').onsubmit=e=>{e.preventDefault();change({action:'rename',name:e.target.elements.name.value});};$('invite').onsubmit=e=>{e.preventDefault();change({action:'invite',username:e.target.elements.username.value});};load();
