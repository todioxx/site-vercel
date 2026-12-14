import { currentUser } from '../../lib/auth.js';
import { db } from '../../lib/db.js';
import { json, method, readBody } from '../../lib/http.js';

const limits = {
  gap_seconds:[0,60], per_book:[1,500], per_minute:[1,500], per_hour:[1,1000],
  per_day:[1,2000], read_minute:[1,500], strikes:[2,100], block_minutes:[1,1440]
};

export default async function handler(req,res) {
  res.setHeader('Cache-Control','private, no-store');
  if (!method(req,res,['GET','PATCH'])) return;
  const invalid = () => json(res,400,{message:'Confira a conta e os limites informados.'});
  try {
    const user=await currentUser(req);
    if (user?.role!=='admin') return json(res,403,{message:'Acesso restrito ao administrador.'});
    const sql=db();
    if (req.method==='PATCH') {
      if (!/^application\/json\b/i.test(req.headers['content-type']||'') ||
          req.headers['sec-fetch-site']==='cross-site') return invalid();
      const b=await readBody(req);
      if (b.action==='save') {
        const s=b.settings;
        if(typeof s?.enabled!=='boolean' || Object.entries(limits).some(([k,[min,max]])=>
          !Number.isInteger(s[k]) || s[k]<min || s[k]>max))return invalid();
        await sql`UPDATE rate_limit_settings SET enabled=${s.enabled},gap_seconds=${s.gap_seconds},
          per_book=${s.per_book},per_minute=${s.per_minute},per_hour=${s.per_hour},per_day=${s.per_day},
          read_minute=${s.read_minute},strikes=${s.strikes},block_minutes=${s.block_minutes}
          WHERE singleton`;
      } else if(b.action==='restore'){
        await sql`UPDATE rate_limit_settings SET enabled=DEFAULT,gap_seconds=DEFAULT,per_book=DEFAULT,
          per_minute=DEFAULT,per_hour=DEFAULT,per_day=DEFAULT,read_minute=DEFAULT,
          strikes=DEFAULT,block_minutes=DEFAULT WHERE singleton`;
      } else {
        if(!['reset','exempt','enforce'].includes(b.action) ||
          !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(b.userId))return invalid();
        const changed=await sql`WITH affected AS (
          INSERT INTO rate_limit_counters AS old(user_id,kind,exempt)
          SELECT u.id,k,${b.action==='exempt'} FROM users u CROSS JOIN unnest(ARRAY['download','read']) k
          WHERE u.id=${b.userId} AND u.status='approved'
          ON CONFLICT(user_id,kind) DO UPDATE SET
            exempt=CASE WHEN ${b.action==='reset'} THEN old.exempt ELSE excluded.exempt END,
            grants='[]',strike_start=NULL,denials=0,blocked_until=NULL,updated_at=now()
          RETURNING user_id
        ) INSERT INTO rate_limit_events(user_id,kind,reason)
          SELECT DISTINCT user_id,'account',${b.action}::text FROM affected RETURNING id`;
        if(!changed.length)return invalid();
      }
      return json(res,200,{ok:true});
    }
    const [settings]=await sql`SELECT * FROM rate_limit_settings`;
    const accounts=await sql`SELECT u.id,u.username,coalesce(bool_or(c.exempt),false) AS exempt,
      max(c.blocked_until) FILTER (WHERE c.kind='download' AND c.blocked_until>now()) AS download_block,
      max(c.blocked_until) FILTER (WHERE c.kind='read' AND c.blocked_until>now()) AS read_block,
      coalesce(max(cnt.day) FILTER (WHERE c.kind='download'),0)::int AS downloads,
      coalesce(max(cnt.hourly) FILTER (WHERE c.kind='download'),0)::int AS hourly,
      coalesce(max(cnt.minute) FILTER (WHERE c.kind='read'),0)::int AS reads
      FROM users u LEFT JOIN rate_limit_counters c ON u.id=c.user_id
      LEFT JOIN LATERAL (
        SELECT count(*) FILTER(WHERE age_ms<86400000) AS day,
               count(*) FILTER(WHERE age_ms<3600000) AS hourly,
               count(*) FILTER(WHERE age_ms<60000) AS minute
        FROM (SELECT extract(epoch FROM now())*1000-(g->>0)::bigint AS age_ms
          FROM jsonb_array_elements(c.grants) g) hits
      ) cnt ON true
      WHERE u.status='approved' GROUP BY u.id,u.username ORDER BY u.username`;
    const events=await sql`SELECT u.username,e.created_at,e.reason,e.kind,b.title
      FROM rate_limit_events e JOIN users u ON e.user_id=u.id LEFT JOIN books b ON b.id=e.book_id
      WHERE e.created_at >= now()-interval '30 days' ORDER BY e.created_at DESC LIMIT 50`;
    return json(res,200,{settings,accounts,events});
  }catch(error){
    console.error('[pdf-limits]',error.code);
    return json(res,503,{message:'Limites indisponíveis. Verifique a migração 022.'});
  }
}
