import { currentUser } from '../lib/auth.js';
import { db } from '../lib/db.js';
import { json, method } from '../lib/http.js';
import { allowPdf } from '../lib/pdf-limits.js';

const pageNumber = value => {
  if (typeof value !== 'string' || !/^[1-9][0-9]{0,5}$/.test(value)) return null;
  return Number(value);
};

export function createBookPagesHandler({
  currentUserFn = currentUser,
  dbFn = db,
  allowPdfFn = allowPdf,
  loadRenderer = () => import('../lib/pdf-pages.js')
} = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    if (!method(req, res, ['GET'])) return;
    try {
      const user = await currentUserFn(req);
      if (!user) return json(res, 401, { message: 'Entre para continuar a leitura.' });
      const { id, page, q, start } = req.query || {};
      if (typeof id !== 'string' || !id.trim() || id.length > 128) {
        return json(res, 400, { message: 'Livro inválido.' });
      }
      const number = pageNumber(page);
      const first = start === undefined ? 1 : pageNumber(start);
      const query = typeof q === 'string' ? q.trim().toLocaleLowerCase('pt-BR') : '';
      if ((page !== undefined && (!number || q !== undefined || start !== undefined)) ||
          (q !== undefined && (!query || query.length > 150 || !first)) ||
          (start !== undefined && q === undefined)) {
        return json(res, 400, { message: 'Parâmetros de leitura inválidos.' });
      }

      const sql = dbFn();
      const [asset] = await sql`SELECT a.provider, a.bucket, a.object_key, a.sha256, a.size_bytes
        FROM books b JOIN storage_assets a ON a.id=b.pdf_asset_id
        WHERE b.id=${id} AND b.published AND a.status='verified' AND a.deletion_started_at IS NULL
          AND a.provider IN ('github','backblaze','coritan') AND a.sha256 ~ '^[a-f0-9]{64}$' AND a.size_bytes > 0`;
      if (!asset) return json(res, 404, { message: 'Este livro não está disponível para leitura online.' });
      if (!await allowPdfFn(sql, res, user.id, id, 'read')) return;

      const renderer = await loadRenderer();
      return await renderer.withPdf(asset, async pdf => {
        if ((number ?? first) > pdf.numPages) return json(res, 404, { message: 'Página inexistente.' });
        if (query) return json(res, 200, await renderer.searchPdf(pdf, query, first));
        if (!number) return json(res, 200, { pageCount: pdf.numPages });
        const image = await renderer.renderPageImage(pdf, number, user.username);
        res.setHeader('Content-Type', 'image/jpeg');
        res.setHeader('Content-Disposition', 'inline');
        res.statusCode = 200;
        return res.end(image);
      });
    } catch (error) {
      console.error('[book-pages]', error?.name);
      return json(res, 503, { message: 'Não foi possível preparar a leitura. Tente novamente.' });
    }
  };
}

export default createBookPagesHandler();
