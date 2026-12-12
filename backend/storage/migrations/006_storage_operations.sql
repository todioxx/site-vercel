CREATE TABLE IF NOT EXISTS storage_operations (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 asset_id bigint NOT NULL REFERENCES storage_assets(id) ON DELETE RESTRICT,
 action text NOT NULL CHECK(action IN ('migrate','delete')),
 destination text CHECK(destination IN ('github','backblaze','coritan')),
 expected_sha256 text NOT NULL CHECK(expected_sha256 ~ '^[a-f0-9]{64}$'),
 state text NOT NULL DEFAULT 'requested' CHECK(state IN ('requested','running','completed','failed','cancelled')),
 requested_at timestamptz NOT NULL DEFAULT now(),
 CHECK ((action='migrate' AND destination IS NOT NULL) OR (action='delete' AND destination IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS storage_operations_one_active ON storage_operations(asset_id) WHERE state IN ('requested','running');
