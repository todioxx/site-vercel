const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const hash = value => {
  let result = 2166136261;
  for (const char of String(value)) result = Math.imul(result ^ char.charCodeAt(0), 16777619);
  return result >>> 0;
};

export function mountInfiniteGallery({ stage, plane, count, cards, onOpen, onFavorite }) {
  if (!stage || !plane) return;
  const books = [...cards].filter(card => card.dataset.bookId);
  books.sort((a, b) => hash(a.dataset.bookId) - hash(b.dataset.bookId));
  const amount = books.length;
  count.textContent = amount + (amount === 1 ? ' livro' : ' livros');
  if (!amount) return;

  const columns = Math.ceil(Math.sqrt(amount));
  const rows = Math.ceil(amount / columns);
  const cardWidth = clamp(stage.clientWidth * 0.12, 116, 170);
  const cardHeight = cardWidth * 30 / 21;
  const gapX = Math.max(48, cardWidth * 0.38);
  const gapY = Math.max(48, cardHeight * 0.3);
  const pitchX = cardWidth + gapX;
  const pitchY = cardHeight + gapY;
  const tileWidth = columns * pitchX;
  const tileHeight = rows * pitchY;
  plane.style.width = (tileWidth * 2) + 'px';
  plane.style.height = (tileHeight * 2) + 'px';
  plane.style.setProperty('--infinite-card-width', cardWidth + 'px');

  const baseCards = books.map((card, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    const seed = hash(card.dataset.bookId);
    const jitterX = (seed % 19) - 9;
    const jitterY = ((seed >>> 5) % 19) - 9;
    const x = column * pitchX + gapX / 2 + jitterX;
    const y = row * pitchY + gapY / 2 + jitterY;
    card.classList.add('infinite-book-card');
    card.onclick = null;
    card.onfocus = null;
    card.onpointerenter = null;
    const heart = card.querySelector('.heart');
    if (heart) heart.onclick = null;
    return { card, x, y };
  });

  for (let tileY = 0; tileY < 2; tileY++) {
    for (let tileX = 0; tileX < 2; tileX++) {
      for (const item of baseCards) {
        const card = tileX === 0 && tileY === 0 ? item.card : item.card.cloneNode(true);
        card.classList.add('infinite-book-card');
        card.dataset.tileClone = String(tileX !== 0 || tileY !== 0);
        card.style.left = (tileX * tileWidth + item.x) + 'px';
        card.style.top = (tileY * tileHeight + item.y) + 'px';
        plane.append(card);
      }
    }
  }

  let zoom = 1;
  let minZoom = Math.max(0.42, stage.clientWidth / tileWidth * 1.04, stage.clientHeight / tileHeight * 1.04);
  const maxZoom = 3;
  let offsetX = stage.clientWidth / 2 - tileWidth / 2 * zoom;
  let offsetY = stage.clientHeight / 2 - tileHeight / 2 * zoom;
  let activePointer = null;
  let dragStart = null;
  let pressedCard = null;
  let suppressClick = false;

  function keepCameraOnTile() {
    minZoom = Math.max(0.42, stage.clientWidth / tileWidth * 1.04, stage.clientHeight / tileHeight * 1.04);
    zoom = clamp(zoom, minZoom, maxZoom);
    const halfWidth = stage.clientWidth / (2 * zoom);
    const halfHeight = stage.clientHeight / (2 * zoom);
    let centerX = (stage.clientWidth / 2 - offsetX) / zoom;
    let centerY = (stage.clientHeight / 2 - offsetY) / zoom;
    while (centerX < halfWidth) centerX += tileWidth;
    while (centerX > tileWidth - halfWidth) centerX -= tileWidth;
    while (centerY < halfHeight) centerY += tileHeight;
    while (centerY > tileHeight - halfHeight) centerY -= tileHeight;
    offsetX = stage.clientWidth / 2 - centerX * zoom;
    offsetY = stage.clientHeight / 2 - centerY * zoom;
  }

  function paint() {
    plane.style.transform = 'translate3d(' + offsetX + 'px,' + offsetY + 'px,0) scale(' + zoom + ')';
    const output = document.querySelector('#infinite-zoom-level');
    if (output) output.textContent = Math.round(zoom * 100) + '%';
  }

  function zoomAt(nextZoom, x, y) {
    const worldX = (x - offsetX) / zoom;
    const worldY = (y - offsetY) / zoom;
    zoom = clamp(nextZoom, minZoom, maxZoom);
    offsetX = x - worldX * zoom;
    offsetY = y - worldY * zoom;
    keepCameraOnTile();
    paint();
  }

  function reset() {
    zoom = Math.max(1, minZoom);
    offsetX = stage.clientWidth / 2 - tileWidth / 2 * zoom;
    offsetY = stage.clientHeight / 2 - tileHeight / 2 * zoom;
    paint();
  }

  stage.addEventListener('wheel', event => {
    event.preventDefault();
    const rect = stage.getBoundingClientRect();
    zoomAt(zoom * (event.deltaY < 0 ? 1.12 : 0.89), event.clientX - rect.left, event.clientY - rect.top);
  }, { passive: false });

  stage.addEventListener('pointerdown', event => {
    if (event.button !== 0 || activePointer !== null) return;
    activePointer = event.pointerId;
    pressedCard = event.target.closest('.infinite-book-card');
    dragStart = { x: event.clientX, y: event.clientY, offsetX, offsetY, moved: false };
    stage.setPointerCapture(event.pointerId);
  });

  stage.addEventListener('pointermove', event => {
    if (event.pointerId !== activePointer || !dragStart) return;
    const dx = event.clientX - dragStart.x;
    const dy = event.clientY - dragStart.y;
    if (Math.abs(dx) > 5 || Math.abs(dy) > 5) dragStart.moved = true;
    if (!dragStart.moved) return;
    offsetX = dragStart.offsetX + dx;
    offsetY = dragStart.offsetY + dy;
    keepCameraOnTile();
    paint();
  });

  const finishDrag = event => {
    if (event.pointerId !== activePointer || !dragStart) return;
    const didMove = dragStart.moved;
    activePointer = null;
    dragStart = null;
    stage.classList.remove('is-dragging');
    if (didMove) {
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 0);
    }
  };
  stage.addEventListener('pointerup', finishDrag);
  stage.addEventListener('pointercancel', finishDrag);

  stage.addEventListener('click', event => {
    if (suppressClick) {
      event.preventDefault();
      event.stopPropagation();
      pressedCard = null;
      return;
    }
    const card = event.target.closest('.infinite-book-card') || pressedCard;
    pressedCard = null;
    if (!card) return;
    const id = card.dataset.bookId;
    if (event.target.closest('.heart')) {
      event.preventDefault();
      event.stopPropagation();
      onFavorite(id);
      return;
    }
    onOpen(card, id);
  });

  document.querySelector('#infinite-zoom-in')?.addEventListener('click', () => zoomAt(zoom * 1.2, stage.clientWidth / 2, stage.clientHeight / 2));
  document.querySelector('#infinite-zoom-out')?.addEventListener('click', () => zoomAt(zoom / 1.2, stage.clientWidth / 2, stage.clientHeight / 2));
  document.querySelector('#infinite-reset')?.addEventListener('click', reset);
  window.addEventListener('resize', () => {
    keepCameraOnTile();
    paint();
  });

  paint();
}
