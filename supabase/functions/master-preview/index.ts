// ============================================================
// 🎧 PRÉVIA PÚBLICA — somente kind='preview_mp3'
// ============================================================
// Nunca assina master_wav/instrumental/letra_pdf/certificado.
// Entrega dos arquivos comprados é feita por master-delivery, que
// exige master_purchases do buyer.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

// Mesmo padrão de fallback de master-delivery: secrets dedicados primeiro.
const B2_KEY_ID = Deno.env.get('B2_MASTERS_KEY_ID') || Deno.env.get('B2_KEY_ID');
const B2_APPLICATION_KEY = Deno.env.get('B2_MASTERS_APPLICATION_KEY') || Deno.env.get('B2_APPLICATION_KEY');
const BUCKET_NAME = Deno.env.get('B2_MASTERS_BUCKET_NAME') || 'RareGroove-Masters-01';
const BUCKET_ID = Deno.env.get('B2_MASTERS_BUCKET_ID') || Deno.env.get('B2_BUCKET_ID');
const B2_NATIVE_URL = Deno.env.get('B2_MASTERS_NATIVE_URL') || 'https://f005.backblazeb2.com';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function adminClient() {
  return createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function json(payload: Record<string, unknown>, status = 200, cacheControl = 'private, max-age=30') {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': cacheControl },
  });
}

async function b2Auth() {
  if (!B2_KEY_ID || !B2_APPLICATION_KEY || !BUCKET_ID) {
    throw new Error('Credenciais B2_MASTERS_* não configuradas');
  }
  const encoded = btoa(`${B2_KEY_ID}:${B2_APPLICATION_KEY}`);
  const res = await fetch('https://api.backblazeb2.com/b2api/v2/b2_authorize_account', {
    method: 'POST',
    headers: { Authorization: `Basic ${encoded}`, 'Content-Type': 'application/json' },
    body: '{}',
  });
  if (!res.ok) throw new Error(`B2 auth failed: ${res.status}`);
  return res.json();
}

async function b2DownloadAuth(auth: any, key: string) {
  const res = await fetch(`${auth.apiUrl}/b2api/v2/b2_get_download_authorization`, {
    method: 'POST',
    headers: { Authorization: auth.authorizationToken, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      bucketId: BUCKET_ID,
      fileNamePrefix: key, // escopo exato do arquivo de prévia
      validDurationInSeconds: 300, // 5 min
    }),
  });
  if (!res.ok) throw new Error(`b2_get_download_authorization failed: ${res.status}`);
  return res.json();
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  try {
    const body = await req.json().catch(() => ({}));
    const trackId = String(body?.track_id || body?.trackId || '').trim();
    if (!/^[0-9a-f-]{36}$/i.test(trackId)) {
      return json({ error: 'invalid_track_id' }, 400, 'no-store');
    }

    const admin = adminClient();
    const { data: asset, error } = await admin
      .from('master_assets')
      .select('b2_key, checksum')
      .eq('track_id', trackId)
      .eq('kind', 'preview_mp3')
      .maybeSingle();

    if (error) throw error;
    if (!asset) return json({ error: 'preview_unavailable' }, 404, 'no-store');

    const key = String(asset.b2_key);
    // Defesa em profundidade: a chave deve pertencer à obra e ser preview.
    if (!key.startsWith(`masters/${trackId}/`) || !key.toLowerCase().endsWith('.mp3')) {
      return json({ error: 'invalid_preview_key' }, 403, 'no-store');
    }

    const auth = await b2Auth();
    const downloadAuth = await b2DownloadAuth(auth, key);
    const base = String(auth.downloadUrl || B2_NATIVE_URL).replace(/\/$/, '');

    return json({
      url: `${base}/file/${BUCKET_NAME}/${key}?Authorization=${downloadAuth.authorizationToken}`,
      expiresIn: downloadAuth.validDurationInSeconds,
      checksum: asset.checksum,
      storage: 'b2_native',
    });
  } catch (err) {
    console.error('[master-preview] Erro:', err);
    const message = err instanceof Error ? err.message : 'Erro interno';
    return json({ error: message }, 500, 'no-store');
  }
});
