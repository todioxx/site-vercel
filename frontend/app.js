import { globalGenre } from '/genres.js';
import '/presence.js';
import { api } from '/api-client.js';
const hues = { 'romance': 330, 'ficcao-cientifica': 150, 'fantasia': 265, 'misterio': 205, 'classicos-brasileiros': 40 };
const DOWNLOAD_ACTION_VISIBLE = false;
const MOSTRAR_FAVORITOS = true; // se mudar para false, desabilita os favoritos (coração e Minha lista)
const MOSTRAR_RECENTES = true; // se mudar para falso, desabilita categoria adicionados recentemente
const CONTINUE_READING_LIMIT = 4;

const $ = s => document.querySelector(s);
const rows = $('#rows'), modal = $('#modal'), empty = $('#empty');
const continueReading = $('#continue-reading'), continueReadingList = $('#continue-reading-list');
const continueReadingToggle = $('#continue-reading-toggle'), continueReadingSearch = $('#continue-reading-search');
const coverViewer = $('#coverViewer'), coverViewerImage = $('#coverViewerImage');
const slug = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
let current, moved = false, pdfUrl, closing, drag = null;
const favs = new Map(); // id do livro -> id do registro na coleção Favoritos
const shelf = new Map(); // id do livro -> { status, currentPage, pageCount } (estante e progresso)
const SHELF_STATUSES = [['', 'Sem status'], ['quero_ler', 'Quero ler'], ['lendo', 'Lendo'], ['lido', 'Lido'], ['abandonado', 'Abandonado']];
const SHELF_LABELS = Object.fromEntries(SHELF_STATUSES);
const busy = new Set();
let allBooks = [];
let continueReadingExpanded = false;
let infiniteGallery;

function add(tag, cls, text, parent) {
  const el = document.createElement(tag);
  el.className = cls;
  el.textContent = text;
  parent.append(el);
  return el;
}

