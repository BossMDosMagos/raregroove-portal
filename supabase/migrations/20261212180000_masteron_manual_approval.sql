-- ============================================================
-- MASTERON STUDIO: aprovação manual de obra (exceção)
-- ============================================================
-- Disponível somente para Dono/Admin (profiles.is_admin = true).
-- Não altera o fluxo automático: a verificação anti-pirataria
-- continua publicando/rejeitando normalmente. Este RPC serve
-- apenas para liberar casos pontuais revisados manualmente.

CREATE OR REPLACE FUNCTION public.master_admin_approve_track(p_track_id uuid)
RETURNS public.master_tracks
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_admin boolean;
  v_track public.master_tracks;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;

  SELECT COALESCE(p.is_admin, false)
    INTO v_is_admin
    FROM public.profiles p
   WHERE p.id = auth.uid();

  IF NOT COALESCE(v_is_admin, false) THEN
    RAISE EXCEPTION 'not_authorized';
  END IF;

  UPDATE public.master_tracks
     SET status = 'disponivel',
         verification_meta = COALESCE(verification_meta, '{}'::jsonb) || jsonb_build_object(
           'status', 'aprovado_manual',
           'manual_approved_at', now(),
           'manual_approved_by', auth.uid()
         ),
         updated_at = now()
   WHERE id = p_track_id
     AND status IN ('pendente', 'rejeitado')
   RETURNING * INTO v_track;

  IF v_track.id IS NULL THEN
    RAISE EXCEPTION 'track_not_found_or_not_approvable';
  END IF;

  RETURN v_track;
END;
$$;

REVOKE ALL ON FUNCTION public.master_admin_approve_track(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.master_admin_approve_track(uuid) TO authenticated;

COMMENT ON FUNCTION public.master_admin_approve_track(uuid) IS
  'Aprovação manual de master pendente/rejeitada, exclusiva para Dono/Admin.';
