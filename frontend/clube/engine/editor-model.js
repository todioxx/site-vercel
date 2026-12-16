import { validateNpcs } from './npcs.js';
import { ROWS, GARDEN_ROWS, GARDEN_OFFSET, TILE } from '../map.js';
import { createTileWorld } from './tile-world.js';
import { listObjects, cleanProperties, captureOverrides, reconcileOverrides, collisionOverrides, objectIndex, isSeatTile } from './objects.js';

import { TABLE_ANCHOR, TABLE_PATTERN, isNewTableTile, isTableTile, newTableAt } from './table-tiles.js';

export const AREAS = ['biblioteca', 'jardim'];
export const PALETTE = [
  ['Pisos', [['.','Madeira','#936c4b'],['r','Tapete','#784667'],['g','Grama','#527a45'],['s','Calçada','#aaa59e'],['a','Rua','#41454b'],['m','Faixa viária','#d9b85e']]],
  ['Estrutura', [['#','Parede','#352e3b'],['W','Parede frontal','#4a3f55'],['w','Janela','#9fc7e0'],['d','Porta','#b7a28a']]],
  ['Decoração', [['c','Cadeira','#7a4b2b'],['h','Poltrona','#b5523b'],['p','Planta','#57a865'],['L','Luminária','#f3d27a'],['b','Banco','#b58b58'],['f','Fonte','#438da5']]],
  ['Estantes', Array.from('12345678', char => [char,'Estante '+char,'#a0703f'])],
  ['Mesas', [[TABLE_ANCHOR,'Adicionar mesa (2×2)','#b88550']]]
];
const brushes = new Set(PALETTE.flatMap(([,items]) => items.map(([id]) => id)));
const allowed = new Set([...brushes,...'ABCDXYZ']);
const defaults = { biblioteca: ROWS, jardim: GARDEN_ROWS };
export const freshDraft = () => ({ version: 3, biblioteca: [...ROWS], jardim: [...GARDEN_ROWS], objects: {}, npcs: [] });
export function validateDraft(raw) {
  if (!raw || ![1,2,3].includes(raw.version)) throw new Error('Formato de mapa incompatível.');
  const result = { version: 3 };
  for (const area of AREAS) {
    const rows = raw[area];
    if (!Array.isArray(rows) || rows.length !== defaults[area].length ||
        rows.some(row => typeof row !== 'string' || row.length !== ROWS[0].length || [...row].some(char => !allowed.has(char)))) {
      throw new Error('Grade ou peças inválidas em '+area+'.');
    }
    result[area] = [...rows];
    for(let y=0;y<rows.length;y++)for(let x=0;x<rows[y].length;x++)if(isNewTableTile(rows[y][x])&&(raw.version!==3||!newTableAt(rows,x,y)))throw new Error('Mesa incompleta ou inválida em '+area+'.');
  }
  result.objects={};
  if(raw.version>=2){
    if(!raw.objects||typeof raw.objects!=='object'||Array.isArray(raw.objects))throw new Error('Lista de objetos inválida.');
    const ids=new Map(AREAS.flatMap(area=>listObjects(result,area)).map(o=>[o.id,o]));
    for(const [id,props] of Object.entries(raw.objects)){
      let target=id;
      if(!ids.has(id)){
        const [area,x,y,char]=id.split(':');
        const row=result[area]?.[Number(y)];
        const tile=row?.[Number(x)];
        if(!AREAS.includes(area)||!isTableTile(char)||!isTableTile(tile)||!(tile===char||(char==='T'&&tile==='T')))throw new Error('Objeto fora do mapa.');
        target=objectIndex(result,area).at(Number(x),Number(y))?.id;
        if(!ids.has(target))throw new Error('Objeto fora do mapa.');
      }
      const cleaned=cleanProperties(props);
      if(cleaned.action==='sit'&&!isSeatTile(ids.get(target).char))throw new Error('Ação de sentar em objeto inválido.');
      if(!result.objects[target]||target===id)result.objects[target]=cleaned;

    }
  }
  result.npcs=validateNpcs(raw.npcs,result);
  return result;
}
export const layoutFor = draft => createTileWorld({rows:draft.biblioteca,gardenRows:draft.jardim,gardenOffset:GARDEN_OFFSET,collisionAt:collisionOverrides(draft)});

// Um traço (incluindo os pontos entre eventos do mouse) é uma única ação de histórico.
export function lineCells(from, to) {
  let x = from.x, y = from.y;
  const dx = Math.abs(to.x-x), dy = -Math.abs(to.y-y);
  const sx = x<to.x?1:-1, sy = y<to.y?1:-1;
  let err = dx+dy;
  const cells = [];
  for (;;) {
    cells.push({x,y});
    if (x===to.x && y===to.y) return cells;
    const e = 2*err;
    if(e>=dy){err+=dy;x+=sx;}
    if(e<=dx){err+=dx;y+=sy;}
  }
}

