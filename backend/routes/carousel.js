import { currentUser } from '../lib/auth.js';
import { db } from '../lib/db.js';
import { json, method, readBody } from '../lib/http.js';
import { validateCarousel } from '../lib/carousel-config.js';
import { DEFAULT_CAROUSEL } from '../../frontend/editorial-config.js';

export default async function handler(req,res) {
  res.setHeader('Cache-Control','private, no-store');
  if (!method(req,res,['GET','PUT'])) return;
  try {
    const user=await currentUser(req);
    if (!user) return json(res,401,{message:'Entre para acessar o carrossel.'});
    const admin=req.method==='PUT'||req.query?.admin==='1';
    if (admin && user.role!=='admin') return json(res,403,{message:'Acesso restrito ao administrador.'});
    const sql=db();
    if (req.method==='GET') {
      let config=DEFAULT_CAROUSEL;
      try {
        const [row]=await sql`SELECT config FROM homepage_carousel_settings WHERE singleton`;
        if (row) config=validateCarousel(row.config);
      } catch (error) {
        if(error.code!=='42P01') throw error;
      }
      return json(res,200,{config:admin?config:{
        slides:config.slides.filter(s=>s.enabled),
        authors:config.slides.some(s=>s.id==='authors'&&s.enabled)?config.authors:[]
      }});
    }
    if (!/^application\/json\b/i.test(req.headers['content-type']||'') ||
        req.headers['sec-fetch-site']==='cross-site') {
      return json(res,400,{message:'Requisição inválida.'});
    }
    let config;
    try { config=validateCarousel((await readBody(req))?.config); }
    catch(error) { return json(res,400,{message:error.message}); }

    // Additive initialization only on a validated, explicit administrator save.
    // Existing installations do not require a manual migration to read defaults.
    await sql`CREATE TABLE IF NOT EXISTS homepage_carousel_settings (singleton boolean PRIMARY KEY DEFAULT TRUE CHECK (singleton), config jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())`;
    await sql`INSERT INTO homepage_carousel_settings (singleton, config) VALUES (TRUE, ${JSON.stringify(config)}::jsonb) ON CONFLICT (singleton) DO UPDATE SET config=excluded.config, updated_at=now()`;
    return json(res,200,{config});
  } catch(error) {
    console.error('[carousel]',error.code||error.name);
    return json(res,503,{message:'Carrossel indisponível. Não foi possível acessar ou salvar a configuração.'});
  }
}
