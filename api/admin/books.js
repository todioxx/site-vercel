import { randomUUID } from 'node:crypto';
import { currentUser } from '../../lib/auth.js';
import { db } from '../../lib/db.js';
import { json, method, readBody } from '../../lib/http.js';

const fields = body => ({
  id: String(body.id || '').trim(),
  title: String(body.title || '').trim(),
  author: String(body.author || '').trim(),
  description: String(body.description || '').trim(),
  year: String(body.year || '').trim(),
  genre: String(body.genre || 'Outros').trim(),
  pages: String(body.pages || '').trim(),
  coverUrl: String(body.coverUrl || '').trim(),
  downloadUrl: String(body.downloadUrl || '').trim(),
  sortOrder: Number.isInteger(Number(body.sortOrder)) ? Number(body.sortOrder) : 0,
  published: body.published !== false
});
const validUrl = value => !value || /^https:\/\//i.test(value);

export default async function handler(req, res) {
  if (!method(req, res, ['GET', 'POST', 'PATCH', 'DELETE'])) return;
  try {
    const user = await currentUser(req);
    if (!user || user.role !== 'admin') return json(res, 403, { message: 'Acesso restrito ao administrador.' });
    const sql = db();

    if (req.method === 'GET') {
      const books = await sql`SELECT id,title,author,description,year,genre,pages,cover_url AS "coverUrl",download_url AS "downloadUrl",sort_order AS "sortOrder",published,created_at AS "createdAt" FROM books ORDER BY sort_order ASC,created_at DESC`;
      return json(res, 200, { books });
    }

    const body = await readBody(req);
    if (req.method === 'DELETE') {
      const id = String(body.id || '').trim();
      if (!id) return json(res, 400, { message: 'ID do livro não informado.' });
      const result = await sql`DELETE FROM books WHERE id=${id} RETURNING id`;
      if (!result.length) return json(res, 404, { message: 'Livro não encontrado.' });
      return json(res, 200, { ok: true });
    }

    const b = fields(body);
    if (!b.title || !b.author) return json(res, 400, { message: 'Preencha título e autor.' });
    if (!validUrl(b.coverUrl) || !validUrl(b.downloadUrl)) return json(res, 400, { message: 'Use links HTTPS para capa e arquivo.' });

    if (req.method === 'POST') {
      const id = b.id || randomUUID();
      await sql`INSERT INTO books (id,title,author,description,year,genre,pages,cover_url,download_url,sort_order,published)
        VALUES (${id},${b.title},${b.author},${b.description},${b.year},${b.genre},${b.pages},${b.coverUrl || null},${b.downloadUrl || null},${b.sortOrder},${b.published})`;
      return json(res, 201, { ok: true, id });
    }

    if (!b.id) return json(res, 400, { message: 'ID do livro não informado.' });
    const updated = await sql`UPDATE books SET title=${b.title},author=${b.author},description=${b.description},year=${b.year},genre=${b.genre},pages=${b.pages},cover_url=${b.coverUrl || null},download_url=${b.downloadUrl || null},sort_order=${b.sortOrder},published=${b.published} WHERE id=${b.id} RETURNING id`;
    if (!updated.length) return json(res, 404, { message: 'Livro não encontrado.' });
    return json(res, 200, { ok: true });
  } catch (error) {
    console.error(error);
    return json(res, 500, { message: 'Não foi possível gerenciar os livros.' });
  }
}
