// Desenho do cenário da biblioteca em pixel art feita em código.
// Gera uma imagem do mapa inteiro uma vez só; depois cada quadro só copia.
import { DEFAULT_LAYOUT, TILE } from './map.js';
import { isTableTile } from './engine/table-tiles.js';

const WOOD = ['#8a6240', '#82593a', '#916846'];
const SPINES = ['#c0563f', '#3f7cac', '#e0a32e', '#5d9c59', '#8e5ea2', '#d8d2c4', '#2f4858', '#b5523b', '#6c5ce7'];

// Número pseudoaleatório fixo por posição, para o desenho não mudar.
const noise = (x, y, seed = 0) => {
  let n = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
};

function rect(ctx, color, x, y, w, h) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

function floor(ctx, tx, ty) {
  const x = tx * TILE, y = ty * TILE;
  for (let row = 0; row < 4; row++) {
    rect(ctx, WOOD[(ty * 4 + row) % 3], x, y + row * 4, TILE, 4);
    rect(ctx, '#6e4a2e', x, y + row * 4 + 3, TILE, 1);
    const seam = Math.floor(noise(tx, ty * 4 + row) * TILE);
    rect(ctx, '#6e4a2e', x + seam, y + row * 4, 1, 3);
  }
}

function rug(ctx, tx, ty, tileAt) {
  const x = tx * TILE, y = ty * TILE;
  rect(ctx, '#6b3f5e', x, y, TILE, TILE);
  const edge = (dx, dy) => tileAt(tx + dx, ty + dy) !== 'r' && tileAt(tx + dx, ty + dy) !== 'h' && tileAt(tx + dx, ty + dy) !== 'L';
  if (edge(0, -1)) rect(ctx, '#e0b84f', x, y + 1, TILE, 1);
  if (edge(0, 1)) rect(ctx, '#e0b84f', x, y + TILE - 2, TILE, 1);
  if (edge(-1, 0)) rect(ctx, '#e0b84f', x + 1, y, 1, TILE);
  if (edge(1, 0)) rect(ctx, '#e0b84f', x + TILE - 2, y, 1, TILE);
  if ((tx + ty) % 2 === 0) rect(ctx, '#7d4b6e', x + 6, y + 6, 4, 4);
}

function shelf(ctx, tx, ty) {
  const x = tx * TILE, y = ty * TILE;
  rect(ctx, '#4a2f1d', x, y - 6, TILE, TILE + 6);
  rect(ctx, '#5a3b25', x + 1, y - 5, TILE - 2, TILE + 4);
  for (let level = 0; level < 3; level++) {
    const base = y - 4 + level * 7;
    let bx = x + 2;
    while (bx < x + TILE - 2) {
      const w = 1 + Math.floor(noise(bx, base, 3) * 2);
      const h = 4 + Math.floor(noise(bx, base, 5) * 2);
      rect(ctx, SPINES[Math.floor(noise(bx, base, 7) * SPINES.length)], bx, base + 6 - h, Math.min(w, x + TILE - 2 - bx), h);
      bx += w + (noise(bx, base, 9) > 0.85 ? 1 : 0);
    }
    rect(ctx, '#3a2416', x + 1, base + 6, TILE - 2, 1);
  }
}

function wallTop(ctx, tx, ty) {
  rect(ctx, '#2b2530', tx * TILE, ty * TILE, TILE, TILE);
  rect(ctx, '#352e3b', tx * TILE, ty * TILE + TILE - 3, TILE, 3);
}

function wallFace(ctx, tx, ty, window) {
  const x = tx * TILE, y = ty * TILE;
  rect(ctx, '#4a3f55', x, y, TILE, TILE);
  rect(ctx, '#3d3347', x, y + TILE - 3, TILE, 3);
  if (window) {
    rect(ctx, '#e7d9b8', x + 2, y + 1, 12, 11);
    rect(ctx, '#9fc7e0', x + 3, y + 2, 10, 9);
    rect(ctx, '#c6e2f1', x + 4, y + 3, 3, 3);
    rect(ctx, '#e7d9b8', x + 7, y + 2, 2, 9);
    rect(ctx, '#e7d9b8', x + 3, y + 6, 10, 1);
  }
}

function chair(ctx, tx, ty) {
  const x = tx * TILE, y = ty * TILE;
  rect(ctx, '#5c3a22', x + 3, y + 4, 10, 9);
  rect(ctx, '#7a4b2b', x + 4, y + 5, 8, 7);
}

function plant(ctx, tx, ty) {
  const x = tx * TILE, y = ty * TILE;
  rect(ctx, '#a0522d', x + 4, y + 9, 8, 6);
  rect(ctx, '#8a4526', x + 4, y + 14, 8, 1);
  rect(ctx, '#2f7a43', x + 2, y + 1, 12, 9);
  rect(ctx, '#3f8f4f', x + 4, y - 2, 8, 8);
  rect(ctx, '#57a865', x + 5, y, 3, 3);
}

function armchair(ctx, tx, ty) {
  const x = tx * TILE, y = ty * TILE;
  rect(ctx, '#8e3b2c', x + 1, y + 1, 14, 14);
  rect(ctx, '#b5523b', x + 3, y + 3, 10, 10);
  rect(ctx, '#c96a52', x + 4, y + 4, 4, 2);
}

function lamp(ctx, tx, ty) {
  const x = tx * TILE, y = ty * TILE;
  rect(ctx, '#3a3340', x + 7, y + 4, 2, 11);
  rect(ctx, '#3a3340', x + 4, y + 14, 8, 2);
  rect(ctx, '#f3d27a', x + 3, y - 4, 10, 8);
  rect(ctx, '#fbe7a6', x + 4, y - 3, 4, 2);
}

