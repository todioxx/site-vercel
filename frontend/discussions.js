import { api } from '/api-client.js';

const $ = selector => document.querySelector(selector);
const bookId = new URLSearchParams(location.search).get('bookId');
const feed = $('#discussionFeed');
let currentUser = null;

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
async function reload() {
  const data = await api('/api/discussions?bookId=' + encodeURIComponent(bookId));
  $('#bookTitle').textContent = data.book.title;
  $('#bookAuthor').textContent = data.book.author;
  $('#discussionCount').textContent = data.discussions.length + (data.discussions.length === 1 ? ' conversa' : ' conversas');
  feed.replaceChildren();
  if (!data.discussions.length) {
    element('div', 'empty-feed', 'Ainda não há conversas sobre este livro. Seja a primeira pessoa a publicar!', feed);
    return;
  }
  data.discussions.forEach(post => renderPost(post));
}
function renderPost(post) {
  const card = element('article', 'discussion-card', undefined, feed);
  const meta = element('div', 'discussion-meta', undefined, card);
  element('strong', 'discussion-author', post.author, meta);
  element('time', '', dateLabel(post.createdAt), meta);
  const content = element('p', 'discussion-body', post.body, card);
  content.dataset.body = 'post';
  const actions = element('div', 'discussion-actions', undefined, card);
  actionButton(actions, (post.likedByMe ? '♥' : '♡') + ' ' + post.likeCount, post.likedByMe ? 'text-action liked' : 'text-action', async () => {
    await api('/api/discussions', { method: 'POST', body: { action: 'like', discussionId: post.id } });
    await reload();
  });
  if (post.isOwner || currentUser.role === 'admin') {
    actionButton(actions, 'Editar', 'text-action', async () => {
      const updated = prompt('Edite sua publicação:', post.body);
      if (updated === null || !updated.trim()) return;
      await api('/api/discussions', { method: 'PATCH', body: { target: 'post', id: post.id, body: updated } });
      await reload();
    });
    actionButton(actions, 'Excluir', 'text-action danger', async () => {
      if (!confirm('Excluir esta publicação e todas as respostas?')) return;
      await api('/api/discussions', { method: 'DELETE', body: { target: 'post', id: post.id } });
      await reload();
    });
  }
  const replies = element('div', 'reply-list', undefined, card);
  (post.replies || []).forEach(reply => renderReply(reply, replies));
  const form = element('form', 'reply-form', undefined, card);
  const input = element('textarea', '', undefined, form);
  input.rows = 2;
  input.maxLength = 3000;
  input.placeholder = 'Escreva uma resposta...';
  input.required = true;
  const footer = element('div', 'reply-footer', undefined, form);
  const send = element('button', '', 'Responder', footer);
  send.type = 'submit';
  form.onsubmit = async event => {
    event.preventDefault();
    if (!input.value.trim()) return;
    send.disabled = true;
    try {
      await api('/api/discussions', { method: 'POST', body: { action: 'reply', discussionId: post.id, body: input.value } });
      await reload();
    } catch (error) { setStatus(error.message, true); send.disabled = false; }
  };
}
function renderReply(reply, parent) {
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
      await api('/api/discussions', { method: 'PATCH', body: { target: 'reply', id: reply.id, body: updated } });
      await reload();
    });
    actionButton(actions, 'Excluir', 'text-action danger', async () => {
      if (!confirm('Excluir esta resposta?')) return;
      await api('/api/discussions', { method: 'DELETE', body: { target: 'reply', id: reply.id } });
      await reload();
    });
  }
}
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
