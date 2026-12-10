// GET /api/avatar  → avatar do Clube do Livro de quem está logado (ou null)
// PUT /api/avatar  → salva o avatar { avatar: { body, skin, hair, ... } }
import { currentUser } from '../lib/auth.js';
import { db } from '../lib/db.js';
import { json, method, readBody } from '../lib/http.js';
import { allow } from '../lib/rate-limit.js';
import { AVATAR_VERSION, cleanAvatar } from '../../frontend/clube/avatar-data.js';

export async function readAvatar(sql, userId) {
  const [row] = await sql`SELECT config FROM user_avatars WHERE user_id = ${userId} LIMIT 1`;
  return row ? cleanAvatar(row.config) : null;
}

export function createAvatarHandler({ currentUserFn = currentUser, dbFn = db, allowFn = allow } = {}) {
  return async function handler(req, res) {
    if (!method(req, res, ['GET', 'PUT'])) return;
    try {
      const user = await currentUserFn(req);
      if (!user) return json(res, 401, { message: 'Entre para continuar.' });
      const sql = dbFn();

      if (req.method === 'GET') return json(res, 200, { avatar: await readAvatar(sql, user.id) });

      const body = await readBody(req);
      const avatar = cleanAvatar(body.avatar);
      if (!avatar) return json(res, 400, { message: 'Avatar inválido.' });
      if (!await allowFn(sql, res, 'avatarSave', user.id)) return;
      await sql`INSERT INTO user_avatars(user_id, config, version, updated_at)
        VALUES (${user.id}, ${JSON.stringify(avatar)}::jsonb, ${AVATAR_VERSION}, now())
        ON CONFLICT (user_id) DO UPDATE SET config = EXCLUDED.config, version = EXCLUDED.version, updated_at = now()`;
      return json(res, 200, { avatar });
    } catch (error) {
      console.error(error);
      return json(res, 500, { message: 'Não foi possível carregar ou salvar o avatar.' });
    }
  };
}

export default createAvatarHandler();
