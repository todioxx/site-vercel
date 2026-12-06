import { currentUser } from '../lib/auth.js';
import { db } from '../lib/db.js';
import { json, method, readBody } from '../lib/http.js';

const USERNAME = /^[a-z0-9][a-z0-9._-]{2,29}$/;
const cleanText = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const safeAvatar = value => {
  if (typeof value !== 'string' || value.length > 2048) return undefined;
  const raw = value.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && url.hostname && !url.username && !url.password ? url.href : undefined;
  } catch { return undefined; }
};

async function readProfile(sql, where) {
  if (where.username !== undefined) {
    const [row] = await sql`SELECT u.id, u.username,
      COALESCE(NULLIF(p.display_name, ''), u.username) AS "displayName",
      p.avatar_url AS "avatarUrl", COALESCE(p.bio, '') AS bio,
      u.created_at AS "createdAt", COALESCE(p.profile_visible, false) AS "profileVisible",
      COALESCE(p.shelf_visible, false) AS "shelfVisible"
      FROM users u LEFT JOIN user_profiles p ON p.user_id = u.id
      WHERE u.status = 'approved' AND lower(u.username) = ${where.username} LIMIT 1`;
    return row || null;
  }
  const [row] = await sql`SELECT u.id, u.username,
    COALESCE(NULLIF(p.display_name, ''), u.username) AS "displayName",
    p.avatar_url AS "avatarUrl", COALESCE(p.bio, '') AS bio,
    u.created_at AS "createdAt", COALESCE(p.profile_visible, false) AS "profileVisible",
    COALESCE(p.shelf_visible, false) AS "shelfVisible"
    FROM users u LEFT JOIN user_profiles p ON p.user_id = u.id
    WHERE u.id = ${where.userId} AND u.status = 'approved' LIMIT 1`;
  return row || null;
}

async function profileContent(sql, userId) {
  const [shelf, favorites, stats] = await Promise.all([
    sql`SELECT b.id, b.title, b.author, b.cover_url AS "coverUrl", f.status,
      f.current_page AS "currentPage", f.page_count AS "pageCount"
      FROM favorites f JOIN books b ON b.id = f.book_id
      WHERE f.user_id = ${userId} AND (f.status IS NOT NULL OR f.current_page IS NOT NULL)
        AND b.published = true
      ORDER BY f.updated_at DESC, f.created_at DESC LIMIT 100`,
    sql`SELECT b.id, b.title, b.author, b.cover_url AS "coverUrl"
      FROM favorites f JOIN books b ON b.id = f.book_id
      WHERE f.user_id = ${userId} AND f.is_favorite = true AND b.published = true
      ORDER BY f.created_at DESC LIMIT 100`,
    sql`SELECT COUNT(*) FILTER (WHERE status = 'lido')::integer AS "booksRead",
      COUNT(*) FILTER (WHERE status = 'lendo')::integer AS "currentlyReading",
      COALESCE(SUM(CASE WHEN status = 'lido' THEN COALESCE(page_count, current_page, 0)
        ELSE COALESCE(current_page, 0) END), 0)::integer AS "pagesRead"
      FROM favorites WHERE user_id = ${userId}`
  ]);
  return { shelf, favorites, stats: stats[0] || { booksRead: 0, currentlyReading: 0, pagesRead: 0 } };
}

