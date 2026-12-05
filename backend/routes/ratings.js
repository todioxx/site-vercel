import { currentUser } from '../lib/auth.js';
import { db } from '../lib/db.js';
import { json, method, readBody } from '../lib/http.js';

export default async function handler(req, res) {
  if (!method(req, res, ['POST'])) return;
  try {
    const user = await currentUser(req);
    if (!user) return json(res, 401, { message: 'Entre para avaliar um livro.' });

    const { bookId, rating } = await readBody(req);
    if (typeof bookId !== 'string' || !bookId.trim()) {
      return json(res, 400, { message: 'Livro inválido.' });
    }
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return json(res, 400, { message: 'A avaliação deve ser de 1 a 5 estrelas.' });
    }

    const sql = db();
    const saved = await sql`INSERT INTO book_ratings(book_id, user_id, rating)
      SELECT id, ${user.id}, ${rating}
      FROM books
      WHERE id = ${bookId} AND published = true
      ON CONFLICT (book_id, user_id)
      DO UPDATE SET rating = EXCLUDED.rating, updated_at = now()
      RETURNING rating`;

    if (!saved.length) return json(res, 404, { message: 'Livro não encontrado.' });

    const [stats] = await sql`SELECT
      COALESCE(AVG(rating), 0)::numeric(3,2) AS "ratingAverage",
      COUNT(*)::integer AS "ratingCount"
      FROM book_ratings
      WHERE book_id = ${bookId}`;

    return json(res, 200, {
      userRating: saved[0].rating,
      ratingAverage: Number(stats.ratingAverage),
      ratingCount: stats.ratingCount
    });
  } catch (error) {
    console.error(error);
    return json(res, 500, { message: 'Não foi possível salvar sua avaliação.' });
  }
}
