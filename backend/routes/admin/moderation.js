import { currentUser } from '../../lib/auth.js';
import { db } from '../../lib/db.js';
import { json, method, readBody } from '../../lib/http.js';

const FEED_PAGE_SIZE = 30;
const positiveId = value => {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};
// Cursor do feed: "data completa|tipo|id" da última mensagem recebida.
const parseCursor = value => {
  const [at, kind, id] = String(value || '').split('|');
  if (!at || !['post', 'reply'].includes(kind) || !positiveId(id) || Number.isNaN(Date.parse(at))) return null;
  return { at, kind, id: positiveId(id) };
};

export default async function handler(req, res) {
  if (!method(req, res, ['GET', 'POST'])) return;
  try {
    const admin = await currentUser(req);
    if (!admin || admin.role !== 'admin') return json(res, 403, { message: 'Acesso restrito ao administrador.' });
    const sql = db();

    if (req.method === 'GET') {
      const view = String(req.query?.view || 'reports');

      // Número de mensagens com denúncia aberta (selo no menu do painel).
      if (view === 'count') {
        const [row] = await sql`SELECT COUNT(DISTINCT (target, target_id))::integer AS "openReports"
          FROM discussion_reports WHERE status = 'open'`;
        return json(res, 200, row);
      }

      // Fila de denúncias abertas, agrupadas por mensagem (mais antigas primeiro).
      if (view === 'reports') {
        const reports = await sql`WITH grouped AS (
            SELECT r.target, r.target_id,
              MIN(r.created_at) AS first_reported_at,
              COUNT(*)::integer AS report_count,
              (array_agg(r.body_snapshot ORDER BY r.created_at))[1] AS reported_body,
              (array_agg(r.author_username ORDER BY r.created_at))[1] AS author,
              (array_agg(r.book_id ORDER BY r.created_at))[1] AS book_id,
              (array_agg(r.discussion_id ORDER BY r.created_at))[1] AS discussion_id,
              (array_agg(r.room ORDER BY r.created_at))[1] AS room,
              json_agg(json_build_object(
                'id', r.id, 'reason', r.reason, 'details', r.details,
                'reporter', COALESCE(ru.username, 'conta removida'), 'createdAt', r.created_at
              ) ORDER BY r.created_at) AS reports
            FROM discussion_reports r LEFT JOIN users ru ON ru.id = r.reporter_id
            WHERE r.status = 'open'
            GROUP BY r.target, r.target_id
          )
          SELECT g.target, g.target_id AS "targetId", g.first_reported_at AS "firstReportedAt",
            g.report_count AS "reportCount", g.reported_body AS "reportedBody", g.author,
            g.discussion_id AS "discussionId", g.reports, g.room,
            b.id AS "bookId", b.title AS "bookTitle",
            CASE WHEN g.target = 'post' THEN d.body ELSE rp.body END AS "currentBody",
            (CASE WHEN g.target = 'post' THEN d.id ELSE rp.id END) IS NOT NULL AS "exists"
          FROM grouped g
          LEFT JOIN books b ON b.id = g.book_id
          LEFT JOIN book_discussions d ON g.target = 'post' AND d.id = g.target_id
          LEFT JOIN discussion_replies rp ON g.target = 'reply' AND rp.id = g.target_id
          ORDER BY g.report_count DESC, g.first_reported_at ASC
          LIMIT 100`;
        return json(res, 200, { reports });
      }

      // Feed com as mensagens mais recentes de todos os livros.
      if (view === 'feed') {
        const cursor = parseCursor(req.query?.before);
        const rows = await sql`WITH items AS (
            SELECT 'post' AS kind, d.id, d.id AS discussion_id, d.body, d.created_at, d.user_id, d.book_id
            FROM book_discussions d
            UNION ALL
            SELECT 'reply' AS kind, r.id, r.discussion_id, r.body, r.created_at, r.user_id, d.book_id
            FROM discussion_replies r JOIN book_discussions d ON d.id = r.discussion_id
          )
          SELECT i.kind AS target, i.id, i.discussion_id AS "discussionId", i.body,
            i.created_at AS "createdAt", i.created_at::text AS "cursorAt",
            u.username AS author, b.id AS "bookId", b.title AS "bookTitle",
            (SELECT COUNT(*)::integer FROM discussion_reports r
              WHERE r.status = 'open' AND r.target = i.kind AND r.target_id = i.id) AS "openReports"
          FROM items i JOIN users u ON u.id = i.user_id JOIN books b ON b.id = i.book_id
          WHERE (${cursor?.at ?? null}::timestamptz IS NULL
            OR (i.created_at, i.kind, i.id) < (${cursor?.at ?? null}::timestamptz, ${cursor?.kind ?? null}::text, ${cursor?.id ?? null}::bigint))
          ORDER BY i.created_at DESC, i.kind DESC, i.id DESC
          LIMIT ${FEED_PAGE_SIZE + 1}`;
        const hasMore = rows.length > FEED_PAGE_SIZE;
        const messages = rows.slice(0, FEED_PAGE_SIZE);
        const last = messages[messages.length - 1];
        return json(res, 200, {
          messages: messages.map(({ cursorAt, ...message }) => message),
          nextCursor: hasMore ? last.cursorAt + '|' + last.target + '|' + last.id : null
        });
      }

      return json(res, 400, { message: 'Visualização inválida.' });
    }

    const body = await readBody(req);
    const target = body.target;
    const targetId = positiveId(body.targetId);
    if (!['post', 'reply', 'world_chat'].includes(target) || !targetId) return json(res, 400, { message: 'Mensagem inválida.' });

    // Manter a mensagem: arquiva as denúncias abertas sobre ela.
    if (body.action === 'dismiss') {
      const rows = await sql`UPDATE discussion_reports
        SET status = 'dismissed', resolved_by = ${admin.id}, resolved_at = now()
        WHERE target = ${target} AND target_id = ${targetId} AND status = 'open' RETURNING id`;
      return json(res, 200, { dismissed: rows.length });
    }

    // Remover a mensagem: fecha as denúncias e apaga o conteúdo.
    // Ao apagar uma conversa, as respostas dela também somem (ON DELETE CASCADE),
    // então as denúncias abertas dessas respostas também são fechadas.
    // O chat ao vivo não fica salvo: não há o que apagar, só arquivar.
    if (body.action === 'remove' && target === 'world_chat') return json(res, 400, { message: 'Mensagens do chat ao vivo não ficam salvas.' });
    if (body.action === 'remove') {
      await sql`UPDATE discussion_reports
        SET status = 'resolved', resolved_by = ${admin.id}, resolved_at = now()
        WHERE status = 'open' AND (
          (target = ${target} AND target_id = ${targetId})
          OR (${target}::text = 'post' AND target = 'reply' AND discussion_id = ${targetId})
        )`;
      const deleted = target === 'reply'
        ? await sql`DELETE FROM discussion_replies WHERE id = ${targetId} RETURNING id`
        : await sql`DELETE FROM book_discussions WHERE id = ${targetId} RETURNING id`;
      return json(res, 200, { removed: deleted.length > 0 });
    }

    return json(res, 400, { message: 'Ação inválida.' });
  } catch (error) {
    console.error(error);
    return json(res, 500, { message: 'Não foi possível carregar ou atualizar a moderação.' });
  }
}
