-- ============================================================
-- MASTERON STUDIO: cadastro e envio de masters por qualquer
-- usuário autenticado (não apenas Dono/Admin).
-- ============================================================
-- Cada usuário gerencia apenas as próprias obras. A leitura
-- pública da vitrine continua restrita a status = 'disponivel'.
-- Nenhuma tabela do marketplace é alterada.

-- ------------------------------------------------------------
-- 1. master_tracks: dono da obra gerencia a própria obra
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "master_tracks_owner_all" ON public.master_tracks;
CREATE POLICY "master_tracks_owner_all" ON public.master_tracks
  FOR ALL TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

-- Garante privilégios de escrita para usuários autenticados
-- (a RLS acima limita cada linha ao próprio dono).
GRANT SELECT, INSERT, UPDATE, DELETE ON public.master_tracks TO authenticated;

-- ------------------------------------------------------------
-- 2. master_assets: dono da obra gerencia os próprios assets
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "master_assets_owner_all" ON public.master_assets;
CREATE POLICY "master_assets_owner_all" ON public.master_assets
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.master_tracks t
      WHERE t.id = master_assets.track_id AND t.owner_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.master_tracks t
      WHERE t.id = master_assets.track_id AND t.owner_id = auth.uid()
    )
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.master_assets TO authenticated;
