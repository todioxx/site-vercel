import { currentUser } from '../../lib/auth.js';
import { db } from '../../lib/db.js';
import { json, method, readBody } from '../../lib/http.js';

const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export default async function handler(req, res) {
  if (!method(req, res, ['GET', 'PATCH'])) return;
  try {
    const user = await currentUser(req);
    if (!user || user.role !== 'admin') return json(res, 403, { message: 'Acesso restrito ao administrador.' });
    const sql = db();
    if (req.method === 'GET') {
      const [bookAuthors, profiles] = await Promise.all([
        sql`SELECT btrim(author) AS name, count(*)::int AS "bookCount"
          FROM books WHERE published=true AND btrim(author)<>''
          GROUP BY btrim(author) ORDER BY lower(btrim(author))`,
        sql`SELECT author_key AS "authorKey", author_name AS "authorName",
          birth_date AS "birthDate", death_date AS "deathDate", country, genres,
          biography, photo_url AS "photoUrl", visible, sort_order AS "sortOrder"
          FROM author_profiles`
      ]);
      const byKey = new Map(profiles.map(profile => [profile.authorKey, profile]));
      const merged = new Map();
      for (const author of bookAuthors) {
        const key = normalize(author.name);
        if (!key) continue;
        const existing = merged.get(key);
        if (existing) existing.bookCount += author.bookCount;
        else merged.set(key, { ...author, authorKey: key });
      }
      const authors = [...merged.values()].map(author => ({
        ...author, profile: byKey.get(author.authorKey) || null
      })).sort((a, b) => b.bookCount - a.bookCount || a.name.localeCompare(b.name, 'pt-BR'));
      return json(res, 200, { authors });
    }
    const body = await readBody(req);
    const authorName = String(body.authorName || '').trim().slice(0, 300);
    const authorKey = normalize(authorName);
    if (!authorName || !authorKey) return json(res, 400, { message: 'Selecione um autor válido.' });
    const photoUrl = String(body.photoUrl || '').trim();
    if (photoUrl && (!/^https:\/\//i.test(photoUrl) || photoUrl.length > 2048)) {
      return json(res, 400, { message: 'A foto deve usar um endereço HTTPS válido.' });
    }
    const genres = [...new Set(String(body.genres || '').split(/[,;\n]/)
      .map(value => value.trim()).filter(Boolean).map(value => value.slice(0, 80)))].slice(0, 20).join(', ');
    const birthDate = String(body.birthDate || '').trim().slice(0, 100);
    const deathDate = String(body.deathDate || '').trim().slice(0, 100);
    const country = String(body.country || '').trim().slice(0, 120);
    const biography = String(body.biography || '').trim().slice(0, 5000);
    const visible = body.visible !== false;
    const sortOrder = Number.isInteger(Number(body.sortOrder)) ? Math.max(-100000, Math.min(100000, Number(body.sortOrder))) : 0;
    const rows = await sql`INSERT INTO author_profiles
      (author_key, author_name, birth_date, death_date, country, genres, biography, photo_url, visible, sort_order, updated_at)
      VALUES (${authorKey}, ${authorName}, ${birthDate}, ${deathDate}, ${country}, ${genres}, ${biography}, ${photoUrl}, ${visible}, ${sortOrder}, now())
      ON CONFLICT (author_key) DO UPDATE SET author_name=EXCLUDED.author_name,
      birth_date=EXCLUDED.birth_date, death_date=EXCLUDED.death_date, country=EXCLUDED.country,
      genres=EXCLUDED.genres, biography=EXCLUDED.biography, photo_url=EXCLUDED.photo_url,
      visible=EXCLUDED.visible, sort_order=EXCLUDED.sort_order, updated_at=now()
      RETURNING author_key AS "authorKey", author_name AS "authorName",
      birth_date AS "birthDate", death_date AS "deathDate", country, genres,
      biography, photo_url AS "photoUrl", visible, sort_order AS "sortOrder"`;
    return json(res, 200, { profile: rows[0] });
  } catch (error) {
    console.error(error);
    return json(res, 500, { message: 'Não foi possível salvar o perfil do autor.' });
  }
}
