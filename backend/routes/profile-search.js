import { currentUser } from '../lib/auth.js';
import { db } from '../lib/db.js';
import { json, method } from '../lib/http.js';
import { allow } from '../lib/rate-limit.js';
import { cleanAvatar } from '../../frontend/clube/avatar-data.js';

const RESULT_LIMIT = 20;

export function createProfileSearchHandler({ currentUserFn = currentUser, dbFn = db, allowFn = allow } = {}) {
 return async function handler(req, res) {
  if (!method(req, res, ['GET'])) return;
  try {
    const viewer = await currentUserFn(req);
    if (!viewer) return json(res, 401, { message: 'Entre para descobrir leitores.' });
    const sql = dbFn();
    if (!await allowFn(sql, res, 'profileSearch', viewer.id)) return;
    const query = String(req.query?.q || '').trim().replace(/\\s+/g, ' ');
    if (query.length < 2) return json(res, 200, { users: [] });
    if (query.length > 50) return json(res, 400, { message: 'A busca deve ter até 50 caracteres.' });
    const normalized = query.toLowerCase();
    const rows = await sql`SELECT u.username,
      COALESCE(NULLIF(p.display_name, ''), u.username) AS "displayName",
      a.config AS "avatarConfig"
      FROM users u LEFT JOIN user_profiles p ON p.user_id = u.id
      LEFT JOIN club_avatars a ON a.user_id = u.id
      WHERE u.status = 'approved' AND COALESCE(p.profile_visible, false) = true
        AND u.id <> ${viewer.id}
        AND (strpos(lower(u.username), ${normalized}) > 0
          OR strpos(lower(COALESCE(NULLIF(p.display_name, ''), u.username)), ${normalized}) > 0)
      ORDER BY lower(COALESCE(NULLIF(p.display_name, ''), u.username)), lower(u.username)
      LIMIT ${RESULT_LIMIT}`;
    const users = rows.map(({ avatarConfig, ...user }) => ({ ...user, avatar: cleanAvatar(avatarConfig) }));
    return json(res, 200, { users });
  } catch (error) {
    console.error(error);
    return json(res, 500, { message: 'Não foi possível pesquisar leitores.' });
  }
 };
}

export default createProfileSearchHandler();
