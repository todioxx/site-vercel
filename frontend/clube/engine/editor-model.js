import { ROWS, GARDEN_ROWS, GARDEN_OFFSET, TILE } from '../map.js';
import { createTileWorld } from './tile-world.js';
import { listObjects, cleanProperties, captureOverrides, reconcileOverrides, collisionOverrides } from './objects.js';

export const AREAS = ['biblioteca', 'jardim'];
export const PALETTE = [
  ['Pisos', [['.','Madeira','#936c4b'],['r','Tapete','#784667'],['g','Grama','#527a45'],['s','Calçada','#aaa59e'],['a','Rua','#41454b'],['m','Faixa viária','#d9b85e']]],
  ['Estrutura', [['#','Parede','#352e3b'],['W','Parede frontal','#4a3f55'],['w','Janela','#9fc7e0'],['d','Porta','#b7a28a']]],
  ['Decoração', [['c','Cadeira','#7a4b2b'],['h','Poltrona','#b5523b'],['p','Planta','#57a865'],['L','Luminária','#f3d27a'],['b','Banco','#b58b58'],['f','Fonte','#438da5']]],
  ['Estantes', Array.from('12345678', char => [char,'Estante '+char,'#a0703f'])],
  ['Mesas', Array.from('ABCD', char => [char,'Mesa '+char,'#b88550'])]
];
const allowed = new Set(PALETTE.flatMap(([,items]) => items.map(([id]) => id)));
const defaults = { biblioteca: ROWS, jardim: GARDEN_ROWS };
export const freshDraft = () => ({ version: 2, biblioteca: [...ROWS], jardim: [...GARDEN_ROWS], objects: {} });
export function validateDraft(raw) {
  if (!raw || ![1,2].includes(raw.version)) throw new Error('Formato de mapa incompatível.');
  const result = { version: 2 };
  for (const area of AREAS) {
    const rows = raw[area];
    if (!Array.isArray(rows) || rows.length !== defaults[area].length ||
        rows.some(row => typeof row !== 'string' || row.length !== ROWS[0].length || [...row].some(char => !allowed.has(char)))) {
      throw new Error('Grade ou peças inválidas em '+area+'.');
    }
    result[area] = [...rows];
  }
  result.objects={};
  if(raw.version===2){
    if(!raw.objects||typeof raw.objects!=='object'||Array.isArray(raw.objects))throw new Error('Lista de objetos inválida.');
    const ids=new Set(AREAS.flatMap(area=>listObjects(result,area)).map(o=>o.id));
    for(const [id,props] of Object.entries(raw.objects)){
      if(!ids.has(id))throw new Error('Objeto fora do mapa.');
      result.objects[id]=cleanProperties(props);
    }
  }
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

// Mesas são carimbos 2x2. Mover uma mesa mantém sua identidade única;
// pintar sobre qualquer parte da mesa remove a peça inteira.
export function paintTile(draft, area, x, y, char) {
  if (!AREAS.includes(area) || !allowed.has(char) || !Number.isInteger(x) || !Number.isInteger(y)) return false;
  const rows = draft[area], width = rows[0].length;
  const table = /^[A-D]$/.test(char);
  if(x<0||y<0||x+(table?1:0)>=width||y+(table?1:0)>=rows.length) return false;
  if(!table&&rows[y][x]===char)return true;
  const previous=captureOverrides(draft);
  const removals = new Set();
  for(let dy=0;dy<(table?2:1);dy++)for(let dx=0;dx<(table?2:1);dx++){
    const old=rows[y+dy][x+dx];if(/^[A-D]$/.test(old))removals.add(old);
  }
  if(table)removals.add(char);
  if (removals.size) {
    for (const zone of AREAS) {
      const bg=zone==='jardim'?'g':'.';
      draft[zone]=draft[zone].map(row=>[...row].map(c=>removals.has(c)?bg:c).join(''));
    }
  }
  for(let dy=0;dy<(table?2:1);dy++) {
    let row=draft[area][y+dy];
    draft[area][y+dy]=row.slice(0,x)+char.repeat(table?2:1)+row.slice(x+(table?2:1));
  }
  reconcileOverrides(draft,previous,table?char:null);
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
  const clone = draft => ({version:2,biblioteca:[...draft.biblioteca],jardim:[...draft.jardim],objects:Object.fromEntries(Object.entries(draft.objects||{}).map(([id,p])=>[id,{...p}]))});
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
