ALTER TABLE storage_replicas ADD COLUMN IF NOT EXISTS retired_at timestamptz;
ALTER TABLE storage_operations ADD COLUMN IF NOT EXISTS started_at timestamptz;
CREATE OR REPLACE FUNCTION stamp_replica_retirement() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.state='retired' AND OLD.state IS DISTINCT FROM NEW.state THEN NEW.retired_at=now(); END IF; RETURN NEW; END $$;
CREATE OR REPLACE TRIGGER stamp_replica_retirement_trigger BEFORE UPDATE ON storage_replicas FOR EACH ROW EXECUTE FUNCTION stamp_replica_retirement();
CREATE OR REPLACE VIEW storage_recovery_audit AS SELECT id,asset_id,action,destination,state,started_at,requested_at FROM storage_operations WHERE state='running' AND coalesce(started_at,requested_at)<now()-interval '15 minutes';
CREATE OR REPLACE VIEW storage_retired_replica_audit AS SELECT r.*,a.sha256,a.size_bytes FROM storage_replicas r JOIN storage_assets a ON a.id=r.asset_id WHERE r.state='retired' AND r.retired_at<=now()-interval '24 hours' AND (r.provider,r.bucket,r.object_key) IS DISTINCT FROM (a.provider,a.bucket,a.object_key);
