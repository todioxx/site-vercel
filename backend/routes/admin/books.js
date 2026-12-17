import { verifyAsset } from '../../storage/verify.js';
import { deletePhysical, physicalExists } from '../../storage/physical.js';
import { cleanupStagingForHash } from '../../storage/staging-cleanup.js';
import { createPrivateKey, createSign, randomUUID } from 'node:crypto';
import { currentUser } from '../../lib/auth.js';
import { db } from '../../lib/db.js';
import { json, method, readBody } from '../../lib/http.js';

const fields = body => ({
  id: String(body.id || '').trim(),
  title: String(body.title || '').trim(),
  author: String(body.author || '').trim(),
  description: String(body.description || '').trim(),
  year: String(body.year || '').trim(),
  genre: String(body.genre || 'Outros').trim(),
  pages: String(body.pages || '').trim(),
  coverUrl: String(body.coverUrl || '').trim(),
  downloadUrl: String(body.downloadUrl || '').trim(),
  sortOrder: Number.isInteger(Number(body.sortOrder)) ? Number(body.sortOrder) : 0,
  published: body.published !== false
});
const validUrl = value => !value || /^https:\/\//i.test(value);

function base64url(value) {
  return Buffer.from(value).toString('base64url');
}

function createGitHubAppJwt(appId, privateKey) {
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

function coverMatchesTitle(value, title) {
  const path = getManagedCoverPath(value);
  if (!path) return true;
  const slug = String(title || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, 80).replace(/-+$/,'') || 'livro';
  const filename = path.split('/').pop().toLowerCase();
  return filename.startsWith(slug + '-');
}

function getManagedCoverPath(value) {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.hostname !== 'raw.githubusercontent.com' ||
        url.username || url.password || url.search || url.hash) return null;
    const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    if (parts.length !== 5 || parts[0] !== 'todioxx' || parts[1] !== 'assets-site' ||
        parts[2] !== 'main' || parts[3] !== 'book-covers' ||
        parts[4].includes('/') || parts[4] === '.' || parts[4] === '..') return null;
    if (!/^[a-z0-9][a-z0-9._-]*\.(?:jpg|jpeg|png|webp|gif)$/i.test(parts[4])) return null;
    return 'book-covers/' + parts[4];
  } catch {
    return null;
  }
}

function getManagedPdfPath(value) {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.hostname !== 'raw.githubusercontent.com' ||
        url.username || url.password || url.search || url.hash) return null;
    const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    if (parts.length !== 5 || parts[0] !== 'todioxx' || parts[1] !== 'livros' ||
        parts[2] !== 'main' || parts[3] !== 'PDFs' ||
        parts[4].includes('/') || parts[4] === '.' || parts[4] === '..' ||
        !/^[a-z0-9][a-z0-9._-]*\.pdf$/i.test(parts[4])) return null;
    return 'PDFs/' + parts[4];
  } catch {
    return null;
  }
}

async function deleteUnreferencedPdf(sql, oldPdfUrl) {
  const path = getManagedPdfPath(oldPdfUrl);
  if (!path) return;

  const references = await sql`SELECT COUNT(*)::int AS count FROM books WHERE download_url=${oldPdfUrl}`;
  if (Number(references[0]?.count || 0) > 0) return;

  const appId = process.env.GITHUB_APP_ID;
  const installationId = process.env.GITHUB_APP_INSTALLATION_ID;
  const privateKey = (process.env.GITHUB_APP_PRIVATE_KEY || '')
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\r\n/g, '\n');
  if (!appId || !installationId || !privateKey) throw new Error('Credenciais do GitHub App indisponíveis para limpar o PDF antigo.');

  const jwt = createGitHubAppJwt(appId, privateKey);
  const repositoryId = 1482793226;
  const tokenResponse = await fetch(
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
        repository_ids: [repositoryId],
        permissions: { contents: 'write' }
      })
    }
  );
  const tokenData = await tokenResponse.json().catch(() => ({}));
  const scoped = Array.isArray(tokenData.repositories) && tokenData.repositories.some(
    repository => Number(repository.id) === repositoryId && repository.full_name === 'todioxx/livros'
  );
  if (!tokenResponse.ok || !tokenData.token || !scoped || tokenData.permissions?.contents !== 'write') {
    throw new Error('Não foi possível obter autorização restrita para remover o PDF antigo.');
  }

  const headers = {
    Authorization: 'Bearer ' + tokenData.token,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28'
  };
  const encodedPath = path.split('/').map(encodeURIComponent).join('/');
  const fileResponse = await fetch('https://api.github.com/repos/todioxx/livros/contents/' + encodedPath + '?ref=main', { headers });
  if (fileResponse.status === 404) return;
  const fileData = await fileResponse.json().catch(() => ({}));
  if (!fileResponse.ok || !fileData.sha || fileData.path !== path) {
    throw new Error('Não foi possível confirmar o PDF antigo no GitHub.');
  }

  const deleteResponse = await fetch('https://api.github.com/repos/todioxx/livros/contents/' + encodedPath, {
    method: 'DELETE',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: 'Remover PDF substituído sem referências',
      sha: fileData.sha,
      branch: 'main'
    })
  });
  if (!deleteResponse.ok && deleteResponse.status !== 404) {
    const errorData = await deleteResponse.json().catch(() => ({}));
    throw new Error(errorData.message || 'O GitHub não aceitou a exclusão do PDF antigo.');
  }
}

