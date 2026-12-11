// Mapa da biblioteca do Clube do Livro.
// Usado pelo navegador (desenho, colisão, interação) e pelo servidor de salas
// (colisão e velocidade). Sem dependências.
//
// Legenda:
//   #  parede (topo)          W  parede (frente)       w  janela
//   .  piso de madeira        r  tapete                d  porta (entrada)
//   1 a 8  estantes (cada número é uma vaga de gênero)
//   A a D  mesas de clube (cada letra é uma mesa)
//   c  cadeira (dá para sentar)   h  poltrona   p  planta   L  luminária

export const TILE = 16;

export const ROWS = [
  '################################',
  '#WWWwWWWWWwWWWWWWwWWWWWwWWWWWWW#',
  '#1111.2222.3333.4444..p.......p#',
  '#..............................#',
  '#..............................#',
  '#..5555...6666...7777...8888...#',
  '#..............................#',
  '#..............................#',
  '#p............................p#',
  '#..............................#',
  '#.....................rrrrrrrr.#',
  '#...cc......cc........rhrrrrhr.#',
  '#..cAAc....cBBc.......rrrrrrrr.#',
  '#..cAAc....cBBc.......rrrLrrrr.#',
  '#...cc......cc........rhrrrrhr.#',
  '#.....................rrrrrrrr.#',
  '#...cc......cc.................#',
  '#..cCCc....cDDc...............p#',
  '#..cCCc....cDDc................#',
  '#...cc......cc.................#',
  '#p............................p#',
  '###############dd###############',
  '#' + 's'.repeat(30) + '#',
  '#' + 's'.repeat(30) + '#',
  '#' + 'a'.repeat(30) + '#',
  '#' + 'a'.repeat(30) + '#',
  '#' + 'm'.repeat(30) + '#',
  '#' + 'a'.repeat(30) + '#',
  '#' + 'a'.repeat(30) + '#',
  '#' + 's'.repeat(30) + '#',
  '#'.repeat(32)
].map(row => row.padEnd(32, '#').slice(0,32));

export const GARDEN_OFFSET = 32;
export const GARDEN_ROWS = [
  '#gggggggggggggggggggggggggggggg#',
  '#gggggggggggggssggggggggggggggg#',
  '#ggpggggggggggssggggggggggpgggg#',
  '#gggggggggggggssggggggggggggggg#',
  '#ggggggssssssssssssssssssgggggg#',
  '#ggggggsggbgggggggbggggsgggggg#',
  '#ggggggsgggggffffggggggsgggggg#',
  '#ggggggsgggggffffggggggsgggggg#',
  '#ggggggsgggggffffggggggsgggggg#',
  '#ggggggsggbgggggggbggggsgggggg#',
  '#ggggggssssssssssssssssssgggggg#',
  '#gggggggggggggssggggggggggggggg#',
  '#ggpggggggggggssggggggggggpgggg#',
  '#gggggggggggggssggggggggggggggg#',
  '#gggggggggggggddggggggggggggggg#',
  '#'.repeat(32)
].map(row => row.padEnd(32, '#').slice(0,32));

export const DESTINATIONS = {
  biblioteca: { x: 248, y: 312 },
  rua: { x: 248, y: 376 },
  jardim: { x: 248, y: 552 }
};
export function nearPortal(x,y) {
  return (Math.abs(x-256)<28 && Math.abs(y-344)<18) ||
    (Math.abs(x-256)<28 && Math.abs(y-744)<24);
}

export const WIDTH = ROWS[0].length;
export const HEIGHT = ROWS.length;
export const areaAt = y => y >= GARDEN_OFFSET * TILE ? 'jardim' : 'biblioteca';

const BLOCKING = new Set(['#', 'f', 'b', 'W', 'w', 'h', 'p', 'L', 'A', 'B', 'C', 'D', '1', '2', '3', '4', '5', '6', '7', '8']);

export const SHELF_SLOTS = ['1', '2', '3', '4', '5', '6', '7', '8'];
export const TABLE_SLOTS = ['A', 'B', 'C', 'D'];

// Onde cada pessoa aparece ao entrar: logo acima da porta.
export const SPAWN = { x: 15.5 * TILE + 8, y: 20 * TILE + 8 };

// Velocidade de caminhada, em pixels do mapa por segundo.
export const WALK_SPEED = 72;

// Raio do "pé" do boneco usado na colisão.
export const FOOT_RADIUS = 5;

export function tileAt(tx, ty) {
  if (ty < 0 || tx < 0 || tx >= WIDTH) return '#';
  if (ty >= GARDEN_OFFSET) return GARDEN_ROWS[ty-GARDEN_OFFSET]?.[tx] || '#';
  return ROWS[ty]?.[tx] || '#';
}

export function isBlockingTile(tx, ty) {
  return BLOCKING.has(tileAt(tx, ty));
}

// O ponto (x, y) é o pé do boneco. Confere os quatro cantos do pé.
export function isWalkable(x, y) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  const r = FOOT_RADIUS;
  for (const [dx, dy] of [[-r, -r / 2], [r, -r / 2], [-r, r / 2], [r, r / 2]]) {
    if (isBlockingTile(Math.floor((x + dx) / TILE), Math.floor((y + dy) / TILE))) return false;
  }
  return true;
}

// Lista as peças do mapa (estantes e mesas) com os ladrilhos que ocupam.
export function findObjects() {
  const found = new Map();
  ROWS.forEach((row, ty) => [...row].forEach((char, tx) => {
    if (!SHELF_SLOTS.includes(char) && !TABLE_SLOTS.includes(char)) return;
    if (!found.has(char)) found.set(char, { id: char, kind: SHELF_SLOTS.includes(char) ? 'shelf' : 'table', tiles: [] });
    found.get(char).tiles.push({ tx, ty });
  }));
  return [...found.values()];
}

// Peça mais próxima do pé do boneco, a até 1,4 ladrilho de distância.
export function nearestObject(x, y, objects = findObjects()) {
  let best = null;
  let bestDistance = TILE * 1.4;
  for (const object of objects) {
    for (const { tx, ty } of object.tiles) {
      const cx = Math.max(tx * TILE, Math.min(x, tx * TILE + TILE));
      const cy = Math.max(ty * TILE, Math.min(y, ty * TILE + TILE));
      const distance = Math.hypot(x - cx, y - cy);
      if (distance < bestDistance) { best = object; bestDistance = distance; }
    }
  }
  return best;
}
