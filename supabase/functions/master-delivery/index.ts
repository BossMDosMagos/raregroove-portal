// ============================================================
// 📦 ENTREGA SEGURA — pacote de MASTERS comprado
// ============================================================
// Verifica master_purchases do buyer ANTES de assinar qualquer arquivo.
// NÃO usa profiles.user_level (padrão do b2-presign/Grooveflix).
import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

// Credenciais B2: dedicated masters secrets primeiro; fallback para as
// credenciais já configuradas no projeto (bucket separado é garantido pelo
// B2_MASTERS_BUCKET_ID e pelo prefixo masters/{track_id}/).
const B2_KEY_ID = Deno.env.get('B2_MASTERS_KEY_ID') || Deno.env.get('B2_KEY_ID');
const B2_APPLICATION_KEY = Deno.env.get('B2_MASTERS_APPLICATION_KEY') || Deno.env.get('B2_APPLICATION_KEY');
const BUCKET_NAME = Deno.env.get('B2_MASTERS_BUCKET_NAME') || 'RareGroove-Masters-01';
const BUCKET_ID = Deno.env.get('B2_MASTERS_BUCKET_ID') || Deno.env.get('B2_BUCKET_ID');
const B2_NATIVE_URL = Deno.env.get('B2_MASTERS_NATIVE_URL') || 'https://f005.backblazeb2.com';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Cache-Control': 'no-store',
};

const PAID_KINDS = new Set(['master_wav', 'instrumental', 'letra_pdf', 'certificado']);

function adminClient() {
  return createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function json(payload: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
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

async function b2DownloadAuth(auth: any, prefix: string) {
  const res = await fetch(`${auth.apiUrl}/b2api/v2/b2_get_download_authorization`, {
    method: 'POST',
    headers: { Authorization: auth.authorizationToken, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      bucketId: BUCKET_ID,
      fileNamePrefix: prefix,
      validDurationInSeconds: 900, // 15 min — janela curta
    }),
  });
  if (!res.ok) throw new Error(`b2_get_download_authorization failed: ${res.status}`);
  return res.json();
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  try {
    // 1) Autenticação do comprador pelo JWT enviado pelo Supabase SDK.
    const authHeader = req.headers.get('Authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!token) return json({ error: 'missing_token' }, 401);

    const admin = adminClient();
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    if (authError || !authData?.user) return json({ error: 'unauthorized' }, 401);
    const buyerId = authData.user.id;

    const body = await req.json().catch(() => ({}));
    const trackId = String(body?.track_id || body?.trackId || '').trim();
    if (!/^[0-9a-f-]{36}$/i.test(trackId)) return json({ error: 'invalid_track_id' }, 400);

    const requestedKind = body?.kind ? String(body.kind) : null;
    if (requestedKind && !PAID_KINDS.has(requestedKind)) {
      // preview_mp3 é servido por master-preview, nunca por aqui.
      return json({ error: 'invalid_kind' }, 400);
    }

    // 2) 🔒 PRÉ-REQUISITO: compra paga deste buyer para esta obra.
    const { data: purchase, error: purchaseError } = await admin
      .from('master_purchases')
      .select('id, modalidade, valor, status, granted_at, payment_id, certificate_path, certificate_hash, order_id')
      .eq('buyer_id', buyerId)
      .eq('track_id', trackId)
      .eq('status', 'pago')
      .limit(1)
      .maybeSingle();

    if (purchaseError) throw purchaseError;
    if (!purchase) {
      console.warn('[master-delivery] Acesso negado', { buyerId, trackId });
      return json({ error: 'purchase_required', details: 'Nenhuma compra paga encontrada para esta master.' }, 403);
    }

    // 3) Assets da obra (nunca preview por este endpoint).
    let query = admin.from('master_assets')
      .select('id, kind, b2_key, checksum')
      .eq('track_id', trackId);
    if (requestedKind) query = query.eq('kind', requestedKind);

    const { data: assets, error: assetsError } = await query;
    if (assetsError) throw assetsError;

    const eligible = (assets || []).filter((asset) => {
      // O certificado é gerado pelo sistema, nunca enviado pelo dono.
      if (asset.kind === 'certificado') return false;
      if (!PAID_KINDS.has(asset.kind)) return false;
      // Impede path traversal / assinatura de arquivo de outra obra.
      return String(asset.b2_key || '').startsWith(`masters/${trackId}/`);
    });

    if (eligible.length === 0) return json({ error: 'no_assets' }, 404);

    const { data: terms } = await admin
      .from('master_license_terms')
      .select('modalidade, versao, texto')
      .eq('modalidade', purchase.modalidade)
      .maybeSingle();

    // 4) Assinatura B2 com credenciais exclusivas do bucket de masters.
    const auth = await b2Auth();
    const downloadAuth = await b2DownloadAuth(auth, `masters/${trackId}/`);
    const base = String(auth.downloadUrl || B2_NATIVE_URL).replace(/\/$/, '');

    const files = eligible.map((asset) => ({
      kind: asset.kind,
      checksum: asset.checksum,
      b2_key: asset.b2_key,
      filename: String(asset.b2_key).split('/').pop() || asset.kind,
      // Barras NÃO são codificadas: a API nativa do B2 espera o caminho limpo.
      url: `${base}/file/${BUCKET_NAME}/${asset.b2_key}?Authorization=${downloadAuth.authorizationToken}`,
    }));

    // Certificado: URL assinada do bucket privado, vinculada a este pedido.
    if (purchase.certificate_path) {
      const { data: signed } = await admin.storage
        .from('master-certificates')
        .createSignedUrl(purchase.certificate_path, 900);
      if (signed?.signedUrl) {
        files.push({
          kind: 'certificado',
          checksum: purchase.certificate_hash,
          b2_key: purchase.certificate_path,
          filename: 'certificado-licenciamento.pdf',
          url: signed.signedUrl,
        });
      }
    }

    return json({
      purchase: {
        id: purchase.id,
        order_id: purchase.order_id,
        modalidade: purchase.modalidade,
        valor: purchase.valor,
        payment_id: purchase.payment_id,
        granted_at: purchase.granted_at,
        certificate_hash: purchase.certificate_hash,
      },
      license: terms || null,
      files,
      expiresIn: downloadAuth.validDurationInSeconds,
      storage: 'b2_native',
    });
  } catch (err) {
    console.error('[master-delivery] Erro:', err);
    const message = err instanceof Error ? err.message : 'Erro interno';
    return json({ error: message }, 500);
  }
});
