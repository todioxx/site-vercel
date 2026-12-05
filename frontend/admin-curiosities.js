import { api } from '/api-client.js';

const list = document.querySelector('#list');
const notice = document.querySelector('#notice');
const generate = document.querySelector('#generate');
const say = message => { notice.textContent = message || ''; };

const style = document.createElement('style');
style.textContent = `
.manual-form{display:grid;gap:13px;padding:20px;margin:0 0 20px;border:1px solid #ffffff24;border-radius:15px;background:#ffffff08}
.manual-form .field{display:grid;gap:6px}.manual-form label{font-size:11px;font-weight:800;color:#c7c4ce}
.manual-form input,.manual-form textarea,.manual-form select{width:100%;box-sizing:border-box;border:1px solid #ffffff25;border-radius:9px;background:#17171c;color:#fff;padding:11px;font:13px Manrope,sans-serif}
.manual-form textarea{min-height:120px;resize:vertical;line-height:1.6}.manual-form .sources{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.manual-form .form-actions{display:flex;gap:10px;flex-wrap:wrap}.manual-form button,.item-actions button{border:0;border-radius:99px;padding:10px 15px;font:800 11px Manrope,sans-serif;cursor:pointer}
.manual-form .save{background:#f2f1f5;color:#17171a}.manual-form .cancel{background:#ffffff14;color:#ddd}
.item-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:14px}.item-actions .publish{background:#d7f7e8;color:#123c2a}.item-actions .hide{border:1px solid #ffffff25;background:transparent;color:#ddd}
.status.pending{background:#e9c46a20;color:#f0d28c}.status.rejected{background:#ffffff12;color:#aaa8b2}
@media(max-width:650px){.manual-form .sources{grid-template-columns:1fr}}
`;
document.head.append(style);

const subtitle = document.querySelector('.subtitle');
if (subtitle) subtitle.textContent = 'Cadastre curiosidades preparadas com pesquisa e fontes verificáveis. Revise e aprove antes de publicar.';
const eyebrow = document.querySelector('.eyebrow');
if (eyebrow) eyebrow.textContent = 'Conteúdo editorial';
generate.textContent = '+ Nova curiosidade manual';

function field(label, name, type = 'text', placeholder = '') {
  const wrap = document.createElement('div');
  wrap.className = 'field';
  const caption = document.createElement('label');
  caption.htmlFor = 'curiosity-' + name;
  caption.textContent = label;
  const input = type === 'textarea' ? document.createElement('textarea') : document.createElement('input');
  input.id = 'curiosity-' + name;
  input.name = name;
  input.placeholder = placeholder;
  if (type !== 'textarea') input.type = type;
  input.required = true;
  wrap.append(caption, input);
  return wrap;
}

let form;
let books = [];
async function showForm() {
  if (form) { form.remove(); form = null; generate.textContent = '+ Nova curiosidade manual'; return; }
  try {
    if (!books.length) {
      const result = await api('/api/books');
      books = result.books || [];
    }
    if (!books.length) { say('Não há livros publicados para relacionar à curiosidade.'); return; }
  } catch (error) { say(error.message); return; }

  form = document.createElement('form');
  form.className = 'manual-form';
  const bookField = document.createElement('div');
  bookField.className = 'field';
  const bookLabel = document.createElement('label');
  bookLabel.htmlFor = 'curiosity-book';
  bookLabel.textContent = 'Livro relacionado';
  const bookSelect = document.createElement('select');
  bookSelect.id = 'curiosity-book';
  bookSelect.name = 'bookId';
  bookSelect.required = true;
  books.forEach(book => {
    const option = document.createElement('option');
    option.value = book.id;
    option.textContent = book.title + (book.author ? ' — ' + book.author : '');
    bookSelect.append(option);
  });
  bookField.append(bookLabel, bookSelect);

  const categoryField = document.createElement('div');
  categoryField.className = 'field';
  const categoryLabel = document.createElement('label');
  categoryLabel.htmlFor = 'curiosity-category';
  categoryLabel.textContent = 'Categoria';
  const categorySelect = document.createElement('select');
  categorySelect.id = 'curiosity-category';
  categorySelect.name = 'category';
  ['Literatura', 'Autor', 'História', 'Adaptação'].forEach(value => {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = value;
    categorySelect.append(option);
  });
  categoryField.append(categoryLabel, categorySelect);

  const sources = document.createElement('div');
  sources.className = 'sources';
  sources.append(
    field('Fonte 1 — nome', 'sourceTitle1', 'text', 'Ex.: Biblioteca Nacional'),
    field('Fonte 1 — URL HTTPS', 'sourceUrl1', 'url', 'https://...'),
    field('Fonte 2 — nome', 'sourceTitle2', 'text', 'Ex.: Editora / universidade'),
    field('Fonte 2 — URL HTTPS', 'sourceUrl2', 'url', 'https://...')
  );

  const actions = document.createElement('div');
  actions.className = 'form-actions';
  const save = document.createElement('button');
  save.className = 'save';
  save.type = 'submit';
  save.textContent = 'Salvar para revisão';
  const cancel = document.createElement('button');
  cancel.className = 'cancel';
  cancel.type = 'button';
  cancel.textContent = 'Cancelar';
  cancel.onclick = () => { form.remove(); form = null; generate.textContent = '+ Nova curiosidade manual'; };
  actions.append(save, cancel);
  form.append(bookField, field('Título da curiosidade', 'title', 'text', 'Uma chamada curta e interessante'), categoryField,
    field('Texto (40 a 110 palavras)', 'body', 'textarea', 'Escreva a curiosidade em português brasileiro.'), sources, actions);
  list.before(form);
  generate.textContent = 'Fechar formulário';

  form.onsubmit = async event => {
    event.preventDefault();
    save.disabled = true;
    save.textContent = 'Salvando…';
    const data = new FormData(form);
    const payload = {
      bookId: data.get('bookId'),
      title: data.get('title'),
      category: data.get('category'),
      body: data.get('body'),
      sources: [
        { title: data.get('sourceTitle1'), url: data.get('sourceUrl1') },
        { title: data.get('sourceTitle2'), url: data.get('sourceUrl2') }
      ]
    };
    try {
      await api('/api/curiosities', { method: 'POST', body: payload });
      say('Curiosidade salva como pendente. Confira o texto e as fontes antes de publicar.');
      form.remove(); form = null; generate.textContent = '+ Nova curiosidade manual';
      await load();
    } catch (error) {
      say(error.message);
      save.disabled = false;
      save.textContent = 'Salvar para revisão';
    }
  };
}