// O mapa legado possui uma só camada. A borracha restaura piso coerente
// com a zona (tapete vizinho, rua, grama ou madeira).
function groundFor(draft,area,x,y){
  const rows=draft[area];
  if(area==='biblioteca'&&y>=22&&y<=29)return y===26?'m':y>=24&&y<=28?'a':'s';
  const neighbors=[[1,0],[-1,0],[0,1],[0,-1]].map(([dx,dy])=>rows[y+dy]?.[x+dx]);
  if(neighbors.includes('r')||['h','L'].includes(rows[y]?.[x]))return 'r';
  if(area==='jardim')return neighbors.includes('s')&&neighbors.filter(c=>c==='s').length>=2?'s':'g';
  return '.';
}
function writeTile(rows,x,y,char){rows[y]=rows[y].slice(0,x)+char+rows[y].slice(x+1);}
function clearObject(draft,object){
  const rows=draft[object.area];
  const cells=object.cells.map(({x,y})=>({x,y,ground:groundFor(draft,object.area,x,y)}));
  for(const {x,y,ground} of cells)writeTile(rows,x,y,ground);
}
// Apaga uma peça completa, nunca os pisos nem objetos da outra área.
export function eraseObject(draft,area,x,y){
  if(!AREAS.includes(area)||!Number.isInteger(x)||!Number.isInteger(y))return false;
  const object=objectIndex(draft,area).at(x,y);
  if(!object)return false;
  const previous=captureOverrides(draft);
  clearObject(draft,object);
  reconcileOverrides(draft,previous);
  return true;
}

// Cada clique carimba uma nova mesa em um espaço livre, sem apagar anteriores.
export function paintTile(draft,area,x,y,char){
  if(!AREAS.includes(area)||!brushes.has(char)||!Number.isInteger(x)||!Number.isInteger(y))return false;
  const rows=draft[area],width=rows[0].length,table=char===TABLE_ANCHOR;
  if(x<0||y<0||x+(table?1:0)>=width||y+(table?1:0)>=rows.length)return false;
  if(table){
    const index=objectIndex(draft,area);
    for(let dy=0;dy<2;dy++)for(let dx=0;dx<2;dx++)if(index.at(x+dx,y+dy))return false;
    const previous=captureOverrides(draft);
    for(let dy=0;dy<2;dy++)rows[y+dy]=rows[y+dy].slice(0,x)+TABLE_PATTERN[dy]+rows[y+dy].slice(x+2);
    reconcileOverrides(draft,previous);
    return true;
  }
  if(rows[y][x]===char)return true;
  const previous=captureOverrides(draft);
  if(isTableTile(rows[y][x])){
    const object=objectIndex(draft,area).at(x,y);
    if(object)clearObject(draft,object);
  }
  writeTile(rows,x,y,char);
  reconcileOverrides(draft,previous);
  return true;
}

export function previewSpawn(layout, area) {
  const rows=area==='jardim'?layout.gardenRows:layout.rows;
  const offset=area==='jardim'?layout.gardenOffset:0;
  let best=null, distance=Infinity;
  for(let y=0;y<rows.length;y++)for(let x=0;x<layout.width;x++){
    const px=x*TILE+TILE/2,py=(offset+y)*TILE+TILE/2;
    const d=Math.hypot(x-layout.width/2,y-rows.length/2);
    if(d<distance&&layout.isWalkable(px,py)){best={x:px,y:py};distance=d;}
  }
  return best;
}

export function createHistory(initial, limit=80) {
  let current=validateDraft(initial), past=[], future=[];
  const clone = draft => ({version:3,npcs:(draft.npcs||[]).map(n=>({...n})),biblioteca:[...draft.biblioteca],jardim:[...draft.jardim],objects:Object.fromEntries(Object.entries(draft.objects||{}).map(([id,p])=>[id,{...p}]))});
  return {
    get draft(){return current;}, get canUndo(){return past.length>0;},get canRedo(){return future.length>0;},
    snapshot(){return clone(current);},
    commit(before){
      if(JSON.stringify(before)===JSON.stringify(current))return false;
      past.push(clone(before)); if(past.length>limit)past.shift(); future=[];return true;
    },
    replace(next){const before=clone(current);current=validateDraft(next);return this.commit(before);},
    undo(){if(!past.length)return false;future.push(clone(current));current=past.pop();return true;},
    redo(){if(!future.length)return false;past.push(clone(current));current=future.pop();return true;}
  };
}

export function transformObject(draft,object,x,y,mode){
 const rows=draft[object.area], before=JSON.parse(JSON.stringify(draft));
 const minX=Math.min(...object.cells.map(c=>c.x)),minY=Math.min(...object.cells.map(c=>c.y)),height=Math.max(...object.cells.map(c=>c.y))-minY+1;
 const cells=object.cells.map(c=>({x:x+(mode==='rotate'?height-1-(c.y-minY):c.x-minX),y:y+(mode==='rotate'?c.x-minX:c.y-minY),char:rows[c.y][c.x]}));
 const idx=objectIndex(draft,object.area);
 if(cells.some(c=>!rows[c.y]||c.x<0||c.x>=rows[0].length||(idx.at(c.x,c.y)&&(mode==='duplicate'||idx.at(c.x,c.y).id!==object.id))))return false;
 const props=draft.objects[object.id];
 if(mode!=='duplicate')clearObject(draft,object);
 // Preserve the canonical 2x2 stamp characters after rotation.
 if(mode==='rotate')for(const c of cells){const map={T:'X',X:'Z',Z:'Y',Y:'T'};c.char=map[c.char]||c.char;}
 for(const c of cells)writeTile(rows,c.x,c.y,c.char);
 if(mode!=='duplicate')delete draft.objects[object.id];
 const target=objectIndex(draft,object.area).at(cells[0].x,cells[0].y);
 if(props&&target)draft.objects[target.id]={...props};
 try{validateDraft(draft);}catch{Object.assign(draft,before);return false;}
 return true;
}
