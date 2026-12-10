// Peças e cores do avatar do Clube do Livro.
// Usado pelo navegador (criador e desenho), pela API (validação) e pelo
// servidor de salas. Sem dependências, para rodar nos três lugares.
// Paleta própria do Todiox: cores escolhidas para o site, não copiadas de jogos.

export const AVATAR_VERSION = 1;

export const AVATAR_PARTS = {
  body: { label: 'Corpo', options: ['Estreito', 'Médio', 'Largo'] },
  skin: { label: 'Tom de pele', options: ['#f6d7c3', '#e8b796', '#c98e66', '#a86b45', '#7c4a2d', '#4f2e1c'] },
  hair: { label: 'Cabelo', options: ['Curto', 'Longo', 'Cacheado', 'Coque', 'Raspado', 'Franja'] },
  hairColor: { label: 'Cor do cabelo', options: ['#1f1a1c', '#5a3825', '#9a6236', '#d9b26a', '#b8463a', '#8b8fa8'] },
  top: { label: 'Blusa', options: ['#6c5ce7', '#2e86ab', '#3fa36b', '#e0a32e', '#d1495b', '#ece8df', '#33313b', '#e27fae'] },
  bottom: { label: 'Calça ou saia', options: ['#2b3a55', '#4a4e57', '#7a5a3a', '#1f1f24', '#5f7f5a', '#8a3b4a'] },
  acc: { label: 'Acessório', options: ['Nenhum', 'Óculos', 'Chapéu', 'Cachecol'] }
};

export const AVATAR_KEYS = Object.keys(AVATAR_PARTS);

export const DEFAULT_AVATAR = { v: AVATAR_VERSION, body: 1, skin: 1, hair: 0, hairColor: 1, top: 0, bottom: 0, acc: 0 };

// Aceita só números inteiros dentro das opções conhecidas.
// Retorna o avatar limpo, ou null se algo estiver fora do esperado.
export function cleanAvatar(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const avatar = { v: AVATAR_VERSION };
  for (const key of AVATAR_KEYS) {
    const value = input[key];
    if (!Number.isInteger(value) || value < 0 || value >= AVATAR_PARTS[key].options.length) return null;
    avatar[key] = value;
  }
  return avatar;
}

export function randomAvatar(random = Math.random) {
  const avatar = { v: AVATAR_VERSION };
  for (const key of AVATAR_KEYS) avatar[key] = Math.floor(random() * AVATAR_PARTS[key].options.length);
  return avatar;
}
