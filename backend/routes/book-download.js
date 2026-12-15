import { currentUser } from '../lib/auth.js';
import { json, method } from '../lib/http.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (!method(req, res, ['GET'])) return;
  try {
    if (!await currentUser(req)) return json(res, 401, { message: 'Entre para acessar o livro.' });
    return json(res, 403, { code: 'downloads_disabled', message: 'Abra o livro pelo leitor online do catálogo.' });
  } catch {
    return json(res, 503, { message: 'Não foi possível verificar sua sessão.' });
  }
}
