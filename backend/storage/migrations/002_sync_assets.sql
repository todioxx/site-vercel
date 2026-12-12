CREATE OR REPLACE FUNCTION sync_book_storage_assets() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE k text; p text; b text; a bigint;
BEGIN
 IF TG_OP='INSERT' OR NEW.download_url IS DISTINCT FROM OLD.download_url THEN
 NEW.pdf_asset_id := NULL;
 k := substring(NEW.download_url from '^https://raw[.]githubusercontent[.]com/todioxx/livros/main/(PDFs/[a-zA-Z0-9._-]+[.]pdf)$');
 p := 'github'; b := 'todioxx/livros';
 IF k IS NULL THEN
 k := substring(NEW.download_url from '^https://site-vercel-vert[.]vercel[.]app/api/pdf-file[?]key=PDFs%2F([a-f0-9]{64})[.]pdf(&provider=coritan)?$');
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
END $$;
CREATE OR REPLACE TRIGGER sync_book_storage_assets_trigger BEFORE INSERT OR UPDATE OF download_url,cover_url ON books FOR EACH ROW EXECUTE FUNCTION sync_book_storage_assets();
