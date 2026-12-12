CREATE TABLE IF NOT EXISTS storage_upload_reservations (
 sha256 text PRIMARY KEY CHECK (sha256 ~ '^[a-f0-9]{64}$'),
 owner_token text NOT NULL,
 expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS storage_upload_reservations_expiry_idx ON storage_upload_reservations(expires_at);
