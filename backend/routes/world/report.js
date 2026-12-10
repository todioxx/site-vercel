// POST /api/world/report → denuncia uma mensagem do chat ao vivo.
// Corpo: { message: { room, id, uid, name, text, at, sig }, reason, details }
//
// O chat não fica salvo no banco. Para a denúncia não ser inventada, a sala
// assina cada mensagem com a chave secreta e a API confere essa assinatura
// antes de gravar a cópia do texto na fila de moderação.
import { currentUser } from '../../lib/auth.js';
import { db } from '../../lib/db.js';
import { json, method, readBody } from '../../lib/http.js';
import { allow } from '../../lib/rate-limit.js';
import { verifyChatMessage } from '../../lib/world-token.js';

const REASONS = ['spoiler', 'ofensivo', 'spam', 'outro'];
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function createWorldReportHandler({ currentUserFn = currentUser, dbFn = db, allowFn = allow, env = process.env, now = Date.now } = {}) {
  return async function handler(req, res) {
    if (!method(req, res, ['POST'])) return;
    try {
      const user = await currentUserFn(req);
      if (!user) return json(res, 401, { message: 'Entre para continuar.' });
      const body = await readBody(req);
      const message = body.message;
      const reason = String(body.reason || '');
      const details = typeof body.details === 'string' ? body.details.trim().slice(0, 500) : '';
      if (!REASONS.includes(reason)) return json(res, 400, { message: 'Escolha o motivo da denúncia.' });
      if (!message || !Number.isSafeInteger(message.id) || message.id < 1 || typeof message.text !== 'string'
        || typeof message.uid !== 'string' || typeof message.name !== 'string' || typeof message.room !== 'string'
        || !Number.isFinite(message.at)) {
        return json(res, 400, { message: 'Mensagem inválida.' });
      }
      if (!env.WORLD_TOKEN_SECRET || !await verifyChatMessage(env.WORLD_TOKEN_SECRET, message)) {
        return json(res, 400, { message: 'Não foi possível confirmar esta mensagem.' });
      }
      if (now() - message.at > MAX_AGE_MS) return json(res, 400, { message: 'Esta mensagem é antiga demais para denunciar.' });
      if (message.uid === String(user.id)) return json(res, 400, { message: 'Você não pode denunciar a própria mensagem.' });

      const sql = dbFn();
      if (!await allowFn(sql, res, 'worldReport', user.id)) return;
      await sql`INSERT INTO discussion_reports
        (target, target_id, reporter_id, reason, details, body_snapshot, author_username, room)
        VALUES ('world_chat', ${message.id}, ${user.id}, ${reason}, ${details}, ${message.text}, ${message.name}, ${message.room})
        ON CONFLICT (target, target_id, reporter_id) WHERE status = 'open' DO NOTHING`;
      return json(res, 201, { reported: true });
    } catch (error) {
      console.error(error);
      return json(res, 500, { message: 'Não foi possível enviar a denúncia.' });
    }
  };
}

export default createWorldReportHandler();
