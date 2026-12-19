import scenarios from '../backend/routes/world/scenarios.js';
import rooms from '../backend/routes/world/rooms.js';
import carousel from '../backend/routes/carousel.js';
import pdfLimits from '../backend/routes/admin/pdf-limits.js';
import { json } from '../backend/lib/http.js';

import githubUploadToken from '../backend/routes/admin/github-upload-token.js';
import adminStorage from '../backend/routes/admin/storage.js';
import adminBooks from '../backend/routes/admin/books.js';
import adminModeration from '../backend/routes/admin/moderation.js';
import adminPresence from '../backend/routes/admin/presence.js';
import adminUsers from '../backend/routes/admin/users.js';
import login from '../backend/routes/auth/login.js';
import logout from '../backend/routes/auth/logout.js';
import register from '../backend/routes/auth/register.js';
import books from '../backend/routes/books.js';
import authors from '../backend/routes/authors.js';
import adminAuthors from '../backend/routes/admin/authors.js';
import favorites from '../backend/routes/favorites.js';
import ratings from '../backend/routes/ratings.js';
import discussions from '../backend/routes/discussions.js';
import me from '../backend/routes/me.js';
import notes from '../backend/routes/notes.js';
import heartbeat from '../backend/routes/presence/heartbeat.js';
import curiosities from '../backend/routes/curiosities.js';
import profile from '../backend/routes/profile.js';
import profileSearch from '../backend/routes/profile-search.js';
import avatar from '../backend/routes/avatar.js';
import worldConfig from '../backend/routes/world/config.js';
import worldReport from '../backend/routes/world/report.js';
import worldToken from '../backend/routes/world/token.js';

import bookDownload from '../backend/routes/book-download.js';
import pdfFile from '../backend/routes/pdf-file.js';

import storageCron from '../backend/routes/storage-cron.js';

const routes = new Map([
  ['world/scenarios', scenarios],
  ['world/rooms', rooms],
  ['carousel', carousel],
  ['admin/pdf-limits', pdfLimits],
  ['storage-cron', storageCron],
  ['pdf-file', pdfFile],
  ['book-download', bookDownload],
  ['admin/github-upload-token', githubUploadToken],
  ['admin/books', adminBooks],
  ['admin/authors', adminAuthors],
  ['admin/storage', adminStorage],
  ['admin/moderation', adminModeration],
  ['admin/presence', adminPresence],
  ['admin/users', adminUsers],
  ['auth/login', login],
  ['auth/logout', logout],
  ['auth/register', register],
  ['books', books],
  ['authors', authors],
  ['favorites', favorites],
  ['ratings', ratings],
  ['discussions', discussions],
  ['me', me],
  ['notes', notes],
  ['presence/heartbeat', heartbeat],
  ['curiosities', curiosities],
  ['profile', profile],
  ['profile-search', profileSearch],
  ['avatar', avatar],
  ['world/config', worldConfig],
  ['world/report', worldReport],
  ['world/token', worldToken]
]);

function normalizePath(value) {
  let path = Array.isArray(value) ? value.join('/') : String(value || '');
  try { path = decodeURIComponent(path); } catch {}
  return path
    .replace(/^\/+/, '')
    .replace(/^api\/?/i, '')
    .replace(/\/+$/, '');
}

export const config = { maxDuration: 60 };

export default async function handler(req, res) {
  const requestedPath = normalizePath(req.query?.__route);

  if (!requestedPath || !routes.has(requestedPath)) {
    console.error('API route not found', {
      route: req.query?.__route,
      url: req.url
    });
    return json(res, 404, { message: 'Rota da API não encontrada.' });
  }

  return routes.get(requestedPath)(req, res);
}
