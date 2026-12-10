// POST /api/world/token → passe de 5 minutos para entrar no servidor de salas.
// Só membros aprovados (currentUser já exige status='approved') e com avatar.
// O passe leva id, nome, papel e avatar. O e-mail nunca vai para a sala.
import { currentUser } from '../../lib/auth.js';
import { db } from '../../lib/db.js';
import { json, method } from '../../lib/http.js';
import { allow } from '../../lib/rate-limit.js';
import { createWorldToken, TOKEN_TTL_SECONDS } from '../../lib/world-token.js';
import { readAvatar } from '../avatar.js';

export function createWorldTokenHandler({ currentUserFn = currentUser, dbFn = db, allowFn = allow, env = process.env } = {}) {
  return async function handler(req, res) {
    if (!method(req, res, ['POST'])) return;
    try {
      const user = await currentUserFn(req);
      if (!user) return json(res, 401, { message: 'Entre para continuar.' });
      if (!env.WORLD_TOKEN_SECRET || !env.WORLD_REALTIME_URL) {
        return json(res, 503, { message: 'O chat ao vivo ainda não foi ligado.', offline: true });
      }
      const sql = dbFn();
      if (!await allowFn(sql, res, 'worldToken', user.id)) return;
      const avatar = await readAvatar(sql, user.id);
      if (!avatar) return json(res, 409, { message: 'Crie seu avatar antes de entrar.', needsAvatar: true });
      const token = await createWorldToken(env.WORLD_TOKEN_SECRET, {
        sub: String(user.id),
        name: user.username,
        role: user.role === 'admin' ? 'admin' : 'member',
        avatar
      });
      return json(res, 200, { token, url: env.WORLD_REALTIME_URL.replace(/\/+$/, ''), expiresIn: TOKEN_TTL_SECONDS });
    } catch (error) {
      console.error(error);
      return json(res, 500, { message: 'Não foi possível liberar a entrada na sala.' });
    }
  };
}

export default createWorldTokenHandler();
