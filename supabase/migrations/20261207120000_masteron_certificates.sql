-- ============================================================
-- MASTERON STUDIO — cadastro compartilhado, aceite e certificado
-- ============================================================
-- Reaproveita profiles/profiles.is_admin, master_tracks, master_assets
-- e master_purchases. Nenhuma coluna de catálogo físico é alterada.

-- ------------------------------------------------------------
-- 1. Colunas de pedido / aceite / certificado
-- ------------------------------------------------------------
ALTER TABLE public.master_purchases
  ADD COLUMN IF NOT EXISTS order_id text,
  ADD COLUMN IF NOT EXISTS accepted_at timestamptz,
  ADD COLUMN IF NOT EXISTS buyer_ip text,
  ADD COLUMN IF NOT EXISTS terms_version integer,
  ADD COLUMN IF NOT EXISTS certificate_hash text,
  ADD COLUMN IF NOT EXISTS certificate_path text;

CREATE UNIQUE INDEX IF NOT EXISTS master_purchases_order_id_key
  ON public.master_purchases(order_id) WHERE order_id IS NOT NULL;

-- ------------------------------------------------------------
-- 2. RPC de compra com aceite expresso e cadastro completo
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.master_create_purchase_v2(
  p_track_id    uuid,
  p_modalidade  text,
  p_accepted_at timestamptz
)
RETURNS public.master_purchases
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner   uuid;
  v_valor   numeric(10, 2);
  v_nome    text;
  v_doc     text;
  v_termos  integer;
  v_compra  public.master_purchases;
BEGIN
  IF p_modalidade NOT IN ('licenca', 'exclusiva') THEN
    RAISE EXCEPTION 'modalidade_invalida';
  END IF;
  IF p_accepted_at IS NULL THEN
    RAISE EXCEPTION 'termos_nao_aceitos';
  END IF;

  SELECT owner_id,
         CASE WHEN p_modalidade = 'licenca' THEN preco_licenca ELSE preco_exclusiva END
    INTO v_owner, v_valor
    FROM public.master_tracks
   WHERE id = p_track_id AND status = 'disponivel';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'master_indisponivel';
  END IF;
  IF v_owner = auth.uid() THEN
    RAISE EXCEPTION 'nao_pode_comprar_propria_master';
  END IF;

  -- Dados cadastrais do adquirente são obrigatários para o certificado.
  SELECT full_name, cpf_cnpj INTO v_nome, v_doc
    FROM public.profiles WHERE id = auth.uid();
  IF coalesce(btrim(coalesce(v_nome, '')), '') = '' OR
     coalesce(btrim(coalesce(v_doc, '')), '') = '' THEN
    RAISE EXCEPTION 'cadastro_incompleto';
  END IF;

  SELECT versao INTO v_termos FROM public.master_license_terms
   WHERE modalidade = p_modalidade;

  INSERT INTO public.master_purchases
    (track_id, buyer_id, modalidade, valor, order_id, accepted_at, terms_version)
  VALUES
    (p_track_id, auth.uid(), p_modalidade, v_valor,
     'MON-' || to_char(now(), 'YYYYMMDD') || '-' || upper(substr(gen_random_uuid()::text, 1, 6)),
     p_accepted_at, coalesce(v_termos, 1))
  RETURNING * INTO v_compra;

  RETURN v_compra;
END;
$$;

REVOKE ALL ON FUNCTION public.master_create_purchase_v2(uuid, text, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.master_create_purchase_v2(uuid, text, timestamptz) TO authenticated;

-- ------------------------------------------------------------
-- 3. RLS: somente Dono/Admin (profiles.is_admin) gerencia masters
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "master_tracks_owner_all" ON public.master_tracks;
CREATE POLICY "master_tracks_owner_all" ON public.master_tracks
  FOR ALL TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.profiles p
             WHERE p.id = auth.uid() AND p.is_admin = true)
  )
  WITH CHECK (
    owner_id = auth.uid() AND
    EXISTS (SELECT 1 FROM public.profiles p
             WHERE p.id = auth.uid() AND p.is_admin = true)
  );

DROP POLICY IF EXISTS "master_assets_owner_all" ON public.master_assets;
CREATE POLICY "master_assets_owner_all" ON public.master_assets
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.master_tracks t
        JOIN public.profiles p ON p.id = auth.uid() AND p.is_admin = true
       WHERE t.id = master_assets.track_id AND t.owner_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.master_tracks t
        JOIN public.profiles p ON p.id = auth.uid() AND p.is_admin = true
       WHERE t.id = master_assets.track_id AND t.owner_id = auth.uid()
    )
  );

-- ------------------------------------------------------------
-- 4. Bucket privado dos certificados + leitura só do comprador
-- ------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('master-certificates', 'master-certificates', false, 10485760, ARRAY['application/pdf'])
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "master_certificates_buyer_select" ON storage.objects;
CREATE POLICY "master_certificates_buyer_select" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'master-certificates' AND
    EXISTS (
      SELECT 1 FROM public.master_purchases p
       WHERE p.id::text = (storage.foldername(name))[1]
         AND p.buyer_id = auth.uid()
         AND p.status = 'pago'
    )
  );

-- ------------------------------------------------------------
-- 5. Dados cadastrais padrão do titular/licenciante
-- ------------------------------------------------------------
UPDATE public.profiles
   SET full_name = 'Josemyr da Silva Olegário',
       cpf_cnpj = '93125224772',
       updated_at = now()
 WHERE email = 'raregroovecdseswapsafe@gmail.com'
   AND coalesce(full_name, '') <> 'Josemyr da Silva Olegário';
