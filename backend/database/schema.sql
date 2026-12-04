CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE TABLE IF NOT EXISTS users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), username text NOT NULL UNIQUE, email text NOT NULL UNIQUE, password_hash text NOT NULL, role text NOT NULL DEFAULT 'member' CHECK (role IN ('member','admin')), status text NOT NULL DEFAULT 'pending_email' CHECK (status IN ('pending_email','pending_approval','approved','rejected')), email_verified_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
-- Migração para instalações existentes: deriva o usuário da parte anterior ao @ do e-mail.
ALTER TABLE users ADD COLUMN IF NOT EXISTS username text;
UPDATE users SET username=lower(split_part(email,'@',1)) WHERE username IS NULL OR btrim(username)='';
ALTER TABLE users ALTER COLUMN username SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower_unique ON users (lower(username));
ALTER TABLE users DROP COLUMN IF EXISTS first_name;
ALTER TABLE users DROP COLUMN IF EXISTS last_name;
CREATE TABLE IF NOT EXISTS books (id text PRIMARY KEY, title text NOT NULL, author text NOT NULL DEFAULT '', description text NOT NULL DEFAULT '', year text, genre text NOT NULL DEFAULT 'Outros', pages text, cover_url text, download_url text, sort_order integer NOT NULL DEFAULT 0, published boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS favorites (user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, book_id text NOT NULL REFERENCES books(id) ON DELETE CASCADE, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(user_id,book_id));
CREATE TABLE IF NOT EXISTS sessions (token_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), last_seen_at timestamptz);
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS last_seen_at timestamptz;
CREATE TABLE IF NOT EXISTS email_verification_tokens (token_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at timestamptz NOT NULL, used_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions(user_id);
CREATE INDEX IF NOT EXISTS books_order_idx ON books(sort_order,created_at DESC);
CREATE INDEX IF NOT EXISTS sessions_last_seen_idx ON sessions(last_seen_at DESC);
