-- Permite que apenas admins alterem as faixas de frete pelo painel.
-- Sem estas policies o UPDATE/INSERT/DELETE é bloqueado silenciosamente pelo RLS
-- (PostgREST devolve 200 com array vazio, sem erro).
DROP POLICY IF EXISTS "shipping_rates_admin_update" ON public.shipping_rates;
CREATE POLICY "shipping_rates_admin_update"
  ON public.shipping_rates FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid() AND profiles.is_admin = TRUE
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid() AND profiles.is_admin = TRUE
    )
  );

DROP POLICY IF EXISTS "shipping_rates_admin_insert" ON public.shipping_rates;
CREATE POLICY "shipping_rates_admin_insert"
  ON public.shipping_rates FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid() AND profiles.is_admin = TRUE
    )
  );

DROP POLICY IF EXISTS "shipping_rates_admin_delete" ON public.shipping_rates;
CREATE POLICY "shipping_rates_admin_delete"
  ON public.shipping_rates FOR DELETE
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid() AND profiles.is_admin = TRUE
    )
  );