function imageUrl(v) {
  if (!v) return '';
  if (typeof v === 'object') v = v.url || v.id || '';
  const m = v.match(/^wix:image:\/\/v1\/([^\/#]+)/);
  if (m) return 'https://static.wixstatic.com/media/' + m[1];
  if (/^https:\/\//.test(v)) return v;
  return v ? 'https://static.wixstatic.com/media/' + v : '';
}

// Normaliza a URL da capa sem quebrar a página caso ela venha malformada (ex.: um % solto).
function safeCssUrl(u) {
  try { return encodeURI(decodeURI(u)); } catch { /* tenta sem decodificar */ }
  try { return encodeURI(u); } catch { return ''; }
}

const coverObserver = 'IntersectionObserver' in window
  ? new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const card = entry.target;
        const url = card.dataset.coverUrl;
        if (url) {
          card.style.background = 'linear-gradient(180deg,transparent 40%,#000d),url("' + url + '") center/cover';
          delete card.dataset.coverUrl;
        }
        coverObserver.unobserve(card);
      }
    }, { rootMargin: '320px 480px', threshold: 0 })
  : null;

function paintCover(el, book) {
  if (!book.cover) return;
  const url = safeCssUrl(book.cover);
  if (!url) return;
  if (document.body.dataset.view === 'infinite') {
    // The infinite gallery renders clones of these hidden templates.
    el.dataset.coverUrl = url;
    return;
  }
  if (coverObserver) {
    el.dataset.coverUrl = url;
    coverObserver.observe(el);
  } else {
    el.style.background = 'linear-gradient(180deg,transparent 40%,#000d),url("' + url + '") center/cover';
  }
}

function bookFileType(book) {
  if (book.protectedPdf || !book.file) return 'pdf';
  return book.file.split(/[?#]/)[0].match(/\.(pdf|epub|mobi|zip|docx)$/i)?.[1].toLowerCase() || '';
}

function select(card, book) {
  document.querySelector('.card.active')?.classList.remove('active');
  card.classList.add('active');
  current = book;
  document.documentElement.style.setProperty('--tint', book.hue);
}

function samplePdf(book) {
  const lines = ['PDF de exemplo (nao contem o texto do livro)', '', book.title, book.author,
    'Primeira publicacao: ' + (book.year || 'Nao informada'), ''];
  let line = '';
  book.desc.split(' ').forEach(w => {
    if ((line + w).length > 60) { lines.push(line.trim()); line = ''; }
    line += w + ' ';
  });
  lines.push(line.trim());
  const esc = s => s.replace(/\s+/g, ' ').replace(/[\\()]/g, '\\$&');
  const stream = 'BT /F1 14 Tf 22 TL 60 780 Td ' + lines.map(l => '(' + esc(l) + ') Tj T*').join(' ') + ' ET';
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream'
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objs.map((o, i) => {
    const at = pdf.length;
    pdf += (i + 1) + ' 0 obj\n' + o + '\nendobj\n';
    return at;
  });
  const xref = pdf.length;
  pdf += 'xref\n0 6\n0000000000 65535 f \n' + offsets.map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('');
  pdf += 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF';
  return new Blob([Uint8Array.from(pdf, c => c.charCodeAt(0) & 255)], { type: 'application/pdf' });
}

function b2DownloadUrl(value) {
  try {
    const u=new URL(value);
    if(u.pathname!=='/api/pdf-file'||!/^PDFs\/[a-z0-9-]+\.pdf$/.test(u.searchParams.get('key')||'')) return null;
    return '/api/pdf-file?'+new URLSearchParams({key:u.searchParams.get('key'),provider:u.searchParams.get('provider')||'backblaze',download:'1'});
  } catch { return null; }
}

async function download(url, name) {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(res.status);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await res.blob());
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  } catch {
    location.href = url;
  }
}

function open(book) {
  if (!book) return;
  clearTimeout(closing);
  modal.classList.remove('closing');
  const body = $('#modalBody');
  body.innerHTML = '';
  const bookTop = add('div', 'm-book-top', '', body);
  const cover = add('button', 'm-cover', '', bookTop);
  cover.type = 'button';
  cover.setAttribute('aria-label', book.cover ? 'Ampliar capa do livro' : 'Capa indisponível');
  cover.style.setProperty('--h', book.hue);
  if (book.cover) {
    const image = add('img', '', '', cover);
    image.alt = 'Capa de ' + book.title;
    image.src = book.cover;
  }
  if (book.cover) {
    cover.title = 'Clique para ampliar a capa';
    cover.onclick = () => {
      coverViewerImage.src = book.cover;
      coverViewerImage.alt = 'Capa de ' + book.title;
      coverViewer.showModal();
    };
  } else {
    cover.disabled = true;
  }
  const bookInfo = add('div', 'm-book-info', '', bookTop);
  add('p', 'm-genre', book.genre, bookInfo);
  add('h3', 'm-title', book.title, bookInfo);
  const byline = add('div', 'm-byline', '', bookInfo);
  add('p', 'm-author', book.author, byline);
  add('p', 'm-description', book.desc, bookInfo);
  const tools = add('div', 'm-tools', '', bookInfo);
  const info = add('dl', 'm-info', '', bookInfo);
  const item = (k, v) => {
    const box = add('div', '', '', info);
    add('dt', '', k, box);
    add('dd', '', v, box);
  };
  const ratingBox = add('div', 'm-rating', '', byline);
  add('strong', 'm-rating-title', 'Sua avaliação', ratingBox);
  const stars = add('div', 'm-rating-stars', '', ratingBox);
  stars.setAttribute('role', 'group');
  stars.setAttribute('aria-label', 'Avaliar livro de 1 a 5 estrelas');
  const ratingButtons = [];
  for (let value = 1; value <= 5; value++) {
    const star = add('button', 'm-rating-star', '☆', stars);
    star.type = 'button';
    star.setAttribute('aria-label', value + (value === 1 ? ' estrela' : ' estrelas'));
    star.onclick = () => saveRating(book, value, ratingButtons);
    ratingButtons.push(star);
  }
  const ratingSummary = add('span', 'm-rating-summary', '', ratingBox);
  const paintRating = () => {
    ratingButtons.forEach((star, index) => {
      const selected = index < Number(book.userRating || 0);
      star.textContent = selected ? '★' : '☆';
      star.classList.toggle('selected', selected);
      star.setAttribute('aria-pressed', String(selected));
    });
    ratingSummary.textContent = book.ratingCount
      ? 'Média ' + Number(book.ratingAverage).toFixed(1).replace('.', ',') + ' · ' + book.ratingCount + (book.ratingCount === 1 ? ' avaliação' : ' avaliações')
      : 'Ainda sem avaliações';
  };
  paintRating();
  const bookActions = add('div', 'm-book-actions', '', byline);
  const discussionsButton = add('button', 'm-discussions', '', bookActions);
  discussionsButton.type = 'button';
  add('span', 'm-discussions-label', 'Discussões', discussionsButton);
  const discussionsCount = add('span', 'm-discussions-count', '0', discussionsButton);
  const paintDiscussionCount = async () => {
    try {
      const result = await api('/api/discussions?bookId=' + encodeURIComponent(book.id) + '&countOnly=1');
      const count = Math.max(0, Number(result.messageCount) || 0);
      discussionsCount.textContent = count > 99 ? '99+' : String(count);
      discussionsButton.setAttribute('aria-label', 'Discussões, ' + (count > 99 ? 'mais de 99' : count) + ' mensagens');
    } catch {
      discussionsCount.textContent = '0';
      discussionsButton.setAttribute('aria-label', 'Discussões');
    }
  };
  paintDiscussionCount();
  discussionsButton.onclick = () => {
    location.href = '/discussions.html?bookId=' + encodeURIComponent(book.id);
  };
  book._paintRating = paintRating;
  const b2Download = book.stableFile ? (b2DownloadUrl(book.file) ? book.stableFile+'&download=1' : null) : b2DownloadUrl(book.file);
  const type = b2Download ? 'pdf' : bookFileType(book);
  item('Primeira publicação', String(book.year || 'Não informada'));
  item('Tipo de arquivo', type ? type.toUpperCase() : 'Link externo');
  item('Páginas', book.pages || 'Não informado');
  const canRead = Boolean(book.file) && (type === 'pdf' || type === '');
  const shelfBox = add('div', 'm-shelf', '', bookInfo);
  const shelfLabel = add('label', 'm-shelf-label', '', shelfBox);
  add('span', '', 'Na estante', shelfLabel);
  const statusSelect = add('select', 'm-shelf-select', '', shelfLabel);
  SHELF_STATUSES.forEach(([value, label]) => { add('option', '', label, statusSelect).value = value; });
  statusSelect.onchange = () => saveShelfStatus(book, statusSelect.value, statusSelect);
  const progressBox = add('div', 'm-progress', '', shelfBox);
  const notesLink = add('a', 'm-notes-link', 'Minhas anotações', bookActions);
  notesLink.href = '/reader.html?bookId=' + encodeURIComponent(book.id) + '&notes=1';
  api('/api/notes?bookId=' + encodeURIComponent(book.id) + '&countOnly=1')
    .then(result => { if (result.noteCount) notesLink.textContent = 'Minhas anotações (' + result.noteCount + ')'; })
    .catch(() => {});
  const read = canRead ? add('a', 'm-read', '', tools) : null;
  function icon(control, path, label) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const shape = document.createElementNS(svg.namespaceURI, 'path');
    shape.setAttribute('d', path);
    svg.append(shape);
    const labelText = document.createElement('span');
    labelText.className = 'm-tool-label';
    control.replaceChildren(svg, labelText);
    control.setLabel = value => {
      labelText.textContent = value;
      control.setAttribute('aria-label', value);
      control.title = value;
    };
    control.setLabel(label);
  }
  if (read) icon(read, 'M12 6Q7 3 2 5V20Q7 18 12 21Q17 18 22 20V5Q17 3 12 6V21', 'Leia online');
  if (read) read.href = '/reader.html?bookId=' + encodeURIComponent(book.id);
  book._paintShelf = () => {
    const entry = shelf.get(book.id);
    statusSelect.value = entry?.status || '';
    progressBox.replaceChildren();
    const progress = readingProgress(book);
    if (progress) {
      add('span', '', 'Página ' + progress.page + ' de ' + progress.total + ' · ' + progress.percent + '%', progressBox);
      const track = add('i', 'm-progress-track', '', progressBox);
      add('i', '', '', track).style.width = progress.percent + '%';
    }
    if (read) read.setLabel( entry?.currentPage > 1 && entry?.status !== 'lido'
      ? 'Continuar leitura · pág. ' + entry.currentPage
      : 'Leia online');
  };
  book._paintShelf();
  if (MOSTRAR_FAVORITOS) {
    const fav = add('button', 'm-fav', '', tools);
    fav.type = 'button';
    icon(fav, 'M12 21L3 12C-2 5 7 0 12 6C17 0 26 5 21 12Z', 'Favoritar');
    fav.dataset.fav = book.id;
    fav.onclick = () => toggleFav(book);
  }
  // Keep the download implementation in place for later reactivation.
  if (DOWNLOAD_ACTION_VISIBLE) {
    const link = add('a', canRead ? 'm-download secondary' : 'm-download', !book.file ? '↓ Baixar PDF de exemplo' : type ? '↓ Baixar ' + type.toUpperCase() : '↓ Baixar arquivo', tools);
    const name = (book.file && linkName(book.file)) || slug(book.title) + (book.file ? (type ? '.' + type : '') : '-exemplo.pdf');
    if (pdfUrl) URL.revokeObjectURL(pdfUrl);
    pdfUrl = book.file ? null : URL.createObjectURL(samplePdf(book));
    link.href = b2Download || book.file || pdfUrl;
    link.download = name;
    if (book.protectedPdf || book.stableFile || b2Download) {
      const notice = add('p', 'm-note', '', tools);
      notice.setAttribute('role','status');
      notice.style.gridColumn='1/-1';
      notice.hidden=true;
      link.removeAttribute('download');
      link.href = book.protectedPdf ? '/?livro=' + encodeURIComponent(book.id)
        : book.stableFile ? book.stableFile+'&download=1' : b2Download;
      link.textContent = '↓ Baixar PDF';
      link.onclick = async event => {
        event.preventDefault();
        if (link.getAttribute('aria-busy') === 'true') return;
        link.setAttribute('aria-busy', 'true');
        notice.hidden=true;
        try {
          if (book.protectedPdf) {
            const { protectedDownload } = await import('/protected-pdf.js');
            await protectedDownload(book.id);
          } else {
            const res=await fetch(link.href,{headers:{'X-PDF-Response':'json'},cache:'no-store',redirect:'error'});
            const data=await res.json();
            if(!res.ok || !data.url) throw new Error(data.message || 'Não foi possível autorizar o PDF.');
            if(data.attachment) location.assign(data.url);
            else await download(data.url,name);
          }
        } catch (error) {
          notice.textContent=error.message || 'Não foi possível baixar o PDF.';
          notice.hidden=false;
        }
        finally { link.removeAttribute('aria-busy'); }
      };
    }
    else if (book.file) link.onclick = e => { e.preventDefault(); download(book.file, name); };
    else add('p', 'm-note', 'Arquivo de demonstração com a ficha do livro, sem o texto completo.', body);
    icon(link, 'M12 3V15M6 9L12 15L18 9M4 15V21H20V15', link.textContent.slice(2));
  
  }
  paintHearts();
  modal.scrollTop = 0;
  if (!modal.open) modal.showModal();
}

