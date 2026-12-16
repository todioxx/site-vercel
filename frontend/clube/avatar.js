// Desenho dos bonecos do Clube do Livro: pixel art feita em código,
// com blocos simples e a paleta do Todiox (arte própria, sem copiar jogos).
// Cada boneco tem 4 direções e 3 quadros de caminhada.
import { AVATAR_PARTS, DEFAULT_AVATAR, cleanAvatar } from './avatar-data.js';

export const SPRITE_W = 16;
export const SPRITE_H = 24;
const SHOES = '#2a2228';
const EYES = '#221c26';

// Escurece ou clareia uma cor #rrggbb.
export function shade(hex, amount) {
  const n = parseInt(hex.slice(1), 16);
  const f = v => Math.max(0, Math.min(255, Math.round(v + amount * 255)));
  return '#' + [f(n >> 16), f((n >> 8) & 255), f(n & 255)].map(v => v.toString(16).padStart(2, '0')).join('');
}

function paint(ctx, color, x, y, w = 1, h = 1) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

// Desenha o boneco num canvas de 16x24, com o pé em (8, 24).
function drawSprite(ctx, avatar, dir, frame) {
  const skin = AVATAR_PARTS.skin.options[avatar.skin];
  const hair = AVATAR_PARTS.hairColor.options[avatar.hairColor];
  const top = AVATAR_PARTS.top.options[avatar.top];
  const bottom = AVATAR_PARTS.bottom.options[avatar.bottom];
  const bw = [6, 8, 10][avatar.body];
  const tx = 8 - bw / 2;
  const side = dir === 'left' || dir === 'right';
  const step = frame === 0 ? 0 : frame === 1 ? 1 : -1;

  // Pernas e sapatos (linhas 19 a 23).
  if (side) {
    paint(ctx, shade(bottom, -0.08), 6 - step, 19, 3, 4);
    paint(ctx, bottom, 7 + step, 19, 3, 4);
    paint(ctx, SHOES, 6 - step, 23, 3, 1);
    paint(ctx, SHOES, 7 + step, 23, 3, 1);
  } else {
    const lift = leg => (frame !== 0 && (frame === 1) === (leg === 0) ? 1 : 0);
    [tx + 1, tx + bw - 3].forEach((x, leg) => {
      paint(ctx, bottom, x, 19, 2, 4 - lift(leg));
      paint(ctx, SHOES, x, 23 - lift(leg), 2, 1);
    });
  }

  // Tronco (linhas 12 a 18) com a cintura na cor da calça.
  paint(ctx, top, tx, 12, bw, 6);
  paint(ctx, shade(top, -0.12), tx, 17, bw, 1);
  paint(ctx, bottom, tx, 18, bw, 1);

  // Braços.
  if (side) {
    const ax = dir === 'right' ? 7 + step : 7 - step;
    paint(ctx, shade(top, -0.18), ax, 13, 2, 4);
    paint(ctx, skin, ax, 17, 2, 1);
  } else {
    [tx - 2, tx + bw].forEach((x, arm) => {
      const swing = frame === 0 ? 0 : (frame === 1) === (arm === 0) ? -1 : 1;
      paint(ctx, shade(top, -0.1), x, 12 + Math.max(0, swing), 2, 5);
      paint(ctx, skin, x, 17 + Math.max(0, swing), 2, 1);
    });
  }

  // Cabeça (linhas 4 a 11).
  paint(ctx, skin, 4, 4, 8, 8);
  paint(ctx, shade(skin, -0.08), 4, 11, 8, 1);
  if (dir === 'down') {
    paint(ctx, EYES, 6, 7, 1, 2);
    paint(ctx, EYES, 9, 7, 1, 2);
    paint(ctx, shade(skin, -0.14), 7, 10, 2, 1);
  } else if (side) {
    paint(ctx, EYES, dir === 'right' ? 10 : 5, 7, 1, 2);
  }

  drawHair(ctx, avatar.hair, hair, dir);
  drawAccessory(ctx, avatar.acc, dir, tx, bw);
}

