// Página do Clube do Livro: junta o mapa, o avatar, o chat e os painéis.
import '/presence.js';
import { api } from '/api-client.js';
import { AVATAR_KEYS, AVATAR_PARTS, cleanAvatar, randomAvatar } from '/clube/avatar-data.js';
import { avatarSprite } from '/clube/avatar.js';
import { DESTINATIONS } from '/clube/map.js';
import { createConnection } from '/clube/net.js';
import { createWorld } from '/clube/world.js';

const $ = selector => document.querySelector(selector);
const IDLE_LIMIT_MS = 5 * 60 * 1000;
const TABLE_NAMES = { A: 'Mesa 1', B: 'Mesa 2', C: 'Mesa 3', D: 'Mesa 4' };
const tableName=slot=>world?.tables.get(slot)?.action.name || TABLE_NAMES[slot] || 'Mesa';
let sceneVersion=null, lastSeatRequest=0;

const state = {
  user: null,
  avatar: null,
  books: [],
  shelves: new Map(),
  tables: new Map(),
  tableSessions: new Map(),
  activeTable: null,
  pendingTableSlot: null,
  viewingTableSlot: null,
  online: false,
  solo: false,
  chatMode: 'global',
  privatePeer: '',
  privateUnread: new Map(),
  friends: []
};
let world;
let connection;
let reporting = null;
let pendingTableTimer = null;

function el(tag, className, text, parent) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  parent?.append(node);
  return node;
}

