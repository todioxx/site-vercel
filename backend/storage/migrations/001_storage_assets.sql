BEGIN;
CREATE TABLE IF NOT EXISTS storage_assets (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  provider text NOT NULL CHECK (provider <> ''),
  bucket text NOT NULL CHECK (bucket <> ''),
  object_key text NOT NULL CHECK (object_key <> ''),
  sha256 text CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  size_bytes bigint CHECK (size_bytes >= 0),
  mime_type text,
  status text NOT NULL DEFAULT 'unverified' CHECK (status IN ('unverified','pending','verified','missing','quarantined')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(provider,bucket,object_key)
);
CREATE INDEX IF NOT EXISTS storage_assets_sha256_idx ON storage_assets(sha256) WHERE sha256 IS NOT NULL;
ALTER TABLE books ADD COLUMN IF NOT EXISTS pdf_asset_id bigint REFERENCES storage_assets(id) ON DELETE RESTRICT;
ALTER TABLE books ADD COLUMN IF NOT EXISTS cover_asset_id bigint REFERENCES storage_assets(id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS books_pdf_asset_idx ON books(pdf_asset_id);
CREATE INDEX IF NOT EXISTS books_cover_asset_idx ON books(cover_asset_id);
COMMIT;
