-- Todiox: estante com status, progresso de leitura e anotações particulares
-- Aplicar uma única vez no Neon. Pode ser executada de novo sem efeito (IF NOT EXISTS).

-- A tabela favorites passa a representar a relação da pessoa com o livro:
--   is_favorite  -> o coração / "Minha lista" (todas as linhas antigas continuam favoritas)
--   status       -> estante: quero_ler, lendo, lido, abandonado
--   current_page -> última página aberta no leitor
--   page_count   -> total de páginas do PDF (lido pelo leitor)
ALTER TABLE favorites ADD COLUMN IF NOT EXISTS is_favorite BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE favorites ADD COLUMN IF NOT EXISTS status TEXT
  CHECK (status IN ('quero_ler', 'lendo', 'lido', 'abandonado'));
ALTER TABLE favorites ADD COLUMN IF NOT EXISTS current_page INTEGER CHECK (current_page >= 1);
ALTER TABLE favorites ADD COLUMN IF NOT EXISTS page_count INTEGER CHECK (page_count >= 1);
ALTER TABLE favorites ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- Anotações particulares: só quem escreveu consegue ler (nem administradores têm rota para elas).
CREATE TABLE IF NOT EXISTS book_notes (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  page INTEGER CHECK (page >= 1),
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 5000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS book_notes_user_book_idx ON book_notes(user_id, book_id, page, id);
