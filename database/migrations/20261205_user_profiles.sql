-- Todiox: perfis públicos, biografia, avatar e controles de privacidade.
-- Aplicar manualmente após revisar no ambiente desejado; não executar automaticamente em produção.
-- Os dados atuais de users.username/created_at e favorites são preservados e usados diretamente.

CREATE TABLE IF NOT EXISTS user_profiles (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL DEFAULT '' CHECK (char_length(display_name) <= 80),
  avatar_url TEXT CHECK (avatar_url IS NULL OR char_length(avatar_url) <= 2048),
  bio TEXT NOT NULL DEFAULT '' CHECK (char_length(bio) <= 500),
  profile_visible BOOLEAN NOT NULL DEFAULT false,
  shelf_visible BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
