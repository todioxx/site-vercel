CREATE TABLE IF NOT EXISTS storage_replica_cleanup_operations (
 id bigserial PRIMARY KEY,
 replica_id bigint NOT NULL REFERENCES storage_replicas(id) ON DELETE RESTRICT,
 asset_id bigint NOT NULL REFERENCES storage_assets(id) ON DELETE RESTRICT,
 expected_sha256 text NOT NULL CHECK(expected_sha256 ~ '^[a-f0-9]{64}$'),
 state text NOT NULL DEFAULT 'requested' CHECK(state IN ('requested','running','completed','failed','cancelled')),
 requested_at timestamptz NOT NULL DEFAULT now(),
 started_at timestamptz,
 finished_at timestamptz,
 error_message text,
 CONSTRAINT storage_replica_cleanup_one_active UNIQUE(replica_id,state)
);
CREATE INDEX IF NOT EXISTS storage_replica_cleanup_queue_idx
 ON storage_replica_cleanup_operations(state,requested_at);
