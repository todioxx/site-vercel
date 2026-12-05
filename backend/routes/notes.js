import { currentUser } from '../lib/auth.js';
import { db } from '../lib/db.js';
import { json, method, readBody } from '../lib/http.js';
import { allow } from '../lib/rate-limit.js';

// Anotações particulares: todas as consultas filtram por user_id da sessão,
// então ninguém (nem administrador) lê ou altera a anotação de outra pessoa.
const cleanText = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const positiveId = value => {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};
const pageNumber = value => {
  if (value === null || value === undefined || value === '') return null;
  const page = Number(value);
  return Number.isInteger(page) && page > 0 && page <= 100000 ? page : undefined;
};

export default async function handler(req, res) {
  if (!method(req, res, ['GET', 'POST', 'PATCH', 'DELETE'])) return;
  try {
    const user = await currentUser(req);
    if (!user) return json(res, 401, { message: 'Entre para ver suas anotações.' });
    const sql = db();

    if (req.method === 'GET') {
      const bookId = String(req.query?.bookId || '').trim();
      if (!bookId) return json(res, 400, { message: 'Livro inválido.' });
      if (req.query?.countOnly === '1') {
        const [row] = await sql`SELECT COUNT(*)::integer AS "noteCount" FROM book_notes WHERE user_id = ${user.id} AND book_id = ${bookId}`;
        return json(res, 200, row);
      }
      const notes = await sql`SELECT id, page, body, created_at AS "createdAt", updated_at AS "updatedAt"
        FROM book_notes WHERE user_id = ${user.id} AND book_id = ${bookId}
        ORDER BY page ASC NULLS FIRST, id ASC`;
      return json(res, 200, { notes });
    }

    const body = await readBody(req);

    if (req.method === 'POST') {
      const bookId = cleanText(body.bookId, 200);
      const content = cleanText(body.body, 5000);
      const page = pageNumber(body.page);
      if (!bookId || !content) return json(res, 400, { message: 'Escreva o texto da anotação.' });
      if (page === undefined) return json(res, 400, { message: 'Página inválida.' });
      if (!await allow(sql, res, 'noteCreate', user.id)) return;
      const rows = await sql`INSERT INTO book_notes(user_id, book_id, page, body)
        SELECT ${user.id}, id, ${page}, ${content} FROM books WHERE id = ${bookId} AND published = true
        RETURNING id, page, body, created_at AS "createdAt", updated_at AS "updatedAt"`;
      if (!rows.length) return json(res, 404, { message: 'Livro não encontrado.' });
      return json(res, 201, { note: rows[0] });
    }

    const id = positiveId(body.id);
    if (!id) return json(res, 400, { message: 'Anotação inválida.' });

    if (req.method === 'PATCH') {
      const content = cleanText(body.body, 5000);
      if (!content) return json(res, 400, { message: 'Escreva o texto da anotação.' });
      const rows = await sql`UPDATE book_notes SET body = ${content}, updated_at = now()
        WHERE id = ${id} AND user_id = ${user.id}
        RETURNING id, page, body, created_at AS "createdAt", updated_at AS "updatedAt"`;
      if (!rows.length) return json(res, 404, { message: 'Anotação não encontrada.' });
      return json(res, 200, { note: rows[0] });
    }

    const rows = await sql`DELETE FROM book_notes WHERE id = ${id} AND user_id = ${user.id} RETURNING id`;
    if (!rows.length) return json(res, 404, { message: 'Anotação não encontrada.' });
    return json(res, 200, { deleted: true });
  } catch (error) {
    console.error(error);
    return json(res, 500, { message: 'Não foi possível carregar ou salvar suas anotações.' });
  }
}
