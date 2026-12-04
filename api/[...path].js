import { json } from '../backend/lib/http.js';

import bookCovers from '../backend/routes/admin/book-covers.js';
import adminBooks from '../backend/routes/admin/books.js';
import adminPresence from '../backend/routes/admin/presence.js';
import adminUsers from '../backend/routes/admin/users.js';
import login from '../backend/routes/auth/login.js';
import logout from '../backend/routes/auth/logout.js';
import register from '../backend/routes/auth/register.js';
import resendVerification from '../backend/routes/auth/resend-verification.js';
import verify from '../backend/routes/auth/verify.js';
import books from '../backend/routes/books.js';
import favorites from '../backend/routes/favorites.js';
import me from '../backend/routes/me.js';
import heartbeat from '../backend/routes/presence/heartbeat.js';

const routes = new Map([
  ['admin/book-covers', bookCovers],
  ['admin/books', adminBooks],
  ['admin/presence', adminPresence],
  ['admin/users', adminUsers],
  ['auth/login', login],
  ['auth/logout', logout],
  ['auth/register', register],
  ['auth/resend-verification', resendVerification],
  ['auth/verify', verify],
  ['books', books],
  ['favorites', favorites],
  ['me', me],
  ['presence/heartbeat', heartbeat]
]);

export default async function handler(req, res) {
  const queryPath = Array.isArray(req.query?.path)
    ? req.query.path.join('/')
    : String(req.query?.path || '');
  const urlPath = new URL(req.url || '/', 'http://localhost').pathname
    .replace(/^\/api\/?/, '')
    .replace(/\/$/, '');
  const requestedPath = queryPath || urlPath;
  const route = routes.get(requestedPath);

  if (!route) return json(res, 404, { message: 'Rota da API não encontrada.' });
  return route(req, res);
}
