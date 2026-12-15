import { currentUser } from '../lib/auth.js';
import { db } from '../lib/db.js';
import { json, method } from '../lib/http.js';

export default async function handler(req, res) {
  if (!method(req, res, ['GET'])) return;
  try {
    const user = await currentUser(req);
    if (!user) return json(res, 401, { message: 'Entre para acessar o catálogo.' });

    const id = String(req.query?.id || '').trim() || null;
    const sql = db();
    const books = await sql`SELECT
      b.id, b.title, b.author, b.description, b.year, b.genre, b.pages,
      b.cover_url AS "coverUrl",
      EXISTS (
        SELECT 1 FROM storage_assets asset WHERE asset.id=b.pdf_asset_id
        AND asset.provider='coritan' AND asset.bucket='configured-pdf-bucket'
        AND asset.status='verified' AND asset.deletion_started_at IS NULL
      ) AS "protectedPdf",
      CASE WHEN EXISTS (
        SELECT 1 FROM storage_assets a
        WHERE a.id=b.pdf_asset_id AND a.status='verified' AND a.deletion_started_at IS NULL
      ) THEN '/api/book-download?id=' || b.id
      ELSE CASE WHEN b.download_url LIKE 'https://s3.iad.coritan.com:7337/%'
        THEN NULL ELSE b.download_url END
      END AS "downloadUrl",
      CASE WHEN EXISTS (
        SELECT 1 FROM storage_assets a WHERE a.id=b.pdf_asset_id
        AND a.status='verified' AND a.deletion_started_at IS NULL
      ) THEN '/api/book-download?id=' || b.id END AS "stableDownloadUrl",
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

    for (const book of books) {
      if (book.protectedPdf) book.downloadUrl = '/api/book-download?id=' + encodeURIComponent(book.id);
    }
    res.setHeader('Cache-Control','private, no-store');
    return json(res, 200, { books });
  } catch (error) {
    console.error(error);
    return json(res, 500, { message: 'Não foi possível carregar os livros.' });
  }
}
