-- Curiosidades do catálogo Todiox.
-- Idempotente: pode ser executada em bancos novos e em instalações onde
-- estas tabelas já foram criadas manualmente.

BEGIN;

CREATE TABLE IF NOT EXISTS public.book_curiosities (
  id BIGSERIAL PRIMARY KEY,
  book_id TEXT NOT NULL REFERENCES public.books(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 8 AND 180),
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 40 AND 900),
  category TEXT NOT NULL DEFAULT 'Literatura',
  source_title TEXT NOT NULL,
  source_url TEXT NOT NULL CHECK (source_url ~ '^https://'),
  sources JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'published', 'rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ,
  reviewed_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS book_curiosities_book_idx
  ON public.book_curiosities (book_id, created_at DESC);

CREATE INDEX IF NOT EXISTS book_curiosities_status_published_idx
  ON public.book_curiosities (status, published_at DESC);

CREATE TABLE IF NOT EXISTS public.book_curiosity_generation (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  last_attempt_at TIMESTAMPTZ,
  last_success_at TIMESTAMPTZ
);

INSERT INTO public.book_curiosity_generation (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

COMMIT;
