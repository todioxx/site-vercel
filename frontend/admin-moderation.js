import { api } from '/api-client.js';

const $ = selector => document.querySelector(selector);
const notice = $('#notice');
const reportsList = $('#reports');
const feedList = $('#feed-list');
const feedMore = $('#feed-more');
const REASONS = { spoiler: 'Spoiler sem aviso', ofensivo: 'Ofensiva ou desrespeitosa', spam: 'Spam ou propaganda', outro: 'Outro motivo' };
const TARGETS = { post: 'Conversa', reply: 'Resposta', world_chat: 'Chat ao vivo do Clube' };
let feedCursor = null;
let feedLoaded = false;

const say = message => { notice.textContent = message; };
const date = value => value
  ? new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value))
  : '—';
function addText(parent, tag, value, className = '') {
  const node = document.createElement(tag);
  node.textContent = value;
  if (className) node.className = className;
  parent.append(node);
  return node;
}
function empty(container, message) { addText(container, 'p', message, 'empty'); }
function bookLink(parent, message) {
  if (!message.bookId) { addText(parent, 'span', 'Livro removido'); return; }
  const link = addText(parent, 'a', message.bookTitle || 'Livro');
  link.href = '/discussions.html?bookId=' + encodeURIComponent(message.bookId);
  link.target = '_blank';
  link.rel = 'noopener';
}
function button(parent, label, className, onClick) {
  const node = addText(parent, 'button', label, className);
  node.type = 'button';
  node.onclick = async () => {
    node.disabled = true;
    try { await onClick(); }
    catch (error) { say(error.message || 'Não foi possível concluir a ação.'); }
    finally { node.disabled = false; }
  };
  return node;
}
function handleAccessError(error) {
  say(error.message);
  if ((error.message || '').toLowerCase().includes('administrador')) location.replace('/');
}

async function moderate(action, target, targetId) {
  return api('/api/admin/moderation', { method: 'POST', body: { action, target, targetId } });
}
function confirmRemoval(target) {
  return confirm(target === 'post'
    ? 'Remover esta conversa? Todas as respostas dela também serão apagadas. Esta ação não pode ser desfeita.'
    : 'Remover esta resposta? Esta ação não pode ser desfeita.');
}

async function loadReports() {
  try {
    const { reports = [] } = await api('/api/admin/moderation?view=reports');
    const badge = $('#reports-count');
    badge.hidden = !reports.length;
    badge.textContent = reports.length;
    reportsList.textContent = '';
    if (!reports.length) { empty(reportsList, 'Nenhuma denúncia aberta. Tudo em ordem por aqui.'); return; }
    reports.forEach(renderReport);
  } catch (error) { reportsList.textContent = ''; handleAccessError(error); }
}
function renderReport(item) {
  const card = document.createElement('article');
  card.className = 'mod-card flagged';
  const meta = document.createElement('div');
  meta.className = 'mod-meta';
  addText(meta, 'span', TARGETS[item.target], 'mod-tag');
  addText(meta, 'span', item.reportCount + (item.reportCount === 1 ? ' denúncia' : ' denúncias'), 'mod-tag alert');
  addText(meta, 'strong', item.author || 'conta removida');
  if (item.target === 'world_chat') addText(meta, 'span', 'Sala: ' + (item.room || 'biblioteca'));
  else bookLink(meta, item);
  card.append(meta);

  addText(card, 'div', 'Texto denunciado', 'mod-label');
  addText(card, 'p', item.reportedBody, 'mod-body quote');
  if (item.target === 'world_chat') addText(card, 'p', 'O chat ao vivo não fica salvo. Depois de avaliar, arquive as denúncias; para afastar a pessoa, use “Retirar da sala” no Clube do Livro.', 'mod-meta');
  else if (!item.exists) addText(card, 'p', 'A mensagem já foi apagada. Você pode arquivar estas denúncias.', 'mod-meta');
  else if (item.currentBody !== item.reportedBody) {
    addText(card, 'div', 'Texto atual (foi editado depois da denúncia)', 'mod-label');
    addText(card, 'p', item.currentBody, 'mod-body quote');
  }

  addText(card, 'div', 'Motivos', 'mod-label');
  const reasons = document.createElement('ul');
  reasons.className = 'mod-reasons';
  item.reports.forEach(report => {
    const line = REASONS[report.reason] + ' · por ' + report.reporter + ' em ' + date(report.createdAt);
    addText(reasons, 'li', report.details ? line + ' — “' + report.details + '”' : line);
  });
  card.append(reasons);

  const actions = document.createElement('div');
  actions.className = 'mod-actions';
  if (item.exists) {
    button(actions, 'Remover mensagem', 'remove', async () => {
      if (!confirmRemoval(item.target)) return;
      await moderate('remove', item.target, item.targetId);
      say('Mensagem removida e denúncias encerradas.');
      await reloadAll();
    });
  }
  button(actions, item.exists ? 'Manter mensagem' : 'Arquivar denúncias', '', async () => {
    await moderate('dismiss', item.target, item.targetId);
    say(item.exists ? 'Mensagem mantida. As denúncias foram arquivadas.' : 'Denúncias arquivadas.');
    await reloadAll();
  });
  card.append(actions);
  reportsList.append(card);
}

async function loadFeed(reset = true) {
  if (!reset && !feedCursor) return;
  try {
    const query = reset ? '' : '&before=' + encodeURIComponent(feedCursor);
    const { messages = [], nextCursor = null } = await api('/api/admin/moderation?view=feed' + query);
    if (reset) feedList.textContent = '';
    feedCursor = nextCursor;
    feedMore.hidden = !nextCursor;
    if (reset && !messages.length) { empty(feedList, 'Ainda não há mensagens nas discussões.'); return; }
    messages.forEach(renderMessage);
    feedLoaded = true;
  } catch (error) { handleAccessError(error); }
}
function renderMessage(message) {
  const card = document.createElement('article');
  card.className = 'mod-card' + (message.openReports ? ' flagged' : '');
  const meta = document.createElement('div');
  meta.className = 'mod-meta';
  addText(meta, 'span', TARGETS[message.target], 'mod-tag');
  if (message.openReports) addText(meta, 'span', message.openReports + (message.openReports === 1 ? ' denúncia' : ' denúncias'), 'mod-tag alert');
  addText(meta, 'strong', message.author);
  bookLink(meta, message);
  addText(meta, 'time', date(message.createdAt));
  card.append(meta);
  addText(card, 'p', message.body, 'mod-body');
  const actions = document.createElement('div');
  actions.className = 'mod-actions';
  button(actions, 'Remover', 'remove', async () => {
    if (!confirmRemoval(message.target)) return;
    await moderate('remove', message.target, message.id);
    say('Mensagem removida.');
    await reloadAll();
  });
  card.append(actions);
  feedList.append(card);
}

async function reloadAll() {
  await loadReports();
  if (feedLoaded) await loadFeed(true);
}
function showTab(name) {
  const reports = name === 'reports';
  $('#tab-reports').setAttribute('aria-selected', String(reports));
  $('#tab-feed').setAttribute('aria-selected', String(!reports));
  $('#reports').hidden = !reports;
  $('#feed').hidden = reports;
  say('');
  if (!reports && !feedLoaded) loadFeed(true);
}
$('#tab-reports').onclick = () => showTab('reports');
$('#tab-feed').onclick = () => showTab('feed');
feedMore.onclick = async () => {
  feedMore.disabled = true;
  try { await loadFeed(false); } finally { feedMore.disabled = false; }
};
loadReports();
