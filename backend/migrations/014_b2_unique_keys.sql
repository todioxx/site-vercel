CREATE OR REPLACE FUNCTION public.sync_book_storage_assets()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE k text; p text; b text; a bigint;
BEGIN
 IF TG_OP='INSERT' OR NEW.download_url IS DISTINCT FROM OLD.download_url THEN
 NEW.pdf_asset_id := NULL;
 k := substring(NEW.download_url from '^https://raw[.]githubusercontent[.]com/todioxx/livros/main/(PDFs/[a-zA-Z0-9._-]+[.]pdf)$');
 p := 'github'; b := 'todioxx/livros';
 IF k IS NULL THEN
 k := substring(NEW.download_url from '^https://site-vercel-vert[.]vercel[.]app/api/pdf-file[?]key=PDFs%2F([a-f0-9]{64}(?:-[a-f0-9]{32})?)[.]pdf(&provider=coritan)?$');
 IF k IS NOT NULL THEN
 p := CASE WHEN NEW.download_url LIKE '%&provider=coritan' THEN 'coritan' ELSE 'backblaze' END;
 b := 'configured-pdf-bucket'; k := 'PDFs/'||k||'.pdf';
 END IF;
 END IF;
 IF k IS NOT NULL THEN
 INSERT INTO storage_assets(provider,bucket,object_key,sha256,mime_type) VALUES(p,b,k,CASE WHEN p<>'github' THEN substring(k from '[a-f0-9]{64}') ELSE NULL END,'application/pdf') ON CONFLICT(provider,bucket,object_key) DO UPDATE SET object_key=EXCLUDED.object_key RETURNING id INTO a;
 NEW.pdf_asset_id := a;
 END IF;
 END IF;
 IF TG_OP='INSERT' OR NEW.cover_url IS DISTINCT FROM OLD.cover_url THEN
 NEW.cover_asset_id := NULL;
 k := substring(NEW.cover_url from '^https://raw[.]githubusercontent[.]com/todioxx/assets-site/main/(book-covers/[a-zA-Z0-9._-]+)$');
 IF k IS NOT NULL THEN
 INSERT INTO storage_assets(provider,bucket,object_key) VALUES('github','todioxx/assets-site',k) ON CONFLICT(provider,bucket,object_key) DO UPDATE SET object_key=EXCLUDED.object_key RETURNING id INTO a;
 NEW.cover_asset_id := a;
 END IF;
 END IF;
 RETURN NEW;
END $function$
;
CREATE OR REPLACE FUNCTION public.finish_storage_migration(op bigint, dest text, dest_bucket text, dest_key text)
 RETURNS boolean
 LANGUAGE plpgsql
AS $function$ DECLARE o storage_operations%ROWTYPE; a storage_assets%ROWTYPE; new_url text; BEGIN SELECT * INTO o FROM storage_operations WHERE id=op AND state='running' AND action='migrate' FOR UPDATE; IF NOT FOUND OR o.destination<>dest THEN RETURN false; END IF; SELECT * INTO a FROM storage_assets WHERE id=o.asset_id FOR UPDATE; IF a.sha256<>o.expected_sha256 OR a.deletion_started_at IS NOT NULL OR NOT EXISTS(SELECT 1 FROM books WHERE pdf_asset_id=a.id) OR NOT (CASE WHEN dest='backblaze' THEN dest_key ~ ('^PDFs/'||a.sha256||'-[a-f0-9]{32}[.]pdf THEN RETURN false; END IF; IF dest='github' AND dest_bucket='todioxx/livros' THEN new_url='https://raw.githubusercontent.com/todioxx/livros/main/'||dest_key; ELSIF dest IN ('backblaze','coritan') AND dest_bucket='configured-pdf-bucket' THEN new_url='https://site-vercel-vert.vercel.app/api/pdf-file?key=PDFs%2F'||substring(dest_key from 6)||CASE WHEN dest='coritan' THEN '&provider=coritan' ELSE '' END; ELSE RETURN false; END IF; INSERT INTO storage_replicas(asset_id,provider,bucket,object_key,state,verified_at) VALUES(a.id,dest,dest_bucket,dest_key,'verified',now()) ON CONFLICT(provider,bucket,object_key) DO UPDATE SET state='verified',verified_at=now() WHERE storage_replicas.asset_id=a.id; IF NOT FOUND THEN RAISE EXCEPTION 'Replica identity conflict'; END IF; UPDATE storage_replicas SET state='retired' WHERE asset_id=a.id AND provider=a.provider AND bucket=a.bucket AND object_key=a.object_key; UPDATE storage_assets SET provider=dest,bucket=dest_bucket,object_key=dest_key WHERE id=a.id; UPDATE books SET download_url=new_url WHERE pdf_asset_id=a.id; UPDATE storage_operations SET state='completed',finished_at=now() WHERE id=op; RETURN true; END $function$
) ELSE dest_key='PDFs/'||a.sha256||'.pdf' END) THEN RETURN false; END IF; IF dest='github' AND dest_bucket='todioxx/livros' THEN new_url='https://raw.githubusercontent.com/todioxx/livros/main/'||dest_key; ELSIF dest IN ('backblaze','coritan') AND dest_bucket='configured-pdf-bucket' THEN new_url='https://site-vercel-vert.vercel.app/api/pdf-file?key=PDFs%2F'||a.sha256||'.pdf'||CASE WHEN dest='coritan' THEN '&provider=coritan' ELSE '' END; ELSE RETURN false; END IF; INSERT INTO storage_replicas(asset_id,provider,bucket,object_key,state,verified_at) VALUES(a.id,dest,dest_bucket,dest_key,'verified',now()) ON CONFLICT(provider,bucket,object_key) DO UPDATE SET state='verified',verified_at=now() WHERE storage_replicas.asset_id=a.id; IF NOT FOUND THEN RAISE EXCEPTION 'Replica identity conflict'; END IF; UPDATE storage_replicas SET state='retired' WHERE asset_id=a.id AND provider=a.provider AND bucket=a.bucket AND object_key=a.object_key; UPDATE storage_assets SET provider=dest,bucket=dest_bucket,object_key=dest_key WHERE id=a.id; UPDATE books SET download_url=new_url WHERE pdf_asset_id=a.id; UPDATE storage_operations SET state='completed',finished_at=now() WHERE id=op; RETURN true; END $function$
;
