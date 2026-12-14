-- ============================================================
-- MASTERON STUDIO: prévia automática por trava de tempo
-- ============================================================
-- O dono escolhe, no cadastro, quantos segundos da master serão
-- liberados como prévia. Nenhum arquivo de prévia é enviado: a
-- Edge Function master-preview entrega apenas os bytes do áudio
-- principal equivalentes ao tempo configurado.
--
-- preview_seconds = 60 (padrão), entre 10 e 600 segundos.
-- Faixas antigas que já possuem preview_mp3 continuam usando o
-- arquivo de prévia existente.

ALTER TABLE public.master_tracks
  ADD COLUMN IF NOT EXISTS preview_seconds integer NOT NULL DEFAULT 60;

ALTER TABLE public.master_tracks
  DROP CONSTRAINT IF EXISTS master_tracks_preview_seconds_check;

ALTER TABLE public.master_tracks
  ADD CONSTRAINT master_tracks_preview_seconds_check
  CHECK (preview_seconds >= 10 AND preview_seconds <= 600);

-- As permissões da tabela são por coluna. A nova coluna precisa de
-- GRANT explícito para o PostgREST (anon/authenticated) e para as
-- Edge Functions (service_role).
GRANT SELECT (preview_seconds)
  ON public.master_tracks TO anon, authenticated, service_role;

GRANT INSERT (preview_seconds)
  ON public.master_tracks TO authenticated, service_role;

GRANT UPDATE (preview_seconds)
  ON public.master_tracks TO authenticated, service_role;

COMMENT ON COLUMN public.master_tracks.preview_seconds IS
  'Duração da prévia pública em segundos; a Edge Function master-preview entrega somente esse trecho do áudio principal.';
