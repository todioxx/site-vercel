-- Limpeza de estruturas legadas que não participam mais dos fluxos atuais.
-- Não remove livros, usuários, sessões, favoritos ou curiosidades cadastradas.

BEGIN;

DROP TABLE IF EXISTS public.book_curiosity_generation;
DROP TABLE IF EXISTS public.email_verification_tokens;

ALTER TABLE public.users
  ALTER COLUMN status SET DEFAULT 'pending_approval';

ALTER TABLE public.users
  DROP CONSTRAINT IF EXISTS users_status_check;

ALTER TABLE public.users
  ADD CONSTRAINT users_status_check
  CHECK (status IN ('pending_approval', 'approved', 'rejected'));

COMMIT;