function linkList(container, sources) {
  (Array.isArray(sources) ? sources : []).forEach((source, index) => {
    if (!/^https:\/\//i.test(String(source.url || ''))) return;
    const a = document.createElement('a');
    a.href = source.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = source.title || 'Fonte ' + (index + 1);
    container.append(a);
  });
}

function render(items) {
  list.replaceChildren();
  if (!items.length) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = 'Nenhuma curiosidade cadastrada ainda. Use o botão acima para adicionar a primeira.';
    list.append(empty);
    return;
  }
  items.forEach(item => {
    const card = document.createElement('article');
    card.className = 'item';
    const top = document.createElement('div');
    top.className = 'item-top';
    const meta = document.createElement('span');
    meta.className = 'item-meta';
    meta.textContent = item.bookTitle + (item.bookAuthor ? ' — ' + item.bookAuthor : '') + ' · ' + item.category;
    const badge = document.createElement('span');
    badge.className = 'status ' + item.status;
    badge.textContent = item.status === 'published' ? 'PUBLICADA' : item.status === 'pending' ? 'PENDENTE' : 'OCULTADA';
    top.append(meta, badge);
    const heading = document.createElement('h2');
    heading.textContent = item.title;
    const text = document.createElement('p');
    text.textContent = item.body;
    const sourceBox = document.createElement('div');
    sourceBox.className = 'item-sources';
    linkList(sourceBox, item.sources);
    const footer = document.createElement('div');
    footer.className = 'item-actions';
    if (item.status === 'pending') {
      const publish = document.createElement('button');
      publish.className = 'publish';
      publish.type = 'button';
      publish.textContent = 'Aprovar e publicar';
      publish.onclick = () => updateStatus(item.id, 'publish', publish);
      footer.append(publish);
    }
    if (item.status !== 'rejected') {
      const hide = document.createElement('button');
      hide.className = 'hide';
      hide.type = 'button';
      hide.textContent = 'Ocultar';
      hide.onclick = () => updateStatus(item.id, 'hide', hide);
      footer.append(hide);
    }
    card.append(top, heading, text, sourceBox, footer);
    list.append(card);
  });
}

async function updateStatus(id, action, button) {
  if (action === 'hide' && !confirm('Ocultar esta curiosidade?')) return;
  button.disabled = true;
  try {
    await api('/api/curiosities', { method: 'PATCH', body: { id, action } });
    say(action === 'publish' ? 'Curiosidade publicada na página inicial.' : 'Curiosidade ocultada.');
    await load();
  } catch (error) { say(error.message); button.disabled = false; }
}

async function load() {
  try {
    const result = await api('/api/curiosities?admin=1');
    render(result.curiosities || []);
  } catch (error) {
    list.replaceChildren();
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = error.message;
    list.append(empty);
    if (error.message.toLowerCase().includes('administrador')) location.replace('/');
    else if (error.message.toLowerCase().includes('entre para acessar')) location.replace('/login.html?returnTo=' + encodeURIComponent(location.pathname));
  }
}

generate.onclick = showForm;
load();
