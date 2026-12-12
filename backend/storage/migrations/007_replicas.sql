CREATE TABLE IF NOT EXISTS storage_replicas (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 asset_id bigint NOT NULL REFERENCES storage_assets(id) ON DELETE RESTRICT,
 provider text NOT NULL CHECK(provider IN ('github','backblaze','coritan')),
 bucket text NOT NULL,
 object_key text NOT NULL,
 state text NOT NULL CHECK(state IN ('staging','verified','retired','deleting','deleted','failed')),
 verified_at timestamptz,
 UNIQUE(provider,bucket,object_key)
);
INSERT INTO storage_replicas(asset_id,provider,bucket,object_key,state,verified_at)
SELECT id,provider,bucket,object_key,CASE WHEN status='verified' THEN 'verified' ELSE 'staging' END,CASE WHEN status='verified' THEN now() END FROM storage_assets ON CONFLICT DO NOTHING;
ALTER TABLE storage_operations ADD COLUMN IF NOT EXISTS error_message text;
ALTER TABLE storage_operations ADD COLUMN IF NOT EXISTS finished_at timestamptz;
