import { api } from '/api-client.js';

const $ = selector => document.querySelector(selector);
const bookId = new URLSearchParams(location.search).get('bookId');
const feed = $('#discussionFeed');
const loadMoreButton = $('#loadMore');
let currentUser = null;
// Estado da lista paginada: conversas já carregadas, total no servidor e cursor da próxima página.
let posts = [];
let totalCount = 0;
let nextCursor = null;
// Mensagem sendo denunciada no momento (o diálogo é um só para a página toda).
let reporting = null;
const reportDialog = $('#reportDialog');
const reportForm = $('#reportForm');

function element(tag, className, value, parent) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value !== undefined) node.textContent = value;
  if (parent) parent.append(node);
  return node;
}
function dateLabel(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}
function setStatus(message, error = false) {
  const status = $('#status');
  status.textContent = message;
  status.classList.toggle('error', error);
}
function actionButton(parent, label, className, callback) {
  const button = element('button', className || 'text-action', label, parent);
  button.type = 'button';
  button.onclick = () => Promise.resolve().then(callback).catch(error => setStatus(error.message || 'Não foi possível concluir a ação.', true));
  return button;
}
function discussionsUrl(params = {}) {
  const query = new URLSearchParams({ bookId, ...params });
  return '/api/discussions?' + query.toString();
}
function renderCount() {
  $('#discussionCount').textContent = totalCount + (totalCount === 1 ? ' conversa' : ' conversas');
}
function renderPagination() {
  loadMoreButton.hidden = !nextCursor;
  if (!posts.length && !nextCursor) {
    feed.replaceChildren();
    element('div', 'empty-feed', 'Ainda não há conversas sobre este livro. Seja a primeira pessoa a publicar!', feed);
  }
}
function addPage(data) {
  totalCount = data.totalCount ?? data.discussions.length;
  nextCursor = data.nextCursor ?? null;
  data.discussions.forEach(post => {
    post.replyCount = post.replyCount ?? (post.replies || []).length;
    posts.push(post);
    feed.append(renderPost(post));
  });
  renderCount();
  renderPagination();
}
async function reload() {
  const data = await api(discussionsUrl());
  $('#bookTitle').textContent = data.book.title;
  $('#bookAuthor').textContent = data.book.author;
  posts = [];
  feed.replaceChildren();
  addPage(data);
}
async function loadMore() {
  if (!nextCursor) return;
  loadMoreButton.disabled = true;
  try { addPage(await api(discussionsUrl({ before: nextCursor }))); }
  catch (error) { setStatus(error.message || 'Não foi possível carregar mais conversas.', true); }
  finally { loadMoreButton.disabled = false; }
}
function canReport(item) {
  return !item.isOwner && currentUser.role !== 'admin';
}
function reportAction(parent, target, item, post) {
  if (item.reportedByMe) {
    element('span', 'text-action reported', 'Denunciada', parent);
    return;
  }
  actionButton(parent, 'Denunciar', 'text-action', () => {
    reporting = { target, item, post };
    reportForm.reset();
    $('#reportStatus').textContent = '';
    reportDialog.showModal();
  });
}
// Redesenha só o cartão da conversa alterada, sem recarregar as páginas já abertas.
function refresh(post) {
  const previous = post.node;
  previous.replaceWith(renderPost(post));
}
function removePost(post) {
  post.node.remove();
  posts = posts.filter(item => item !== post);
  totalCount = Math.max(0, totalCount - 1);
  renderCount();
  if (!posts.length && nextCursor) return loadMore();
  renderPagination();
}
function renderPost(post) {
  const card = element('article', 'discussion-card');
  post.node = card;
  const meta = element('div', 'discussion-meta', undefined, card);
  element('strong', 'discussion-author', post.author, meta);
  element('time', '', dateLabel(post.createdAt), meta);
  const content = element('p', 'discussion-body', post.body, card);
  content.dataset.body = 'post';
  const actions = element('div', 'discussion-actions', undefined, card);
  actionButton(actions, (post.likedByMe ? '♥' : '♡') + ' ' + post.likeCount, post.likedByMe ? 'text-action liked' : 'text-action', async () => {
    const result = await api('/api/discussions', { method: 'POST', body: { action: 'like', discussionId: post.id } });
    post.likedByMe = result.liked;
    post.likeCount = result.likeCount ?? post.likeCount + (result.liked ? 1 : -1);
    refresh(post);
  });
  if (post.isOwner || currentUser.role === 'admin') {
    actionButton(actions, 'Editar', 'text-action', async () => {
      const updated = prompt('Edite sua publicação:', post.body);
      if (updated === null || !updated.trim()) return;
      const result = await api('/api/discussions', { method: 'PATCH', body: { target: 'post', id: post.id, body: updated } });
      post.body = result.body ?? updated.trim();
      refresh(post);
    });
    actionButton(actions, 'Excluir', 'text-action danger', async () => {
      if (!confirm('Excluir esta publicação e todas as respostas?')) return;
      await api('/api/discussions', { method: 'DELETE', body: { target: 'post', id: post.id } });
      await removePost(post);
    });
  }
  if (canReport(post)) reportAction(actions, 'post', post, post);
  const replies = element('div', 'reply-list', undefined, card);
  const hiddenReplies = post.replyCount - (post.replies || []).length;
  if (hiddenReplies > 0) {
    const label = hiddenReplies === 1 ? 'Ver 1 resposta anterior' : 'Ver ' + hiddenReplies + ' respostas anteriores';
    const older = actionButton(replies, label, 'text-action older-replies', async () => {
      older.disabled = true;
      try {
        const data = await api(discussionsUrl({ discussionId: post.id, beforeReply: post.replies[0].id }));
        post.replies = data.replies.concat(post.replies);
        refresh(post);
      } finally { older.disabled = false; }
    });
  }
  (post.replies || []).forEach(reply => renderReply(post, reply, replies));
  const form = element('form', 'reply-form', undefined, card);
  const input = element('textarea', '', undefined, form);
  input.rows = 2;
  input.maxLength = 3000;
  input.placeholder = 'Escreva uma resposta...';
  input.required = true;
  // Guarda o rascunho para não perder o texto quando o cartão é redesenhado.
  input.value = post.draft || '';
  input.oninput = () => { post.draft = input.value; };
  const footer = element('div', 'reply-footer', undefined, form);
  const send = element('button', '', 'Responder', footer);
  send.type = 'submit';
  form.onsubmit = async event => {
    event.preventDefault();
    if (!input.value.trim()) return;
    send.disabled = true;
    try {
      const result = await api('/api/discussions', { method: 'POST', body: { action: 'reply', discussionId: post.id, body: input.value } });
      post.draft = '';
      if (result.reply) {
        post.replies = (post.replies || []).concat(result.reply);
        post.replyCount += 1;
        refresh(post);
      } else {
        await reload();
      }
    } catch (error) { setStatus(error.message, true); send.disabled = false; }
  };
  return card;
}
function renderReply(post, reply, parent) {
  const item = element('div', 'reply-item', undefined, parent);
  const meta = element('div', 'discussion-meta', undefined, item);
  element('strong', 'discussion-author', reply.author, meta);
  element('time', '', dateLabel(reply.createdAt), meta);
  element('p', 'reply-body', reply.body, item);
  if (reply.isOwner || currentUser.role === 'admin') {
    const actions = element('div', 'reply-actions', undefined, item);
    actionButton(actions, 'Editar', 'text-action', async () => {
      const updated = prompt('Edite sua resposta:', reply.body);
      if (updated === null || !updated.trim()) return;
      const result = await api('/api/discussions', { method: 'PATCH', body: { target: 'reply', id: reply.id, body: updated } });
      reply.body = result.body ?? updated.trim();
      refresh(post);
    });
    actionButton(actions, 'Excluir', 'text-action danger', async () => {
      if (!confirm('Excluir esta resposta?')) return;
      await api('/api/discussions', { method: 'DELETE', body: { target: 'reply', id: reply.id } });
      post.replies = post.replies.filter(item => item !== reply);
      post.replyCount = Math.max(0, post.replyCount - 1);
      refresh(post);
    });
  }
  if (canReport(reply)) reportAction(element('div', 'reply-actions', undefined, item), 'reply', reply, post);
}
$('#reportCancel').onclick = () => reportDialog.close();
reportForm.onsubmit = async event => {
  event.preventDefault();
  if (!reporting) return;
  const button = event.submitter;
  const { target, item, post } = reporting;
  button.disabled = true;
  try {
    await api('/api/discussions', {
      method: 'POST',
      body: { action: 'report', target, id: item.id, reason: reportForm.elements.reason.value, details: reportForm.elements.details.value }
    });
    item.reportedByMe = true;
    reportDialog.close();
    setStatus('Denúncia enviada. A moderação vai analisar.');
    refresh(post);
  } catch (error) {
    $('#reportStatus').textContent = error.message || 'Não foi possível enviar a denúncia.';
    $('#reportStatus').classList.add('error');
  } finally { button.disabled = false; }
};
loadMoreButton.onclick = loadMore;
$('#newDiscussionForm').onsubmit = async event => {
  event.preventDefault();
  const input = $('#newDiscussionBody');
  const button = event.submitter;
  if (!input.value.trim()) return;
  button.disabled = true;
  try {
    await api('/api/discussions', { method: 'POST', body: { action: 'create', bookId, body: input.value } });
    input.value = '';
    setStatus('Publicação criada.');
    await reload();
  } catch (error) { setStatus(error.message, true); }
  finally { button.disabled = false; }
};
async function start() {
  try {
    const session = await api('/api/me');
    currentUser = session.user;
    document.body.classList.add('ok');
  } catch {
    location.replace('/login.html?returnTo=' + encodeURIComponent(location.pathname + location.search));
    return;
  }
  if (!bookId) { setStatus('Livro não informado.', true); return; }
  try { await reload(); }
  catch (error) { setStatus(error.message || 'Não foi possível carregar as discussões.', true); }
}
start();
