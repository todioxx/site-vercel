import { api } from '/api-client.js';
import { avatarSprite } from '/clube/avatar.js';

const $ = selector => document.querySelector(selector);
const message = $('#profileMessage');
const overview = $('#profileOverview');
const form = $('#profileForm');
const formMessage = $('#profileFormMessage');
const displayView = $('#profileDisplayView');
const ownerControls = $('#profileOwnerControls');
const editButton = $('#editProfileButton');
const editActions = $('#profileEditActions');
const saveButton = $('#profileSaveButton');
const cancelButton = $('#profileCancelButton');
const visibilitySwitch = $('#profileVisibilitySwitch');
const visibilityLabel = $('#profileVisibilityLabel');
const visibilityMessage = $('#profileVisibilityMessage');
const discoverSection = $('#discoverSection');
const discoverInput = $('#discoverSearch');
const discoverMessage = $('#discoverMessage');
const discoverResults = $('#discoverResults');
const params = new URLSearchParams(location.search);
let requestedUsername = params.get('username');
let currentProfile = null;
let searchTimer = null;
let searchSequence = 0;

function add(tag, className, text, parent) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  parent.append(element);
  return element;
}

function initials(name) {
  return String(name || '?').trim().split(/\\s+/).slice(0, 2).map(part => part[0] || '').join('').toUpperCase() || '?';
}

function paintAvatar(target, label, avatar = null, small = false) {
  target.replaceChildren();
  target.setAttribute('aria-label', label ? 'Avatar de ' + label : 'Avatar');
  target.classList.toggle('has-character', Boolean(avatar));
  if (small) target.classList.add('discover-avatar');
  if (!avatar) {
    target.textContent = initials(label);
    return;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 96;
  canvas.className = 'profile-character';
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(avatarSprite(avatar, 'down', 0), 0, 0, canvas.width, canvas.height);
  target.append(canvas);
}

function formatDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Data não informada' : new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long' }).format(date);
}

function renderStats(stats) {
  const section = $('#profileStats');
  section.replaceChildren();
  if (!stats) { section.hidden = true; return; }
  for (const [value, label] of [
    [stats.booksRead, 'livros lidos'],
    [stats.currentlyReading, 'lendo agora'],
    [stats.pagesRead, 'páginas avançadas']
  ]) {
    const item = add('div', 'profile-stat', undefined, section);
    add('strong', '', Number(value || 0).toLocaleString('pt-BR'), item);
    add('span', '', label, item);
  }
  section.hidden = false;
}

function renderBooks(target, books, includeStatus = false) {
  target.replaceChildren();
  if (!books.length) {
    add('p', 'profile-message', 'Nenhum livro para exibir.', target);
    return;
  }
  books.forEach(book => {
    const card = add('article', 'profile-book', undefined, target);
    const source = imageSource(book.coverUrl);
    if (source) {
      const image = add('img', '', undefined, card);
      image.src = source;
      image.alt = 'Capa de ' + book.title;
      image.loading = 'lazy';
      image.referrerPolicy = 'no-referrer';
    } else {
      add('span', 'profile-book-placeholder', '▤', card).setAttribute('aria-hidden', 'true');
    }
    const text = add('div', '', undefined, card);
    add('h3', '', book.title, text);
    add('p', '', book.author || 'Autor não informado', text);
    if (includeStatus && book.status) {
      const labels = { quero_ler: 'Quero ler', lendo: 'Lendo', lido: 'Lido', abandonado: 'Abandonado' };
      add('p', 'profile-book-status', labels[book.status] || '', text);
    }
    if (includeStatus && book.currentPage) {
      const total = book.pageCount ? ' de ' + Number(book.pageCount).toLocaleString('pt-BR') : '';
      add('p', 'profile-book-status', 'Página ' + Number(book.currentPage).toLocaleString('pt-BR') + total, text);
    }
  });
}

