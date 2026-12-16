// Motor da biblioteca em canvas puro (sem biblioteca externa).
// Cuida de desenhar, andar com teclado ou toque, câmera e bonecos dos outros.
// Os textos (nomes e balões) são desenhados por cima, já na escala da tela,
// para ficarem nítidos.
import { runtimeScene } from './engine/published-scene.js';
import { npcStep } from './engine/npcs.js';
import { DEFAULT_AVATAR } from './avatar-data.js';
import { avatarSprite, seatedAvatarSprite, SPRITE_H, SPRITE_W } from './avatar.js';
import { areaAt, GARDEN_OFFSET, GARDEN_ROWS, nearPortal, findObjects, HEIGHT, isBlockingTile, isWalkable, nearestObject, SPAWN, TILE, WALK_SPEED, WIDTH } from './map.js';
import { renderMap } from './tiles.js';

const KEYS = {
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right'
};
const BUBBLE_MS = 6000;

// Busca de caminho em grade (4 direções) até o ladrilho livre mais perto do alvo.
function findPath(from, to, layout) {
  const start = { tx: Math.floor(from.x / TILE), ty: Math.floor(from.y / TILE) };
  const key = (tx, ty) => ty * WIDTH + tx;
  const free = (tx, ty) => !layout.isBlockingTile(tx, ty) && layout.isWalkable(tx * TILE + 8, ty * TILE + 10);
  const prev = new Map([[key(start.tx, start.ty), null]]);
  const queue = [start];
  let best = start;
  let bestDistance = Infinity;
  while (queue.length) {
    const node = queue.shift();
    const distance = Math.abs(node.tx - to.tx) + Math.abs(node.ty - to.ty);
    if (distance < bestDistance) { best = node; bestDistance = distance; }
    if (distance === 0) break;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const tx = node.tx + dx, ty = node.ty + dy;
      if (prev.has(key(tx, ty)) || !free(tx, ty)) continue;
      prev.set(key(tx, ty), node);
      queue.push({ tx, ty });
    }
  }
  const path = [];
  for (let node = best; node && node !== start; node = prev.get(key(node.tx, node.ty))) {
    path.unshift({ x: node.tx * TILE + 8, y: node.ty * TILE + 10 });
  }
  return path;
}

