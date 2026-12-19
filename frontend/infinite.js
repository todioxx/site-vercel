const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const mod = (value, divisor) => ((value % divisor) + divisor) % divisor;
const hash = value => {
  let result = 2166136261;
  for (const char of String(value)) result = Math.imul(result ^ char.charCodeAt(0), 16777619);
  result ^= result >>> 16;
  result = Math.imul(result, 0x7feb352d);
  result ^= result >>> 15;
  result = Math.imul(result, 0x846ca68b);
  return (result ^ (result >>> 16)) >>> 0;
};
const random = (column, band, slot, salt) => hash(column + ':' + band + ':' + slot + ':' + salt) / 4294967296;

// Each column has its own vertical offset and a continuous sequence of bands.
// The sizes and spacing change from band to band, without gaps at band boundaries.
const COLUMN_WIDTH = 238;
const BAND_HEIGHT = 1200;
const BOOKS_PER_BAND = 4;
const RATIO = 30 / 21;
function layoutBand(column, band, geometry) {
  const widths = Array.from({ length: geometry.itemsPerBand }, (_, slot) =>
    geometry.minCardWidth + random(column, band, slot, 'width') * geometry.cardWidthRange);
  const freeSpace = geometry.bandHeight - widths.reduce((sum, width) => sum + width * geometry.cardHeightRatio, 0);
  const weights = widths.map((_, slot) => 0.65 + random(column, band, slot, 'gap') * 0.9);
  const weightSum = weights.reduce((sum, weight) => sum + weight, 0);
  const gaps = weights.map(weight => freeSpace * weight / weightSum);
  const columnOffset = random(column, 0, 0, 'offset') * geometry.bandHeight;
  let top = band * geometry.bandHeight + columnOffset;
  return widths.map((width, slot) => {
    const height = width * geometry.cardHeightRatio;
    const x = column * geometry.columnWidth + (geometry.columnWidth - width) *
      (0.12 + random(column, band, slot, 'x') * 0.76);
    const y = top + gaps[slot] / 2;
    top += height + gaps[slot];
    return { x, y, width, height, slot };
  });
}

