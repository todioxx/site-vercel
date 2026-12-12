ALTER TABLE storage_staging_objects ADD COLUMN IF NOT EXISTS cleanup_started_at timestamptz;
ALTER TABLE storage_staging_objects ADD COLUMN IF NOT EXISTS cleanup_finished_at timestamptz;
ALTER TABLE storage_staging_objects ADD COLUMN IF NOT EXISTS cleanup_error text;
CREATE OR REPLACE FUNCTION claim_staging_cleanup(p text,k text,h text) RETURNS boolean LANGUAGE plpgsql AS $fn$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(h,0));
 IF EXISTS(SELECT 1 FROM storage_upload_reservations WHERE sha256=h AND expires_at>now()) THEN RETURN false; END IF;
 UPDATE storage_staging_objects SET cleanup_started_at=now(),cleanup_error=NULL
 WHERE provider=p AND object_key=k AND sha256=h AND eligible_at<now()
 AND cleanup_finished_at IS NULL AND (cleanup_started_at IS NULL OR cleanup_started_at<now()-interval '15 minutes');
 RETURN FOUND;
END $fn$;
