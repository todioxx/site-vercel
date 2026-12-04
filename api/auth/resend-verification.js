import { Resend } from 'resend';
import { db } from '../../lib/db.js';
import { json, method, readBody } from '../../lib/http.js';
import { createVerificationToken } from '../../lib/auth.js';

function verificationUrl(token) {
  const base = String(process.env.APP_URL || '').trim().replace(/\/+$/, '');
  const url = new URL('/api/auth/verify', base);
  url.searchParams.set('token', token);
  return url.toString();
}

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

export default async function handler(req, res) {
  if (!method(req, res, ['POST'])) return;
  const generic = { message: 'Se a conta existir e ainda precisar de confirmação, enviaremos um novo link. Verifique também a pasta de spam.' };
  try {
    const body = await readBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email)) return json(res, 200, generic);
    if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM || !process.env.APP_URL) {
      return json(res, 503, { message: 'O envio de e-mail não está configurado no servidor.' });
    }

    const sql = db();
    const rows = await sql`SELECT id, first_name FROM users WHERE email=${email} AND status='pending_email' AND email_verified_at IS NULL LIMIT 1`;
    if (!rows[0]) return json(res, 200, generic);

    // Evita reenvios repetidos: no máximo um novo link por minuto para cada conta.
    const recent = await sql`SELECT token_hash FROM email_verification_tokens WHERE user_id=${rows[0].id} AND created_at > now() - interval '60 seconds' LIMIT 1`;
    if (recent.length) return json(res, 200, generic);

    await sql`UPDATE email_verification_tokens SET used_at=now() WHERE user_id=${rows[0].id} AND used_at IS NULL`;
    const token = await createVerificationToken(rows[0].id);
    const link = verificationUrl(token);
    const resend = new Resend(process.env.RESEND_API_KEY);
    const result = await resend.emails.send({
      from: process.env.EMAIL_FROM,
      to: email,
      subject: 'Confirme seu e-mail — Todiox',
      html: `<p>Olá, ${escapeHtml(rows[0].first_name)}!</p><p>Use o link abaixo para confirmar seu endereço de e-mail:</p><p><a href="${link}">Confirmar meu e-mail</a></p><p>Este link expira em 24 horas.</p>`
    });
    if (result?.error) {
      console.error('Resend error:', result.error);
      return json(res, 502, { message: 'Não foi possível enviar o e-mail agora. Tente novamente em alguns minutos.' });
    }
    return json(res, 200, generic);
  } catch (error) {
    console.error('Resend verification error:', error);
    return json(res, 500, { message: 'Não foi possível reenviar o e-mail agora.' });
  }
}
