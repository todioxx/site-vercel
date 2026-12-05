-- Todiox: índices para a paginação das discussões
-- Aplicar uma única vez no banco Neon de produção, depois de 20261204_book_discussions.sql.
-- A API pagina por id (cursor), então os índices seguem (livro/conversa, id).

CREATE INDEX IF NOT EXISTS book_discussions_book_id_idx
  ON book_discussions(book_id, id DESC);

CREATE INDEX IF NOT EXISTS discussion_replies_discussion_id_idx
  ON discussion_replies(discussion_id, id DESC);
