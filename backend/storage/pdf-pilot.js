// Narrow rollout: the Worker accepts only this verified Coritan object.
export const pilotKey = 'PDFs/o-mundo-de-gelo-e-fogo--2863c47861b751592a0debfcbbff774a4934c4de0e1e4c8a67f8fccfde96fcba--b9a2dbff85d74374a440deb461416b0e.pdf';
export const pilotId = 'c0f62aee-5219-49d9-9603-fb557c0dbd4b';

export function openProtectedBook(res, download) {
  res.setHeader('Location', (download ? '/?livro=' : '/reader.html?bookId=') + pilotId);
  res.statusCode = 302;
  return res.end();
}