function imageSource(value) {
  if (typeof value !== 'string') return '';
  const wix = value.match(/^wix:image:\\/\\/v1\\/([^\\/#]+)/);
  const source = wix ? 'https://static.wixstatic.com/media/' + wix[1] : value;
  try {
    const url = new URL(source);
    return url.protocol === 'https:' ? url.href : '';
  } catch { return ''; }
}

function fillEditor(profile) {
  form.elements.username.value = profile.username || '';
  form.elements.displayName.value = profile.displayName === profile.username ? '' : (profile.displayName || '');
  form.elements.bio.value = profile.bio || '';
  form.elements.shelfVisible.checked = Boolean(profile.shelfVisible);
}

function setEditing(editing) {
  form.hidden = !editing;
  displayView.hidden = editing;
  editButton.hidden = editing;
  editActions.hidden = !editing;
  formMessage.textContent = '';
  if (editing) form.elements.username.focus({ preventScroll: true });
}

function setVisibility(visible) {
  visibilitySwitch.setAttribute('aria-checked', String(Boolean(visible)));
  visibilityLabel.textContent = visible ? 'Perfil público' : 'Perfil privado';
}

function renderProfile(result) {
  currentProfile = result.profile;
  const profile = result.profile;
  const heading = profile.displayName || profile.username;
  paintAvatar($('#profileAvatar'), heading, profile.avatar);
  $('#profileDisplayName').textContent = heading;
  $('#profileUsername').textContent = '@' + profile.username;
  $('#profileJoined').textContent = 'No Todiox desde ' + formatDate(profile.createdAt);
  $('#profileBio').textContent = profile.bio || 'Ainda sem biografia.';
  overview.hidden = false;
  message.hidden = true;

  const privateNote = $('#profilePrivacyNote');
  privateNote.hidden = true;
  if (result.isOwn) {
    ownerControls.hidden = false;
    fillEditor(profile);
    setEditing(false);
    setVisibility(profile.profileVisible);
    $('#profileShelfSection').hidden = false;
    $('#profileFavoritesSection').hidden = false;
    renderBooks($('#profileShelf'), result.shelf || [], true);
    renderBooks($('#profileFavorites'), result.favorites || []);
    renderStats(result.stats);
  } else {
    ownerControls.hidden = true;
    const shelfVisible = Boolean(profile.shelfVisible);
    privateNote.hidden = shelfVisible;
    $('#profileShelfSection').hidden = !shelfVisible;
    $('#profileFavoritesSection').hidden = !shelfVisible;
    renderStats(shelfVisible ? result.stats : null);
    if (shelfVisible) {
      renderBooks($('#profileShelf'), result.shelf || [], true);
      renderBooks($('#profileFavorites'), result.favorites || []);
    }
  }
  discoverSection.hidden = !result.canDiscover;
}

async function loadProfile() {
  const endpoint = requestedUsername
    ? '/api/profile?username=' + encodeURIComponent(requestedUsername)
    : '/api/profile';
  try {
    const result = await api(endpoint);
    renderProfile(result);
  } catch (error) {
    if (!requestedUsername && /401/.test(error.message)) {
      const returnTo = location.pathname + location.search + location.hash;
      location.replace('/login.html?returnTo=' + encodeURIComponent(returnTo));
      return;
    }
    message.textContent = error.message || 'Não foi possível carregar este perfil.';
    overview.hidden = true;
  }
}

editButton.addEventListener('click', () => {
  fillEditor(currentProfile);
  setEditing(true);
});

cancelButton.addEventListener('click', () => {
  fillEditor(currentProfile);
  setEditing(false);
});

visibilitySwitch.addEventListener('click', async () => {
  if (!currentProfile || visibilitySwitch.disabled) return;
  const previous = Boolean(currentProfile.profileVisible);
  const next = !previous;
  visibilitySwitch.disabled = true;
  visibilityMessage.textContent = 'Salvando…';
  setVisibility(next);
  try {
    await api('/api/profile', { method: 'PATCH', body: { profileVisible: next } });
    currentProfile.profileVisible = next;
    visibilityMessage.textContent = 'Visibilidade atualizada.';
  } catch (error) {
    setVisibility(previous);
    visibilityMessage.textContent = error.message || 'Não foi possível alterar a visibilidade.';
  } finally {
    visibilitySwitch.disabled = false;
  }
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (!form.reportValidity()) return;
  if (saveButton.disabled) return;
  const username = form.elements.username.value.trim().toLowerCase();
  const displayName = form.elements.displayName.value.trim();
  const bio = form.elements.bio.value.trim();
  const shelfVisible = form.elements.shelfVisible.checked;
  const body = {};
  if (username !== currentProfile.username) body.username = username;
  if (displayName !== (currentProfile.displayName === currentProfile.username ? '' : currentProfile.displayName)
      || (username !== currentProfile.username && !displayName && currentProfile.displayName === currentProfile.username)) {
    body.displayName = displayName;
  }
  if (bio !== (currentProfile.bio || '')) body.bio = bio;
  if (shelfVisible !== Boolean(currentProfile.shelfVisible)) body.shelfVisible = shelfVisible;
  if (!Object.keys(body).length) { setEditing(false); return; }
  saveButton.disabled = true;
  cancelButton.disabled = true;
  formMessage.textContent = 'Salvando…';
  try {
    const saved = await api('/api/profile', { method: 'PATCH', body });
    const nextUsername = saved.username || username;
    currentProfile = {
      ...currentProfile,
      username: nextUsername,
      displayName: displayName || nextUsername,
      bio,
      shelfVisible
    };
    if (requestedUsername && requestedUsername !== nextUsername) {
      requestedUsername = nextUsername;
      const url = new URL(location.href);
      url.searchParams.set('username', nextUsername);
      history.replaceState(null, '', url);
    }
    const heading = currentProfile.displayName || currentProfile.username;
    paintAvatar($('#profileAvatar'), heading, currentProfile.avatar);
    $('#profileDisplayName').textContent = heading;
    $('#profileUsername').textContent = '@' + currentProfile.username;
    $('#profileBio').textContent = currentProfile.bio || 'Ainda sem biografia.';
    setEditing(false);
    formMessage.textContent = 'Perfil atualizado.';
  } catch (error) {
    formMessage.textContent = error.message || 'Não foi possível salvar o perfil.';
  } finally {
    saveButton.disabled = false;
    cancelButton.disabled = false;
  }
});

function renderSearchUsers(users) {
  discoverResults.replaceChildren();
  users.forEach(user => {
    const link = add('a', 'discover-user', undefined, discoverResults);
    link.href = '/profile.html?username=' + encodeURIComponent(user.username);
    paintAvatar(add('span', '', undefined, link), user.displayName || user.username, user.avatar, true);
    const text = add('span', '', undefined, link);
    add('strong', '', user.displayName || user.username, text);
    add('small', '', '@' + user.username, text);
  });
}

discoverInput.addEventListener('input', () => {
  clearTimeout(searchTimer);
  const query = discoverInput.value.trim();
  const sequence = ++searchSequence;
  discoverResults.replaceChildren();
  if (query.length < 2) {
    discoverMessage.textContent = 'Digite pelo menos 2 caracteres.';
    return;
  }
  discoverMessage.textContent = 'Pesquisando…';
  searchTimer = setTimeout(async () => {
    try {
      const result = await api('/api/profile-search?q=' + encodeURIComponent(query));
      if (sequence !== searchSequence) return;
      renderSearchUsers(result.users || []);
      discoverMessage.textContent = result.users?.length ? '' : 'Nenhum leitor encontrado.';
    } catch (error) {
      if (sequence === searchSequence) discoverMessage.textContent = error.message || 'Não foi possível pesquisar leitores.';
    }
  }, 350);
});

void loadProfile();
