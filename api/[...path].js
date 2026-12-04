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

function normalizePath(value) {
  let path = Array.isArray(value) ? value.join('/') : String(value || '');
  try { path = decodeURIComponent(path); } catch {}
  return path
    .replace(/^\/+/, '')
    .replace(/^api\/?/i, '')
    .replace(/\/+$/, '');
}

export default async function handler(req, res) {
  const urlPath = new URL(req.url || '/', 'http://localhost').pathname;
  const candidates = [
    normalizePath(req.query?.path),
    normalizePath(urlPath)
  ].filter(Boolean);
  const requestedPath = candidates.find(path => routes.has(path));
  const route = requestedPath ? routes.get(requestedPath) : null;

  if (!route) {
    console.error('API route not found', {
      queryPath: req.query?.path,
      url: req.url,
      candidates
    });
    return json(res, 404, { message: 'Rota da API não encontrada.' });
  }

  return route(req, res);
}
