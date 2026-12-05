import { api } from '/api-client.js';

const list = document.querySelector('#list');
const notice = document.querySelector('#notice');
const generate = document.querySelector('#generate');
const say = message => { notice.textContent = message || ''; };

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
    empty.textContent = 'Nenhuma curiosidade foi gerada ainda. Use o botão acima para criar a primeira.';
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
    badge.className = 'status' + (item.status === 'rejected' ? ' rejected' : '');
    badge.textContent = item.status === 'published' ? 'PUBLICADA' : 'OCULTADA';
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
    if (item.status === 'published') {
      const hide = document.createElement('button');
      hide.className = 'hide';
      hide.type = 'button';
      hide.textContent = 'Ocultar curiosidade';
      hide.onclick = async () => {
        if (!confirm('Ocultar esta curiosidade da página inicial?')) return;
        hide.disabled = true;
        try {
          await api('/api/curiosities', { method: 'PATCH', body: { id: item.id, action: 'hide' } });
          say('Curiosidade ocultada.');
          await load();
        } catch (error) {
          say(error.message);
          hide.disabled = false;
        }
      };
      footer.append(hide);
    }
    card.append(top, heading, text, sourceBox, footer);
    list.append(card);
  });
}

async function load() {
  try {
    const result = await api('/api/curiosities?admin=1');
    render(result.curiosities || []);
    if (!result.configured) say('Atenção: falta configurar OPENAI_API_KEY nas variáveis de ambiente da Vercel. A geração ainda não está ativa.');
    else if (!result.cronConfigured) say('A geração manual está disponível, mas falta configurar CRON_SECRET na Vercel para ativar a atualização automática diária.');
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

generate.onclick = async () => {
  generate.disabled = true;
  generate.textContent = 'Pesquisando na web…';
  say('A IA está pesquisando o catálogo e conferindo fontes. Isso pode levar alguns instantes.');
  try {
    const result = await api('/api/curiosities', { method: 'POST', body: {} });
    say('Curiosidade gerada e publicada: ' + result.curiosity.title);
    await load();
  } catch (error) {
    say(error.message);
  } finally {
    generate.disabled = false;
    generate.textContent = '✦ Gerar curiosidade agora';
  }
};

load();
