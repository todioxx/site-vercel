import { createHash } from 'node:crypto';
import { json } from './http.js';

// Limites por janela fixa de tempo. Ajuste aqui sem mexer nas rotas.
// Os limites por IP são folgados porque redes de universidade costumam
// colocar muitas pessoas atrás do mesmo IP.
export const LIMITS = {
  loginIp: { max: 50, windowSeconds: 15 * 60 },
  loginUser: { max: 10, windowSeconds: 15 * 60 },
  registerIp: { max: 10, windowSeconds: 60 * 60 },
  discussionPost: { max: 5, windowSeconds: 60 },
  discussionReply: { max: 10, windowSeconds: 60 },
  discussionLike: { max: 60, windowSeconds: 60 },
  discussionReport: { max: 10, windowSeconds: 60 * 60 },
  noteCreate: { max: 30, windowSeconds: 60 },
  profileSearch: { max: 20, windowSeconds: 60 },
  avatarSave: { max: 20, windowSeconds: 10 * 60 },
  worldToken: { max: 30, windowSeconds: 10 * 60 },
  worldReport: { max: 10, windowSeconds: 60 * 60 }
};

export function clientIp(req) {
  const forwarded = String(req.headers?.['x-forwarded-for'] || '').split(',')[0].trim();
  return String(req.headers?.['x-real-ip'] || forwarded || req.socket?.remoteAddress || 'desconhecido');
}

const hash = value => createHash('sha256').update(value).digest('hex');
const waitLabel = seconds => seconds < 60
  ? seconds + (seconds === 1 ? ' segundo' : ' segundos')
  : Math.ceil(seconds / 60) + (Math.ceil(seconds / 60) === 1 ? ' minuto' : ' minutos');

// Conta uma tentativa. Se ainda estiver dentro do limite, retorna true.
// Se passou do limite, já responde 429 com Retry-After e retorna false.
export async function allow(sql, res, name, identity) {
  const { max, windowSeconds } = LIMITS[name];
  const [row] = await sql`INSERT INTO rate_limits(key_hash, window_start, hits)
    VALUES (
      ${hash(name + ':' + String(identity).toLowerCase())},
      to_timestamp(floor(extract(epoch FROM now()) / ${windowSeconds}::integer) * ${windowSeconds}::integer),
      1
    )
    ON CONFLICT (key_hash, window_start) DO UPDATE SET hits = rate_limits.hits + 1
    RETURNING hits,
      (extract(epoch FROM window_start)::integer + ${windowSeconds}::integer - extract(epoch FROM now())::integer) AS "retryAfter"`;

  // Limpeza ocasional das janelas antigas, sem precisar de tarefa agendada.
  if (Math.random() < 0.02) await sql`DELETE FROM rate_limits WHERE window_start < now() - interval '1 day'`;

  if (row.hits <= max) return true;
  const retryAfter = Math.max(1, Number(row.retryAfter) || windowSeconds);
  res.setHeader('Retry-After', String(retryAfter));
  json(res, 429, { message: 'Muitas tentativas. Aguarde ' + waitLabel(retryAfter) + ' e tente novamente.', retryAfter });
  return false;
}