async function deleteUnreferencedCover(sql, oldCoverUrl) {
  const path = getManagedCoverPath(oldCoverUrl);
  if (!path) return;

  const references = await sql`SELECT COUNT(*)::int AS count FROM books WHERE cover_url=${oldCoverUrl}`;
  if (Number(references[0]?.count || 0) > 0) return;

  const appId = process.env.GITHUB_APP_ID;
  const installationId = process.env.GITHUB_APP_INSTALLATION_ID;
  const privateKey = (process.env.GITHUB_APP_PRIVATE_KEY || '')
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\r\n/g, '\n');
  if (!appId || !installationId || !privateKey) throw new Error('Credenciais do GitHub App indisponíveis para limpar a capa antiga.');

  const jwt = createGitHubAppJwt(appId, privateKey);
  const tokenResponse = await fetch(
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
        repository_ids: [1485307705],
        permissions: { contents: 'write' }
      })
    }
  );
  const tokenData = await tokenResponse.json().catch(() => ({}));
  const scoped = Array.isArray(tokenData.repositories) && tokenData.repositories.some(
    repository => Number(repository.id) === 1485307705 && repository.full_name === 'todioxx/assets-site'
  );
  if (!tokenResponse.ok || !tokenData.token || !scoped || tokenData.permissions?.contents !== 'write') {
    throw new Error('Não foi possível obter autorização restrita para remover a capa antiga.');
  }

  const headers = {
    Authorization: 'Bearer ' + tokenData.token,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28'
  };
  const encodedPath = path.split('/').map(encodeURIComponent).join('/');
  const fileResponse = await fetch('https://api.github.com/repos/todioxx/assets-site/contents/' + encodedPath + '?ref=main', { headers });
  if (fileResponse.status === 404) return;
  const fileData = await fileResponse.json().catch(() => ({}));
  if (!fileResponse.ok || !fileData.sha || fileData.path !== path) {
    throw new Error('Não foi possível confirmar o arquivo antigo no GitHub.');
  }

  const deleteResponse = await fetch('https://api.github.com/repos/todioxx/assets-site/contents/' + encodedPath, {
    method: 'DELETE',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: 'Remover capa substituída sem referências',
      sha: fileData.sha,
      branch: 'main'
    })
  });
  if (!deleteResponse.ok && deleteResponse.status !== 404) {
    const errorData = await deleteResponse.json().catch(() => ({}));
    throw new Error(errorData.message || 'O GitHub não aceitou a exclusão da capa antiga.');
  }
}


async function verifyNewAsset(sql,url,kind,id){
  const a=await verifyAsset(url,kind);
  const duplicates=await sql`SELECT b.id FROM books b JOIN storage_assets s ON (s.id=b.pdf_asset_id OR s.id=b.cover_asset_id) WHERE s.sha256=${a.sha256} AND b.id IS DISTINCT FROM ${id} LIMIT 1`;
  if(duplicates.length)throw new Error('Arquivo duplicado.');
  return a;
}