function shut() {
  modal.classList.add('closing');
  closing = setTimeout(() => { modal.close(); modal.classList.remove('closing'); }, 220);
}

function manualLink(v) {
  const url = String(v || '').trim();
  return /^https?:\/\//i.test(url) ? url : '';
}

// Em links externos, mantém o nome original do arquivo. Arquivos enviados à Wix têm nome técnico, então usam o título.
function linkName(url) {
  if (url.includes('.usrfiles.com/')) return '';
  const last = url.split(/[?#]/)[0].split('/').pop();
  if (!/\.(pdf|epub|mobi|zip|docx)$/i.test(last)) return '';
  try { return decodeURIComponent(last); } catch { return last; }
}

function buildRow(genre, books, navLabel, expanded = false) {
  const section = document.createElement('section');
  section.className = 'row';
  section.id = 'g-' + slug(genre);
  section.innerHTML = '<div class="head"><h2></h2><div class="actions"><button class="pill arrow" data-dir="-1" aria-label="Anterior">‹</button><button class="pill arrow" data-dir="1" aria-label="Próximo">›</button><button class="pill all-btn">Ver todos</button></div></div><div class="track"></div>';
  section.querySelector('h2').textContent = genre;
  const track = section.querySelector('.track');

  books.forEach(book => {
    const card = document.createElement('button');
    card.className = 'card';
    card.style.setProperty('--h', book.hue);
    paintCover(card, book);
    card.dataset.bookId = book.id;
    add('b', '', book.title, card);
    add('span', '', book.author, card);
    if (MOSTRAR_FAVORITOS) {
      const heart = add('span', 'heart', '♡', card);
      heart.dataset.fav = book.id;
      heart.setAttribute('role', 'button');
      heart.setAttribute('aria-label', 'Favoritar');
      heart.onclick = e => { e.stopPropagation(); toggleFav(book); };
    }
    const tag = add('small', 'shelf-tag', '', card);
    tag.dataset.shelfTag = book.id;
    tag.hidden = true;
    const bar = add('i', 'card-progress', '', card);
    bar.dataset.progress = book.id;
    bar.hidden = true;
    add('i', '', '', bar);
    card.dataset.q = slug(book.title + ' ' + book.author + ' ' + book.genre);
    card.onfocus = () => select(card, book);
    card.onpointerenter = e => { if (e.pointerType === 'mouse') select(card, book); };
    card.onclick = () => { if (!moved) { select(card, book); open(book); } };
    track.append(card);
    if (!current) select(card, book);
  });

  section.querySelectorAll('.arrow').forEach(b => b.onclick = () =>
    track.scrollBy({ left: b.dataset.dir * track.clientWidth * .75, behavior: 'smooth' }));

  const all = section.querySelector('.all-btn');
  all.onclick = () => {
    const on = track.classList.toggle('all');
    all.textContent = on ? 'Recolher' : 'Ver todos';
    section.querySelectorAll('.arrow').forEach(b => b.hidden = on);
  };

  if (expanded) {
    track.classList.add('all');
    section.classList.add('subgenre-expanded');
    section.querySelector('.actions').hidden = true;
  }
  track.onpointerdown = e => {
    moved = false;
    if (e.pointerType !== 'mouse' || track.classList.contains('all')) return;
    drag = { track, startX: e.clientX, startScroll: track.scrollLeft };
  };

  rows.append(section);
  const nav = $('#nav');
  if (nav && document.body.dataset.view !== 'genres') {
    const link = add('a', '', navLabel || genre, nav);
    link.href = '#' + section.id;
    link.dataset.genreLink = 'true';
  }
}

// Arraste das linhas com o mouse: os listeners ficam no window, registrados uma única vez.
// Cada linha só informa qual trilha está sendo arrastada (variável `drag`).
window.addEventListener('pointermove', e => {
  if (!drag) return;
  const dx = e.clientX - drag.startX;
  if (Math.abs(dx) > 6) { moved = true; drag.track.classList.add('drag'); }
  if (moved) drag.track.scrollLeft = drag.startScroll - dx;
});
window.addEventListener('pointerup', () => {
  drag?.track.classList.remove('drag');
  drag = null;
});

async function loadReadingState() {
  const data = await api('/api/favorites');
  favs.clear();
  (data.favorites || []).forEach(id => favs.set(id, id));
  shelf.clear();
  (data.shelf || []).forEach(entry => shelf.set(entry.bookId, entry));
}

// Progresso: usa o total de páginas lido pelo leitor; se ainda não houver, o "pages" do cadastro.
function readingProgress(book) {
  const entry = shelf.get(book.id);
  if (!entry) return null;
  const total = Number(entry.pageCount) || Number.parseInt(book.pages, 10) || 0;
  if (entry.status === 'lido') return total ? { page: total, total, percent: 100 } : null;
  if (!entry.currentPage || !total) return null;
  const page = Math.min(entry.currentPage, total);
  return { page, total, percent: Math.round((page / total) * 100) };
}

function renderContinueReading() {
  if (document.body.dataset.view) return;
  const reading = allBooks
    .filter(book => shelf.get(book.id)?.status === 'lendo' &&
      (book.stableFile || (book.file && ['', 'pdf'].includes(bookFileType(book)))))
    .sort((a, b) => (Date.parse(shelf.get(b.id).updatedAt) || 0) - (Date.parse(shelf.get(a.id).updatedAt) || 0));

  continueReading.hidden = reading.length === 0;
  if ($('#reading-count')) $('#reading-count').textContent = reading.length + ' em andamento';
  if ($('#reading-none')) $('#reading-none').hidden = reading.length > 0;
  continueReadingToggle.hidden = reading.length <= CONTINUE_READING_LIMIT;
  if (continueReadingToggle.hidden) continueReadingExpanded = false;
  continueReadingToggle.setAttribute('aria-expanded', String(continueReadingExpanded));
  continueReadingToggle.textContent = continueReadingExpanded ? 'Mostrar menos' : 'Ver todas (' + reading.length + ')';
  $('#continue-reading-filter').hidden = !continueReadingExpanded;
  if (!continueReadingExpanded) continueReadingSearch.value = '';

  const query = slug(continueReadingSearch.value.trim());
  const visible = continueReadingExpanded
    ? reading.filter(book => slug(book.title + ' ' + book.author).includes(query))
    : reading.slice(0, CONTINUE_READING_LIMIT);
  $('#continue-reading-empty').hidden = !continueReadingExpanded || visible.length > 0;
  continueReadingList.replaceChildren();
  for (const book of visible) {
    const entry = shelf.get(book.id);
    const item = add('li', 'continue-reading-card', '', continueReadingList);
    const cover = add('div', 'continue-reading-cover', '', item);
    cover.setAttribute('aria-hidden', 'true');
    paintCover(cover, book);
    const details = add('div', 'continue-reading-details', '', item);
    add('h3', '', book.title, details);
    if (book.author) add('p', '', book.author, details);
    if (entry.currentPage) {
      const position = 'Página ' + entry.currentPage;
      const total = Number(entry.pageCount);
      add('p', '', total >= entry.currentPage ? position + ' de ' + total : position, details);
    }
    const label = entry.currentPage ? 'Continuar leitura' : 'Começar leitura';
    const actions = add('div', 'continue-reading-actions', '', details);
    const link = add('a', 'continue-reading-link', label, actions);
    // Sem parâmetro de página, o leitor busca o progresso mais recente ao abrir.
    link.href = '/reader.html?bookId=' + encodeURIComponent(book.id);
    link.setAttribute('aria-label', label + ': ' + book.title);

    const select = add('select', 'continue-reading-select', '', actions);
    select.setAttribute('aria-label', 'Alterar status de ' + book.title);
    const placeholder = add('option', '', 'Alterar status', select);
    placeholder.value = '';
    placeholder.disabled = true;
    add('option', '', 'Marcar como lido', select).value = 'lido';
    add('option', '', SHELF_LABELS.quero_ler, select).value = 'quero_ler';
    add('option', '', SHELF_LABELS.abandonado, select).value = 'abandonado';
    select.value = '';
    select.onchange = async () => {
      const status = select.value;
      select.value = '';
      if (!status || !await saveShelfStatus(book, status, select)) return;
      $('#continue-reading-status').textContent = book.title + ' · ' + SHELF_LABELS[status];
      if (document.activeElement === document.body) {
        const next = continueReadingList.querySelector('select');
        (next || (continueReadingToggle.hidden ? $('#search') : continueReadingToggle)).focus();
      }
    };
  }
}

if (continueReadingToggle) continueReadingToggle.onclick = () => {
  continueReadingExpanded = !continueReadingExpanded;
  renderContinueReading();
};
if (continueReadingSearch) continueReadingSearch.oninput = renderContinueReading;

function paintShelf() {
  document.querySelectorAll('[data-shelf-tag]').forEach(el => {
    const status = shelf.get(el.dataset.shelfTag)?.status;
    el.hidden = !status;
    el.textContent = status ? SHELF_LABELS[status] : '';
    el.dataset.status = status || '';
  });
  document.querySelectorAll('[data-progress]').forEach(el => {
    const book = allBooks.find(item => item.id === el.dataset.progress);
    const progress = book && readingProgress(book);
    el.hidden = !progress || progress.percent >= 100;
    if (progress) el.firstElementChild.style.width = progress.percent + '%';
  });
}

async function saveShelfStatus(book, status, select) {
  if (busy.has('shelf:' + book.id)) return;
  busy.add('shelf:' + book.id);
  select.disabled = true;
  try {
    const result = await api('/api/favorites', { method: 'PATCH', body: { bookId: book.id, status: status || null } });
    const entry = result.entry;
    if (entry && (entry.status || entry.currentPage)) shelf.set(book.id, entry);
    else shelf.delete(book.id);
    renderContinueReading();
    return true;
  } catch (err) {
    console.error(err);
    alert(err.message || 'Não foi possível atualizar sua estante.');
    return false;
  } finally {
    busy.delete('shelf:' + book.id);
    select.disabled = false;
    book._paintShelf?.();
    paintShelf();
  }
}

function paintHearts() {
  document.querySelectorAll('[data-fav]').forEach(el => {
    const on = favs.has(el.dataset.fav);
    el.classList.toggle('on', on);
    el.setAttribute('aria-pressed', on);
    if (el.classList.contains('m-fav')) el.setLabel(on ? 'Desfavoritar' : 'Favoritar');
    else el.textContent = on ? '♥' : '♡';
  });
}

async function saveRating(book, rating, buttons) {
  if (busy.has('rating:' + book.id)) return;
  busy.add('rating:' + book.id);
  buttons.forEach(button => { button.disabled = true; });
  try {
    const result = await api('/api/ratings', {
      method: 'POST',
      body: { bookId: book.id, rating }
    });
    book.userRating = result.userRating;
    book.ratingAverage = result.ratingAverage;
    book.ratingCount = result.ratingCount;
    book._paintRating?.();
  } catch (err) {
    console.error(err);
    alert(err.message || 'Não foi possível salvar sua avaliação.');
  } finally {
    busy.delete('rating:' + book.id);
    buttons.forEach(button => { button.disabled = false; });
  }
}

async function toggleFav(book) {
  if (busy.has(book.id)) return;
  busy.add(book.id);
  try {
    const result = await api('/api/favorites', { method: 'POST', body: { bookId: book.id } });
    if (result.isFavorite) favs.set(book.id, book.id);
    else favs.delete(book.id);
  } catch (err) {
    console.error(err);
  } finally {
    busy.delete(book.id);
    paintHearts();
    renderMyList();
  }
}

function renderMyList() {
  if (!MOSTRAR_FAVORITOS || document.body.dataset.view) return;
  $('#g-minha-lista')?.remove();
  $('#nav a[href="#g-minha-lista"]')?.remove();
  const list = allBooks.filter(b => favs.has(b.id));
  if ($('#favorite-count')) $('#favorite-count').textContent = list.length + ' livros salvos';
  if ($('#favorite-none')) $('#favorite-none').hidden = list.length > 0;
  if (!list.length) return;
  buildRow('Minha lista', list, 'Minha lista');
  ($('#favorite-content') || rows).append($('#g-minha-lista'));
  const favoriteNav = $('#nav a[href="#g-minha-lista"]');
  if (favoriteNav) $('#nav')?.prepend(favoriteNav);
  paintHearts();
  paintShelf();
  $('#search').dispatchEvent(new Event('input'));
}

async function load() {
  try {
    const result = await api('/api/books');
    const items = result.books || [];
    await loadReadingState();
    const groups = new Map();
    items.filter(d => d.title).forEach(d => {
      const genre = (d.genre || 'Outros').trim();
      const category = globalGenre(genre);
      const group = document.body.dataset.view === 'genres' ? genre : category;
      if (!groups.has(group)) groups.set(group, []);
      const key = slug(genre);
      const base = hues[key] ?? [...key].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 360, 0);
      const text = v => (typeof v === 'string' || typeof v === 'number') ? String(v).trim() : '';
      const pages = text(d.pages);
      groups.get(group).push({
        title: d.title, author: d.author || '', desc: d.description || '', year: d.year, genre, pages,
        id: d.id, protectedPdf: d.protectedPdf === true, created: Date.parse(d.createdAt) || 0,
        ratingAverage: Number(d.ratingAverage || 0), ratingCount: Number(d.ratingCount || 0),
        userRating: Number(d.userRating || 0),
        hue: (base + groups.get(group).length * 23) % 360,
        cover: imageUrl(d.coverUrl), file: d.stableDownloadUrl ? location.origin + d.stableDownloadUrl : d.protectedPdf ? location.origin + d.downloadUrl : manualLink(d.downloadUrl), stableFile: d.stableDownloadUrl ? '/api/book-download?id='+encodeURIComponent(d.id) : null
      });
    });
    if (!document.body.dataset.view) {
      const catalog = [...groups.values()].flat();
      window.todioxEditorialCatalog = { books: catalog.map(({id,title,author,cover})=>({id,title,author,cover})), open: id => { const book=catalog.find(b=>b.id===id); if(book) open(book); } };
      window.dispatchEvent(new Event('todiox-catalog-ready'));
    }
    const recentes = [...groups.values()].flat().sort((a, b) => b.created - a.created).slice(0, 8);
    if (!document.body.dataset.view && MOSTRAR_RECENTES && recentes.length) {
      buildRow('Adicionados recentemente', recentes, 'Recentes');
      $('#g-' + slug('Adicionados recentemente')).dataset.recentes = '';
    }
    if (document.body.dataset.view === 'genres') {
      const categories = new Map();
      groups.forEach((books, genre) => {
        const category = globalGenre(genre);
        if (!categories.has(category)) categories.set(category, []);
        categories.get(category).push([genre, books]);
      });
      const sub = $('#subgenre-picker');
      const render = (category, selected) => {
        rows.replaceChildren();
        current = null;
        for (const [genre, books] of categories.get(category) || []) {
          if (!selected || selected === genre) buildRow(genre, books, undefined, Boolean(selected));
        }
        sub.querySelectorAll('button').forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.category === category && btn.dataset.genre === (selected || ''))));
        $('#genre-heading').textContent = selected || category;
        paintHearts(); paintShelf();
        $('#search').dispatchEvent(new Event('input'));
      };
      const sorted = [...categories.keys()].sort((a,b)=>a === b ? 0 : a === 'Fantasia' ? -1 : b === 'Fantasia' ? 1 : a.localeCompare(b,'pt-BR'));
      for (const category of sorted) {
        const section = add('section','sidebar-category','',sub);
        add('h3','',category,section);
        const entries = categories.get(category);
        const option = (label, value, count) => {
          const btn = add('button','subgenre-choice',label,section);
          btn.type = 'button'; btn.dataset.category = category; btn.dataset.genre = value;
          add('small','',String(count)+' livros',btn);
          btn.onclick = () => render(category,value);
        };
        option('Todos de '+category,'',entries.reduce((n,[,books])=>n+books.length,0));
        for (const [genre,books] of entries.sort((a,b)=>a[0].localeCompare(b[0],'pt-BR'))) option(genre,genre,books.length);
      }
      if (sorted.length) render(categories.has('Fantasia') ? 'Fantasia' : sorted[0],'');
    } else groups.forEach((books, genre) => buildRow(genre, books));
    allBooks = [...groups.values()].flat();
    renderContinueReading();
    renderMyList();
    paintShelf();
    paintHearts();
    if (document.body.dataset.view === 'infinite') {
      const cards = [...rows.querySelectorAll('.row:not([data-recentes]):not(#g-minha-lista) .card')];
      const { mountInfiniteGallery } = await import('/infinite.js?v=4');
      const byId = new Map(allBooks.map(book => [book.id, book]));
      infiniteGallery = mountInfiniteGallery({
        stage: $('#infinite-stage'),
        plane: $('#infinite-plane'),
        count: $('#infinite-count'),
        cards,
        decorateCard: (card, id) => {
          const heart = card.querySelector('[data-fav]');
          if (heart) {
            const on = favs.has(id);
            heart.classList.toggle('on', on);
            heart.setAttribute('aria-pressed', String(on));
            heart.textContent = on ? '♥' : '♡';
          }
          const tag = card.querySelector('[data-shelf-tag]');
          const status = shelf.get(id)?.status;
          if (tag) {
            tag.hidden = !status;
            tag.textContent = status ? SHELF_LABELS[status] : '';
            tag.dataset.status = status || '';
          }
          const bar = card.querySelector('[data-progress]');
          const book = byId.get(id);
          const progress = book && readingProgress(book);
          if (bar) {
            bar.hidden = !progress || progress.percent >= 100;
            if (progress) bar.firstElementChild.style.width = progress.percent + '%';
          }
        },
        onOpen: (card, id) => {
          const book = byId.get(id);
          if (book) { select(card, book); open(book); }
        },
        onFavorite: id => {
          const book = byId.get(id);
          if (book) toggleFav(book);
        }
      });
      rows.replaceChildren();
      empty.textContent = 'Nenhum livro encontrado.';
      empty.hidden = allBooks.length > 0;
    }
    if (!groups.size) empty.hidden = false;
    // Link direto para a ficha de um livro (usado pelo Clube do Livro): /?livro=<id>
    const wanted = new URLSearchParams(location.search).get('livro');
    if (wanted) open(allBooks.find(book => book.id === wanted));
  } catch (err) {
    console.error(err);
    empty.textContent = 'Não foi possível carregar os livros. Recarregue a página.';
    empty.hidden = false;
  }
}

