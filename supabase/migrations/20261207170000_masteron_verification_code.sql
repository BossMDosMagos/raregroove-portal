-- ============================================================
-- MASTERON STUDIO — código de verificação pública do certificado
-- ============================================================
-- Adiciona verification_code (ex.: MST-XXXXXXXX) para consulta
-- pública de autenticidade sem expor dados sensíveis.
-- ============================================================

ALTER TABLE public.master_purchases
  ADD COLUMN IF NOT EXISTS verification_code text;

CREATE UNIQUE INDEX IF NOT EXISTS master_purchases_verification_code_key
  ON public.master_purchases(verification_code)
  WHERE verification_code IS NOT NULL;

-- Função auxiliar para gerar código MST-XXXXXXXX (8 alfanuméricos maiúsculos)
CREATE OR REPLACE FUNCTION public.master_generate_verification_code()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_code text;
  v_chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_len integer := 8;
  v_i integer := 0;
BEGIN
  LOOP
    v_code := 'MST-';
    FOR v_i IN 1..v_len LOOP
      v_code := v_code || substr(v_chars, floor(random() * length(v_chars))::int + 1, 1);
    END LOOP;
    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.master_purchases WHERE verification_code = v_code
    );
  END LOOP;
  RETURN v_code;
END;
$$;

COMMENT ON COLUMN public.master_purchases.verification_code IS
  'Código público de verificação do certificado (ex.: MST-ABCD1234).';
