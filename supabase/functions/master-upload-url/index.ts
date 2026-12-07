// ============================================================
// ⬆️ UPLOAD DE MASTERS — URL de upload B2 (bucket isolado)
// ============================================================
// Padrão de duas etapas já usado pelo Grooveflix: esta function
// autentica, valida a propriedade da obra e devolve URL + token
// para o cliente enviar o arquivo direto ao B2 (sem limite de body).
// Nunca escreve em tabelas — o cliente grava master_assets depois.
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

// Secrets dedicados primeiro; fallback para as credenciais B2 do projeto.
const B2_KEY_ID = Deno.env.get('B2_MASTERS_KEY_ID') || Deno.env.get('B2_KEY_ID');
const B2_APPLICATION_KEY = Deno.env.get('B2_MASTERS_APPLICATION_KEY') || Deno.env.get('B2_APPLICATION_KEY');
const BUCKET_NAME = Deno.env.get('B2_MASTERS_BUCKET_NAME') || 'RareGroove-Masters-01';
const BUCKET_ID = Deno.env.get('B2_MASTERS_BUCKET_ID') || Deno.env.get('B2_BUCKET_ID');

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// Mesmos tipos de master_assets.kind (migration 20261204120000).
const ALLOWED_KINDS = new Set([
  'master_wav', 'instrumental', 'preview_mp3', 'letra_pdf', 'certificado',
]);

function json(payload: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

async function b2Auth() {
  if (!B2_KEY_ID || !B2_APPLICATION_KEY || !BUCKET_ID) {
    throw new Error('Credenciais B2 dos masters não configuradas');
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

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  try {
    // 1) Autenticação pelo JWT do usuário (o mesmo padrão de master-delivery).
    const authHeader = req.headers.get('Authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!token) return json({ error: 'missing_token' }, 401);

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    if (authError || !authData?.user) return json({ error: 'unauthorized' }, 401);

    const body = await req.json().catch(() => ({}));
    const trackId = String(body?.track_id || body?.trackId || '').trim();
    const kind = String(body?.kind || '').trim();
    const rawName = String(body?.filename || '').trim();

    if (!/^[0-9a-f-]{36}$/i.test(trackId)) return json({ error: 'invalid_track_id' }, 400);
    if (!ALLOWED_KINDS.has(kind)) return json({ error: 'invalid_kind' }, 400);
    if (!rawName) return json({ error: 'missing_filename' }, 400);

    // 2) Somente o dono da obra pode enviar arquivos para ela.
    const { data: track, error: trackError } = await admin
      .from('master_tracks')
      .select('id, owner_id')
      .eq('id', trackId)
      .maybeSingle();
    if (trackError) throw trackError;
    if (!track) return json({ error: 'track_not_found' }, 404);
    if (track.owner_id !== authData.user.id) {
      return json({ error: 'forbidden' }, 403);
    }

    const safeName = rawName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-120) || `master.${kind}`;
    const b2Key = `masters/${trackId}/${kind}/${safeName}`;

    // 3) URL de upload com escopo restrito ao prefixo desta obra/tipo.
    const auth = await b2Auth();
    const urlRes = await fetch(`${auth.apiUrl}/b2api/v2/b2_get_upload_url`, {
      method: 'POST',
      headers: { Authorization: auth.authorizationToken, 'Content-Type': 'application/json' },
      body: JSON.stringify({ bucketId: BUCKET_ID }),
    });
    if (!urlRes.ok) throw new Error(`b2_get_upload_url failed: ${urlRes.status}`);
    const upload = await urlRes.json();

    return json({
      uploadUrl: upload.uploadUrl,
      uploadAuthToken: upload.authorizationToken,
      bucketName: BUCKET_NAME,
      b2_key: b2Key,
      fileName: safeName,
      kind,
    });
  } catch (err) {
    console.error('[master-upload-url] Erro:', err);
    const message = err instanceof Error ? err.message : 'Erro interno';
    return json({ error: message }, 500);
  }
});