export function createWorld(canvas, { onMove, onNearby, onActivate, onPersonClick, tableColor, onPortal, onStand, onNpcClick }) {
  const ctx = canvas.getContext('2d');
  let currentArea = 'biblioteca';
  let scene=runtimeScene(null), layout=scene.layout;
  let mapImage = renderMap(currentArea,layout);
  let objects = scene.objects;
  let npcs=[];
  function rebuildNpcs(){npcs=scene.draft.npcs.map(n=>({n,x:n.x*TILE+8,y:n.y*TILE+8,dir:'down',line:0,last:0,bubble:null}));}
  const keys = new Set();
  const people = new Map(); // uid -> pessoa vista na tela
  const me = { uid: 'me', name: '', avatar: null, x: SPAWN.x, y: SPAWN.y, dir: 'up', moving: false, walk: 0, bubble: null };
  let path = [];
  let pendingActivate = null;
  let scale = 3;
  let camera = { x: 0, y: 0 };
  let last = performance.now();
  let sentAt = 0;
  let sentMoving = false;
  let sentDir = me.dir;
  let nearby = null;
  let running = true;
  let portalSeen = false;
  let lastInput = Date.now();

  function resize() {
    const box = canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(box.width * ratio);
    canvas.height = Math.round(box.height * ratio);
    scale = Math.max(2, Math.round((box.width < 700 ? 2 : 3) * ratio));
    ctx.imageSmoothingEnabled = false;
  }

  function updateMe(dt) {
    let vx = 0, vy = 0;
    const held = [...keys].map(code => KEYS[code]);
    if (me.seat) {me.moving=false;me.walk=0;if(held.length)onStand?.();return;}
    if (held.length) {path = [];pendingActivate=null;}
    if (held.includes('up')) vy -= 1;
    if (held.includes('down')) vy += 1;
    if (held.includes('left')) vx -= 1;
    if (held.includes('right')) vx += 1;

    if (!held.length && path.length) {
      const next = path[0];
      const dx = next.x - me.x, dy = next.y - me.y;
      const distance = Math.hypot(dx, dy);
      if (distance < 1.5) {
        path.shift();
        if (!path.length && pendingActivate) { const target = pendingActivate; pendingActivate = null; me.dir = target.dir || me.dir; if(nearestObject(me.x,me.y,[target.object]))onActivate?.(target.object); }
      } else { vx = dx / distance; vy = dy / distance; }
    }

    const length = Math.hypot(vx, vy);
    if (!length) { me.moving = false; me.walk = 0; return; }
    vx /= length; vy /= length;
    if (Math.abs(vx) > Math.abs(vy)) me.dir = vx > 0 ? 'right' : 'left';
    else me.dir = vy > 0 ? 'down' : 'up';
    const step = WALK_SPEED * dt;
    const beforeX = me.x, beforeY = me.y;
    // Resolve cada eixo separadamente para permitir deslizar rente às bordas.
    if (layout.isWalkable(me.x + vx * step, me.y)) me.x += vx * step;
    if (layout.isWalkable(me.x, me.y + vy * step)) me.y += vy * step;
    // Só anima quando houve deslocamento real: evita caminhada infinita contra obstáculos.
    me.moving = Math.hypot(me.x - beforeX, me.y - beforeY) > 0.01;
    if (!me.moving) {
      me.walk = 0;
      if (!held.length && path.length) { path = []; pendingActivate = null; }
      return;
    }
    me.walk += dt;
  }

  function sendMove(now) {
    const changed = me.moving !== sentMoving || me.dir !== sentDir;
    if (!changed && (!me.moving || now - sentAt < 150)) return;
    sentAt = now;
    sentMoving = me.moving;
    sentDir = me.dir;
    onMove?.({ x: Math.round(me.x * 10) / 10, y: Math.round(me.y * 10) / 10, dir: me.dir, moving: me.moving });
  }

  function updateOthers(dt) {
    for (const person of people.values()) {
      const dx = person.tx - person.x, dy = person.ty - person.y;
      const distance = Math.hypot(dx, dy);
      if (distance > 48) { person.x = person.tx; person.y = person.ty; }
      else if (distance > 0.5) {
        const step = Math.min(distance, WALK_SPEED * 1.2 * dt);
        person.x += (dx / distance) * step;
        person.y += (dy / distance) * step;
      }
      const walking = person.moving || distance > 0.5;
      person.walk = walking ? person.walk + dt : 0;
    }
  }

  function frameOf(person) {
    if (!person.walk) return 0;
    return [1, 0, 2, 0][Math.floor(person.walk * 8) % 4];
  }

  function draw() {
    const viewW = canvas.width / scale, viewH = canvas.height / scale;
    const area = areaAt(me.y);
    if (area !== currentArea) { currentArea = area; mapImage = renderMap(area,layout); }
    const originY = area === 'jardim' ? GARDEN_OFFSET * TILE : 0;
    const mapW = WIDTH * TILE, mapH = (area === 'jardim' ? GARDEN_ROWS.length : HEIGHT) * TILE;
    camera.x = mapW <= viewW ? (mapW - viewW) / 2 : Math.max(0, Math.min(mapW - viewW, me.x - viewW / 2));
    camera.y = originY + (mapH <= viewH ? (mapH - viewH) / 2 : Math.max(0, Math.min(mapH - viewH, me.y - originY - viewH / 2)));
    const cx = Math.round(camera.x * scale) / scale, cy = Math.round(camera.y * scale) / scale;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#17151b';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(scale, 0, 0, scale, -cx * scale, -cy * scale);
    ctx.imageSmoothingEnabled = false;
    ctx.save();
    ctx.beginPath(); ctx.rect(0, originY, mapW, mapH); ctx.clip();
    ctx.drawImage(mapImage, 0, originY);

    // Livro em cima de cada mesa, na cor da capa escolhida.
    for (const object of objects) {
      if (object.kind !== 'table') continue;
      const { tx, ty } = object.tiles[0];
      const color = tableColor?.(object.id);
      if (!color) continue;
      ctx.fillStyle = '#2a2228';
      ctx.fillRect(tx * TILE + 11, ty * TILE + 9, 10, 12);
      ctx.fillStyle = color;
      ctx.fillRect(tx * TILE + 11, ty * TILE + 8, 9, 12);
      ctx.fillStyle = '#ffffff55';
      ctx.fillRect(tx * TILE + 13, ty * TILE + 11, 5, 1);
    }

    // Destaque da peça mais próxima.
    if (nearby) {
      ctx.fillStyle = '#ffe9a833';
      for (const { tx, ty } of nearby.tiles) ctx.fillRect(tx * TILE, ty * TILE, TILE, TILE);
    }

    const npcPeople=npcs.filter(s=>s.n.area===area).map(s=>({...s,y:s.y+(area==='jardim'?GARDEN_OFFSET*TILE:0),name:s.n.name,avatar:DEFAULT_AVATAR,npc:true}));
    const all = [...people.values()].filter(person => areaAt(person.ty) === area && areaAt(person.y) === area).concat(me,npcPeople).sort((a, b) => a.y - b.y);
    for (const person of all) {
      ctx.fillStyle = '#0005';
      ctx.fillRect(Math.round(person.x) - 5, Math.round(person.y) - 1, 10, 3);
      const sprite = person.seat?seatedAvatarSprite(person.avatar,person.dir):avatarSprite(person.avatar, person.dir, frameOf(person));
      ctx.drawImage(sprite, Math.round(person.x - SPRITE_W / 2), Math.round(person.y - SPRITE_H + 1));
    }

    ctx.restore();
    // Nomes e balões, na escala da tela.
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const ratio = window.devicePixelRatio || 1;
    const now = Date.now();
    for (const person of all) {
      const sx = (person.x - cx) * scale;
      const sy = (person.y - SPRITE_H - cy) * scale;
      ctx.font = `700 ${12 * ratio}px Manrope, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      const name = person.name || '';
      const width = ctx.measureText(name).width + 10 * ratio;
      ctx.fillStyle = person === me ? '#f3d27acc' : '#0009';
      ctx.fillRect(sx - width / 2, sy - 18 * ratio, width, 16 * ratio);
      ctx.fillStyle = person === me ? '#17151b' : '#fff';
      ctx.fillText(name, sx, sy - 6 * ratio);
      if (person.bubble && person.bubble.until > now) drawBubble(person.bubble.text, sx, sy - 22 * ratio, ratio);
      else if(person.npc&&person.n.speech)drawBubble('•••',sx,sy-22*ratio,ratio);
    }
  }

  function drawBubble(text, x, y, ratio) {
    ctx.font = `500 ${13 * ratio}px Manrope, system-ui, sans-serif`;
    const maxWidth = 220 * ratio;
    const words = text.split(' ');
    const lines = [];
    let line = '';
    for (const word of words) {
      const test = line ? line + ' ' + word : word;
      if (ctx.measureText(test).width > maxWidth && line) { lines.push(line); line = word; }
      else line = test;
      if (lines.length === 3) break;
    }
    if (lines.length < 3 && line) lines.push(line);
    if (lines.length === 3 && words.join(' ').length > lines.join(' ').length) lines[2] = lines[2].slice(0, -1) + '…';
    const lineH = 17 * ratio;
    const width = Math.min(maxWidth, Math.max(...lines.map(l => ctx.measureText(l).width))) + 16 * ratio;
    const height = lines.length * lineH + 10 * ratio;
    // Mantém o balão inteiro dentro da tela, mesmo com o boneco na beirada.
    const tail = x;
    x = Math.max(width / 2 + 4, Math.min(canvas.width - width / 2 - 4, x));
    y = Math.max(height + 4, y);
    ctx.fillStyle = '#fffdf6';
    ctx.fillRect(x - width / 2, y - height, width, height);
    ctx.fillRect(tail - 4 * ratio, y, 8 * ratio, 5 * ratio);
    ctx.fillStyle = '#1d1a20';
    lines.forEach((l, i) => ctx.fillText(l, x, y - height + 18 * ratio + i * lineH));
  }

  function loop(now) {
    if (!running) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (document.querySelector('dialog[open]')) { keys.clear(); path=[]; pendingActivate=null; me.moving=false; } else updateMe(dt);
    updateOthers(dt);
    for(const s of npcs){const n=s.n,offset=n.area==='jardim'?GARDEN_OFFSET:0;if(n.area!==areaAt(me.y))continue;npcStep(n,s,layout,offset,dt);if(n.speech&&(n.trigger==='auto'||n.trigger==='near'&&Math.hypot(s.x-me.x,s.y+offset*TILE-me.y)<48)&&now-s.last>=n.interval*1000){s.last=now;showNpcSpeech(s);}}
    if (me.moving) lastInput = Date.now();
    sendMove(now);
    const found = nearestObject(me.x, me.y, objects);
    if (found !== nearby) { nearby = found; onNearby?.(found); }
    const atPortal = nearPortal(me.x,me.y);
    if(atPortal) portalSeen=true;
    if(!atPortal) portalSeen=false;
    draw();
    requestAnimationFrame(loop);
  }

  function showNpcSpeech(s){
    const lines=s.n.speech.split('\n').filter(Boolean);
    if(lines.length)s.bubble={text:lines[s.line++%lines.length],until:Date.now()+BUBBLE_MS};
  }

  // Tocar ou clicar no mapa: anda até lá. Em estante ou mesa, abre ao chegar.
  function onPointer(event) {
    const box = canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    const x = ((event.clientX - box.left) * ratio) / scale + camera.x;
    const y = ((event.clientY - box.top) * ratio) / scale + camera.y;
    lastInput = Date.now();

    for(const s of npcs){
      if(s.n.area!==areaAt(me.y))continue;
      const sy=s.y+(s.n.area==='jardim'?GARDEN_OFFSET*TILE:0);
      if(Math.abs(s.x-x)<12&&y>sy-SPRITE_H-30&&y<sy+4){showNpcSpeech(s);onNpcClick?.(s.n);return;}
    }
    if(me.seat){onStand?.();return;}
    for (const person of people.values()) {
      if (areaAt(person.ty) !== areaAt(me.y)) continue;
      if (Math.abs(person.x - x) < 7 && y > person.y - SPRITE_H && y < person.y + 2) { onPersonClick?.(person); return; }
    }
    const target = { tx: Math.floor(x / TILE), ty: Math.floor(y / TILE) };
    const object = objects.find(item => item.tiles.some(t => t.tx === target.tx && t.ty === target.ty));
    pendingActivate = null;
    if (object && nearby === object) { onActivate?.(object); return; }
    path = findPath(me, target,layout);
    if (object) pendingActivate = { object };
  }

  function isTyping(event) {
    const tag = event.target?.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || event.target?.isContentEditable;
  }

  function onKeyDown(event) {
    if (isTyping(event) || document.querySelector('dialog[open]')) return;
    lastInput = Date.now();
    if (KEYS[event.code]) { keys.add(event.code); event.preventDefault(); }
    if ((event.code === 'KeyE' || event.code === 'Enter') && document.activeElement === canvas) { if(me.seat){event.preventDefault();onStand?.();}else if(nearby){event.preventDefault();onActivate?.(nearby);} }
  }
  function onKeyUp(event) { keys.delete(event.code); }

  resize();
  window.addEventListener('resize', resize);
  canvas.addEventListener('pointerdown', onPointer);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', () => keys.clear());
  requestAnimationFrame(loop);

  return {
    me,
    people,
    get objects(){return objects;},
    get tables(){return scene.tables;},
    setScenario(raw){scene=runtimeScene(raw);layout=scene.layout;objects=scene.objects;rebuildNpcs();mapImage=renderMap(currentArea,layout);nearby=null;onNearby?.(null);this.setMyPosition(SPAWN.x,SPAWN.y);},
    setSeat(uid,data){if(uid===me.uid){this.setMyPosition(data.x,data.y);me.seat=data.seat||null;me.dir=data.dir||me.dir;}else{const p=people.get(uid);if(p)Object.assign(p,{x:data.x,y:data.y,tx:data.x,ty:data.y,seat:data.seat||null,dir:data.dir||p.dir,moving:false});}},
    setMe(data) { Object.assign(me, data); },
    setMyPosition(x, y) { me.x = x; me.y = y; me.seat=null; path = []; keys.clear(); pendingActivate=null; me.moving=false; me.walk=0; sentMoving=false; },
    upsertPerson(data) {
      const existing = people.get(data.uid);
      if (existing) Object.assign(existing, { name: data.name, avatar: data.avatar, role: data.role, seat:data.seat||null });
      else people.set(data.uid, { ...data, tx: data.x, ty: data.y, walk: 0, bubble: null });
    },
    movePerson(uid, x, y, dir, moving, seat) {
      const person = people.get(uid);
      if (!person) return;
      Object.assign(person, { tx: x, ty: y, dir, moving, ...(seat!==undefined?{seat}: {}) });
    },
    removePerson(uid) { people.delete(uid); },
    clearPeople() { people.clear(); },
    say(uid, text) {
      const person = uid === me.uid ? me : people.get(uid);
      if (person) person.bubble = { text, until: Date.now() + BUBBLE_MS };
    },
    activateNearby() { if(me.seat)onStand?.();else if (nearby) onActivate?.(nearby); },
    idleFor() { return Date.now() - lastInput; },
    touch() { lastInput = Date.now(); },
    stop() { running = false; }
  };
}
