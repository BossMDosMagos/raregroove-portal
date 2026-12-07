// ============================================================
// 🔒 FORK ISOLADO — preferência de pagamento dos MASTERS
// ============================================================
// NÃO altera mp-create-preference (notification_url original intacta).
// Este function só aceita POST com metadata.kind === 'master' e aponta
// o webhook para process-master-purchase.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const PRODUCTION_URL = "https://portalraregroove.com";
const WEBHOOK_URL =
  "https://hlfirfukbrisfpebaaur.supabase.co/functions/v1/process-master-purchase";
const MASTER_REFERENCE = /^MASTER-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Registra IP e aceite eletrônico no pedido antes de abrir o checkout. */
async function registerAcceptance(externalReference: string, metadata: any, req: Request) {
  try {
    const purchaseId = String(externalReference).slice('MASTER-'.length);
    if (!/^[0-9a-f-]{36}$/i.test(purchaseId)) return;
    const forwarded = req.headers.get('x-forwarded-for') || '';
    const ip = (req.headers.get('cf-connecting-ip') || forwarded.split(',')[0] ||
                req.headers.get('x-real-ip') || '').trim();
    const acceptedAt = metadata?.accepted_at ? String(metadata.accepted_at) : null;
    if (!ip && !acceptedAt) return;
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const patch: Record<string, unknown> = {};
    if (ip) patch.buyer_ip = ip;
    if (acceptedAt && !Number.isNaN(new Date(acceptedAt).getTime())) patch.accepted_at = acceptedAt;
    await admin.from('master_purchases').update(patch).eq('id', purchaseId);
  } catch (err) {
    console.error('[master-preference] Falha ao registrar aceite/IP:', err);
  }
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  // Validação extra: somente POST.
  if (req.method !== 'POST') {
    return new Response(
      JSON.stringify({ error: 'method_not_allowed' }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 405 }
    );
  }

  try {
    const body = await req.json();
    const { item, items, payer, back_urls, external_reference, auto_return, metadata } = body ?? {};

    // 🔒 Somente masters. Rejeita qualquer metadata que não seja kind:'master'.
    if (metadata?.kind !== 'master') {
      console.warn('[master-preference] Rejeitado: metadata.kind !== master');
      return new Response(
        JSON.stringify({ error: 'master_only', details: 'metadata.kind deve ser master' }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 400 }
      );
    }

    if (!metadata.trackId || !metadata.modalidade || !metadata.buyerId) {
      return new Response(
        JSON.stringify({ error: 'missing_master_metadata', details: 'trackId, modalidade e buyerId são obrigatórios' }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 400 }
      );
    }

    if (!MASTER_REFERENCE.test(String(external_reference || ''))) {
      return new Response(
        JSON.stringify({ error: 'invalid_external_reference', details: 'Use MASTER-{purchaseId} (uuid).' }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 400 }
      );
    }

    const accessToken = Deno.env.get('MP_ACCESS_TOKEN');
    if (!accessToken || !accessToken.trim()) {
      return new Response(
        JSON.stringify({ error: 'MP_ACCESS_TOKEN não configurado' }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 500 }
      );
    }

    const firstItem = item || (Array.isArray(items) ? items[0] : null);
    if (!firstItem?.title || !Number.isFinite(Number(firstItem?.unit_price))) {
      return new Response(
        JSON.stringify({ error: 'Item inválido. Informe title e unit_price.' }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 400 }
      );
    }

    const unitPrice = Number(parseFloat(String(firstItem.unit_price)).toFixed(2));
    if (!(unitPrice > 0)) {
      return new Response(
        JSON.stringify({ error: 'unit_price deve ser maior que zero' }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 400 }
      );
    }

    const normalizedEmail = typeof payer?.email === 'string' ? payer.email.trim() : '';
    const hasValidEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail);

    // back_urls apontam direto para a página de entrega do master.
    const safeBackUrls = {
      success: `${PRODUCTION_URL}/masters/purchase/${external_reference}`,
      failure: `${PRODUCTION_URL}/masters/purchase/${external_reference}?status=failure`,
      pending: `${PRODUCTION_URL}/masters/purchase/${external_reference}?status=pending`,
    };
    // back_urls do cliente são ignoradas (segurança).
    void back_urls;

    const mpPayload: Record<string, unknown> = {
      items: [{
        title: firstItem.title,
        description: firstItem.description || firstItem.title,
        quantity: 1,
        unit_price: unitPrice,
        currency_id: "BRL", // conta BR: BRL obrigatório
      }],
      payment_methods: {
        excluded_payment_methods: [],
        excluded_payment_types: [],
        installments: 12,
      },
      back_urls: safeBackUrls,
      auto_return: "approved",
      external_reference: String(external_reference),
      metadata: {
        ...metadata,
        kind: 'master',
        transactionId: String(external_reference),
      },
      notification_url: WEBHOOK_URL,
    };

    if (auto_return === 'approved') {
      mpPayload.auto_return = 'approved';
    }

    if (hasValidEmail) {
      mpPayload.payer = {
        email: normalizedEmail,
        name: payer?.name || "Comprador",
        surname: payer?.surname || "Master",
      };
    }

    await registerAcceptance(String(external_reference), metadata, req);

    const idempotencyKey = `MASTER-${Date.now()}-${crypto.randomUUID()}`;

    console.log('[master-preference] Criando preferência', {
      external_reference,
      trackId: metadata.trackId,
      modalidade: metadata.modalidade,
      notification_url: WEBHOOK_URL,
    });

    const response = await fetch("https://api.mercadopago.com/checkout/preferences", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${accessToken.trim()}`,
        "Content-Type": "application/json",
        "X-Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify(mpPayload),
    });

    const data = await response.json();
    if (!response.ok) {
      console.error('[master-preference] Erro Mercado Pago:', response.status, data);
      return new Response(
        JSON.stringify({ error: "Erro na API do Mercado Pago", details: data, status: response.status }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 400 }
      );
    }

    return new Response(
      JSON.stringify({
        id: data.id,
        preference_id: data.id,
        init_point: data.init_point,
        sandbox_init_point: data.sandbox_init_point,
        point_of_interaction: data.point_of_interaction,
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
    );
  } catch (err) {
    console.error('[master-preference] Erro de execução:', err);
    const message = err instanceof Error ? err.message : 'Erro interno';
    return new Response(
      JSON.stringify({ error: message }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 500 }
    );
  }
});