// Mesmo tratamento de capa do catálogo (links antigos da Wix e https).
function imageUrl(value) {
  if (!value) return '';
  const wix = String(value).match(/^wix:image:\/\/v1\/([^\/#]+)/);
  if (wix) return 'https://static.wixstatic.com/media/' + wix[1];
  if (/^https:\/\//.test(value)) return value;
  return 'https://static.wixstatic.com/media/' + value;
}

function hueOf(text) {
  return [...String(text)].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 360, 0);
}

function isPdf(book) {
  if (!book.downloadUrl || !/^https?:\/\//i.test(book.downloadUrl)) return false;
  const ext = book.downloadUrl.split(/[?#]/)[0].match(/\.(pdf|epub|mobi|zip|docx)$/i)?.[1].toLowerCase() || '';
  return ext === 'pdf' || ext === '';
}

function banner(text, actionLabel, action) {
  const box = $('#banner');
  box.textContent = '';
  if (!text) { box.hidden = true; return; }
  el('span', '', text, box);
  if (actionLabel) {
    const button = el('button', 'club-pill', actionLabel, box);
    button.type = 'button';
    button.onclick = action;
  }
  box.hidden = false;
}

// ---------- Painéis de livros ----------

function clearPendingTable() {
  clearTimeout(pendingTableTimer);
  pendingTableTimer = null;
  state.pendingTableSlot = null;
}

function requestTableJoin(slot, book, statusNode) {
  clearPendingTable();
  if (!connection?.open || !connection.send({ t: 'table-join', slot, book })) {
    statusNode.textContent = 'A conexão com a sala caiu. Aguarde a reconexão e tente novamente.';
    return;
  }
  state.pendingTableSlot = slot;
  pendingTableTimer = setTimeout(() => {
    if (state.pendingTableSlot !== slot) return;
    clearPendingTable();
    statusNode.textContent = 'O servidor não respondeu ao pedido para abrir a mesa. Atualize a página; se continuar, o servidor de tempo real precisa ser publicado novamente.';
  }, 10000);
}

function leaveActiveTable() {
  clearPendingTable();
  const slot = state.activeTable?.slot || state.pendingTableSlot;
  if (!slot) return;
  connection?.send({ t: 'table-leave', slot });
  state.activeTable = null;
  state.pendingTableSlot = null;
}

function openPanel(title, build) {
  $('#panel').classList.remove('table-discussion');
  if (state.activeTable) leaveActiveTable();
  state.viewingTableSlot = null;
  $('#panelTitle').textContent = title;
  const body = $('#panelBody');
  body.textContent = '';
  build(body);
  const panel = $('#panel');
  if (!panel.open) panel.showModal();
}

function coverButton(book, parent, onClick) {
  const button = el('button', 'cover', '', parent);
  button.type = 'button';
  button.style.setProperty('--h', hueOf(book.title));
  const url = imageUrl(book.coverUrl);
  if (url) {
    const img = el('img', '', null, button);
    img.src = url;
    img.alt = '';
    img.loading = 'lazy';
  }
  el('b', '', book.title, button);
  el('span', '', book.author, button);
  button.setAttribute('aria-label', book.title + (book.author ? ', de ' + book.author : ''));
  button.onclick = onClick;
  return button;
}

function bookDetails(book, parent) {
  const box = el('div', 'book-detail', '', parent);
  const cover = el('div', 'book-detail-cover', '', box);
  cover.style.setProperty('--h', hueOf(book.title));
  const url = imageUrl(book.coverUrl);
  if (url) { const img = el('img', '', null, cover); img.src = url; img.alt = 'Capa de ' + book.title; }
  const text = el('div', '', '', box);
  el('h3', '', book.title, text);
  el('p', 'muted', book.author, text);
  if (book.description) el('p', 'book-desc', book.description.length > 320 ? book.description.slice(0, 317) + '…' : book.description, text);
  const actions = el('div', 'book-actions', '', parent);
  if (isPdf(book)) {
    const read = el('a', 'club-primary', '▶ Ler no site', actions);
    read.href = '/reader.html?bookId=' + encodeURIComponent(book.id);
  }
  const talk = el('a', 'club-pill', 'Discussões', actions);
  talk.href = '/discussions.html?bookId=' + encodeURIComponent(book.id);
  const more = el('a', 'club-pill', 'Ficha completa', actions);
  more.href = '/?livro=' + encodeURIComponent(book.id);
}

function openShelf(slot) {
  const shelf = state.shelves.get(slot);
  if (!shelf || !shelf.genres.length) {
    openPanel('Estante vazia', body => el('p', 'muted', 'Ainda não há livros para esta estante.', body));
    return;
  }
  openPanel('Estante: ' + shelf.label, body => {
    for (const genre of shelf.genres) {
      if (shelf.genres.length > 1) el('h3', 'shelf-genre', genre, body);
      const grid = el('div', 'cover-grid', '', body);
      state.books.filter(book => (book.genre || 'Outros').trim() === genre).forEach(book => {
        coverButton(book, grid, () => openPanel(book.title, inner => {
          const back = el('button', 'club-pill back', '‹ Voltar à estante', inner);
          back.type = 'button';
          back.onclick = () => openShelf(slot);
          bookDetails(book, inner);
        }));
      });
    }
  });
}

function openTable(slot, requestState = true) {
  if (requestState) connection?.send({ t: 'tables-state' });
  const active = state.tableSessions.get(slot);
  openPanel(tableName(slot), body => {
    const status = el('p', 'muted', '', body);
    const current = active && (active.members > 0 || active.emptyAt);
    if (current && active.book) {
      status.textContent = active.members > 0
        ? active.members + (active.members === 1 ? ' pessoa nesta mesa. Entre para participar da conversa.' : ' pessoas nesta mesa. Entre para participar da conversa.')
        : 'A mesa está vazia temporariamente. O livro será mantido por até 2 minutos.';
      const details = el('div', 'book-detail', '', body);
      const cover = el('div', 'book-detail-cover', '', details);
      cover.style.setProperty('--h', hueOf(active.book.title));
      const url = imageUrl(active.book.coverUrl);
      if (url) { const img = el('img', '', null, cover); img.src = url; img.alt = 'Capa de ' + active.book.title; }
      const info = el('div', '', '', details);
      el('h3', '', active.book.title, info);
      el('p', 'muted', active.book.author || '', info);
      const join = el('button', 'club-primary', 'Entrar na discussão', body);
      join.type = 'button';
      join.onclick = () => requestTableJoin(slot, active.book, status);
    } else {
      status.textContent = 'Esta mesa está livre. Escolha um livro para iniciar uma nova discussão.';
      const filters = el('div', 'table-book-filters', '', body);
      const search = el('input', '', null, filters);
      search.type = 'search';
      search.placeholder = 'Buscar por título ou autor…';
      search.setAttribute('aria-label', 'Buscar livros por título ou autor');
      const genre = el('select', '', null, filters);
      genre.setAttribute('aria-label', 'Filtrar por gênero literário');
      el('option', '', 'Todos os gêneros', genre).value = '';
      const genreOf = book => (book.genre || 'Outros').trim() || 'Outros';
      const configured=world.tables.get(slot)?.action.bookId;
      const books = state.books.filter(book=>!configured||book.id===configured).sort((a,b) => a.title.localeCompare(b.title, 'pt-BR'));
      for (const name of [...new Set(books.map(genreOf))].sort((a,b) => a.localeCompare(b, 'pt-BR'))) {
        el('option', '', name, genre).value = name;
      }
      const count = el('p', 'muted table-book-count', '', body);
      count.setAttribute('aria-live', 'polite');
      const grid = el('div', 'cover-grid table-book-picker', '', body);
      const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
      function renderBooks() {
        const query = normalize(search.value);
        const matches = books.filter(book => (!genre.value || genreOf(book) === genre.value) &&
          (!query || normalize(book.title).includes(query) || normalize(book.author).includes(query)));
        grid.textContent = '';
        count.textContent = matches.length + (matches.length === 1 ? ' livro encontrado' : ' livros encontrados');
        if (!matches.length) el('p', 'muted', 'Nenhum livro encontrado. Tente outra busca ou gênero.', grid);
        for (const book of matches) {
          const button = coverButton(book, grid, () => {
            status.textContent = 'Abrindo a mesa…';
            filters.remove();
            count.remove();
            grid.remove();
            requestTableJoin(slot, book, status);
          });
          button.disabled = !state.online;
        }
      }
      search.addEventListener('input', renderBooks);
      genre.addEventListener('change', renderBooks);
      renderBooks();
    }
    if (!state.online) {
      status.textContent = 'Conecte-se à biblioteca para ocupar uma mesa e conversar.';
      body.querySelectorAll('button').forEach(button => { button.disabled = true; });
    }
  });
  state.viewingTableSlot = slot;
}

function renderTableRoom(table, history = []) {
  $('#panel').classList.add('table-discussion');
  state.pendingTableSlot = null;
  state.activeTable = table;
  $('#panelTitle').textContent = tableName(table.slot) + ' · ' + table.book.title;
  const body = $('#panelBody');
  body.textContent = '';
  const layout = el('div', 'table-room-layout', '', body);
  const details = el('section', 'table-room-book', '', layout);
  el('h3', '', 'SOBRE O LIVRO', details);
  bookDetails(table.book, details);
  const actions = details.querySelector('.book-actions');
  if (actions) actions.remove();
  const chat = el('section', 'table-room-chat', '', layout);
  const heading = el('div', 'table-chat-heading', '', chat);
  el('strong', '', 'Discussão da mesa', heading);
  const count = el('span', 'muted', table.members + (table.members === 1 ? ' participante' : ' participantes'), heading);
  count.id = 'tableMemberCount';
  const log = el('ol', 'chat-log table-chat-log', '', chat);
  const form = el('form', 'chat-form table-chat-form', '', chat);
  const input = el('input', '', null, form);
  input.maxLength = 300;
  input.placeholder = 'Converse sobre este livro…';
  input.autocomplete = 'off';
  input.setAttribute('aria-label', 'Mensagem da mesa');
  const send = el('button', 'club-primary', 'Enviar', form);
  send.type = 'submit';
  const exit = el('button', 'club-pill table-leave', 'Sair da mesa', body);
  exit.type = 'button';
  exit.onclick = () => { leaveActiveTable(); openTable(table.slot); };
  const add = message => {
    const item = el('li', 'chat-item' + (message.uid === state.user.id ? ' own' : ''), '', log);
    const head = el('div', 'chat-head', '', item);
    el('strong', '', message.name, head);
    el('time', 'muted', timeLabel(message.at), head);
    el('p', '', message.text, item);
    if (message.uid !== state.user.id) {
      const report = el('button', 'link-button', 'Denunciar', item);
      report.type = 'button';
      report.onclick = () => openReport(message);
    }
    log.scrollTop = log.scrollHeight;
  };
  history.forEach(add);
  form.onsubmit = event => {
    event.preventDefault();
    const text = input.value.trim();
    if (text && connection?.send({ t: 'table-chat', text })) input.value = '';
  };
  $('#panel').dataset.tableSession = table.sessionId;
  input.focus();
  state.renderTableMessage = add;
}

function tableEditor(slot, parent) {
  const form = el('form', 'table-editor', '', parent);
  const label = el('label', '', 'Livro da mesa (só admin)', form);
  const select = el('select', '', null, label);
  el('option', '', 'Sem livro', select).value = '';
  [...state.books].sort((a, b) => a.title.localeCompare(b.title, 'pt-BR')).forEach(book => {
    const option = el('option', '', book.title + (book.author ? ' — ' + book.author : ''), select);
    option.value = book.id;
  });
  select.value = state.tables.get(slot)?.book?.id || '';
  const error = el('p', 'form-error', '', form);
  const save = el('button', 'club-primary', 'Salvar mesa', form);
  save.type = 'submit';
  form.onsubmit = async event => {
    event.preventDefault();
    save.disabled = true;
    error.textContent = '';
    try {
      applyConfig(await api('/api/world/config', { method: 'PUT', body: { tables: [{ slot, bookId: select.value || null }] } }));
      openTable(slot);
    } catch (err) {
      error.textContent = err.message;
    } finally {
      save.disabled = false;
    }
  };
}

function openPlaces() {
  openPanel('Estantes e mesas', body => {
    el('p', 'muted', 'Abra direto, sem precisar andar até lá.', body);
    const list = el('ul', 'places', '', body);
    for (const object of world.objects.filter(item=>['shelf','table'].includes(item.kind))) {

      const item = el('li', '', '', list);
      const button = el('button', 'club-pill', '', item);
      button.type = 'button';
      if (object.kind === 'shelf') button.textContent = object.action.name;
      else button.textContent = tableName(object.id) + ' · ' + (state.tableSessions.get(object.id)?.book?.title || 'livre');
      button.onclick = () => activate(object);
    }
  });
}

function installScenario(scenario,version='0'){
  if(version===sceneVersion)return;
  if($('#panel').open)$('#panel').close();
  world.setScenario(scenario);
  sceneVersion=version;
  state.tableSessions.clear();state.activeTable=null;state.viewingTableSlot=null;clearPendingTable();
}
function openCustomShelf(object){
  const {action}=object;
  if(object.shelfSlot && state.shelves.has(object.shelfSlot)){openShelf(object.shelfSlot);return;}
  const books=state.books.filter(book=>!action.genre||action.genre==='@estante'||(book.genre||'Outros').trim()===action.genre);
  openPanel(action.name,body=>{
    if(!books.length)el('p','muted','Ainda não há livros para esta estante.',body);
    const grid=el('div','cover-grid','',body);
    books.forEach(book=>coverButton(book,grid,()=>openPanel(book.title,inner=>{
      const back=el('button','club-pill back','‹ Voltar à estante',inner);back.onclick=()=>openCustomShelf(object);bookDetails(book,inner);
    })));
  });
}
function travelTo(destination){
  const target=DESTINATIONS[destination];if(!target)return;
  if(state.solo)world.setMyPosition(target.x,target.y);
  else if(state.online)connection.send({t:'travel',destination});
}
function stand(){
  if(!world.me.seat)return;
  const now=Date.now();if(now-lastSeatRequest<400)return;lastSeatRequest=now;
  if(state.online){connection.send({t:'stand'});return;}
  const seat=world.objects.find(o=>o.id===world.me.seat)?.seat;
  if(seat)world.setSeat(world.me.uid,{...seat.stand,seat:null,dir:world.me.dir});
}
function activate(object) {
  if (object.kind === 'shelf') openCustomShelf(object);
  else if(object.kind==='table')openTable(object.id);
  else if(object.kind==='portal')travelTo(object.action.destination);
  else if(object.kind==='message')openPanel(object.action.name,body=>el('p','',object.action.message,body));
  else if(object.kind==='sit'){
    if(world.me.seat){stand();return;}
    if(state.online)connection.send({t:'sit',id:object.id});
    else if(state.solo)world.setSeat(world.me.uid,{...object.seat,seat:object.id});
  }
}
function describe(object) {
  if(!object)return '';
  if(object.kind==='table')return tableName(object.id)+' · '+(state.tableSessions.get(object.id)?.book?.title||'livre');
  if(object.kind==='sit')return world.me.seat?'Levantar':object.action.name+' · sentar';
  return object.action.name;
}

function applyConfig(config) {
  state.shelves = new Map((config.shelves || []).map(shelf => [shelf.slot, shelf]));
  state.tables = new Map((config.tables || []).map(table => [table.slot, table]));
}

// ---------- Criador de avatar ----------

let draft = null;
let previewTimer = null;

function paintPreview() {
  const canvas = $('#avatarPreview');
  const ctx = canvas.getContext('2d');
  const dirs = ['down', 'left', 'up', 'right'];
  let index = 0;
  clearInterval(previewTimer);
  const draw = () => {
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(avatarSprite(draft, dirs[index % 4], 0), 0, 0, 96, 144);
    index++;
  };
  draw();
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) previewTimer = setInterval(draw, 900);
}

function renderParts() {
  const box = $('#avatarParts');
  box.textContent = '';
  for (const key of AVATAR_KEYS) {
    const part = AVATAR_PARTS[key];
    const row = el('div', 'part', '', box);
    el('span', 'part-label', part.label, row);
    const controls = el('div', 'part-controls', '', row);
    const prev = el('button', 'club-pill', '‹', controls);
    prev.type = 'button';
    prev.setAttribute('aria-label', part.label + ': anterior');
    const value = el('span', 'part-value', '', controls);
    const next = el('button', 'club-pill', '›', controls);
    next.type = 'button';
    next.setAttribute('aria-label', part.label + ': próximo');
    const show = () => {
      const option = part.options[draft[key]];
      value.textContent = '';
      if (option.startsWith('#')) {
        const swatch = el('i', 'swatch', '', value);
        swatch.style.background = option;
        el('span', 'sr-only', 'Cor ' + (draft[key] + 1) + ' de ' + part.options.length, value);
      } else value.textContent = option;
    };
    const change = step => {
      draft[key] = (draft[key] + step + part.options.length) % part.options.length;
      show();
      paintPreview();
    };
    prev.onclick = () => change(-1);
    next.onclick = () => change(1);
    show();
  }
}

function openAvatar(first = false) {
  draft = { ...(state.avatar || randomAvatar()) };
  $('#avatarIntro').textContent = first
    ? 'Bem-vindo ao Clube do Livro! Monte o boneco que vai andar pela biblioteca.'
    : 'Mude o que quiser. Os outros veem a mudança na próxima entrada na sala.';
  $('#avatarCancel').hidden = first;
  $('#avatarError').textContent = '';
  renderParts();
  paintPreview();
  $('#avatarDialog').showModal();
}

$('#avatarRandom').onclick = () => { draft = randomAvatar(); renderParts(); paintPreview(); };
$('#avatarCancel').onclick = () => { clearInterval(previewTimer); $('#avatarDialog').close(); };
$('#avatarDialog').addEventListener('cancel', event => { if (!state.avatar) event.preventDefault(); else clearInterval(previewTimer); });
$('#avatarSave').onclick = async () => {
  const button = $('#avatarSave');
  button.disabled = true;
  $('#avatarError').textContent = '';
  try {
    const { avatar } = await api('/api/avatar', { method: 'PUT', body: { avatar: cleanAvatar(draft) } });
    const first = !state.avatar;
    state.avatar = avatar;
    world.setMe({ avatar });
    clearInterval(previewTimer);
    $('#avatarDialog').close();
    // A sala recebe o avatar pelo passe: entra de novo para os outros verem.
    if (first || state.online) connection.connect();
  } catch (error) {
    $('#avatarError').textContent = error.message;
  } finally {
    button.disabled = false;
  }
};

// ---------- Chat global, privado e emojis ----------
const EMOJIS = ['😀','😃','😄','😁','😆','😂','🤣','😊','🙂','😉','😍','🥰','😘','😎','🤔','😮','😢','😭','😡','🥳','👍','👎','👏','🙌','🙏','❤️','🧡','💛','💚','💙','💜','✨','🔥','⭐','📚','📖','☕','🌷','🌙','🎉','💬','🤍','🫶','😴','🤗','😅','😋','🤩'];
function timeLabel(at) {
  return new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(new Date(at));
}

function renderChatMessage(message, log, privateMessage = false) {
  const item = el('li', 'chat-item' + (message.uid === state.user.id ? ' own' : ''), '', log);
  const head = el('div', 'chat-head', '', item);
  el('strong', '', message.name, head);
  el('time', 'muted', timeLabel(message.at), head);
  el('p', '', message.text, item);
  if (message.uid !== state.user.id) {
    const actions = el('div', 'chat-actions', '', item);
    const report = el('button', 'link-button', 'Denunciar', actions);
    report.type = 'button';
    report.onclick = () => openReport(message);
    if (!privateMessage && state.user.role === 'admin') {
      const kick = el('button', 'link-button danger', 'Retirar da sala', actions);
      kick.type = 'button';
      kick.onclick = () => kickPerson(message.uid, message.name);
    }
  }
  while (log.children.length > 80) log.firstElementChild.remove();
  log.scrollTop = log.scrollHeight;
}
function addChat(message) { renderChatMessage(message, $('#chatLog')); }
function addPrivateChat(message) {
  if (!state.privatePeer || ![message.uid, message.to].includes(state.user.id) ||
      ![message.uid, message.to].includes(state.privatePeer)) return;
  renderChatMessage(message, $('#privateChatLog'), true);
}
function addNotice(text) {
  const log = $('#chatLog');
  el('li', 'chat-notice', text, log);
  log.scrollTop = log.scrollHeight;
}
function kickPerson(uid, name) {
  if (!confirm('Retirar ' + name + ' da sala por 15 minutos?')) return;
  connection.send({ t: 'kick', uid });
}
function openReport(message) {
  reporting = message;
  $('#reportQuote').textContent = message.name + ': “' + message.text + '”';
  $('#reportReason').value = '';
  $('#reportDetails').value = '';
  $('#reportError').textContent = '';
  $('#reportDialog').showModal();
}
$('#reportCancel').onclick = () => $('#reportDialog').close();
$('#reportForm').onsubmit = async event => {
  event.preventDefault();
  if (!reporting) return;
  const { room, id, uid, name, text, at, sig } = reporting;
  try {
    await api('/api/world/report', {
      method: 'POST',
      body: { message: { room, id, uid, name, text, at, sig }, reason: $('#reportReason').value, details: $('#reportDetails').value }
    });
    $('#reportDialog').close();
    addNotice('Denúncia enviada. A moderação vai avaliar. Obrigado!');
  } catch (error) { $('#reportError').textContent = error.message; }
};

function updatePrivateUnread() {
  const total = [...state.privateUnread.values()].reduce((sum, n) => sum + n, 0);
  const badge = $('#privateUnread');
  badge.hidden = !total;
  badge.textContent = total > 99 ? '99+' : String(total);
  $('#privateTab').setAttribute('aria-label', total ? 'Privado, ' + total + ' mensagens não lidas' : 'Privado');
}
function markPrivateRead() {
  if (state.chatMode !== 'private' || !state.privatePeer || document.hidden) return;
  state.privateUnread.delete(state.privatePeer);
  updatePrivateUnread();
}
function renderPrivateRecipients() {
  const select = $('#privateRecipient');
  const previous = state.privatePeer;
  select.textContent = '';
  const placeholder = el('option', '', 'Escolha uma pessoa online…', select);
  placeholder.value = '';
  const people = [...world.people.values()].sort((a,b) => a.name.localeCompare(b.name, 'pt-BR'));
  for (const person of people) {
    const unread = state.privateUnread.get(person.uid) || 0;
    const option = el('option', '', person.name + (unread ? ' (' + unread + ')' : ''), select);
    option.value = person.uid;
  }
  if (people.some(person => person.uid === previous)) select.value = previous;
  else { state.privatePeer = ''; select.value = ''; }
  $('#privateEmpty').hidden = Boolean(state.privatePeer);
  $('#privateChatLog').hidden = !state.privatePeer;
  setChatEnabled(state.online);
}
function choosePrivatePeer(uid) {
  state.privatePeer = uid;
  markPrivateRead();
  $('#privateChatLog').textContent = '';
  renderPrivateRecipients();
  if (!uid || !connection?.open) return;
  const person = world.people.get(uid);
  if (!person) return;
  $('#privateEmpty').hidden = true;
  $('#privateChatLog').hidden = false;
  setChatEnabled(state.online);
  connection.send({ t: 'dm-history', uid });
}
function setChatMode(mode) {
  state.chatMode = mode;
  markPrivateRead();
  if (mode === 'private') renderPrivateRecipients();
  const global = mode === 'global';
  $('#globalTab').classList.toggle('active', global);
  $('#privateTab').classList.toggle('active', !global);
  $('#globalTab').setAttribute('aria-selected', String(global));
  $('#privateTab').setAttribute('aria-selected', String(!global));
  $('#globalChatPane').hidden = !global;
  $('#privateChatPane').hidden = global;
  $('#chatInput').placeholder = global ? 'Escreva para a sala…' : 'Escreva uma mensagem privada…';
  setChatEnabled(state.online);
  $('#chatInput').focus();
}
$('#globalTab').onclick = () => setChatMode('global');
$('#privateTab').onclick = () => {
  renderPrivateRecipients();
  setChatMode('private');
  if (!state.privatePeer) {
    const peer = [...state.privateUnread.keys()].find(uid => world.people.has(uid));
    if (peer) choosePrivatePeer(peer);
  }
};
$('#privateRecipient').onchange = event => choosePrivatePeer(event.target.value);

function buildEmojiPicker() {
  const picker = $('#emojiPicker');
  for (const emoji of EMOJIS) {
    const button = el('button', 'emoji-choice', emoji, picker);
    button.type = 'button';
    button.setAttribute('aria-label', 'Inserir ' + emoji);
    button.onclick = () => {
      const input = $('#chatInput');
      if (input.disabled) return;
      const start = input.selectionStart ?? input.value.length;
      const end = input.selectionEnd ?? start;
      input.value = input.value.slice(0, start) + emoji + input.value.slice(end);
      input.focus();
      const cursor = start + emoji.length;
      input.setSelectionRange(cursor, cursor);
      $('#emojiPicker').hidden = true;
      $('#emojiToggle').setAttribute('aria-expanded', 'false');
    };
  }
}
buildEmojiPicker();
$('#emojiToggle').onclick = () => {
  const picker = $('#emojiPicker');
  picker.hidden = !picker.hidden;
  $('#emojiToggle').setAttribute('aria-expanded', String(!picker.hidden));
};
document.addEventListener('click', event => {
  if (!event.target.closest('.emoji-wrap')) {
    $('#emojiPicker').hidden = true;
    $('#emojiToggle').setAttribute('aria-expanded', 'false');
  }
});
$('#chatForm').onsubmit = event => {
  event.preventDefault();
  const input = $('#chatInput');
  const text = input.value.trim();
  if (!text || !connection?.open) return;
  const sent = state.chatMode === 'global'
    ? connection.send({ t: 'chat', text })
    : state.privatePeer && connection.send({ t: 'dm', to: state.privatePeer, text });
  if (sent) input.value = '';
  world.touch();
};
$('#chatToggle').onclick = () => {
  const open = $('#chat').classList.toggle('open');
  $('#chatToggle').setAttribute('aria-expanded', String(open));
  if (open) $('#chatInput').focus();
};
function setPeopleCount() {
  const count = state.online ? world.people.size + 1 : 1;
  $('#peopleCount').textContent = count + (count === 1 ? ' na sala' : ' na sala');
}
function setChatEnabled(on) {
  $('#chatInput').disabled = !on || (state.chatMode === 'private' && !state.privatePeer);
  $('#chatSend').disabled = $('#chatInput').disabled;
  $('#emojiToggle').disabled = $('#chatInput').disabled;
  $('#chatInput').placeholder = on
    ? state.chatMode === 'global' ? 'Escreva para a sala…' : 'Escreva uma mensagem privada…'
    : state.solo ? 'Chat ao vivo desligado' : 'Conectando…';
}

// ---------- Mensagens da sala ----------

function friendButton(body,label,uid,action){
  const button=el('button','club-pill',label,body);
  button.type='button';
  button.onclick=()=>{ if(connection?.send({t:'friend-action',uid,action})) {button.disabled=true;button.textContent='Enviando…';} };
}
function openFriends(){
  openPanel('Amigos',body=>{
    if(!state.friends.length) el('p','muted','Nenhuma amizade ainda. Clique em um avatar para adicionar.',body);
    for(const [status,label] of [['incoming','Solicitações recebidas'],['accepted','Meus amigos'],['outgoing','Solicitações enviadas']]){
      const list=state.friends.filter(f=>f.status===status);
      if(!list.length) continue;
      el('h3','',label,body);
      for(const f of list){
        const row=el('div','book-actions','',body);
        el('span','',f.name+(world.people.has(f.uid)?' · Online':' · Offline'),row);
        if(status==='accepted'){
          const invite=el('button','club-pill','Convidar para meu quarto',row);invite.type='button';
          invite.onclick=async()=>{invite.disabled=true;try{await api('/api/world/rooms',{method:'POST',body:{action:'invite',guestId:f.uid}});invite.textContent='Acesso autorizado';}catch(e){invite.textContent='Tentar novamente';invite.title=e.message;invite.disabled=false;}};
        }
        if(status==='incoming') friendButton(row,'Aceitar',f.uid,'accept');
        friendButton(row,status==='incoming'?'Recusar':status==='outgoing'?'Cancelar':'Remover',f.uid,'remove');
      }
    }
  });
}
let travelTimer;
let pendingTravel = null;
function openWorlds(){
  openPanel('Mundos',body=>{
    const select=el('select','',null,body);
    select.setAttribute('aria-label','Escolha um mundo');
    for(const [id,label] of [['biblioteca','Biblioteca e rua'],['jardim','Jardim']]) el('option','',label,select).value=id;
    const go=el('button','club-primary','Ir',body);
    go.type='button';
    const status=el('p','muted','',body);
    go.onclick=()=>{
      if(state.solo){ const target=DESTINATIONS[select.value]; world.setMyPosition(target.x,target.y); $('#panel').close(); return; }
      if(!connection?.open){status.textContent='Sem conexão com o servidor. Aguarde a reconexão.';return;}
      const destination=select.value;
      pendingTravel={destination,status,go};
      go.disabled=true; status.textContent='Viajando…';
      if(!connection.send({t:'travel',destination})){go.disabled=false;pendingTravel=null;status.textContent='Conexão indisponível.';return;}
      clearTimeout(travelTimer);
      travelTimer=setTimeout(()=>{pendingTravel=null;go.disabled=false;status.textContent='O servidor não confirmou a viagem. Tente novamente.';},6000);
    };
  });
}
function onMessage(message) {
  if(message.t==='travel-result'){
    if(!pendingTravel || message.destination!==pendingTravel.destination) return;
    clearTimeout(travelTimer); const request=pendingTravel; pendingTravel=null;
    if(message.ok){world.setMyPosition(message.x,message.y);if($('#panel').open && $('#panelTitle').textContent==='Mundos') $('#panel').close();$('#world').focus();}
    else {request.go.disabled=false;request.status.textContent=message.error||'Não foi possível viajar.';}
    return;
  }
  if(message.t==='friends-list'){
    state.friends=message.friends||[];
    const n=state.friends.filter(f=>f.status==='incoming').length;
    $('#friendCount').textContent=n?'('+n+')':'';
    if($('#panel').open && $('#panelTitle').textContent==='Amigos') openFriends();
    return;
  }
  if (message.t === 'table-state') {
    state.tableSessions = new Map((message.tables || []).map(table => [table.slot, table]));
    if (!state.activeTable && state.viewingTableSlot && $('#panel').open) openTable(state.viewingTableSlot, false);
    if (state.activeTable) {
      const updated = state.tableSessions.get(state.activeTable.slot);
      if (updated?.sessionId === state.activeTable.sessionId) {
        state.activeTable.members = updated.members;
        const count = $('#tableMemberCount');
        if (count) count.textContent = updated.members + (updated.members === 1 ? ' participante' : ' participantes');
      }
    }
    return;
  } else if (message.t === 'table-joined') {
    clearPendingTable();
    renderTableRoom(message.table, message.history || []);
    return;
  } else if (message.t === 'table-message') {
    if (state.activeTable?.sessionId === message.sessionId) state.renderTableMessage?.(message);
    return;
  } else if (message.t === 'table-left') {
    state.activeTable = null;
    return;
  }
  if (message.t === 'welcome') {
    connection?.send({t:'friends-list'});
    world.clearPeople();
    world.setMe({ uid: message.you });
    for (const person of message.people) {
      if (person.uid === message.you) world.setMyPosition(person.x, person.y);
      else world.upsertPerson(person);
    }
    renderPrivateRecipients();
    if (state.privatePeer) connection.send({ t: 'dm-history', uid: state.privatePeer });
    setChatEnabled(state.online);
    $('#chatLog').textContent = '';
    if (message.history.length) message.history.forEach(addChat);
    else addNotice('Você entrou na biblioteca. Diga oi!');
    state.tableSessions = new Map((message.tables || []).map(table => [table.slot, table]));
    setPeopleCount();
  } else if (message.t === 'join') {
    world.upsertPerson(message.person);
    renderPrivateRecipients();
    addNotice(message.person.name + ' entrou.');
    setPeopleCount();
  } else if (message.t === 'leave') {
    const person = world.people.get(message.uid);
    world.removePerson(message.uid);
    renderPrivateRecipients();
    if (person) addNotice(person.name + ' saiu.');
    setPeopleCount();
  } else if (message.t === 'move') {
    world.movePerson(message.uid, message.x, message.y, message.dir, message.moving,message.seat);
  } else if(message.t==='seat'){
    world.setSeat(message.uid,message);
  } else if (message.t === 'pos') {
    if(message.seat)world.setSeat(world.me.uid,message);else world.setMyPosition(message.x, message.y);
    if(pendingTravel){const target=DESTINATIONS[pendingTravel.destination];if(target && target.x===message.x && target.y===message.y){clearTimeout(travelTimer);pendingTravel=null;if($('#panel').open && $('#panelTitle').textContent==='Mundos') $('#panel').close();$('#world').focus();}}
  } else if (message.t === 'chat') {
    addChat(message);
    world.say(message.uid, message.text);
  } else if (message.t === 'dm') {
    if (message.to === state.user.id && message.uid !== state.user.id &&
        (state.chatMode !== 'private' || state.privatePeer !== message.uid || document.hidden)) {
      state.privateUnread.set(message.uid, (state.privateUnread.get(message.uid) || 0) + 1);
      updatePrivateUnread();
      renderPrivateRecipients();
    }
    addPrivateChat(message);
  } else if (message.t === 'dm-history') {
    if (message.uid === state.privatePeer) {
      $('#privateChatLog').textContent = '';
      (message.history || []).forEach(addPrivateChat);
    }
  } else if (message.t === 'notice') {
    if (state.pendingTableSlot) {
      const status = $('#panelBody').querySelector('.muted');
      clearPendingTable();
      if (status) status.textContent = message.text;
    }
    addNotice(message.text);
  }
}

function onStatus(status, detail) {
  state.online = status === 'open';
  setChatEnabled(state.online);
  if (status === 'open') { state.solo = false; banner(''); }
  else if (status === 'connecting') {state.solo=false;banner('');}
  else if (status === 'offline') {
    state.solo = true;
    banner((detail?.message || 'O chat ao vivo ainda não está ligado.')+' Você pode testar o cenário sozinho.');
  } else if (status === 'needs-avatar') openAvatar(true);
  else if (status === 'logged-out') location.replace('/login.html?returnTo=' + encodeURIComponent('/clube.html'));
  else if (status === 'kicked') banner('Você foi retirado da sala pela moderação. Tente de novo mais tarde.');
  else if (status === 'elsewhere') banner('Você abriu o Clube em outra aba.', 'Usar esta aba', () => connection.connect());
  else if (status === 'idle') banner('Você saiu da sala por inatividade.', 'Voltar', () => { world.touch(); connection.connect(); });
  else if (status === 'retrying') {
    banner(detail.reason === 'full'
      ? 'A sala está cheia. Tentando de novo em ' + Math.round(detail.wait / 1000) + ' s…'
      : 'Conexão perdida. Tentando de novo em ' + Math.round(detail.wait / 1000) + ' s…');
  }
  if (status !== 'open') { world.clearPeople(); state.tableSessions.clear();state.activeTable=null;clearPendingTable();setPeopleCount(); }
}

// Sai da sala depois de 5 minutos parado ou com a aba escondida (economiza a cota grátis).
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => { hiddenAt = document.hidden ? Date.now() : 0; if (!document.hidden) { markPrivateRead(); if (world) renderPrivateRecipients(); } });
setInterval(() => {
  if (!state.online) return;
  const idle = world.idleFor() > IDLE_LIMIT_MS || (hiddenAt && Date.now() - hiddenAt > IDLE_LIMIT_MS);
  if (idle) { connection.close(); onStatus('idle'); }
}, 15 * 1000);

// ---------- Início ----------

async function start() {
  try {
    const { user } = await api('/api/me');
    state.user = user;
  } catch {
    location.replace('/login.html?returnTo=' + encodeURIComponent('/clube.html'));
    return;
  }
  if (!('WebSocket' in window) || !document.createElement('canvas').getContext) {
    $('#loading').textContent = 'Seu navegador não tem suporte ao Clube do Livro. Tente uma versão recente do Chrome, Firefox, Safari ou Edge.';
    return;
  }

  const prompt = $('#prompt');
  world = createWorld($('#world'), {
    onMove: move => connection?.send({ t: 'move', ...move }),
    onStand:stand,
    onNearby: object => {
      prompt.hidden = !object;
      prompt.textContent = object ? describe(object) + ' · abrir (E)' : '';
    },
    onActivate: activate,
    onPersonClick: person => {
      openPanel(person.name, body => {
        const relation=state.friends.find(f=>f.uid===person.uid);
        if(!relation) friendButton(body,'Adicionar amigo',person.uid,'request');
        else if(relation.status==='incoming') friendButton(body,'Aceitar amizade',person.uid,'accept');
        else el('p','muted',relation.status==='accepted'?'Seu amigo':'Solicitação enviada',body);
        const link = el('a', 'club-pill', 'Ver perfil', body);
        link.href = '/profile.html?username=' + encodeURIComponent(person.name);
        if (state.user.role === 'admin') {
          const kick = el('button', 'club-pill danger', 'Retirar da sala', body);
          kick.type = 'button';
          kick.onclick = () => { $('#panel').close(); kickPerson(person.uid, person.name); };
        }
      });
    },
    tableColor: slot => {
      const book = state.tableSessions.get(slot)?.book;
      return book ? `hsl(${hueOf(book.title)} 45% 45%)` : null;
    }
  });
  world.setMe({ name: state.user.username, uid: state.user.id });
  prompt.onclick = () => world.activateNearby();
  $('#worldsButton').onclick = openWorlds;
  $('#friendsButton').onclick = () => { openFriends(); connection?.send({t:'friends-list'}); };
  $('#avatarButton').onclick = () => openAvatar(false);
  $('#panelClose').onclick = () => $('#panel').close();
  $('#panel').addEventListener('close', () => { if (state.activeTable || state.pendingTableSlot) leaveActiveTable(); state.viewingTableSlot = null; });

  try {
    const [avatarResult, config, booksResult, published] = await Promise.all([
      api('/api/avatar'),
      api('/api/world/config'),
      api('/api/books'),
      api('/api/world/scenarios')
    ]);
    state.avatar = avatarResult.avatar;
    applyConfig(config);
    state.books = (booksResult.books || []).filter(book => book.title);
    installScenario(published.active?.scenario||null,published.active?.id||'0');
  } catch (error) {
    $('#loading').textContent = 'Não foi possível abrir a biblioteca. ' + (error.message || '') + ' Recarregue a página.';
    return;
  }
  $('#loading').hidden = true;
  world.setMe({ avatar: state.avatar });

  connection = createConnection({ onMessage, onStatus, onScenario:installScenario });
  if (!state.avatar) openAvatar(true);
  else connection.connect();
  $('#world').focus();
}

start();