export function mountInfiniteGallery({ stage, plane, count, cards, decorateCard, onOpen, onFavorite, layout = {} }) {
  const geometry = {
    columnWidth: COLUMN_WIDTH,
    bandHeight: BAND_HEIGHT,
    itemsPerBand: BOOKS_PER_BAND,
    cardHeightRatio: RATIO,
    minCardWidth: 126,
    cardWidthRange: 63,
    ...layout
  };
  const books = [...cards].filter(card => card.dataset.bookId);
  books.sort((a, b) => hash(a.dataset.bookId) - hash(b.dataset.bookId));
  let filtered = books;
  let query = null;
  const rendered = new Map();
  let zoom = 1, cameraX = 0, cameraY = 0;
  let pointer = null, frame = 0, coast = null;
  const touches = new Map();
  let pinch = null;
  function pinchGeometry(){const [a,b]=touches.values();const rect=stage.getBoundingClientRect();return {x:(a.x+b.x)/2-rect.left-stage.clientLeft,y:(a.y+b.y)/2-rect.top-stage.clientTop,d:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))};}
  const minZoom = 0.5, maxZoom = 2.5;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const sampleWindow = 100;
  const friction = 0.0042; // Exponential slowdown, independent of refresh rate.
  const maxSpeed = 2.6; // Screen pixels per millisecond.

  function makeCard(template, pos) {
    const card = template.cloneNode(true);
    card.classList.remove('active');
    card.classList.add('infinite-book-card');
    card.hidden = false;
    card.style.setProperty('--infinite-card-width', pos.width + 'px');
    card.style.left = pos.x + 'px';
    card.style.top = pos.y + 'px';
    const coverUrl = card.dataset.coverUrl;
    if (coverUrl) {
      card.style.background = 'linear-gradient(180deg,transparent 40%,#000d),url("' + coverUrl + '") center/cover';
      delete card.dataset.coverUrl;
    }
    decorateCard?.(card, card.dataset.bookId);
    return card;
  }

  function paint() {
    frame = 0;
    const width = stage.clientWidth, height = stage.clientHeight;
    const left = cameraX - width / (2 * zoom);
    const top = cameraY - height / (2 * zoom);
    const right = left + width / zoom;
    const bottom = top + height / zoom;
    plane.style.transform = 'translate3d(' + (width / 2 - cameraX * zoom) + 'px,' +
      (height / 2 - cameraY * zoom) + 'px,0) scale(' + zoom + ')';

    // Materialize only nearby covers, and keep existing elements while they remain nearby.
    // The camera never jumps back to a fixed tile or encounters an edge.
    const retained = new Set();
    const fragment = document.createDocumentFragment();
    const padding = 330;
    if (filtered.length) {
      const firstColumn = Math.floor((left - padding) / geometry.columnWidth);
      const lastColumn = Math.floor((right + padding) / geometry.columnWidth);
      for (let column = firstColumn; column <= lastColumn; column++) {
        const shift = random(column, 0, 0, 'offset') * geometry.bandHeight;
        const firstBand = Math.floor((top - padding - shift) / geometry.bandHeight);
        const lastBand = Math.floor((bottom + padding - shift) / geometry.bandHeight);
        for (let band = firstBand; band <= lastBand; band++) {
          for (const pos of layoutBand(column, band, geometry)) {
            if (pos.y + pos.height < top - padding || pos.y > bottom + padding) continue;
            const key = column + ':' + band + ':' + pos.slot;
            retained.add(key);
            let card = rendered.get(key);
            if (!card) {
              const index = mod(column * Math.max(1, Math.floor(filtered.length / 3)) + band * geometry.itemsPerBand + pos.slot, filtered.length);
              card = makeCard(filtered[index], pos);
              rendered.set(key, card);
              fragment.append(card);
            }
            card.tabIndex = pos.x < right && pos.x + pos.width > left &&
              pos.y < bottom && pos.y + pos.height > top ? 0 : -1;
          }
        }
      }
    }
    for (const [key, card] of rendered) {
      if (!retained.has(key)) {
        card.remove();
        rendered.delete(key);
      }
    }
    if (fragment.childNodes.length) plane.append(fragment);
  }

  function stopCoast() {
    coast = null;
    stage.classList.remove('is-coasting');
  }

  function tick(now) {
    if (coast) {
      if (document.hidden || reducedMotion.matches || now - coast.time > 150) {
        stopCoast();
      } else {
        const dt = Math.max(0, now - coast.time);
        const decay = Math.exp(-friction * dt);
        const distance = (1 - decay) / friction;
        cameraX -= coast.vx * distance / zoom;
        cameraY -= coast.vy * distance / zoom;
        coast.vx *= decay;
        coast.vy *= decay;
        coast.time = now;
        if (Math.hypot(coast.vx, coast.vy) < 0.025) stopCoast();
      }
    }
    paint();
    if (coast) schedulePaint();
  }

  function schedulePaint() {
    if (!frame) frame = requestAnimationFrame(tick);
  }

  function sample(gesture, x, y, time) {
    gesture.samples.push({ x, y, time });
    while (gesture.samples.length > 1 && time - gesture.samples[0].time > sampleWindow) {
      gesture.samples.shift();
    }
  }

  function startCoast(gesture, event) {
    const time = event.timeStamp;
    if (reducedMotion.matches || time - gesture.lastMove > 85) return;
    sample(gesture, gesture.x, gesture.y, time);
    const first = gesture.samples[0];
    const dt = time - first.time;
    if (dt < 6) return;
    let vx = (gesture.x - first.x) / dt;
    let vy = (gesture.y - first.y) / dt;
    const speed = Math.hypot(vx, vy);
    if (speed < 0.08) return;
    const limit = Math.min(1, maxSpeed / speed);
    coast = { vx: vx * limit, vy: vy * limit, time: performance.now() };
    stage.classList.add('is-coasting');
    schedulePaint();
  }

  function zoomAt(nextZoom, x, y) {
    stopCoast();
    const next = clamp(nextZoom, minZoom, maxZoom);
    const dx = x - stage.clientWidth / 2;
    const dy = y - stage.clientHeight / 2;
    cameraX += dx / zoom - dx / next;
    cameraY += dy / zoom - dy / next;
    zoom = next;
    schedulePaint();
  }

  stage.addEventListener('wheel', event => {
    event.preventDefault();
    if (pointer || pinch) return;
    const rect = stage.getBoundingClientRect();
    const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? stage.clientHeight : 1);
    zoomAt(zoom * Math.exp(clamp(-delta * 0.0015, -0.3, 0.3)),
      event.clientX - rect.left - stage.clientLeft, event.clientY - rect.top - stage.clientTop);
  }, { passive: false });

  stage.addEventListener('pointerdown', event => {
    if(event.pointerType==='touch'){
      touches.set(event.pointerId,{x:event.clientX,y:event.clientY});
      if(touches.size>=2){
        stopCoast();pointer=null;stage.setPointerCapture(event.pointerId);
        const p=pinchGeometry();pinch={...p,zoom,worldX:cameraX+(p.x-stage.clientWidth/2)/zoom,worldY:cameraY+(p.y-stage.clientHeight/2)/zoom};
        stage.classList.add('is-dragging');event.preventDefault();return;
      }
    }
    if (event.button !== 0 || pointer) return;
    stopCoast();
    const card = event.target.closest('.infinite-book-card');
    pointer = {
      id: event.pointerId, startX: event.clientX, startY: event.clientY,
      x: event.clientX, y: event.clientY, moved: false,
      lastMove: event.timeStamp,
      samples: [{ x: event.clientX, y: event.clientY, time: event.timeStamp }],
      card, heart: Boolean(event.target.closest('.heart'))
    };
    stage.setPointerCapture(event.pointerId);
    event.preventDefault();
  });

  stage.addEventListener('pointermove', event => {
    if(touches.has(event.pointerId))touches.set(event.pointerId,{x:event.clientX,y:event.clientY});
    if(pinch){
      if(touches.size>=2){const p=pinchGeometry();zoom=clamp(pinch.zoom*p.d/pinch.d,minZoom,maxZoom);cameraX=pinch.worldX-(p.x-stage.clientWidth/2)/zoom;cameraY=pinch.worldY-(p.y-stage.clientHeight/2)/zoom;schedulePaint();}
      return;
    }
    if (event.pointerId !== pointer?.id) return;
    if (!pointer.moved) {
      if (Math.hypot(event.clientX - pointer.startX, event.clientY - pointer.startY) < 5) return;
      pointer.moved = true;
      stage.classList.add('is-dragging');
    }
    cameraX -= (event.clientX - pointer.x) / zoom;
    cameraY -= (event.clientY - pointer.y) / zoom;
    if (pointer.x !== event.clientX || pointer.y !== event.clientY) {
      pointer.lastMove = event.timeStamp;
    }
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    sample(pointer, pointer.x, pointer.y, event.timeStamp);
    schedulePaint();
  });

  function activate(card, heart) {
    if (!card || !card.isConnected) return;
    stopCoast();
    const id = card.dataset.bookId;
    if (heart) onFavorite(id);
    else {
      card.focus({ preventScroll: true });
      onOpen(card, id);
    }
  }

  function finishPointer(event, cancelled = false) {
    touches.delete(event.pointerId);
    if(pinch){
      if(touches.size>=2){const p=pinchGeometry();pinch={...p,zoom,worldX:cameraX+(p.x-stage.clientWidth/2)/zoom,worldY:cameraY+(p.y-stage.clientHeight/2)/zoom};}
      else if(!touches.size){pinch=null;stage.classList.remove('is-dragging');}
      if(stage.hasPointerCapture(event.pointerId))stage.releasePointerCapture(event.pointerId);
      return;
    }
    if (event.pointerId !== pointer?.id) return;
    const gesture = pointer;
    pointer = null;
    stage.classList.remove('is-dragging');
    if (stage.hasPointerCapture(event.pointerId)) stage.releasePointerCapture(event.pointerId);
    if (!cancelled && !gesture.moved &&
        Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) < 5) {
      activate(gesture.card, gesture.heart);
    } else if (!cancelled && gesture.moved) {
      startCoast(gesture, event);
    }
  }
  stage.addEventListener('pointerup', event => finishPointer(event));
  stage.addEventListener('pointercancel', event => finishPointer(event, true));
  stage.addEventListener('lostpointercapture', event => finishPointer(event, true));
  stage.addEventListener('dragstart', event => event.preventDefault());

  // Actual pointer clicks are handled on pointerup; keyboard clicks remain available.
  stage.addEventListener('click', event => {
    if (event.detail !== 0) return;
    activate(event.target.closest('.infinite-book-card'), Boolean(event.target.closest('.heart')));
  });
  stage.addEventListener('keydown', event => {
    const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const direction = directions[event.key];
    if (!direction) return;
    stopCoast();
    event.preventDefault();
    cameraX += direction[0] * 120 / zoom;
    cameraY += direction[1] * 120 / zoom;
    schedulePaint();
  });

  window.addEventListener('resize', schedulePaint);
  window.addEventListener('blur', stopCoast);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopCoast();
  });
  reducedMotion.addEventListener('change', () => {
    if (reducedMotion.matches) stopCoast();
  });

  function setQuery(nextQuery) {
    if (query === nextQuery) return filtered.length;
    stopCoast();
    query = nextQuery;
    filtered = books.filter(card => card.dataset.q.includes(query));
    rendered.clear();
    plane.replaceChildren();
    if (count) count.textContent = filtered.length + (filtered.length === 1 ? ' livro' : ' livros');
    schedulePaint();
    return filtered.length;
  }

  setQuery('');
  return { setQuery };
}