function door(ctx, tx, ty, tileAt) {
  const x = tx * TILE, y = ty * TILE;
  rect(ctx, '#b7a28a', x, y, TILE, TILE);
  rect(ctx, '#8d7964', x, y + 7, TILE, 2);
  const left = tileAt(tx - 1, ty) !== 'd';
  rect(ctx, '#3d6b5a', x + (left ? 0 : 13), y, 3, TILE);
}
function street(ctx, tx, ty, char, tileAt) {
  const x = tx * TILE, y = ty * TILE;
  if (char === 's') {
    rect(ctx, '#a6a4a0', x, y, TILE, TILE);
    rect(ctx, '#888782', x, y + 15, TILE, 1);
    rect(ctx, '#888782', x + 15, y, 1, TILE);
    return;
  }
  rect(ctx, '#41454b', x, y, TILE, TILE);
  for (let i = 0; i < 12; i++) {
    rect(ctx, i % 2 ? '#4a4e54' : '#393d43', x + Math.floor(noise(tx, ty, i + 1) * 16), y + Math.floor(noise(tx, ty, i + 20) * 16), 1, 1);
  }
  if (tileAt(tx, ty - 1) === 's') rect(ctx, '#d0cbc0', x, y, TILE, 2);
  if (tileAt(tx, ty + 1) === 's') rect(ctx, '#d0cbc0', x, y + 14, TILE, 2);
  if (char === 'm' && tx % 3 !== 0) rect(ctx, '#d9b85e', x, y + 7, TILE, 2);
}

// Tampo contínuo: bordas apenas no contorno externo, sem emendas internas.
function table(ctx, tx, ty, tileAt) {
  const x=tx*TILE,y=ty*TILE;
  const l=!isTableTile(tileAt(tx-1,ty)),r=!isTableTile(tileAt(tx+1,ty));
  const t=!isTableTile(tileAt(tx,ty-1)),b=!isTableTile(tileAt(tx,ty+1));
  const left=x+(l?1:0),right=x+TILE-(r?1:0),top=y+(t?1:0),bottom=y+TILE-(b?2:0);
  rect(ctx,'#5c3a22',left,top,right-left,bottom-top);
  rect(ctx,'#a0703f',left,top,right-left,bottom-top-(b?4:0));
  if(t)rect(ctx,'#b88550',left+(l?2:0),top+2,right-left-(l?2:0)-(r?2:0),2);
}

export function renderMap(area = 'biblioteca', layout = DEFAULT_LAYOUT) {
  const { tileAt, width } = layout;
  const garden = area === 'jardim';
  const rows = garden ? layout.gardenRows : layout.rows;
  const offset = garden ? layout.gardenOffset : 0;
  const canvas = document.createElement('canvas');
  canvas.width = width * TILE;
  canvas.height = rows.length * TILE;
  const ctx = canvas.getContext('2d');
  ctx.translate(0, -offset * TILE);
  // Primeiro o chão de tudo; depois os móveis, de cima para baixo.
  for (let ty = offset; ty < offset + rows.length; ty++) {
    for (let tx = 0; tx < width; tx++) {
      const char = rows[ty-offset][tx];
      if (char === 'g' || char === 'b' || char === 'f') {
        const x=tx*TILE,y=ty*TILE;
        rect(ctx, '#527a45',x,y,TILE,TILE);
        if(char==='g') for(let i=0;i<5;i++) rect(ctx,'#628b50',x+Math.floor(noise(tx,ty,i)*14),y+Math.floor(noise(tx,ty,i+9)*14),2,2);
        if(char==='b'){rect(ctx,'#493b2b',x+1,y+3,14,11);rect(ctx,'#b58b58',x+1,y+3,14,3);rect(ctx,'#9b7046',x+2,y+8,12,4);}
        if(char==='f'){rect(ctx,'#b9b7ac',x,y,TILE,TILE);rect(ctx,'#438da5',x+1,y+1,14,14);rect(ctx,'#75c4d5',x+4,y+5,8,2);if(tileAt(tx-1,ty)==='f' && tileAt(tx,ty-1)==='f')rect(ctx,'#d2e9e9',x+5,y+3,5,10);}
      } else if ('sam'.includes(char)) street(ctx, tx, ty, char, tileAt);
      else if (char === 'r' || char === 'h' || char === 'L') rug(ctx, tx, ty, tileAt);
      else if (char !== '#' && char !== 'W' && char !== 'w' && char !== 'd') floor(ctx, tx, ty);
    }
  }
  for (let ty = offset; ty < offset + rows.length; ty++) {
    for (let tx = 0; tx < width; tx++) {
      const char = rows[ty-offset][tx];
      if (char === '#') wallTop(ctx, tx, ty);
      else if (char === 'W' || char === 'w') wallFace(ctx, tx, ty, char === 'w');
      else if (char === 'd') door(ctx, tx, ty, tileAt);
      else if (/[1-8]/.test(char)) shelf(ctx, tx, ty);
      else if (isTableTile(char)) table(ctx, tx, ty, tileAt);
      else if (char === 'c') chair(ctx, tx, ty);
      else if (char === 'p') plant(ctx, tx, ty);
      else if (char === 'h') armchair(ctx, tx, ty);
      else if (char === 'L') lamp(ctx, tx, ty);
    }
  }
  return canvas;
}
