import { json } from './http.js';

const reasons = {
  book: 'Limite deste livro em 5 minutos atingido.',
  gap: 'Aguarde entre downloads.',
  minute: 'Limite de downloads por minuto atingido.',
  hour: 'Limite de downloads por hora atingido.',
  day: 'Limite de downloads em 24 horas atingido.',
  blocked: 'Muitas tentativas consecutivas.',
  read: 'Limite de autorizações de leitura atingido.'
};

// The caller must resolve both identifiers server-side from a validated session and book.
export async function allowPdf(sql, res, userId, bookId, kind) {
  const [decision] = await sql`SELECT * FROM pdf_authorize(${userId}::uuid,${bookId}::text,${kind}::text)`;
  if (decision.retry_seconds === 0) return true;
  const retryAfter = Number(decision.retry_seconds);
  const wait = retryAfter < 60 ? retryAfter + ' s' : Math.ceil(retryAfter / 60) + ' min';
  const message = reasons[decision.reason] + ' Tente novamente em ' + wait + '.';
  res.setHeader('Retry-After', String(retryAfter));
  json(res, 429, { message, retryAfter, reason: decision.reason, kind });
  return false;
}
