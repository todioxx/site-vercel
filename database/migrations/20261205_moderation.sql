-- Todiox: denúncias de mensagens e feed de moderação
-- Aplicar depois de 20261204_book_discussions.sql.

CREATE TABLE IF NOT EXISTS discussion_reports (
  id BIGSERIAL PRIMARY KEY,
  target TEXT NOT NULL CHECK (target IN ('post', 'reply')),
  -- id original da conversa/resposta; continua preenchido mesmo depois que a mensagem é apagada
  target_id BIGINT NOT NULL,
  -- ligações com o conteúdo atual (viram NULL quando a mensagem é apagada)
  discussion_id BIGINT REFERENCES book_discussions(id) ON DELETE SET NULL,
  reply_id BIGINT REFERENCES discussion_replies(id) ON DELETE SET NULL,
  book_id TEXT REFERENCES books(id) ON DELETE SET NULL,
  reporter_id UUID REFERENCES users(id) ON DELETE SET NULL,
  reason TEXT NOT NULL CHECK (reason IN ('spoiler', 'ofensivo', 'spam', 'outro')),
  details TEXT NOT NULL DEFAULT '' CHECK (char_length(details) <= 500),
  -- cópia do texto e do autor no momento da denúncia, para a moderação ver o que foi denunciado
  body_snapshot TEXT NOT NULL,
  author_username TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
  resolved_by UUID REFERENCES users(id) ON DELETE SET NULL,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Cada pessoa só pode ter uma denúncia aberta por mensagem.
CREATE UNIQUE INDEX IF NOT EXISTS discussion_reports_open_unique
  ON discussion_reports(target, target_id, reporter_id) WHERE status = 'open';

CREATE INDEX IF NOT EXISTS discussion_reports_status_idx
  ON discussion_reports(status, created_at);

-- Feed de moderação: mensagens mais recentes de todos os livros.
CREATE INDEX IF NOT EXISTS book_discussions_created_idx ON book_discussions(created_at DESC);
CREATE INDEX IF NOT EXISTS discussion_replies_created_idx ON discussion_replies(created_at DESC);
