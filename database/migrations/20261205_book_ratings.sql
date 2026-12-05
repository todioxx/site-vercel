-- Todiox: avaliações de livros (1 a 5 estrelas)
-- Usada por backend/routes/ratings.js e backend/routes/books.js.
-- Se a tabela já foi criada à mão no Neon, este arquivo não altera nada (IF NOT EXISTS);
-- confira apenas se ela tem a chave (book_id, user_id), exigida pelo ON CONFLICT de ratings.js.

CREATE TABLE IF NOT EXISTS book_ratings (
  book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (book_id, user_id)
);

CREATE INDEX IF NOT EXISTS book_ratings_user_idx ON book_ratings(user_id);
