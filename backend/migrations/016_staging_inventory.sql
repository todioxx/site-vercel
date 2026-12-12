CREATE TABLE IF NOT EXISTS storage_staging_objects (
 provider text NOT NULL CHECK(provider IN ('backblaze','coritan')),
 object_key text NOT NULL CHECK(object_key ~ '^staging/[a-f0-9-]{36}/[a-f0-9]{64}[.]pdf$'),
 sha256 text NOT NULL CHECK(sha256 ~ '^[a-f0-9]{64}$'),
 reservation_token text NOT NULL,
 eligible_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(provider,object_key)
);
CREATE OR REPLACE VIEW storage_staging_cleanup_candidates AS
SELECT s.* FROM storage_staging_objects s
WHERE s.eligible_at < now()
AND NOT EXISTS (SELECT 1 FROM storage_upload_reservations r WHERE r.sha256=s.sha256 AND r.expires_at>now());
