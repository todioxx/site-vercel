import { randomUUID } from 'node:crypto';
import { currentUser } from '../lib/auth.js';
import { db } from '../lib/db.js';
import { json, method } from '../lib/http.js';
import { allowPdf } from '../lib/pdf-limits.js';

const pageNumber = value => {
  if (typeof value !== 'string' || !/^[1-9][0-9]{0,5}$/.test(value)) return null;
  return Number(value);
};

const safeErrorCode = value => typeof value === 'string' && /^[A-Z0-9_]{2,40}$/.test(value) ? value : undefined;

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
    let stage = 'session';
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

      stage = 'catalog';
      const sql = dbFn();
      const [asset] = await sql`SELECT a.provider, a.bucket, a.object_key, a.sha256, a.size_bytes
        FROM books b JOIN storage_assets a ON a.id=b.pdf_asset_id
        WHERE b.id=${id} AND b.published AND a.status='verified' AND a.deletion_started_at IS NULL
          AND a.provider IN ('github','backblaze','coritan') AND a.sha256 ~ '^[a-f0-9]{64}$' AND a.size_bytes > 0`;
      if (!asset) return json(res, 404, { message: 'Este livro não está disponível para leitura online.' });
      stage = 'quota';
      if (!await allowPdfFn(sql, res, user.id, id, 'read')) return;

      stage = 'renderer';
      const renderer = await loadRenderer();
      stage = 'open';
      return await renderer.withPdf(asset, async pdf => {
        if ((number ?? first) > pdf.numPages) return json(res, 404, { message: 'Página inexistente.' });
        if (query) {
          stage = 'search';
          return json(res, 200, await renderer.searchPdf(pdf, query, first));
        }
        if (!number) return json(res, 200, { pageCount: pdf.numPages });
        stage = 'page';
        const image = await renderer.renderPageImage(pdf, number, user.username);
        res.setHeader('Content-Type', 'image/jpeg');
        res.setHeader('Content-Disposition', 'inline');
        res.statusCode = 200;
        return res.end(image);
      });
    } catch (error) {
      const reference = randomUUID().slice(0, 8);
      const reason = safeErrorCode(error?.code);
      console.error('[book-pages]', {
        reference, stage, reason,
        cause: safeErrorCode(error?.cause?.code),
        network: safeErrorCode(error?.cause?.cause?.code)
      });
      const message = stage === 'quota' && reason === '42883'
        ? 'A configuração de leitura ainda não está disponível.'
        : reason === 'PDF_SOURCE_UNAVAILABLE'
          ? 'O arquivo não pôde ser lido no armazenamento.'
          : 'Não foi possível preparar a leitura. Tente novamente.';
      return json(res, 503, { message: message + ' Referência: ' + reference + '.', reference });
    }
  };
}

export default createBookPagesHandler();
