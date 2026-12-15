// GET /api/world/config → o que cada estante e cada mesa da biblioteca mostra.
// PUT /api/world/config → (admin) escolhe o livro de cada mesa:
//   { tables: [{ slot: 'A', bookId: 'id-do-livro' | null }, ...] }
//
// Estantes: os gêneros do catálogo em ordem alfabética, um por estante.
// Se houver mais gêneros que estantes, a última junta o resto.
import { currentUser } from '../../lib/auth.js';
import { db } from '../../lib/db.js';
import { json, method, readBody } from '../../lib/http.js';
import { SHELF_SLOTS, TABLE_SLOTS } from '../../../frontend/clube/map.js';

export function shelvesFromGenres(genres) {
  const sorted = [...new Set(genres.map(genre => String(genre || '').trim() || 'Outros'))]
    .sort((a, b) => a.localeCompare(b, 'pt-BR'));
  return SHELF_SLOTS.map((slot, index) => {
    const last = index === SHELF_SLOTS.length - 1;
    const list = last ? sorted.slice(index) : sorted.slice(index, index + 1);
    if (!list.length) return { slot, label: 'Estante vazia', genres: [] };
    return { slot, label: list.length > 1 ? 'Mais gêneros' : list[0], genres: list };
  });
}

async function readConfig(sql) {
  const [genres, tables] = await Promise.all([
    sql`SELECT DISTINCT genre FROM books WHERE published = true`,
    sql`SELECT t.slot, b.id, b.title, b.author, b.cover_url AS "coverUrl",
      EXISTS (
        SELECT 1 FROM storage_assets a
        WHERE a.id=b.pdf_asset_id AND a.status='verified' AND a.deletion_started_at IS NULL
          AND a.provider IN ('github','backblaze','coritan') AND a.sha256 ~ '^[a-f0-9]{64}$' AND a.size_bytes > 0
      ) AS "canRead"
      FROM world_tables t JOIN books b ON b.id = t.book_id AND b.published = true`
  ]);
  const bySlot = new Map(tables.map(row => [row.slot, row]));
  return {
    shelves: shelvesFromGenres(genres.map(row => row.genre)),
    tables: TABLE_SLOTS.map(slot => {
      const row = bySlot.get(slot);
      return { slot, book: row ? { id: row.id, title: row.title, author: row.author, coverUrl: row.coverUrl, canRead: row.canRead } : null };
    })
  };
}

export function createWorldConfigHandler({ currentUserFn = currentUser, dbFn = db } = {}) {
  return async function handler(req, res) {
    if (!method(req, res, ['GET', 'PUT'])) return;
    try {
      const user = await currentUserFn(req);
      if (!user) return json(res, 401, { message: 'Entre para continuar.' });
      const sql = dbFn();
      if (req.method === 'GET') return json(res, 200, await readConfig(sql));

      if (user.role !== 'admin') return json(res, 403, { message: 'Só a administração escolhe os livros das mesas.' });
      const body = await readBody(req);
      const changes = Array.isArray(body.tables) ? body.tables : [];
      if (!changes.length || changes.length > TABLE_SLOTS.length) return json(res, 400, { message: 'Informe as mesas.' });
      for (const change of changes) {
        if (!TABLE_SLOTS.includes(change?.slot)) return json(res, 400, { message: 'Mesa inválida.' });
        const bookId = change.bookId ? String(change.bookId).trim().slice(0, 200) : null;
        if (bookId) {
          const found = await sql`SELECT id FROM books WHERE id = ${bookId} AND published = true LIMIT 1`;
          if (!found.length) return json(res, 400, { message: 'Livro não encontrado para a mesa ' + change.slot + '.' });
        }
        await sql`INSERT INTO world_tables(slot, book_id, updated_by, updated_at)
          VALUES (${change.slot}, ${bookId}, ${user.id}, now())
          ON CONFLICT (slot) DO UPDATE SET book_id = EXCLUDED.book_id, updated_by = EXCLUDED.updated_by, updated_at = now()`;
      }
      return json(res, 200, await readConfig(sql));
    } catch (error) {
      console.error(error);
      return json(res, 500, { message: 'Não foi possível carregar a biblioteca.' });
    }
  };
}

export default createWorldConfigHandler();
