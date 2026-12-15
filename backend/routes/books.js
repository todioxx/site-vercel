import { currentUser } from '../lib/auth.js';
import { db } from '../lib/db.js';
import { json, method } from '../lib/http.js';

export default async function handler(req, res) {
  if (!method(req, res, ['GET'])) return;
  try {
    const user = await currentUser(req);
    if (!user) return json(res, 401, { message: 'Entre para acessar o catálogo.' });

    // ?id=... devolve só um livro (usado pelo leitor de PDF).
    const id = String(req.query?.id || '').trim() || null;
    const sql = db();
    const books = await sql`SELECT
      b.id, b.title, b.author, b.description, b.year, b.genre, b.pages,
      b.cover_url AS "coverUrl",
      EXISTS (
        SELECT 1 FROM storage_assets a
        WHERE a.id=b.pdf_asset_id AND a.status='verified' AND a.deletion_started_at IS NULL
          AND a.provider IN ('github','backblaze','coritan') AND a.sha256 ~ '^[a-f0-9]{64}$' AND a.size_bytes > 0
      ) AS "canRead",
      b.created_at AS "createdAt",
      COALESCE(ra.rating_average, 0)::numeric(3,2) AS "ratingAverage",
      COALESCE(ra.rating_count, 0)::integer AS "ratingCount",
      COALESCE(ur.rating, 0)::integer AS "userRating"
      FROM books b
      LEFT JOIN (
        SELECT book_id, AVG(rating)::numeric(3,2) AS rating_average,
          COUNT(*)::integer AS rating_count
        FROM book_ratings
        GROUP BY book_id
      ) ra ON ra.book_id = b.id
      LEFT JOIN book_ratings ur ON ur.book_id = b.id AND ur.user_id = ${user.id}
      WHERE b.published = true AND (${id}::text IS NULL OR b.id = ${id})
      ORDER BY b.sort_order ASC, b.created_at DESC`;

    res.setHeader('Cache-Control','private, no-store');
    return json(res, 200, { books });
  } catch (error) {
    console.error(error);
    return json(res, 500, { message: 'Não foi possível carregar os livros.' });
  }
}
