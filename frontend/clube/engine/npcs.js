// NPCs locais: dados declarativos, sem timers ou mensagens no servidor.
export function validateNpcs(raw,rows){
 if(raw===undefined)return [];
 if(!Array.isArray(raw)||raw.length>100)throw Error('Lista de NPCs inválida.');
 const ids=new Set();
 return raw.map(n=>{
  if(!n||typeof n.id!=='string'||n.id.length>80||ids.has(n.id)||!['biblioteca','jardim'].includes(n.area)||typeof n.name!=='string'||n.name.length>80||!['idle','walk'].includes(n.action)||!['click','near','auto'].includes(n.trigger)||typeof n.speech!=='string'||n.speech.length>2000||!Number.isFinite(n.interval)||n.interval<3||n.interval>120)throw Error('NPC inválido.');
  ids.add(n.id);
  const {x,y,left,top,right,bottom}=n;
  if(![x,y,left,top,right,bottom].every(Number.isInteger)||left<0||top<0||right>=rows[n.area][0].length||bottom>=rows[n.area].length||x<left||x>right||y<top||y>bottom)throw Error('Área do NPC inválida.');
  const cells=n.cells===undefined?undefined:n.cells;
  if(cells!==undefined&&(!Array.isArray(cells)||cells.length>rows[n.area].length*rows[n.area][0].length||cells.some(c=>!c||!Number.isInteger(c.x)||!Number.isInteger(c.y)||c.x<left||c.x>right||c.y<top||c.y>bottom)||!cells.some(c=>c.x===x&&c.y===y)))throw Error('Blocos do NPC inválidos.');
  return {cells,id:n.id,area:n.area,name:n.name,action:n.action,trigger:n.trigger,speech:n.speech,interval:n.interval,x,y,left,top,right,bottom};
 });
}
export function npcStep(n,state,layout,offset,dt,random=Math.random){
 const walk=(x,y)=>(!n.cells||n.cells.some(c=>c.x===Math.floor(x/16)&&c.y===Math.floor(y/16)))&&x>=n.left*16+8&&x<=n.right*16+8&&y>=n.top*16+8&&y<=n.bottom*16+8&&layout.isWalkable(x,y+offset*16);
 if(n.action!=='walk')return;
 if(!state.target){
  const x=Math.round((state.x-8)/16),y=Math.round((state.y-8)/16);
  const choices=[[1,0],[-1,0],[0,1],[0,-1]].map(([dx,dy])=>({x:(x+dx)*16+8,y:(y+dy)*16+8})).filter(p=>walk(p.x,p.y));
  if(!choices.length)return;
  state.target=choices[Math.floor(random()*choices.length)];
 }
 const dx=state.target.x-state.x,dy=state.target.y-state.y,d=Math.hypot(dx,dy),step=Math.min(d,24*dt);
 if(d<.01){state.target=null;return;}
 const x=state.x+dx/d*step,y=state.y+dy/d*step;
 if(walk(x,y)){state.x=x;state.y=y;state.dir=dx>0?'right':dx<0?'left':dy>0?'down':'up';}else state.target=null;
}