export function createProfileHandler({ currentUserFn = currentUser, dbFn = db } = {}) {
 return async function handler(req, res) {
  if (!method(req, res, ['GET', 'PATCH'])) return;
  try {
    if (req.method === 'GET') {
      const requestedUsername = typeof req.query?.username === 'string' ? req.query.username.trim().toLowerCase() : '';
      const viewer = await currentUserFn(req);
      if (!requestedUsername && !viewer) return json(res, 401, { message: 'Entre para acessar seu perfil.' });
      if (requestedUsername && !USERNAME.test(requestedUsername)) return json(res, 400, { message: 'Nome de usuário inválido.' });

      const sql = dbFn();
      const profile = await readProfile(sql, requestedUsername ? { username: requestedUsername } : { userId: viewer.id });
      if (!profile) return json(res, 404, { message: 'Perfil não encontrado.' });
      const isOwn = Boolean(viewer && viewer.id === profile.id);
      if (!isOwn && !profile.profileVisible) return json(res, 404, { message: 'Perfil não encontrado.' });

      const visibleShelf = isOwn || profile.shelfVisible;
      const content = visibleShelf
        ? await profileContent(sql, profile.id)
        : { shelf: [], favorites: [], stats: null };
      const { id, ...publicProfile } = profile;
      return json(res, 200, { profile: publicProfile, isOwn, canDiscover: Boolean(viewer), ...content });
    }

    const user = await currentUserFn(req);
    if (!user) return json(res, 401, { message: 'Entre para editar seu perfil.' });
    const body = await readBody(req);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return json(res, 400, { message: 'Dados de perfil inválidos.' });
    const allowed = new Set(['username', 'displayName', 'avatarUrl', 'bio', 'profileVisible', 'shelfVisible']);
    if (Object.keys(body).some(key => !allowed.has(key))) return json(res, 400, { message: 'Campo não permitido.' });

    const sql = dbFn();
    const existing = await readProfile(sql, { userId: user.id });
    if (!existing) return json(res, 404, { message: 'Perfil não encontrado.' });
    if (body.username !== undefined && (typeof body.username !== 'string' || body.username.trim().length > 30))
      return json(res, 400, { message: 'O nome de usuário deve ter de 3 a 30 caracteres.' });
    const username = body.username === undefined ? user.username : cleanText(body.username, 30).toLowerCase();
    const displayName = body.displayName === undefined ? existing.displayName : cleanText(body.displayName, 80);
    const bio = body.bio === undefined ? existing.bio : cleanText(body.bio, 500);
    if (body.avatarUrl !== undefined && body.avatarUrl !== null && typeof body.avatarUrl !== 'string')
      return json(res, 400, { message: 'O avatar deve usar uma URL HTTPS válida.' });
    const avatarUrl = body.avatarUrl === undefined ? existing.avatarUrl : body.avatarUrl === null ? null : safeAvatar(body.avatarUrl);
    const profileVisible = body.profileVisible === undefined ? existing.profileVisible : body.profileVisible;
    const shelfVisible = body.shelfVisible === undefined ? existing.shelfVisible : body.shelfVisible;
    if (!USERNAME.test(username)) return json(res, 400, { message: 'O nome de usuário deve ter de 3 a 30 caracteres e usar letras minúsculas, números, ponto, hífen ou underline.' });
    if (typeof body.displayName !== 'undefined' && (typeof body.displayName !== 'string' || body.displayName.trim().length > 80)) return json(res, 400, { message: 'O nome de exibição deve ter até 80 caracteres.' });
    if (typeof body.bio !== 'undefined' && (typeof body.bio !== 'string' || body.bio.trim().length > 500)) return json(res, 400, { message: 'A biografia deve ter até 500 caracteres.' });
    if (avatarUrl === undefined) return json(res, 400, { message: 'O avatar deve usar uma URL HTTPS válida.' });
    if (typeof profileVisible !== 'boolean' || typeof shelfVisible !== 'boolean') return json(res, 400, { message: 'As opções de privacidade são inválidas.' });

    const [saved] = await sql`WITH changed_user AS (
        UPDATE users SET username = ${username} WHERE id = ${user.id}
        RETURNING id, username
      ), saved_profile AS (
        INSERT INTO user_profiles(user_id, display_name, avatar_url, bio, profile_visible, shelf_visible, updated_at)
        SELECT id, ${displayName}, ${avatarUrl}, ${bio}, ${profileVisible}, ${shelfVisible}, now() FROM changed_user
        ON CONFLICT (user_id) DO UPDATE SET display_name = EXCLUDED.display_name,
          avatar_url = EXCLUDED.avatar_url, bio = EXCLUDED.bio,
          profile_visible = EXCLUDED.profile_visible, shelf_visible = EXCLUDED.shelf_visible,
          updated_at = now()
        RETURNING user_id
      ) SELECT changed_user.username FROM changed_user JOIN saved_profile ON saved_profile.user_id = changed_user.id`;
    if (!saved) return json(res, 404, { message: 'Perfil não encontrado.' });
    return json(res, 200, { ok: true, username: saved.username });
  } catch (error) {
    if (error?.code === '23505') return json(res, 409, { message: 'Este nome de usuário já está em uso.' });
    console.error(error);
    return json(res, 500, { message: 'Não foi possível carregar ou salvar o perfil.' });
  }
 };
}

export default createProfileHandler();