window.addEventListener('pageshow', async event => {
  if (!event.persisted || !allBooks.length) return;
  try {
    await loadReadingState();
    renderContinueReading();
    renderMyList();
    paintHearts();
    paintShelf();
  } catch (error) {
    console.error(error);
  }
});

document.addEventListener('keydown', e => {
  if (document.body.dataset.view === 'infinite' || !e.key.startsWith('Arrow') || modal.open || e.target.id === 'search' || continueReading?.contains(e.target)) return;
  const lines = [...document.querySelectorAll('.row:not([hidden])')]
    .map(r => [...r.querySelectorAll('.card:not([hidden])')]);
  if (!lines.length) return;
  e.preventDefault();
  let y = lines.findIndex(l => l.includes(document.activeElement));
  let x = 0;
  if (y < 0) y = 0;
  else {
    x = lines[y].indexOf(document.activeElement);
    if (e.key === 'ArrowRight') x++;
    if (e.key === 'ArrowLeft') x--;
    if (e.key === 'ArrowDown') y++;
    if (e.key === 'ArrowUp') y--;
  }
  y = Math.max(0, Math.min(y, lines.length - 1));
  x = Math.max(0, Math.min(x, lines[y].length - 1));
  const card = lines[y][x];
  card.focus({ preventScroll: true });
  card.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
});

