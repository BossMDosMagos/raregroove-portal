-- ============================================================
-- MASTERON STUDIO — suspensão automática por denúncias
-- ============================================================
-- Quando o número de denúncias de uma obra atinge o limite,
-- o status da master passa para 'suspenso' (sai da vitrine).
-- ============================================================

CREATE OR REPLACE FUNCTION public.master_suspend_on_report()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_report_count integer;
  v_threshold integer := 3;
BEGIN
  -- Incrementa o contador de denúncias da obra.
  UPDATE public.master_tracks
     SET report_count = coalesce(report_count, 0) + 1,
         reported_at = now()
   WHERE id = NEW.track_id
   RETURNING report_count INTO v_report_count;

  -- Se atingiu o limite, suspende automaticamente a obra.
  IF v_report_count >= v_threshold THEN
    UPDATE public.master_tracks
       SET status = 'suspenso',
           updated_at = now()
     WHERE id = NEW.track_id
       AND status <> 'suspenso';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_master_suspend_on_report ON public.master_copyright_reports;
CREATE TRIGGER trg_master_suspend_on_report
  AFTER INSERT ON public.master_copyright_reports
  FOR EACH ROW
  EXECUTE FUNCTION public.master_suspend_on_report();

COMMENT ON FUNCTION public.master_suspend_on_report() IS
  'Suspende automaticamente master_tracks quando report_count >= 3.';
