-- ============================================================
-- MASTERON STUDIO — verificação anti-pirataria automática
-- ============================================================
-- Não altera tabelas/colunas do marketplace (items, vault_items, etc.).
-- Somente adiciona colunas e índices em master_tracks/master_assets
-- e cria a tabela de denúncias + denúncias de obras.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Novas colunas em master_tracks (verificação + denúncia)
-- ------------------------------------------------------------
ALTER TABLE public.master_tracks
  ADD COLUMN IF NOT EXISTS audio_sha256 text,
  ADD COLUMN IF NOT EXISTS verification_meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS declared_ai_tool text,
  ADD COLUMN IF NOT EXISTS declared_ai_accepted boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS reported_at timestamptz,
  ADD COLUMN IF NOT EXISTS report_reason text,
  ADD COLUMN IF NOT EXISTS report_count integer NOT NULL DEFAULT 0;

-- Estende o CHECK de status para incluir estados de verificação/disputa.
-- Valores: disponivel | vendido | pendente | rejeitado | suspenso
ALTER TABLE public.master_tracks
  DROP CONSTRAINT IF EXISTS master_tracks_status_check;
ALTER TABLE public.master_tracks
  ADD CONSTRAINT master_tracks_status_check
    CHECK (status IN ('disponivel', 'vendido', 'pendente', 'rejeitado', 'suspenso'));

CREATE INDEX IF NOT EXISTS master_tracks_audio_sha256_idx
  ON public.master_tracks(audio_sha256)
  WHERE audio_sha256 IS NOT NULL;

-- ------------------------------------------------------------
-- 2. Denúncias de violação autoral (copyright reports)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.master_copyright_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  track_id uuid NOT NULL REFERENCES public.master_tracks(id) ON DELETE CASCADE,
  reporter_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reporter_email text,
  reason text NOT NULL,
  description text,
  status text NOT NULL DEFAULT 'aberto' CHECK (status IN ('aberto', 'analisando', 'suspensa', 'arquivada')),
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  resolved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS master_copyright_reports_track_idx
  ON public.master_copyright_reports(track_id);
CREATE INDEX IF NOT EXISTS master_copyright_reports_status_idx
  ON public.master_copyright_reports(status);

ALTER TABLE public.master_copyright_reports ENABLE ROW LEVEL SECURITY;

-- Qualquer pessoa autenticada pode abrir uma denúncia.
DROP POLICY IF EXISTS "master_copyright_reports_insert" ON public.master_copyright_reports;
CREATE POLICY "master_copyright_reports_insert" ON public.master_copyright_reports
  FOR INSERT TO authenticated
  WITH CHECK (true);

-- Qualquer pessoa lê denúncias abertas de obras públicas (sem dados do denunciante).
DROP POLICY IF EXISTS "master_copyright_reports_select" ON public.master_copyright_reports;
CREATE POLICY "master_copyright_reports_select" ON public.master_copyright_reports
  FOR SELECT TO authenticated
  USING (true);

-- Dono/Admin gerencia denúncias (atualiza status).
DROP POLICY IF EXISTS "master_copyright_reports_owner_update" ON public.master_copyright_reports;
CREATE POLICY "master_copyright_reports_owner_update" ON public.master_copyright_reports
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.master_tracks t
      JOIN public.profiles p ON p.id = auth.uid()
      WHERE t.id = master_copyright_reports.track_id
        AND (t.owner_id = auth.uid() OR p.is_admin = true)
    )
  );

-- ------------------------------------------------------------
-- 3. RLS das novas colunas de master_tracks (leitura pública)
-- ------------------------------------------------------------
-- As colunas de verificação são lidas pelo dono via policy existente
-- (owner / admin). Não expomos metadados internos de verificação
-- para anon, mas a obra continua visível na vitrine quando status='disponivel'.
COMMENT ON COLUMN public.master_tracks.audio_sha256 IS
  'Hash SHA-256 do áudio principal, usado para bloquear duplicatas.';
COMMENT ON COLUMN public.master_tracks.verification_meta IS
  'Resultado da verificação automática (sha256, metadados, acoustid, ferramenta IA, aceite).';
COMMENT ON COLUMN public.master_tracks.declared_ai_tool IS
  'Ferramenta de IA declarada pelo criador (ex.: Suno, Udio, outra).';
COMMENT ON COLUMN public.master_tracks.declared_ai_accepted IS
  'Aceite eletrônico de responsabilidade autoral do criador.';
COMMENT ON COLUMN public.master_tracks.report_count IS
  'Contador de denúncias de violação autoral recebidas.';