const searchInput = $('#search');
const setHeroHidden = hidden => document.body.classList.toggle('search-active', hidden);

if (searchInput) {
  searchInput.addEventListener('focus', () => setHeroHidden(true));
  searchInput.addEventListener('blur', () => setHeroHidden(searchInput.value.trim() !== ''));
}

if (searchInput) searchInput.oninput = e => {
  // A busca limpa o painel de destaque sem alterar a filtragem do catálogo.
  setHeroHidden(e.target.value.trim() !== '');
  const q = slug(e.target.value);
  if (document.body.dataset.view === 'infinite') {
    if (!infiniteGallery) return;
    const total = infiniteGallery.setQuery(q);
    empty.hidden = total > 0;
    return;
  }
  let total = 0;
  document.querySelectorAll('.row').forEach(row => {
    // Durante a busca, "Adicionados recentemente" some para o livro aparecer só no seu gênero.
    if (row.hasAttribute('data-recentes')) {
      row.hidden = q !== '';
      return;
    }
    let n = 0;
    row.querySelectorAll('.card').forEach(c => {
      c.hidden = !c.dataset.q.includes(q);
      if (!c.hidden) n++;
    });
    row.hidden = !n;
    total += n;
  });
  empty.hidden = total > 0;
};

$('.close').onclick = shut;
modal.addEventListener('cancel', e => { e.preventDefault(); shut(); });
modal.onclick = e => { if (e.target === modal) shut(); };
$('#coverViewerClose').onclick = () => coverViewer.close();
coverViewer.addEventListener('click', e => { if (e.target === coverViewer) coverViewer.close(); });
coverViewer.addEventListener('cancel', e => { e.preventDefault(); coverViewer.close(); });
function renderSession(user) {
  const el = $('#session');
  if (!el) return;
  el.textContent = '';
  if (!user) return;
  add('span', '', user.displayName || user.username || 'Minha conta', el);
  if (user.role === 'admin') {
    const admin = add('a', 'admin-link', 'Administração', el);
    admin.href = '/admin.html';
    admin.setAttribute('aria-label', 'Abrir painel de administração');
  }
  const profile = add('a', 'profile-link', 'Perfil', el);
  profile.href = '/profile.html';
  profile.setAttribute('aria-label', 'Abrir meu perfil');
  const b = add('button', '', 'Sair', el);
  b.type = 'button';
  b.onclick = async () => { try { await api('/api/auth/logout', { method: 'POST' }); } finally { location.replace('/login.html'); } };
}

async function start() {
  try {
    const { user } = await api('/api/me');
    renderSession(user);
    document.body.classList.add('ok');
    load();
  } catch {
    location.replace('/login.html?returnTo=' + encodeURIComponent(location.pathname + location.search + location.hash));
  }
}
start();
