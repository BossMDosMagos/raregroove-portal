-- ============================================================
-- MASTERON STUDIO: upload de álbum completo (várias faixas)
-- ============================================================
-- Decisão de modelagem: um álbum é apenas um agrupamento de
-- master_tracks. Cada faixa continua sendo uma master única,
-- com licença, verificação anti-pirataria e certificado próprios.
-- Isso mantém intactos checkout, webhooks e emissão de certificado.
--
-- album_id     identificador comum gerado no envio em lote
-- album_title  título do álbum exibido na vitrine
-- album_artist crédito principal do álbum
-- track_number ordem da faixa dentro do álbum (1-based)

ALTER TABLE public.master_tracks
  ADD COLUMN IF NOT EXISTS album_id uuid,
  ADD COLUMN IF NOT EXISTS album_title text,
  ADD COLUMN IF NOT EXISTS album_artist text,
  ADD COLUMN IF NOT EXISTS track_number integer;

CREATE INDEX IF NOT EXISTS master_tracks_album_id_idx
  ON public.master_tracks (album_id)
  WHERE album_id IS NOT NULL;

-- As permissões da tabela são por coluna. Novas colunas precisam
-- de GRANT explícito para o PostgREST (anon/authenticated) e para
-- as Edge Functions (service_role).
GRANT SELECT (album_id, album_title, album_artist, track_number)
  ON public.master_tracks TO anon, authenticated, service_role;

GRANT INSERT (album_id, album_title, album_artist, track_number)
  ON public.master_tracks TO authenticated, service_role;

GRANT UPDATE (album_id, album_title, album_artist, track_number)
  ON public.master_tracks TO authenticated, service_role;

COMMENT ON COLUMN public.master_tracks.album_id IS
  'Agrupamento de faixas enviadas juntas como álbum no MasterOn Studio.';
COMMENT ON COLUMN public.master_tracks.track_number IS
  'Posição da faixa dentro do álbum (1-based).';
