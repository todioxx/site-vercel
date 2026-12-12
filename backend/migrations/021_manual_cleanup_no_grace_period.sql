-- Manual deletion policy: remove fixed waiting periods while retaining safety gates.
-- Physical cleanup is still invoked only by an explicit administrator action.

UPDATE storage_staging_objects
SET eligible_at = now()
WHERE cleanup_finished_at IS NULL;

CREATE OR REPLACE VIEW storage_staging_cleanup_candidates AS
SELECT s.*
FROM storage_staging_objects s
WHERE s.eligible_at <= now()
  AND s.cleanup_finished_at IS NULL
  AND (s.cleanup_started_at IS NULL OR s.cleanup_started_at < now() - interval '15 minutes')
  AND NOT EXISTS (
    SELECT 1
    FROM storage_upload_reservations r
    WHERE r.sha256 = s.sha256
      AND r.expires_at > now()
  );

CREATE OR REPLACE FUNCTION claim_staging_cleanup(p text, k text, h text)
RETURNS boolean
LANGUAGE plpgsql
AS $fn$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(h, 0));

  IF EXISTS (
    SELECT 1 FROM storage_upload_reservations
    WHERE sha256 = h AND expires_at > now()
  ) THEN
    RETURN false;
  END IF;

  UPDATE storage_staging_objects
  SET cleanup_started_at = now(), cleanup_error = NULL
  WHERE provider = p
    AND object_key = k
    AND sha256 = h
    AND eligible_at <= now()
    AND cleanup_finished_at IS NULL
    AND (cleanup_started_at IS NULL OR cleanup_started_at < now() - interval '15 minutes');

  RETURN FOUND;
END
$fn$;

UPDATE storage_cleanup_queue SET eligible_at = now();

CREATE OR REPLACE FUNCTION queue_retired_book_assets()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.pdf_asset_id IS NOT NULL AND (TG_OP = 'DELETE' OR OLD.pdf_asset_id IS DISTINCT FROM NEW.pdf_asset_id) THEN
    INSERT INTO storage_cleanup_queue(asset_id, eligible_at)
    VALUES (OLD.pdf_asset_id, now())
    ON CONFLICT(asset_id) DO UPDATE SET eligible_at = now();
  END IF;

  IF OLD.cover_asset_id IS NOT NULL AND (TG_OP = 'DELETE' OR OLD.cover_asset_id IS DISTINCT FROM NEW.cover_asset_id) THEN
    INSERT INTO storage_cleanup_queue(asset_id, eligible_at)
    VALUES (OLD.cover_asset_id, now())
    ON CONFLICT(asset_id) DO UPDATE SET eligible_at = now();
  END IF;

  RETURN NULL;
END
$$;

CREATE OR REPLACE VIEW storage_unattached_writes AS
SELECT c.*
FROM storage_write_candidates c
WHERE NOT EXISTS (
  SELECT 1 FROM storage_assets a
  WHERE a.provider = c.provider AND a.object_key = c.object_key
)
AND NOT EXISTS (
  SELECT 1 FROM storage_replicas r
  WHERE r.provider = c.provider AND r.object_key = c.object_key
)
AND c.created_at <= now()
AND NOT EXISTS (
  SELECT 1 FROM storage_upload_reservations u
  WHERE u.sha256 = c.sha256 AND u.expires_at > now()
)
AND NOT EXISTS (
  SELECT 1 FROM storage_operations o
  WHERE o.id = c.operation_id AND o.state IN ('requested', 'running')
);
