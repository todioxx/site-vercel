// O ambiente de teste compartilha o Neon, mas nunca publica no canal de produção.
export function scenarioChannel(env = process.env) {
  return env.WORLD_SCENARIO_LOCAL!=='1' && env.VERCEL_ENV === 'production' ? 'production' : 'development';
}
export async function activeScenario(sql, channel) {
  const [row] = await sql`SELECT id::text AS id, scenario, created_at FROM club_scenario_versions WHERE channel=${channel} ORDER BY id DESC LIMIT 1`;
  return row || null;
}
export async function scenarioById(sql, channel, id) {
  const [row] = await sql`SELECT id::text AS id, scenario, created_at FROM club_scenario_versions WHERE channel=${channel} AND id=${id}::bigint`;
  return row || null;
}
export function localRealtimeUrl(env = process.env) {
  const raw = env.WORLD_REALTIME_LOCAL_URL || env.WORLD_REALTIME_URL;
  try {
    const url = new URL(raw);
    if (['http:', 'https:'].includes(url.protocol) && ['localhost','127.0.0.1','[::1]'].includes(url.hostname) && !url.username && !url.password && !url.search && !url.hash && url.pathname === '/') return url.origin;
  } catch {}
  return null;
}
