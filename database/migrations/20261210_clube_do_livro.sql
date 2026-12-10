-- Todiox: Clube do Livro (MVP gratuito)
-- Aplicar depois de 20261205_moderation.sql. Pode rodar mais de uma vez.

-- O avatar do Clube fica em club_avatars: ver 20261210_clube_do_livro_avatares.sql.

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
