-- ============================================================
-- MÓDULO ISOLADO: GRAVAÇÕES MASTER ÚNICAS (/masters)
-- ============================================================
-- Nenhuma tabela, coluna, policy ou função do marketplace é alterada.
-- Prefixo obrigatório: master_

-- ------------------------------------------------------------
-- 1. Tabelas
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.master_tracks (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id      uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title         text NOT NULL,
  artista       text NOT NULL,
  capa          text,
  genero        text,
  ano           integer,
  duracao       text,
  status        text NOT NULL DEFAULT 'disponivel' CHECK (status IN ('disponivel', 'vendido')),
  preco_licenca    numeric(10, 2) NOT NULL CHECK (preco_licenca >= 0),
  preco_exclusiva  numeric(10, 2) NOT NULL CHECK (preco_exclusiva >= 0),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.master_tracks IS
  'Vitrine de gravações master únicas. Leitura pública restrita a status=disponivel via RLS.';
COMMENT ON COLUMN public.master_tracks.capa IS
  'URL pública da capa. Ausência = placeholder luxo no frontend.';
COMMENT ON COLUMN public.master_tracks.duracao IS
  'Duração em formato livre (ex.: 03:42).';

CREATE TABLE IF NOT EXISTS public.master_assets (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  track_id   uuid NOT NULL REFERENCES public.master_tracks(id) ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN (
               'master_wav', 'instrumental', 'letra_pdf', 'certificado', 'preview_mp3'
             )),
  b2_key     text NOT NULL,
  checksum   text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT master_assets_track_kind_key UNIQUE (track_id, kind)
);

COMMENT ON COLUMN public.master_assets.b2_key IS
  'Chave no bucket privado RareGroove-Masters-01, no formato masters/{track_id}/{arquivo}.';

CREATE TABLE IF NOT EXISTS public.master_purchases (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  track_id    uuid NOT NULL REFERENCES public.master_tracks(id) ON DELETE RESTRICT,
  buyer_id    uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  modalidade  text NOT NULL CHECK (modalidade IN ('licenca', 'exclusiva')),
  valor       numeric(10, 2) NOT NULL CHECK (valor > 0),
  payment_id  text,
  status      text NOT NULL DEFAULT 'pendente'
                CHECK (status IN ('pendente', 'pago', 'recusado', 'cancelado')),
  granted_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS master_purchases_payment_id_key
  ON public.master_purchases(payment_id)
  WHERE payment_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS master_purchases_buyer_idx
  ON public.master_purchases(buyer_id);
CREATE INDEX IF NOT EXISTS master_purchases_track_idx
  ON public.master_purchases(track_id);

CREATE TABLE IF NOT EXISTS public.master_license_terms (
  modalidade text PRIMARY KEY CHECK (modalidade IN ('licenca', 'exclusiva')),
  versao     integer NOT NULL DEFAULT 1,
  texto      text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Textos-modelo: revisar juridicamente antes da publicação comercial.
INSERT INTO public.master_license_terms (modalidade, versao, texto)
VALUES
  ('licenca', 1,
   'TERMO MODELO — revisar antes da publicação. Licença não exclusiva da gravação master para uso em produção própria, com crédito ao artista. Não transfere a propriedade da obra nem autoriza revenda do arquivo master.'),
  ('exclusiva', 1,
   'TERMO MODELO — revisar antes da publicação. Licença exclusiva da gravação master: a obra é retirada da vitrine no momento da confirmação do pagamento e não será licenciada a terceiros. Não transfere a propriedade autoral da composição.')
ON CONFLICT (modalidade) DO NOTHING;

-- ------------------------------------------------------------
-- 2. RLS
-- ------------------------------------------------------------

ALTER TABLE public.master_tracks      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.master_assets      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.master_purchases   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.master_license_terms ENABLE ROW LEVEL SECURITY;

-- VITRINE: qualquer visitante vê apenas obras disponíveis.
DROP POLICY IF EXISTS "master_tracks_public_available" ON public.master_tracks;
CREATE POLICY "master_tracks_public_available" ON public.master_tracks
  FOR SELECT TO anon, authenticated
  USING (status = 'disponivel');

-- DONO: vê e gerencia todas as suas obras, inclusive vendidas.
DROP POLICY IF EXISTS "master_tracks_owner_all" ON public.master_tracks;
CREATE POLICY "master_tracks_owner_all" ON public.master_tracks
  FOR ALL TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

-- ASSETS: somente o dono da obra (entrega ao comprador é via Edge Function, service_role).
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

-- COMPRAS: o comprador vê apenas as suas. Escrita somente por service_role / RPC.
DROP POLICY IF EXISTS "master_purchases_buyer_select" ON public.master_purchases;
CREATE POLICY "master_purchases_buyer_select" ON public.master_purchases
  FOR SELECT TO authenticated
  USING (buyer_id = auth.uid());

-- TERMOS: leitura pública.
DROP POLICY IF EXISTS "master_license_terms_public_select" ON public.master_license_terms;
CREATE POLICY "master_license_terms_public_select" ON public.master_license_terms
  FOR SELECT TO anon, authenticated
  USING (true);

-- ------------------------------------------------------------
-- 3. RPC de criação de compra pendente (preço calculado no servidor)
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.master_create_purchase(
  p_track_id   uuid,
  p_modalidade text
)
RETURNS public.master_purchases
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner uuid;
  v_valor numeric(10, 2);
  v_compra public.master_purchases;
BEGIN
  IF p_modalidade NOT IN ('licenca', 'exclusiva') THEN
    RAISE EXCEPTION 'modalidade_invalida';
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

  INSERT INTO public.master_purchases (track_id, buyer_id, modalidade, valor)
  VALUES (p_track_id, auth.uid(), p_modalidade, v_valor)
  RETURNING * INTO v_compra;

  RETURN v_compra;
END;
$$;

REVOKE ALL ON FUNCTION public.master_create_purchase(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.master_create_purchase(uuid, text) TO authenticated;

GRANT SELECT ON public.master_tracks TO anon, authenticated;
GRANT SELECT ON public.master_license_terms TO anon, authenticated;
GRANT SELECT ON public.master_assets TO authenticated;
GRANT SELECT ON public.master_purchases TO authenticated;
