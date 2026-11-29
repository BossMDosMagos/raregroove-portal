-- Tabela de frete com origem no Rio de Janeiro (CEP 20000-000).
-- Substitui as 5 faixas genéricas anteriores pelas 7 faixas exatas definidas.
DELETE FROM public.shipping_rates;

INSERT INTO public.shipping_rates (cep_start, cep_end, price, estimated_days, max_weight_kg, active)
VALUES
  ('20000000', '28999999', 18.00,  3, 1, TRUE), -- RJ
  ('01000000', '19999999', 23.00,  5, 1, TRUE), -- SP
  ('29000000', '39999999', 23.00,  6, 1, TRUE), -- ES e MG
  ('80000000', '99999999', 28.00,  8, 1, TRUE), -- Sul (PR, SC, RS)
  ('70000000', '79999999', 31.00,  9, 1, TRUE), -- Centro-Oeste
  ('40000000', '65999999', 39.00, 12, 1, TRUE), -- Nordeste
  ('66000000', '69999999', 47.00, 15, 1, TRUE); -- Norte

UPDATE public.platform_settings
SET default_shipping_from_cep = '20000000'
WHERE id = 1;
