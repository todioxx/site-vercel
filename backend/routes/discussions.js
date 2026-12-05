import { currentUser } from '../lib/auth.js';
import { db } from '../lib/db.js';
import { json, method, readBody } from '../lib/http.js';

const cleanText = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';

// Paginação por cursor (keyset): o cliente envia o id do último item recebido.
// Ids BIGSERIAL crescem na ordem de criação, então "id menor" = "mais antigo".
const PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 50;
const REPLY_PREVIEW = 5;
const likeCount = async (sql, discussionId) => {
  const [row] = await sql`SELECT COUNT(*)::integer AS total FROM discussion_likes WHERE discussion_id = ${discussionId}`;
  return row.total;
};
const positiveId = value => {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};
const pageSize = value => {
  const size = Number(value);
  return Number.isInteger(size) && size > 0 ? Math.min(size, MAX_PAGE_SIZE) : PAGE_SIZE;
};

export default async function handler(req, res) {
  try {
    const user = await currentUser(req);
    if (!user) return json(res, 401, { message: 'Entre na sua conta para participar das discussões.' });
    if (!method(req, res, ['GET', 'POST', 'PATCH', 'DELETE'])) return;
    const sql = db();

    if (req.method === 'GET') {
      const bookId = String(req.query?.bookId || '').trim();
      if (!bookId) return json(res, 400, { message: 'Livro inválido.' });
      const books = await sql`SELECT id, title, author FROM books WHERE id = ${bookId} AND published = true LIMIT 1`;
      if (!books.length) return json(res, 404, { message: 'Livro não encontrado.' });
      if (req.query?.countOnly === '1') {
        const [counts] = await sql`SELECT
          ((SELECT COUNT(*) FROM book_discussions WHERE book_id = ${bookId}) +
           (SELECT COUNT(*) FROM discussion_replies r JOIN book_discussions d ON d.id = r.discussion_id WHERE d.book_id = ${bookId}))::integer AS "messageCount"`;
        return json(res, 200, { messageCount: counts.messageCount });
      }

      const limit = pageSize(req.query?.limit);

      // Respostas mais antigas de uma conversa (botão "Ver respostas anteriores").
      if (req.query?.discussionId) {
        const discussionId = positiveId(req.query.discussionId);
        const beforeReply = positiveId(req.query.beforeReply);
        if (!discussionId) return json(res, 400, { message: 'Discussão inválida.' });
        const owner = await sql`SELECT id FROM book_discussions WHERE id = ${discussionId} AND book_id = ${bookId} LIMIT 1`;
        if (!owner.length) return json(res, 404, { message: 'Discussão não encontrada.' });
        const rows = await sql`SELECT
          r.id, r.body, ru.username AS author, r.created_at AS "createdAt",
          r.user_id = ${user.id} AS "isOwner", (ru.role = 'admin') AS "isAdmin"
          FROM discussion_replies r JOIN users ru ON ru.id = r.user_id
          WHERE r.discussion_id = ${discussionId}
            AND (${beforeReply}::bigint IS NULL OR r.id < ${beforeReply}::bigint)
          ORDER BY r.id DESC LIMIT ${limit + 1}`;
        const hasMore = rows.length > limit;
        return json(res, 200, { replies: rows.slice(0, limit).reverse(), hasMore });
      }

      // Página de conversas, da mais recente para a mais antiga.
      const before = positiveId(req.query?.before);
      const [total] = await sql`SELECT COUNT(*)::integer AS "totalCount" FROM book_discussions WHERE book_id = ${bookId}`;
      const rows = await sql`SELECT
        d.id, d.body, d.created_at AS "createdAt", d.updated_at AS "updatedAt",
        u.username AS author, u.id = ${user.id} AS "isOwner",
        (u.role = 'admin') AS "isAdmin",
        (SELECT COUNT(*)::integer FROM discussion_likes l WHERE l.discussion_id = d.id) AS "likeCount",
        EXISTS(SELECT 1 FROM discussion_likes l WHERE l.discussion_id = d.id AND l.user_id = ${user.id}) AS "likedByMe",
        (SELECT COUNT(*)::integer FROM discussion_replies r WHERE r.discussion_id = d.id) AS "replyCount",
        COALESCE((SELECT json_agg(json_build_object(
          'id', last.id, 'body', last.body, 'author', last.username,
          'createdAt', last.created_at, 'isOwner', last.user_id = ${user.id},
          'isAdmin', last.role = 'admin'
        ) ORDER BY last.id ASC)
        FROM (
          SELECT r.id, r.body, r.created_at, r.user_id, ru.username, ru.role
          FROM discussion_replies r JOIN users ru ON ru.id = r.user_id
          WHERE r.discussion_id = d.id
          ORDER BY r.id DESC LIMIT ${REPLY_PREVIEW}
        ) last), '[]'::json) AS replies
        FROM book_discussions d JOIN users u ON u.id = d.user_id
        WHERE d.book_id = ${bookId}
          AND (${before}::bigint IS NULL OR d.id < ${before}::bigint)
        ORDER BY d.id DESC LIMIT ${limit + 1}`;
      const hasMore = rows.length > limit;
      const discussions = rows.slice(0, limit);
      return json(res, 200, {
        book: books[0],
        discussions,
        totalCount: total.totalCount,
        nextCursor: hasMore ? discussions[discussions.length - 1].id : null
      });
    }

    if (req.method === 'POST') {
      const body = await readBody(req);
      const action = body.action;
      if (action === 'create') {
        const bookId = cleanText(body.bookId, 200);
        const content = cleanText(body.body, 5000);
        if (!bookId || !content) return json(res, 400, { message: 'Informe o texto da publicação.' });
        const rows = await sql`INSERT INTO book_discussions(book_id, user_id, body)
          SELECT id, ${user.id}, ${content} FROM books
          WHERE id = ${bookId} AND published = true RETURNING id`;
        if (!rows.length) return json(res, 404, { message: 'Livro não encontrado.' });
        return json(res, 201, { id: rows[0].id });
      }
      if (action === 'reply') {
        const discussionId = Number(body.discussionId);
        const content = cleanText(body.body, 3000);
        if (!Number.isSafeInteger(discussionId) || discussionId < 1 || !content)
          return json(res, 400, { message: 'Resposta inválida.' });
        const rows = await sql`INSERT INTO discussion_replies(discussion_id, user_id, body)
          SELECT d.id, ${user.id}, ${content} FROM book_discussions d
          JOIN books b ON b.id = d.book_id AND b.published = true
          WHERE d.id = ${discussionId}
          RETURNING id, body, created_at AS "createdAt"`;
        if (!rows.length) return json(res, 404, { message: 'Discussão não encontrada.' });
        const reply = { ...rows[0], author: user.username, isOwner: true, isAdmin: user.role === 'admin' };
        return json(res, 201, { id: reply.id, reply });
      }
      if (action === 'like') {
        const discussionId = Number(body.discussionId);
        if (!Number.isSafeInteger(discussionId) || discussionId < 1)
          return json(res, 400, { message: 'Discussão inválida.' });
        const existing = await sql`SELECT discussion_id FROM discussion_likes WHERE discussion_id = ${discussionId} AND user_id = ${user.id}`;
        if (existing.length) {
          await sql`DELETE FROM discussion_likes WHERE discussion_id = ${discussionId} AND user_id = ${user.id}`;
          return json(res, 200, { liked: false, likeCount: await likeCount(sql, discussionId) });
        }
        const inserted = await sql`INSERT INTO discussion_likes(discussion_id, user_id)
          SELECT d.id, ${user.id} FROM book_discussions d
          JOIN books b ON b.id = d.book_id AND b.published = true
          WHERE d.id = ${discussionId} ON CONFLICT DO NOTHING RETURNING discussion_id`;
        if (!inserted.length) return json(res, 404, { message: 'Discussão não encontrada.' });
        return json(res, 200, { liked: true, likeCount: await likeCount(sql, discussionId) });
      }
      return json(res, 400, { message: 'Ação inválida.' });
    }

    if (req.method === 'PATCH') {
      const body = await readBody(req);
      const target = body.target;
      const id = Number(body.id);
      const content = cleanText(body.body, target === 'reply' ? 3000 : 5000);
      if (!['post', 'reply'].includes(target) || !Number.isSafeInteger(id) || id < 1 || !content)
        return json(res, 400, { message: 'Edição inválida.' });
      const rows = target === 'reply'
        ? await sql`UPDATE discussion_replies SET body = ${content}, updated_at = now() WHERE id = ${id} AND (user_id = ${user.id} OR ${user.role} = 'admin') RETURNING id, body`
        : await sql`UPDATE book_discussions SET body = ${content}, updated_at = now() WHERE id = ${id} AND (user_id = ${user.id} OR ${user.role} = 'admin') RETURNING id, body`;
      if (!rows.length) return json(res, 404, { message: 'Publicação não encontrada ou sem permissão para editar.' });
      return json(res, 200, { updated: true, body: rows[0].body });
    }

    if (req.method === 'DELETE') {
      const body = await readBody(req);
      const target = body.target;
      const id = Number(body.id);
      if (!['post', 'reply'].includes(target) || !Number.isSafeInteger(id) || id < 1)
        return json(res, 400, { message: 'Item inválido.' });
      const rows = target === 'reply'
        ? await sql`DELETE FROM discussion_replies WHERE id = ${id} AND (user_id = ${user.id} OR ${user.role} = 'admin') RETURNING id`
        : await sql`DELETE FROM book_discussions WHERE id = ${id} AND (user_id = ${user.id} OR ${user.role} = 'admin') RETURNING id`;
      if (!rows.length) return json(res, 404, { message: 'Publicação não encontrada ou sem permissão para excluir.' });
      return json(res, 200, { deleted: true });
    }
  } catch (error) {
    console.error(error);
    return json(res, 500, { message: 'Não foi possível carregar ou atualizar as discussões.' });
  }
}
