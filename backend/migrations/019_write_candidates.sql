CREATE TABLE IF NOT EXISTS storage_write_candidates (
 provider text NOT NULL CHECK(provider='backblaze'),
 object_key text NOT NULL CHECK(object_key ~ '^PDFs/[a-f0-9]{64}-[a-f0-9]{32}[.]pdf$'),
 sha256 text NOT NULL CHECK(sha256 ~ '^[a-f0-9]{64}$'),
 reservation_token text,
 operation_id bigint REFERENCES storage_operations(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 verified_at timestamptz,
 PRIMARY KEY(provider,object_key),
 CHECK((reservation_token IS NULL) <> (operation_id IS NULL))
);
CREATE OR REPLACE VIEW storage_unattached_writes AS
 SELECT c.* FROM storage_write_candidates c
 WHERE NOT EXISTS(SELECT 1 FROM storage_assets a WHERE a.provider=c.provider AND a.object_key=c.object_key)
 AND NOT EXISTS(SELECT 1 FROM storage_replicas r WHERE r.provider=c.provider AND r.object_key=c.object_key)
 AND c.created_at<now()-interval '24 hours'
 AND NOT EXISTS(SELECT 1 FROM storage_upload_reservations u WHERE u.sha256=c.sha256 AND u.expires_at>now())
 AND NOT EXISTS(SELECT 1 FROM storage_operations o WHERE o.id=c.operation_id AND o.state IN ('requested','running'));
