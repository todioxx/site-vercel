import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { db } from '../../lib/db.js';
import { json, method, readBody } from '../../lib/http.js';

export default async function handler(req, res) {
  if (!method(req, res, ['POST'])) return;
  try {
    const b = await readBody(req);
    const email = String(b.email || '').trim().toLowerCase();
    const password = String(b.password || '');
    const firstName = String(b.firstName || '').trim();
    const lastName = String(b.lastName || '').trim();

    if (!/^\S+@\S+\.\S+$/.test(email) || password.length < 8 || !firstName || !lastName) {
      return json(res, 400, { message: 'Informe nome, sobrenome, e-mail válido e senha com pelo menos 8 caracteres.' });
    }

    const sql = db();
    const exists = await sql`SELECT id FROM users WHERE email = ${email} LIMIT 1`;
    if (exists.length) return json(res, 409, { message: 'Este e-mail já tem cadastro. Tente entrar.' });

    const id = randomUUID();
    const passwordHash = await bcrypt.hash(password, 12);
    const role = email === String(process.env.ADMIN_EMAIL || '').toLowerCase() ? 'admin' : 'member';

    // O administrador fará a aprovação manualmente pelo Neon.
    await sql`INSERT INTO users(id, email, password_hash, first_name, last_name, role, status)
      VALUES(${id}, ${email}, ${passwordHash}, ${firstName}, ${lastName}, ${role}, 'pending_approval')`;

    return json(res, 201, {
      state: 'OWNER_APPROVAL_REQUIRED',
      message: 'Seu cadastro foi recebido. Aguarde a aprovação do administrador.'
    });
  } catch (e) {
    console.error(e);
    return json(res, 500, { message: 'Não foi possível criar sua conta.' });
  }
}
