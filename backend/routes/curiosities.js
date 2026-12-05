import { currentUser } from '../lib/auth.js';
import { db } from '../lib/db.js';
import { json, method, readBody } from '../lib/http.js';

const clean = value => String(value ?? '').trim();
const allowedCategories = new Set(['Literatura', 'Autor', 'História', 'Adaptação']);

function normalizeSources(items) {
  if (!Array.isArray(items)) return [];
  const seen = new Set();
  const sources = [];
  for (const item of items.slice(0, 4)) {
    const title = clean(item?.title);
    const url = clean(item?.url);
    if (!title || !/^https:\/\//i.test(url)) continue;
    try {
      const parsed = new URL(url);
      if (!['https:'].includes(parsed.protocol) || !parsed.hostname.includes('.')) continue;
      const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
      if (seen.has(host)) continue;
      seen.add(host);
      sources.push({ title: title.slice(0, 180), url: parsed.toString() });
    } catch {}
  }
  return sources;
}

export default async function handler(req, res) {
  if (!method(req, res, ['GET', 'POST', 'PATCH'])) return;
  try {
    const user = await currentUser(req);
    if (!user) return json(res, 401, { message: 'Entre para acessar as curiosidades.' });
    const sql = db();

    if (req.method === 'GET') {
      if (req.query?.admin === '1') {
        if (user.role !== 'admin') return json(res, 403, { message: 'Acesso restrito ao administrador.' });
        const curiosities = await sql`SELECT c.id, c.book_id AS "bookId", b.title AS "bookTitle",
          b.author AS "bookAuthor", c.title, c.body, c.category, c.source_title AS "sourceTitle",
          c.source_url AS "sourceUrl", c.sources, c.status, c.created_at AS "createdAt",
          c.published_at AS "publishedAt"
          FROM book_curiosities c JOIN books b ON b.id = c.book_id
          ORDER BY CASE c.status WHEN 'pending' THEN 0 WHEN 'published' THEN 1 ELSE 2 END,
            c.created_at DESC LIMIT 100`;
        return json(res, 200, { curiosities });
      }
      const exclude = Number(req.query?.exclude || 0);
      const rows = req.query?.next === '1'
        ? await sql`SELECT c.id, c.book_id AS "bookId", b.title AS "bookTitle",
            b.author AS "bookAuthor", c.title, c.body, c.category, c.sources,
            c.published_at AS "publishedAt"
            FROM book_curiosities c JOIN books b ON b.id = c.book_id
            WHERE c.status = 'published' AND c.id <> ${Number.isSafeInteger(exclude) && exclude > 0 ? exclude : 0}
            ORDER BY random() LIMIT 1`
        : await sql`SELECT c.id, c.book_id AS "bookId", b.title AS "bookTitle",
            b.author AS "bookAuthor", c.title, c.body, c.category, c.sources,
            c.published_at AS "publishedAt"
            FROM book_curiosities c JOIN books b ON b.id = c.book_id
            WHERE c.status = 'published'
            ORDER BY c.published_at DESC, c.id DESC LIMIT 1`;
      return json(res, 200, { curiosity: rows[0] || null });
    }

    if (user.role !== 'admin') return json(res, 403, { message: 'Acesso restrito ao administrador.' });

    if (req.method === 'POST') {
      const body = await readBody(req);
      const bookId = clean(body.bookId);
      const title = clean(body.title);
      const content = clean(body.body);
      const category = allowedCategories.has(clean(body.category)) ? clean(body.category) : 'Literatura';
      const sources = normalizeSources(body.sources);
      const wordCount = content.split(/\s+/).filter(Boolean).length;

      if (!bookId || title.length < 8 || title.length > 180 || content.length < 40 || content.length > 900) {
        return json(res, 400, { message: 'Preencha o livro, um título (8 a 180 caracteres) e o texto (40 a 900 caracteres).' });
      }
      if (wordCount < 40 || wordCount > 110) {
        return json(res, 400, { message: 'O texto da curiosidade deve ter entre 40 e 110 palavras.' });
      }
      if (sources.length < 2) {
        return json(res, 400, { message: 'Informe pelo menos duas fontes HTTPS de domínios diferentes.' });
      }
      const books = await sql`SELECT id, title, author FROM books WHERE id = ${bookId} AND published = true LIMIT 1`;
      if (!books.length) return json(res, 400, { message: 'O livro selecionado não existe ou não está publicado no catálogo.' });

      const firstSource = sources[0];
      const rows = await sql`INSERT INTO book_curiosities
        (book_id, title, body, category, source_title, source_url, sources, status)
        VALUES (${bookId}, ${title}, ${content}, ${category}, ${firstSource.title},
          ${firstSource.url}, ${JSON.stringify(sources)}::jsonb, 'pending')
        RETURNING id, book_id AS "bookId", title, body, category, sources,
          status, created_at AS "createdAt"`;
      return json(res, 201, { ok: true, curiosity: { ...rows[0], bookTitle: books[0].title, bookAuthor: books[0].author } });
    }

    const body = await readBody(req);
    const id = Number(body.id);
    if (!Number.isSafeInteger(id) || id <= 0) return json(res, 400, { message: 'Curiosidade inválida.' });
    if (body.action === 'publish') {
      const updated = await sql`UPDATE book_curiosities SET status = 'published',
        published_at = now(), reviewed_by = ${user.id}, reviewed_at = now()
        WHERE id = ${id} AND status = 'pending' RETURNING id`;
      if (!updated.length) return json(res, 404, { message: 'Curiosidade pendente não encontrada.' });
      return json(res, 200, { ok: true });
    }
    if (body.action === 'hide') {
      const updated = await sql`UPDATE book_curiosities SET status = 'rejected',
        reviewed_by = ${user.id}, reviewed_at = now()
        WHERE id = ${id} AND status IN ('pending', 'published') RETURNING id`;
      if (!updated.length) return json(res, 404, { message: 'Curiosidade não encontrada ou já ocultada.' });
      return json(res, 200, { ok: true });
    }
    return json(res, 400, { message: 'Ação inválida.' });
  } catch (error) {
    console.error('Curiosities API error', error);
    return json(res, 500, { message: error.message || 'Não foi possível processar as curiosidades.' });
  }
}
