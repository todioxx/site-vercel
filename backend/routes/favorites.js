import { currentUser } from '../lib/auth.js';
import { db } from '../lib/db.js';
import { json, method, readBody } from '../lib/http.js';

// Cada linha de favorites é a relação de uma pessoa com um livro:
// coração (is_favorite), estante (status) e progresso de leitura (current_page / page_count).
const STATUSES = ['quero_ler', 'lendo', 'lido', 'abandonado'];
const positiveInt = value => {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 && number <= 100000 ? number : null;
};

// Apaga a linha quando ela não guarda mais nada (nem favorito, nem status, nem progresso).
const removeIfEmpty = (sql, userId, bookId) => sql`DELETE FROM favorites
  WHERE user_id = ${userId} AND book_id = ${bookId}
    AND is_favorite = false AND status IS NULL AND current_page IS NULL`;

export default async function handler(req, res) {
  if (!method(req, res, ['GET', 'POST', 'PATCH'])) return;
  try {
    const user = await currentUser(req);
    if (!user) return json(res, 401, { message: 'Entre para acessar sua lista.' });
    const sql = db();

    if (req.method === 'GET') {
      const rows = await sql`SELECT book_id AS "bookId", is_favorite AS "isFavorite", status,
        current_page AS "currentPage", page_count AS "pageCount", updated_at AS "updatedAt"
        FROM favorites WHERE user_id = ${user.id}`;
      return json(res, 200, {
        favorites: rows.filter(row => row.isFavorite).map(row => row.bookId),
        shelf: rows.filter(row => row.status || row.currentPage)
      });
    }

    const body = await readBody(req);
    const bookId = body.bookId;
    if (typeof bookId !== 'string' || !bookId) return json(res, 400, { message: 'Livro inválido.' });

    // POST: alterna o coração, como antes.
    if (req.method === 'POST') {
      const existing = await sql`SELECT is_favorite FROM favorites WHERE user_id = ${user.id} AND book_id = ${bookId} LIMIT 1`;
      if (existing.length && existing[0].is_favorite) {
        await sql`UPDATE favorites SET is_favorite = false, updated_at = now() WHERE user_id = ${user.id} AND book_id = ${bookId}`;
        await removeIfEmpty(sql, user.id, bookId);
        return json(res, 200, { isFavorite: false });
      }
      if (existing.length) {
        await sql`UPDATE favorites SET is_favorite = true, updated_at = now() WHERE user_id = ${user.id} AND book_id = ${bookId}`;
        return json(res, 200, { isFavorite: true });
      }
      await sql`INSERT INTO favorites(user_id, book_id) SELECT ${user.id}, id FROM books WHERE id = ${bookId} ON CONFLICT DO NOTHING`;
      return json(res, 200, { isFavorite: true });
    }

    // PATCH: muda o status da estante e/ou salva o progresso de leitura.
    const setStatus = Object.prototype.hasOwnProperty.call(body, 'status');
    const status = setStatus && body.status ? String(body.status) : null;
    if (setStatus && status && !STATUSES.includes(status)) return json(res, 400, { message: 'Status de leitura inválido.' });
    const pageCount = body.pageCount === undefined ? null : positiveInt(body.pageCount);
    let currentPage = body.currentPage === undefined ? null : positiveInt(body.currentPage);
    if ((body.pageCount !== undefined && !pageCount) || (body.currentPage !== undefined && !currentPage))
      return json(res, 400, { message: 'Página inválida.' });
    if (!setStatus && !currentPage) return json(res, 400, { message: 'Nada para atualizar.' });
    if (currentPage && pageCount) currentPage = Math.min(currentPage, pageCount);

    // Abrir o livro no leitor coloca em "Lendo" quem ainda não tinha status ou estava em "Quero ler".
    const insertStatus = setStatus ? status : (currentPage ? 'lendo' : null);
    const rows = await sql`INSERT INTO favorites(user_id, book_id, is_favorite, status, current_page, page_count, updated_at)
      SELECT ${user.id}, id, false, ${insertStatus}, ${currentPage}, ${pageCount}, now()
      FROM books WHERE id = ${bookId} AND published = true
      ON CONFLICT (user_id, book_id) DO UPDATE SET
        status = CASE
          WHEN ${setStatus}::boolean THEN EXCLUDED.status
          WHEN EXCLUDED.current_page IS NOT NULL AND (favorites.status IS NULL OR favorites.status = 'quero_ler') THEN 'lendo'
          ELSE favorites.status END,
        current_page = COALESCE(EXCLUDED.current_page, favorites.current_page),
        page_count = COALESCE(EXCLUDED.page_count, favorites.page_count),
        updated_at = now()
      RETURNING book_id AS "bookId", is_favorite AS "isFavorite", status,
        current_page AS "currentPage", page_count AS "pageCount", updated_at AS "updatedAt"`;
    if (!rows.length) return json(res, 404, { message: 'Livro não encontrado.' });
    await removeIfEmpty(sql, user.id, bookId);
    return json(res, 200, { entry: rows[0] });
  } catch (error) {
    console.error(error);
    return json(res, 500, { message: 'Não foi possível atualizar sua lista.' });
  }
}
