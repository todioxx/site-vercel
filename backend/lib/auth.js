import { createHash, randomBytes } from 'node:crypto';
import { db } from './db.js';
import { cookie } from './http.js';

const hash = value => createHash('sha256').update(value).digest('hex');

export async function createSession(res, userId) {
  const token = randomBytes(32).toString('base64url');
  const sql = db();
  await sql`INSERT INTO sessions(token_hash, user_id, expires_at)
    VALUES (${hash(token)}, ${userId}, now() + interval '30 days')`;
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `todiox_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000${secure}`);
}

export async function currentUser(req) {
  const token = cookie(req, 'todiox_session');
  if (!token) return null;
  const sql = db();
  const rows = await sql`SELECT u.id, u.username, u.email, u.role, u.status
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ${hash(token)} AND s.expires_at > now()
      AND u.status = 'approved' LIMIT 1`;
  return rows[0] || null;
}

export async function requireUser(req) {
  return await currentUser(req);
}

export function publicUser(user) {
  return { id: user.id, username: user.username, email: user.email, displayName: user.username, role: user.role };
}
