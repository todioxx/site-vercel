import { reserveHash } from '../../storage/reservations.js';
import { createPrivateKey, createSign } from 'node:crypto';
import { currentUser } from '../../lib/auth.js';
import { db } from '../../lib/db.js';
import { json, method } from '../../lib/http.js';

const REPOSITORIES = {
  cover: { id: 1485307705, name: 'todioxx/assets-site' },
  pdf: { id: 1482793226, name: 'todioxx/livros' }
};

function base64url(value) {
  return Buffer.from(value).toString('base64url');
}

function createAppJwt(appId, privateKey) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64url(JSON.stringify({ iat: now - 30, exp: now + 8 * 60, iss: appId }));
  const unsigned = header + '.' + payload;
  const signer = createSign('RSA-SHA256');
  signer.update(unsigned);
  signer.end();
  const keyType = privateKey.includes('-----BEGIN RSA PRIVATE KEY-----') ? 'pkcs1' : 'pkcs8';
  const keyObject = createPrivateKey({ key: privateKey, format: 'pem', type: keyType });
  return unsigned + '.' + signer.sign(keyObject, 'base64url');
}

export default async function handler(req, res) {
  if (!method(req, res, ['POST'])) return;
  try {
    const user = await currentUser(req);
    if (!user || user.role !== 'admin') {
      return json(res, 403, { message: 'Acesso restrito ao administrador.' });
    }

    const appId = process.env.GITHUB_APP_ID;
    const installationId = process.env.GITHUB_APP_INSTALLATION_ID;
    const privateKey = (process.env.GITHUB_APP_PRIVATE_KEY || '')
      .trim()
      .replace(/^['\"]|['\"]$/g, '')
      .replace(/\\r\\n/g, '\n')
      .replace(/\\n/g, '\n')
      .replace(/\r\n/g, '\n');
    if (!appId || !installationId || !privateKey) {
      return json(res, 503, {
        message: 'O envio direto ainda não está configurado. Faltam as credenciais do GitHub App nas variáveis da Vercel.'
      });
    }

    const assetType = req.body?.assetType;
    const target = Object.hasOwn(REPOSITORIES,assetType) ? REPOSITORIES[assetType] : null;
    if (!target) return json(res, 400, { message: 'Tipo de upload inválido.' });

    const sha256=String(req.body?.sha256||'');
    const bookId=String(req.body?.bookId||'');
    if(!/^[a-f0-9]{64}$/.test(sha256))return json(res,400,{message:'SHA-256 obrigatório para autorizar o envio.'});
    const sql=db();
    const duplicates=await sql`SELECT b.title FROM books b JOIN storage_assets a ON (a.id=b.pdf_asset_id OR a.id=b.cover_asset_id) WHERE a.sha256=${sha256} AND b.id IS DISTINCT FROM ${bookId} LIMIT 1`;
    if(duplicates.length)return json(res,409,{message:'Arquivo já vinculado a outro livro: '+duplicates[0].title});
    const token=String(req.body?.reservationToken||'');
    if(!/^[a-f0-9-]{36}$/.test(token))return json(res,400,{message:'Reserva inválida.'});
    if(assetType==='pdf'&&!await reserveHash(sql,sha256,token))return json(res,409,{message:'Arquivo em envio por outra operação.'});
    const jwt = createAppJwt(appId, privateKey);
    const response = await fetch(
      'https://api.github.com/app/installations/' + encodeURIComponent(installationId) + '/access_tokens',
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + jwt,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          repository_ids: [target.id],
          permissions: { contents: 'write' }
        })
      }
    );

    const data = await response.json().catch(() => ({}));
    const repositoryIsScoped = Array.isArray(data.repositories) && data.repositories.some(
      repository => Number(repository.id) === target.id && repository.full_name === target.name
    );
    const permissionsAreMinimal = data.permissions?.contents === 'write' && Object.entries(data.permissions)
      .every(([permission, level]) => (permission === 'contents' && level === 'write') || (permission === 'metadata' && level === 'read'));
    const expiresAt = Date.parse(data.expires_at || '');
    const tokenIsValid = Number.isFinite(expiresAt) && expiresAt > Date.now();

    if (!response.ok || !data.token || !repositoryIsScoped || !permissionsAreMinimal || !tokenIsValid) {
      console.error('GitHub App token creation failed:', response.status, data.message || 'API error');
      return json(res, 502, {
        message: 'O GitHub não emitiu uma autorização válida, limitada ao repositório de livros e às permissões necessárias. Confira a instalação do GitHub App.'
      });
    }

    res.setHeader('Cache-Control', 'no-store, private');
    return json(res, 200, {
      token: data.token,
      expiresAt: data.expires_at,
      repository: target.name
    });
  } catch (error) {
    console.error('GitHub upload authorization error:', error);
    return json(res, 500, { message: 'Não foi possível preparar o envio direto ao GitHub.' });
  }
}
