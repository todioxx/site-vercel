import { scenarioChannel, activeScenario, localRealtimeUrl } from '../../lib/world-scenario.js';
import { readBody } from '../../lib/http.js';
import { cleanRoomRows } from '../../../frontend/clube/engine/private-room.js';
import { createPrivateRoom } from '../../rooms/room-policy.js';
// POST /api/world/token → passe de 5 minutos para entrar no servidor de salas.
// Só membros aprovados (currentUser já exige status='approved') e com avatar.
// O passe leva id, nome, papel e avatar. O e-mail nunca vai para a sala.
import { currentUser } from '../../lib/auth.js';
import { db } from '../../lib/db.js';
import { json, method } from '../../lib/http.js';
import { allow } from '../../lib/rate-limit.js';
import { createWorldToken, TOKEN_TTL_SECONDS, worldTokenSecret } from '../../lib/world-token.js';
import { readAvatar } from '../avatar.js';

export function createWorldTokenHandler({ currentUserFn = currentUser, dbFn = db, allowFn = allow, env = process.env } = {}) {
  return async function handler(req, res) {
    if (!method(req, res, ['POST'])) return;
    res.setHeader('Cache-Control','private, no-store');
    try {
      const user = await currentUserFn(req);
      if (!user) return json(res, 401, { message: 'Entre para continuar.' });
      const channel=scenarioChannel(env);
      const realtimeUrl=channel==='production'?env.WORLD_REALTIME_URL:localRealtimeUrl(env);
      if (!env.WORLD_TOKEN_SECRET || !realtimeUrl) {
        return json(res, 503, { message: 'O chat ao vivo ainda não foi ligado.', offline: true });
      }
      const sql = dbFn();
      if (!await allowFn(sql, res, 'worldToken', user.id)) return;
      const avatar = await readAvatar(sql, user.id);
      if (!avatar) return json(res, 409, { message: 'Crie seu avatar antes de entrar.', needsAvatar: true });
      const body=await readBody(req);
      let room='biblioteca',rows;
      if(body.owner!==undefined){
        const owner=String(body.owner);
        if(!/^[0-9a-f-]{36}$/i.test(owner))return json(res,400,{message:'Quarto inválido.'});
        if(owner===String(user.id))await sql`INSERT INTO club_private_rooms(owner_id) VALUES(${user.id}) ON CONFLICT DO NOTHING`;
        const [entry]=await sql`SELECT r.layout FROM club_private_rooms r JOIN users u ON u.id=r.owner_id WHERE r.owner_id=${owner} AND u.status='approved' AND (r.owner_id=${user.id} OR EXISTS(SELECT 1 FROM club_room_guests g WHERE g.owner_id=r.owner_id AND g.guest_id=${user.id}))`;
        if(!entry)return json(res,403,{message:'Quarto não autorizado.'});
        room='private-'+owner.toLowerCase();rows=cleanRoomRows(entry.layout)||createPrivateRoom(owner).rows;
      }
      const scene=room==='biblioteca'?await activeScenario(sql,channel):null;
      const sceneVersion=scene?.id||'0';
      const token = await createWorldToken(worldTokenSecret(env.WORLD_TOKEN_SECRET,channel), {
        sub: String(user.id),
        name: user.username,
        role: user.role === 'admin' ? 'admin' : 'member',
        avatar,room,rows,channel,sceneVersion
      });
      return json(res, 200, { token, room, rows, channel, sceneVersion, scenario:scene?.scenario||null, url: realtimeUrl.replace(/\/+$/, ''), expiresIn: TOKEN_TTL_SECONDS });
    } catch (error) {
      console.error(error);
      return json(res, 500, { message: 'Não foi possível liberar a entrada na sala.' });
    }
  };
}

export default createWorldTokenHandler();
