import { randomUUID } from 'node:crypto';
import { currentUser } from '../../lib/auth.js';
import { json, method, readBody } from '../../lib/http.js';

const MAX_BYTES = 2.5 * 1024 * 1024;
const TYPES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif'
};

export default async function handler(req, res) {
  if (!method(req, res, ['POST'])) return;
  try {
    const user = await currentUser(req);
    if (!user || user.role !== 'admin') return json(res, 403, { message: 'Acesso restrito ao administrador.' });

    const token = process.env.GITHUB_TOKEN;
    const repository = process.env.GITHUB_REPOSITORY || 'todioxx/site-vercel';
    const branch = process.env.GITHUB_BRANCH || 'main';
    if (!token) return json(res, 503, { message: 'Configure GITHUB_TOKEN nas variáveis de ambiente da Vercel.' });

    const body = await readBody(req);
    const mimeType = String(body.mimeType || '').toLowerCase();
    const extension = TYPES[mimeType];
    const encoded = String(body.contentBase64 || '').replace(/^data:[^,]+,/, '');
    if (!extension || !encoded) return json(res, 400, { message: 'Envie uma imagem JPG, PNG, WEBP ou GIF válida.' });
    if (encoded.length > Math.ceil(MAX_BYTES * 4 / 3) + 8) return json(res, 413, { message: 'A capa deve ter no máximo 2,5 MB.' });

    const buffer = Buffer.from(encoded, 'base64');
    if (!buffer.length || buffer.length > MAX_BYTES) return json(res, 413, { message: 'A capa deve ter no máximo 2,5 MB.' });
    const canonicalBase64 = buffer.toString('base64').replace(/=+$/, '');
    if (canonicalBase64 !== encoded.replace(/=+$/, '')) return json(res, 400, { message: 'Arquivo de imagem inválido.' });

    const signatureOk =
      (mimeType === 'image/jpeg' && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) ||
      (mimeType === 'image/png' && buffer.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) ||
      (mimeType === 'image/webp' && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') ||
      (mimeType === 'image/gif' && /^GIF8[79]a$/.test(buffer.toString('ascii', 0, 6)));
    if (!signatureOk) return json(res, 400, { message: 'O conteúdo do arquivo não corresponde ao formato informado.' });

    const filename = randomUUID() + '.' + extension;
    const path = 'backend/storage/book-covers/' + filename;
    const response = await fetch('https://api.github.com/repos/' + repository + '/contents/' + path, {
      method: 'PUT',
      headers: {
        Authorization: 'Bearer ' + token,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        message: 'Adicionar capa de livro',
        content: buffer.toString('base64'),
        branch
      })
    });
    if (!response.ok) {
      const details = await response.json().catch(() => ({}));
      console.error('GitHub cover upload failed:', response.status, details.message || 'API error');
      return json(res, 502, { message: 'O GitHub não aceitou o envio da capa. Confira as permissões do token e tente novamente.' });
    }

    return json(res, 201, {
      ok: true,
      path,
      url: 'https://raw.githubusercontent.com/' + repository + '/' + encodeURIComponent(branch) + '/' + path
    });
  } catch (error) {
    console.error('Book cover upload error:', error);
    return json(res, 500, { message: 'Não foi possível enviar a capa ao GitHub.' });
  }
}
