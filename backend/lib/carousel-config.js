import { DEFAULT_CAROUSEL } from '../../frontend/editorial-config.js';

const ids = new Set(DEFAULT_CAROUSEL.slides.map(s => s.id));
function field(value, max, label, required = false) {
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) {
    throw new Error('Confira o campo '+label+' (máximo de '+max+' caracteres).');
  }
  return value.trim();
}
function image(value) {
  const url = field(value, 2048, 'imagem');
  if (!url) return '';
  if (url.startsWith('/') && !url.startsWith('//') && !/[\s\\]/.test(url)) return url;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' && !parsed.username && !parsed.password) return parsed.href;
  } catch {}
  throw new Error('Use um endereço HTTPS ou um caminho de imagem do próprio site.');
}

export function validateCarousel(input) {
  if (!input || !Array.isArray(input.slides) || input.slides.length !== ids.size ||
      !Array.isArray(input.authors) || input.authors.length > 40) {
    throw new Error('Informe as três páginas e até 40 autores.');
  }
  const seen = new Set();
  const slides = input.slides.map(s => {
    if (!s || !ids.has(s.id) || seen.has(s.id) || typeof s.enabled !== 'boolean') {
      throw new Error('Configuração de páginas inválida.');
    }
    seen.add(s.id);
    return {
      id:s.id, enabled:s.enabled, title:field(s.title,100,'título',true),
      description:field(s.description,320,'descrição'), preview:field(s.preview,60,'nome da página',true),
      background:image(s.background), button:field(s.button,60,'botão',true)
    };
  });
  if(!slides.some(s => s.enabled)) throw new Error('Mantenha pelo menos uma página ativa.');
  const names = new Set();
  const authors = input.authors.map(a => {
    if (!a || typeof a !== 'object') throw new Error('Autor inválido.');
    const name = field(a.name,120,'nome do autor',true);
    const key = name.toLocaleLowerCase('pt-BR');
    if (names.has(key)) throw new Error('O autor '+name+' está duplicado.');
    names.add(key);
    return {name, photo:image(a.photo), country:field(a.country,100,'país'), years:field(a.years,80,'período'),
      genre:field(a.genre,100,'gênero'), bio:field(a.bio,1800,'biografia')};
  });
  return {slides, authors};
}
