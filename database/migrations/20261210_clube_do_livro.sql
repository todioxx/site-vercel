-- Todiox: Clube do Livro (MVP gratuito)
-- Aplicar depois de 20261205_moderation.sql. Pode rodar mais de uma vez.

-- Avatar escolhido no criador. Guarda só ids de peças e cores conhecidas
-- (a API valida antes de salvar).
CREATE TABLE IF NOT EXISTS user_avatars (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  config JSONB NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Mesas da biblioteca: cada mesa (A a D) mostra um livro escolhido pelo admin.
CREATE TABLE IF NOT EXISTS world_tables (
  slot TEXT PRIMARY KEY CHECK (slot IN ('A', 'B', 'C', 'D')),
  book_id TEXT REFERENCES books(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Denúncias do chat ao vivo entram na mesma fila de moderação.
ALTER TABLE discussion_reports DROP CONSTRAINT IF EXISTS discussion_reports_target_check;
ALTER TABLE discussion_reports ADD CONSTRAINT discussion_reports_target_check
  CHECK (target IN ('post', 'reply', 'world_chat'));
ALTER TABLE discussion_reports ADD COLUMN IF NOT EXISTS room TEXT;
