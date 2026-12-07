// ============================================================
// 💳 WEBHOOK ISOLADO — compras de MASTERS (Mercado Pago)
// ============================================================
// Não toca em transactions/items/shipping/process-transaction.
// Única escrita de domínio: master_purchases + travamento atômico de
// master_tracks.status quando a modalidade é 'exclusiva'.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const MP_ACCESS_TOKEN = Deno.env.get('MP_ACCESS_TOKEN');
const MP_WEBHOOK_SECRET = Deno.env.get('MP_WEBHOOK_SECRET');
const CERTIFICATE_URL = `${SUPABASE_URL}/functions/v1/master-certificate`;

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-signature, x-request-id',
};

function adminClient() {
  return createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function ok(payload: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

/** HMAC-SHA256 do formato x-signature do Mercado Pago: ts.body */
async function verifyMpSignature(rawBody: string, req: Request): Promise<boolean> {
  if (!MP_WEBHOOK_SECRET || MP_WEBHOOK_SECRET.trim() === '' ||
      MP_WEBHOOK_SECRET.includes('SEU_') || MP_WEBHOOK_SECRET.includes('YOUR_')) {
    console.warn('[master-webhook] MP_WEBHOOK_SECRET ausente — validação de assinatura pulada');
    return true;
  }
  const header = req.headers.get('x-signature') || '';
  const parts: Record<string, string> = {};
  for (const chunk of header.split(',')) {
    const [key, value] = chunk.split('=');
    if (key && value) parts[key.trim()] = value.trim();
  }
  const ts = parts.ts;
  const v1 = parts.v1;
  if (!ts || !v1) {
    console.warn('[master-webhook] x-signature sem ts/v1');
    return false;
  }
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw', encoder.encode(MP_WEBHOOK_SECRET.trim()),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const signed = await crypto.subtle.sign('HMAC', key, encoder.encode(`${ts}.${rawBody}`));
  const computed = Array.from(new Uint8Array(signed))
    .map((b) => b.toString(16).padStart(2, '0')).join('');
  return computed === v1;
}

function extractPaymentId(req: Request, body: any): string | null {
  const params = new URL(req.url).searchParams;
  const candidates = [
    params.get('data.id'), params.get('id'),
    body?.data?.id, body?.id, body?.payment_id,
  ];
  for (const value of candidates) {
    const id = String(value ?? '').trim();
    if (id && id !== '123456') return id; // 123456 = notification de teste do MP
  }
  return null;
}

async function markPaid(admin: ReturnType<typeof adminClient>, purchaseId: string, paymentId: string, extra: Record<string, unknown> = {}) {
  const now = new Date().toISOString();
  const { error } = await admin
    .from('master_purchases')
    .update({ status: 'pago', payment_id: paymentId, granted_at: now, updated_at: now, ...extra })
    .eq('id', purchaseId);
  if (error) throw error;
}

/** Gera o certificado preenchido e grava no Storage privado (idempotente). */
async function issueCertificate(purchaseId: string) {
  const res = await fetch(CERTIFICATE_URL, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ mode: 'issue', purchase_id: purchaseId }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error('[master-webhook] Falha ao emitir certificado:', data);
    return false;
  }
  return true;
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return ok({ error: 'method_not_allowed' }, 405);

  try {
    const rawBody = await req.text();
    let body: any = {};
    try { body = rawBody ? JSON.parse(rawBody) : {}; } catch { body = {}; }

    if (!(await verifyMpSignature(rawBody, req))) {
      console.error('[master-webhook] Assinatura inválida');
      return ok({ error: 'invalid_signature' }, 401);
    }

    const paymentId = extractPaymentId(req, body);
    if (!paymentId) return ok({ received: true, ignored: 'no_payment_id' });

    if (!MP_ACCESS_TOKEN) {
      console.error('[master-webhook] MP_ACCESS_TOKEN ausente');
      return ok({ error: 'mp_token_missing' }, 500);
    }

    // Busca o pagamento na API do MP (não confiamos no corpo do webhook).
    const mpRes = await fetch(`https://api.mercadopago.com/v1/payments/${paymentId}`, {
      headers: { Authorization: `Bearer ${MP_ACCESS_TOKEN.trim()}` },
    });
    if (!mpRes.ok) {
      console.error('[master-webhook] Falha ao consultar pagamento:', mpRes.status);
      return ok({ error: 'payment_lookup_failed' }, 502);
    }
    const payment = await mpRes.json();

    const externalReference = String(payment.external_reference || '');
    const meta = payment.metadata || {};
    if (!externalReference.startsWith('MASTER-') || meta.kind !== 'master') {
      // Pagamento do marketplace: ignorado. NUNCA escreve em tabelas de CDs.
      return ok({ received: true, ignored: 'not_a_master_payment' });
    }

    const purchaseId = externalReference.slice('MASTER-'.length);
    if (!/^[0-9a-f-]{36}$/i.test(purchaseId)) {
      return ok({ received: true, ignored: 'invalid_reference' });
    }

    const admin = adminClient();
    const { data: purchase, error: purchaseError } = await admin
      .from('master_purchases')
      .select('id, track_id, buyer_id, modalidade, valor, payment_id, status')
      .eq('id', purchaseId)
      .maybeSingle();

    if (purchaseError) throw purchaseError;
    if (!purchase) return ok({ received: true, ignored: 'purchase_not_found' });

    // Confere valor e comprador contra os metadata do pagamento.
    if (Math.abs(Number(payment.transaction_amount) - Number(purchase.valor)) > 0.01) {
      console.error('[master-webhook] Divergência de valor', {
        payment: payment.transaction_amount, purchase: purchase.valor, purchaseId,
      });
      return ok({ received: true, ignored: 'amount_mismatch' });
    }
    const metaBuyerId = String(meta.buyerId || meta.buyer_id || '');
    if (metaBuyerId && metaBuyerId !== purchase.buyer_id) {
      return ok({ received: true, ignored: 'buyer_mismatch' });
    }
    if (meta.modalidade && String(meta.modalidade) !== purchase.modalidade) {
      return ok({ received: true, ignored: 'modalidade_mismatch' });
    }

    // Idempotência: pagamento já processado.
    if (purchase.status === 'pago' && purchase.payment_id === String(payment.id)) {
      if (!purchase.certificate_hash) await issueCertificate(purchaseId);
      return ok({ received: true, already_processed: true, purchaseId });
    }

    const status = String(payment.status || '');
    if (status !== 'approved') {
      if (['rejected', 'cancelled', 'refunded', 'charged_back'].includes(status) && purchase.status === 'pendente') {
        const { error } = await admin
          .from('master_purchases')
          .update({ status: 'cancelado', updated_at: new Date().toISOString() })
          .eq('id', purchaseId)
          .eq('status', 'pendente');
        if (error) throw error;
      }
      return ok({ received: true, purchaseId, payment_status: status });
    }

    // 💿 EXCLUSIVA: travamento atômico. Só um comprador pode vencer.
    if (purchase.modalidade === 'exclusiva') {
      const { data: locked, error: lockError } = await admin
        .from('master_tracks')
        .update({ status: 'vendido', updated_at: new Date().toISOString() })
        .eq('id', purchase.track_id)
        .eq('status', 'disponivel')
        .select('id')
        .maybeSingle();

      if (lockError) throw lockError;

      if (!locked) {
        const [{ data: trackNow }, { data: otherWinner }] = await Promise.all([
          admin.from('master_tracks').select('status').eq('id', purchase.track_id).maybeSingle(),
          admin.from('master_purchases')
            .select('id').eq('track_id', purchase.track_id)
            .eq('modalidade', 'exclusiva').eq('status', 'pago')
            .neq('id', purchaseId).limit(1).maybeSingle(),
        ]);

        // Recuperação de execução parcial: a obra já foi travada e não
        // existe outro vencedor → esta compra é a legítima.
        if (trackNow?.status === 'vendido' && !otherWinner) {
          await markPaid(admin, purchaseId, String(payment.id));
          await issueCertificate(purchaseId);
          return ok({ received: true, purchaseId, recovered: true });
        }

        // Outro comprador levou a exclusiva (ou o dono retirou a obra).
        const { error } = await admin
          .from('master_purchases')
          .update({ status: 'recusado', updated_at: new Date().toISOString() })
          .eq('id', purchaseId)
          .eq('status', 'pendente');
        if (error) throw error;
        console.warn('[master-webhook] Exclusiva perdida — reembolso necessário', purchaseId);
        return ok({ received: true, purchaseId, refund_required: true });
      }
    }

    // Gravação paga (licença ou exclusiva vencida): emite o certificado.
    await markPaid(admin, purchaseId, String(payment.id));
    await issueCertificate(purchaseId);

    return ok({
      received: true,
      purchaseId,
      modalidade: purchase.modalidade,
      granted: true,
    });
  } catch (err) {
    console.error('[master-webhook] Erro:', err);
    const message = err instanceof Error ? err.message : 'Erro interno';
    return ok({ error: message }, 500);
  }
});
