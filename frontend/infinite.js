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
const columnOffset = column => random(column, 0, 0, 'offset') * BAND_HEIGHT;

function layoutBand(column, band) {
  const widths = Array.from({ length: BOOKS_PER_BAND }, (_, slot) =>
    126 + random(column, band, slot, 'width') * 63);
  const freeSpace = BAND_HEIGHT - widths.reduce((sum, width) => sum + width * RATIO, 0);
  const weights = widths.map((_, slot) => 0.65 + random(column, band, slot, 'gap') * 0.9);
  const weightSum = weights.reduce((sum, weight) => sum + weight, 0);
  const gaps = weights.map(weight => freeSpace * weight / weightSum);
  let top = band * BAND_HEIGHT + columnOffset(column);
  return widths.map((width, slot) => {
    const height = width * RATIO;
    const x = column * COLUMN_WIDTH + (COLUMN_WIDTH - width) *
      (0.12 + random(column, band, slot, 'x') * 0.76);
    const y = top + gaps[slot] / 2;
    top += height + gaps[slot];
    return { x, y, width, height, slot };
  });
}

export function mountInfiniteGallery({ stage, plane, count, cards, decorateCard, onOpen, onFavorite }) {
  const books = [...cards].filter(card => card.dataset.bookId);
  books.sort((a, b) => hash(a.dataset.bookId) - hash(b.dataset.bookId));
  let filtered = books;
  let query = null;
  const rendered = new Map();
  const zoomOutput = document.querySelector('#infinite-zoom-level');
  let zoom = 1, cameraX = 0, cameraY = 0;
  let pointer = null, frame = 0;
  const minZoom = 0.5, maxZoom = 2.5;

  function makeCard(template, pos) {
    const card = template.cloneNode(true);
    card.classList.remove('active');
    card.classList.add('infinite-book-card');
    card.hidden = false;
    card.style.setProperty('--infinite-card-width', pos.width + 'px');
    card.style.left = pos.x + 'px';
    card.style.top = pos.y + 'px';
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
    if (zoomOutput) zoomOutput.textContent = Math.round(zoom * 100) + '%';

    // Materialize only nearby covers, and keep existing elements while they remain nearby.
    // The camera never jumps back to a fixed tile or encounters an edge.
    const retained = new Set();
    const fragment = document.createDocumentFragment();
    const padding = 330;
    if (filtered.length) {
      const firstColumn = Math.floor((left - padding) / COLUMN_WIDTH);
      const lastColumn = Math.floor((right + padding) / COLUMN_WIDTH);
      for (let column = firstColumn; column <= lastColumn; column++) {
        const shift = columnOffset(column);
        const firstBand = Math.floor((top - padding - shift) / BAND_HEIGHT);
        const lastBand = Math.floor((bottom + padding - shift) / BAND_HEIGHT);
        for (let band = firstBand; band <= lastBand; band++) {
          for (const pos of layoutBand(column, band)) {
            if (pos.y + pos.height < top - padding || pos.y > bottom + padding) continue;
            const key = column + ':' + band + ':' + pos.slot;
            retained.add(key);
            let card = rendered.get(key);
            if (!card) {
              const index = mod(column * Math.max(1, Math.floor(filtered.length / 3)) + band * BOOKS_PER_BAND + pos.slot, filtered.length);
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

  function schedulePaint() {
    if (!frame) frame = requestAnimationFrame(paint);
  }

  function zoomAt(nextZoom, x, y) {
    const next = clamp(nextZoom, minZoom, maxZoom);
    const dx = x - stage.clientWidth / 2;
    const dy = y - stage.clientHeight / 2;
    cameraX += dx / zoom - dx / next;
    cameraY += dy / zoom - dy / next;
    zoom = next;
    schedulePaint();
  }

  function reset() {
    cameraX = 0;
    cameraY = 0;
    zoom = 1;
    schedulePaint();
  }

  stage.addEventListener('wheel', event => {
    event.preventDefault();
    if (pointer) return;
    const rect = stage.getBoundingClientRect();
    const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? stage.clientHeight : 1);
    zoomAt(zoom * Math.exp(clamp(-delta * 0.0015, -0.3, 0.3)),
      event.clientX - rect.left - stage.clientLeft, event.clientY - rect.top - stage.clientTop);
  }, { passive: false });

  stage.addEventListener('pointerdown', event => {
    if (event.button !== 0 || pointer) return;
    const card = event.target.closest('.infinite-book-card');
    pointer = {
      id: event.pointerId, startX: event.clientX, startY: event.clientY,
      x: event.clientX, y: event.clientY, moved: false,
      card, heart: Boolean(event.target.closest('.heart'))
    };
    stage.setPointerCapture(event.pointerId);
    event.preventDefault();
  });

  stage.addEventListener('pointermove', event => {
    if (event.pointerId !== pointer?.id) return;
    if (!pointer.moved) {
      if (Math.hypot(event.clientX - pointer.startX, event.clientY - pointer.startY) < 5) return;
      pointer.moved = true;
      stage.classList.add('is-dragging');
    }
    cameraX -= (event.clientX - pointer.x) / zoom;
    cameraY -= (event.clientY - pointer.y) / zoom;
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    schedulePaint();
  });

  function activate(card, heart) {
    if (!card || !card.isConnected) return;
    const id = card.dataset.bookId;
    if (heart) onFavorite(id);
    else {
      card.focus({ preventScroll: true });
      onOpen(card, id);
    }
  }

  function finishPointer(event, cancelled = false) {
    if (event.pointerId !== pointer?.id) return;
    const gesture = pointer;
    pointer = null;
    stage.classList.remove('is-dragging');
    if (stage.hasPointerCapture(event.pointerId)) stage.releasePointerCapture(event.pointerId);
    if (!cancelled && !gesture.moved &&
        Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) < 5) {
      activate(gesture.card, gesture.heart);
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
    event.preventDefault();
    cameraX += direction[0] * 120 / zoom;
    cameraY += direction[1] * 120 / zoom;
    schedulePaint();
  });

  document.querySelector('#infinite-zoom-in')?.addEventListener('click', () => zoomAt(zoom * 1.2, stage.clientWidth / 2, stage.clientHeight / 2));
  document.querySelector('#infinite-zoom-out')?.addEventListener('click', () => zoomAt(zoom / 1.2, stage.clientWidth / 2, stage.clientHeight / 2));
  document.querySelector('#infinite-reset')?.addEventListener('click', reset);
  window.addEventListener('resize', schedulePaint);

  function setQuery(nextQuery) {
    if (query === nextQuery) return filtered.length;
    query = nextQuery;
    filtered = books.filter(card => card.dataset.q.includes(query));
    rendered.clear();
    plane.replaceChildren();
    count.textContent = filtered.length + (filtered.length === 1 ? ' livro' : ' livros');
    schedulePaint();
    return filtered.length;
  }

  setQuery('');
  return { setQuery };
}