export default async function handler(req, res) {
  if (!method(req, res, ['GET', 'POST', 'PATCH', 'DELETE'])) return;
  try {
    const user = await currentUser(req);
    if (!user || user.role !== 'admin') return json(res, 403, { message: 'Acesso restrito ao administrador.' });
    const sql = db();

    if (req.method === 'GET') {
      const books = await sql`SELECT id,title,author,description,year,genre,pages,cover_url AS "coverUrl",download_url AS "downloadUrl",sort_order AS "sortOrder",published,created_at AS "createdAt" FROM books ORDER BY sort_order ASC,created_at DESC`;
      return json(res, 200, { books });
    }

    const body = await readBody(req);
    if (req.method === 'DELETE') {
      const id = String(body.id || '').trim();
      if (!id) return json(res, 400, { message: 'ID do livro não informado.' });

      const books = await sql`SELECT * FROM books WHERE id=${id} FOR UPDATE`;
      const book = books[0];
      if (!book) return json(res, 404, { message: 'Livro não encontrado.' });

      const linked = await sql`SELECT a.* FROM storage_assets a
        WHERE a.id IN (${book.pdf_asset_id || null}, ${book.cover_asset_id || null})
        ORDER BY a.id`;
      const cleanup = [];
      const purge = [];
      let failed = false;

      for (const asset of linked) {
        const refs = await sql`SELECT count(*)::int AS count FROM books
          WHERE id <> ${id} AND (
            pdf_asset_id=${asset.id} OR cover_asset_id=${asset.id}
            OR (${book.download_url || null}::text IS NOT NULL AND download_url=${book.download_url || null})
            OR (${book.cover_url || null}::text IS NOT NULL AND cover_url=${book.cover_url || null})
          )`;
        if (Number(refs[0]?.count || 0) > 0) {
          cleanup.push({ assetId: asset.id, provider: asset.provider, state: 'shared_preserved', remainingReferences: Number(refs[0].count) });
          continue;
        }

        const busy = await sql`SELECT
          EXISTS(SELECT 1 FROM storage_operations WHERE asset_id=${asset.id} AND state IN ('requested','running')) AS active_operation,
          EXISTS(SELECT 1 FROM storage_upload_reservations WHERE sha256=${asset.sha256} AND expires_at>now()) AS active_reservation`;
        if (busy[0]?.active_operation || busy[0]?.active_reservation) {
          failed = true;
          cleanup.push({ assetId: asset.id, provider: asset.provider, state: 'blocked', reason: busy[0]?.active_operation ? 'active_operation' : 'active_upload_reservation' });
          continue;
        }

        const claimed = await sql`UPDATE storage_assets SET deletion_started_at=now()
          WHERE id=${asset.id} AND status IN ('verified','missing')
          AND (deletion_started_at IS NULL OR deletion_started_at < now()-interval '15 minutes')
          RETURNING id`;
        if (!claimed.length) {
          failed = true;
          cleanup.push({ assetId: asset.id, provider: asset.provider, state: 'blocked', reason: 'asset_not_claimable_or_deletion_in_progress' });
          continue;
        }

        try {
          const replicas = await sql`SELECT * FROM storage_replicas WHERE asset_id=${asset.id} ORDER BY id`;
          const locations = new Map();
          for (const replica of replicas) {
            if (replica.state === 'deleted') continue;
            locations.set([replica.provider, replica.bucket, replica.object_key].join('|'), replica);
          }
          const primaryKey = [asset.provider, asset.bucket, asset.object_key].join('|');
          const primaryWasConfirmedDeleted = replicas.some(replica =>
            replica.state === 'deleted' &&
            [replica.provider, replica.bucket, replica.object_key].join('|') === primaryKey
          );
          if (!locations.has(primaryKey) && !primaryWasConfirmedDeleted) {
            locations.set(primaryKey, {
              provider: asset.provider, bucket: asset.bucket, object_key: asset.object_key, active: true
            });
          }

          for (const location of locations.values()) {
            const target = { ...asset, provider: location.provider, bucket: location.bucket, object_key: location.object_key };
            if (await physicalExists(target)) await deletePhysical(target);
            if (await physicalExists(target)) throw new Error('physical_delete_not_confirmed');
            await sql`UPDATE storage_replicas SET state='deleted'
              WHERE asset_id=${asset.id} AND provider=${location.provider}
                AND bucket=${location.bucket} AND object_key=${location.object_key}`;
          }

          const stagingCleanup = await cleanupStagingForHash(sql, asset.sha256);
          if (stagingCleanup.failed > 0) throw new Error('staging_cleanup_pending');
          await sql`UPDATE storage_assets SET status='missing' WHERE id=${asset.id}`;
          purge.push(asset);
          cleanup.push({
            assetId: asset.id, provider: asset.provider, state: 'physical_deletion_verified',
            replicasChecked: locations.size, stagingDeleted: stagingCleanup.completed
          });
        } catch (error) {
          await sql`UPDATE storage_assets SET deletion_started_at=NULL WHERE id=${asset.id}`;
          failed = true;
          cleanup.push({
            assetId: asset.id, provider: asset.provider, state: 'cleanup_pending',
            message: String(error?.message || error).replace(/[\r\n\t]+/g, ' ').slice(0, 240)
          });
        }
      }

      if (failed) {
        return json(res, 409, {
          ok: false, bookPreserved: true, deletedBookId: null, cleanup,
          message: 'Exclusão incompleta. O cadastro do livro foi preservado; corrija as pendências e tente novamente.'
        });
      }

      try {
        await sql.transaction(tx => {
          const statements = [tx`DELETE FROM books WHERE id=${id} RETURNING id`];
          for (const asset of purge) {
            statements.push(
              tx`DELETE FROM storage_replica_cleanup_operations WHERE asset_id=${asset.id} OR replica_id IN (SELECT id FROM storage_replicas WHERE asset_id=${asset.id})`,
              tx`DELETE FROM storage_write_candidates WHERE object_key=${asset.object_key} OR operation_id IN (SELECT id FROM storage_operations WHERE asset_id=${asset.id})`,
              tx`DELETE FROM storage_operations WHERE asset_id=${asset.id}`,
              tx`DELETE FROM storage_cleanup_queue WHERE asset_id=${asset.id}`,
              tx`DELETE FROM storage_replicas WHERE asset_id=${asset.id}`,
              tx`DELETE FROM storage_staging_objects WHERE sha256=${asset.sha256} AND cleanup_finished_at IS NOT NULL`,
              tx`DELETE FROM storage_upload_reservations WHERE sha256=${asset.sha256} AND NOT EXISTS(SELECT 1 FROM storage_operations o JOIN storage_assets a ON a.id=o.asset_id WHERE a.sha256=${asset.sha256} AND o.state IN ('requested','running'))`,
              tx`DELETE FROM storage_assets WHERE id=${asset.id} AND NOT EXISTS(SELECT 1 FROM books WHERE pdf_asset_id=${asset.id} OR cover_asset_id=${asset.id})`
            );
          }
          return statements;
        });
      } catch (error) {
        for (const asset of purge) {
          await sql`UPDATE storage_assets SET deletion_started_at=NULL WHERE id=${asset.id} AND status='missing'`;
        }
        throw error;
      }
      return json(res, 200, {
        ok: true, deletedBookId: id, cleanup,
        message: 'Livro excluído. Todas as cópias físicas não compartilhadas foram verificadas como ausentes.'
      });
    }

    const b = fields(body);
    if (!b.title || !b.author) return json(res, 400, { message: 'Preencha título e autor.' });
    if (!validUrl(b.coverUrl) || !validUrl(b.downloadUrl)) return json(res, 400, { message: 'Use links HTTPS para capa e arquivo.' });

    const prior=b.id?await sql`SELECT cover_url,download_url FROM books WHERE id=${b.id}`:[]; 
    if(req.method==='PATCH'&&!prior.length)return json(res,404,{message:'Livro não encontrado.'});
    if(!b.coverUrl||!b.downloadUrl)return json(res,400,{message:'Capa e PDF obrigatórios.'});
    const verified=[];
    try {
      if(req.method==='POST'||prior[0]?.cover_url!==b.coverUrl)verified.push(await verifyNewAsset(sql,b.coverUrl,'cover',b.id));
      if(req.method==='POST'||prior[0]?.download_url!==b.downloadUrl)verified.push(await verifyNewAsset(sql,b.downloadUrl,'pdf',b.id));
    } catch(error){return json(res,409,{message:'Verificação de armazenamento falhou: '+error.message});}
    if (req.method === 'POST') {
      const id = b.id || randomUUID();
      await sql.transaction(tx=>[...verified.map(a=>tx`SELECT register_verified_asset(${a.provider},${a.bucket},${a.key},${a.sha256},${a.size})`),tx`INSERT INTO books (id,title,author,description,year,genre,pages,cover_url,download_url,sort_order,published)
        VALUES (${id},${b.title},${b.author},${b.description},${b.year},${b.genre},${b.pages},${b.coverUrl || null},${b.downloadUrl || null},${b.sortOrder},${b.published})`]);
      return json(res, 201, { ok: true, id });
    }

    if (!b.id) return json(res, 400, { message: 'ID do livro não informado.' });
    const previous = await sql`SELECT cover_url,download_url FROM books WHERE id=${b.id} LIMIT 1`;
    if (!previous.length) return json(res, 404, { message: 'Livro não encontrado.' });
    const oldCoverUrl = previous[0].cover_url || null;
    const oldPdfUrl = previous[0].download_url || null;
    const results = await sql.transaction(tx=>[tx`SELECT lock_book_storage_edit(${b.id},${prior[0].cover_url},${prior[0].download_url})`,...verified.map(a=>tx`SELECT register_verified_asset(${a.provider},${a.bucket},${a.key},${a.sha256},${a.size})`),tx`UPDATE books SET title=${b.title},author=${b.author},description=${b.description},year=${b.year},genre=${b.genre},pages=${b.pages},cover_url=${b.coverUrl || null},download_url=${b.downloadUrl || null},sort_order=${b.sortOrder},published=${b.published} WHERE id=${b.id} RETURNING id`]);
    const updated=results[results.length-1];
    if (!updated.length) return json(res, 404, { message: 'Livro não encontrado.' });

    // Retired assets are queued transactionally by Neon; never delete inline.
    return json(res, 200, { ok: true });
  } catch (error) {
    if(error.code==='40001')return json(res,409,{message:'O armazenamento do livro mudou durante a edição. Recarregue e tente novamente.'});
    console.error(error);
    return json(res, 500, { message: 'Não foi possível gerenciar os livros.' });
  }
}
