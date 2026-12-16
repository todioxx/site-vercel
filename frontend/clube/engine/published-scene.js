// Mesma representação no navegador, API e Durable Object.
import { freshDraft, validateDraft, layoutFor, AREAS } from './editor-model.js';
import { listObjects, resolveAction, GENRE_AUTO, seatPosition } from './objects.js';
import { SPAWN, DESTINATIONS, GARDEN_OFFSET, TILE } from '../map.js';

export const validSceneId = id => typeof id === 'string' && /^(0|[1-9]\d{0,18})$/.test(id) && BigInt(id) <= 9223372036854775807n;

export function validatePublication(raw) {
  const draft=validateDraft(raw), layout=layoutFor(draft);
  for (const p of [SPAWN,...Object.values(DESTINATIONS)]) {
    if (!layout.isWalkable(p.x,p.y)) throw new Error('Entrada ou destino bloqueado.');
  }
  for (const n of draft.npcs) {
    const offset=n.area==='jardim'?GARDEN_OFFSET:0;
    if (!layout.isWalkable(n.x*TILE+8,(n.y+offset)*TILE+8)) throw new Error('NPC em posição bloqueada: '+n.name);
  }
  if (JSON.stringify(draft).length>250000) throw new Error('Cenário muito grande.');
  return draft;
}
export function runtimeScene(raw) {
  const draft=raw ? validatePublication(raw) : freshDraft();
  const layout=layoutFor(draft), objects=[], tables=new Map(), seats=new Map();
  // IDs estáveis para os objetos, incluindo novas mesas e estantes duplicadas.
  const usedLegacy=new Set();
  for (const area of AREAS) for (const object of listObjects(draft,area)) {
    const action=resolveAction(draft,object);
    if (!action) continue;
    const offset=area==='jardim'?GARDEN_OFFSET:0;
    const legacy = area==='biblioteca' && /^[A-D1-8]$/.test(object.char) && !usedLegacy.has(object.char);
    if (legacy) usedLegacy.add(object.char);
    const id=legacy?object.char:object.id;
    const kind=action.type==='books'?'shelf':action.type==='discussion'?'table':action.type;
    const item={...object,id,kind,action,tiles:object.cells.map(({x,y})=>({tx:x,ty:y+offset})),shelfSlot:/^[1-8]$/.test(object.char)&&action.genre===GENRE_AUTO?object.char:null};
    if (kind==='sit') {
      const seat=seatPosition(layout,object);
      if (!seat) continue;
      item.seat={...seat,id};
      seats.set(id,item.seat);
    }
    if (kind==='table') tables.set(id,item);
    objects.push(item);
  }
  return {draft,layout,objects,tables,seats};
}