function drawHair(ctx, style, color, dir) {
  const dark = shade(color, -0.12);
  const side = dir === 'left' || dir === 'right';
  const back = dir === 'left' ? 11 : 4; // lado da nuca na vista de perfil
  if (style === 4) { // raspado
    paint(ctx, dark, 4, 4, 8, dir === 'up' ? 4 : 1);
    return;
  }
  if (style === 2) { // cacheado, com volume
    paint(ctx, color, 3, 2, 10, 4);
    paint(ctx, dark, 3, 5, 1, 4);
    paint(ctx, dark, 12, 5, 1, 4);
    if (dir === 'up') paint(ctx, color, 3, 2, 10, 9);
    else if (side) paint(ctx, color, back === 4 ? 3 : 10, 5, 3, 5);
    for (let x = 3; x < 13; x += 2) paint(ctx, dark, x, 2, 1, 1);
    return;
  }
  // Base dos demais estilos: cabelo curto.
  paint(ctx, color, 4, 3, 8, 3);
  paint(ctx, dark, 4, 6, 1, 1);
  paint(ctx, dark, 11, 6, 1, 1);
  if (dir === 'up') paint(ctx, color, 4, 3, 8, 8);
  else if (side) paint(ctx, color, back, 5, 1, 5);

  if (style === 1) { // longo
    if (dir === 'up') paint(ctx, color, 3, 4, 10, 11);
    else if (side) paint(ctx, color, back === 4 ? 3 : 11, 5, 2, 9);
    else { paint(ctx, color, 3, 4, 1, 10); paint(ctx, color, 12, 4, 1, 10); }
  }
  if (style === 3) { // coque
    paint(ctx, color, 6, 0, 4, 3);
    paint(ctx, dark, 6, 2, 4, 1);
  }
  if (style === 5 && dir !== 'up') { // franja
    if (dir === 'down') paint(ctx, color, 4, 6, 5, 1);
    else paint(ctx, color, dir === 'right' ? 8 : 4, 6, 4, 1);
  }
}

function drawAccessory(ctx, acc, dir, tx, bw) {
  if (acc === 1 && dir !== 'up') { // óculos
    if (dir === 'down') {
      paint(ctx, '#2b2b33', 5, 7, 6, 1);
      paint(ctx, '#bfe3f5', 6, 8, 1, 1);
      paint(ctx, '#bfe3f5', 9, 8, 1, 1);
    } else {
      paint(ctx, '#2b2b33', dir === 'right' ? 8 : 4, 7, 4, 1);
      paint(ctx, '#bfe3f5', dir === 'right' ? 10 : 5, 8, 1, 1);
    }
  }
  if (acc === 2) { // chapéu
    paint(ctx, '#3b2f2a', 2, 4, 12, 1);
    paint(ctx, '#4d3d35', 4, 1, 8, 3);
    paint(ctx, '#c9a227', 4, 3, 8, 1);
  }
  if (acc === 3) { // cachecol
    paint(ctx, '#c0392b', tx, 12, bw, 2);
    if (dir === 'down') paint(ctx, '#a93226', tx + 1, 14, 2, 3);
  }
}

const cache = new Map();

// Devolve um canvas pronto com o boneco (fica guardado para os próximos quadros).
export function avatarSprite(avatarInput, dir = 'down', frame = 0) {
  const avatar = cleanAvatar(avatarInput) || DEFAULT_AVATAR;
  const key = JSON.stringify(avatar) + dir + frame;
  if (!cache.has(key)) {
    const canvas = document.createElement('canvas');
    canvas.width = SPRITE_W;
    canvas.height = SPRITE_H;
    drawSprite(canvas.getContext('2d'), avatar, dir, frame);
    cache.set(key, canvas);
    if (cache.size > 600) cache.delete(cache.keys().next().value);
  }
  return cache.get(key);
}


// Pose sentada: reaproveita cabeça e tronco do sprite, abaixa o corpo e
// desenha pernas dobradas. Não mexe nas animações de caminhada existentes.
export function seatedAvatarSprite(avatarInput,dir='down'){
  const avatar=cleanAvatar(avatarInput)||DEFAULT_AVATAR;
  const key=JSON.stringify(avatar)+':seated:'+dir;
  if(!cache.has(key)){
    const canvas=document.createElement('canvas');
    canvas.width=SPRITE_W;canvas.height=SPRITE_H;
    const ctx=canvas.getContext('2d');
    ctx.imageSmoothingEnabled=false;
    const source=avatarSprite(avatar,dir,0);
    ctx.drawImage(source,0,0,SPRITE_W,19,0,3,SPRITE_W,19);
    const bottom=AVATAR_PARTS.bottom.options[avatar.bottom];
    if(dir==='left'||dir==='right'){
      const x=dir==='left'?3:9;
      paint(ctx,shade(bottom,-.08),x,19,5,2);
      paint(ctx,bottom,x,21,3,2);
      paint(ctx,SHOES,x,23,3,1);
    }else{
      paint(ctx,bottom,4,20,3,3);paint(ctx,bottom,9,20,3,3);
      if(dir==='down'){paint(ctx,SHOES,4,23,3,1);paint(ctx,SHOES,9,23,3,1);}
    }
    cache.set(key,canvas);
    if(cache.size>600)cache.delete(cache.keys().next().value);
  }
  return cache.get(key);
}
