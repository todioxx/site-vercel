import { api } from '/api-client.js';

const $ = selector => document.querySelector(selector);
const title = $('#curiosity-title');
const body = $('#curiosity-body');
const category = $('#curiosity-category');
const book = $('#curiosity-book');
const sources = $('#curiosity-sources');
const status = $('#curiosity-status');
const next = $('#curiosity-next');

function showMessage(message) {
  title.textContent = 'Uma descoberta espera por você.';
  body.textContent = message;
  category.textContent = 'CURIOSIDADES SOBRE O CATÁLOGO';
  book.textContent = '';
  sources.replaceChildren();
}

function render(item) {
  if (!item) {
    showMessage('Ainda estamos preparando a primeira curiosidade do catálogo. Volte em breve.');
    next.hidden = true;
    return;
  }
  title.dataset.curiosityId = String(item.id);
  title.textContent = item.title;
  body.textContent = item.body;
  category.textContent = String(item.category || 'LITERATURA').toLocaleUpperCase('pt-BR');
  book.textContent = 'Relacionado a: ' + item.bookTitle + (item.bookAuthor ? ' — ' + item.bookAuthor : '');
  sources.replaceChildren();
  (Array.isArray(item.sources) ? item.sources : []).forEach((source, index) => {
    if (!/^https:\/\//i.test(String(source.url || ''))) return;
    const link = document.createElement('a');
    link.href = source.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = source.title || 'Fonte ' + (index + 1);
    sources.append(link);
  });
  status.textContent = item.publishedAt
    ? 'Pesquisa publicada em ' + new Date(item.publishedAt).toLocaleDateString('pt-BR')
    : '';
  next.hidden = false;
}

async function loadInitial() {
  try {
    const result = await api('/api/curiosities');
    render(result.curiosity);
  } catch (error) {
    showMessage('Não foi possível carregar a curiosidade agora. Tente novamente mais tarde.');
    status.textContent = error.message;
    next.hidden = true;
  }
}

next.addEventListener('click', async () => {
  next.disabled = true;
  next.textContent = 'Buscando…';
  status.textContent = '';
  try {
    const currentId = title.dataset.curiosityId || '';
    const result = await api('/api/curiosities?next=1&exclude=' + encodeURIComponent(currentId));
    if (result.curiosity) {
      title.dataset.curiosityId = String(result.curiosity.id);
      render(result.curiosity);
    } else {
      status.textContent = 'Não há outra curiosidade publicada no momento.';
    }
  } catch (error) {
    status.textContent = error.message;
  } finally {
    next.disabled = false;
    next.textContent = '↻ Outra curiosidade';
  }
});

loadInitial().then(() => {});
