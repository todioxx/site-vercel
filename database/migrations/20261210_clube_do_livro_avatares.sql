-- Todiox: Clube do Livro, tabela de avatares.
-- O banco já tinha uma tabela "user_avatars" com outro formato, então o
-- avatar do Clube fica numa tabela própria. Não mexe na user_avatars.
-- Pode rodar mais de uma vez.

CREATE TABLE IF NOT EXISTS club_avatars (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  config JSONB NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
