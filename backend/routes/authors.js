import { currentUser } from '../lib/auth.js';
import { db } from '../lib/db.js';
import { json, method } from '../lib/http.js';

export default async function handler(req, res) {
  if (!method(req, res, ['GET'])) return;
  try {
    const user = await currentUser(req);
    if (!user) return json(res, 401, { message: 'Entre para acessar os autores.' });
    const sql = db();
    const profiles = await sql`SELECT author_key AS "authorKey", author_name AS "authorName",
      birth_date AS "birthDate", death_date AS "deathDate", country, genres,
      biography, photo_url AS "photoUrl", visible, sort_order AS "sortOrder"
      FROM author_profiles`;
    res.setHeader('Cache-Control', 'private, no-store');
    return json(res, 200, { profiles });
  } catch (error) {
    console.error(error);
    return json(res, 500, { message: 'Não foi possível carregar os perfis dos autores.' });
  }
}
