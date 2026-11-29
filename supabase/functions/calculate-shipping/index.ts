import { serve } from 'https://deno.land/std@0.177.0/http/server.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

// Remove tudo que não é dígito: "21046-595" -> "21046595"
const cleanCep = (cep: unknown): string => String(cep || '').replace(/\D/g, '')

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const { fromCep, toCep, weightKg, itemPrice } = await req.json()

    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

    if (!supabaseUrl || !serviceKey) {
      return new Response(JSON.stringify({ error: 'Supabase env not configured' }), {
        status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const from = cleanCep(fromCep)
    const to = cleanCep(toCep)

    // CEP deve ter 8 dígitos e estar dentro do intervalo aceito.
    if (to.length !== 8 || to < '01000000') {
      return new Response(JSON.stringify({
        data: null,
        error: 'CEP de destino inválido',
      }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }

    const headers = {
      'apikey': serviceKey,
      'Authorization': `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
    }

    // Faixa exata do CEP de destino
    const rateRes = await fetch(
      `${supabaseUrl}/rest/v1/shipping_rates?cep_start=lte.${to}&cep_end=gte.${to}&active=eq.true&order=cep_start.asc&limit=1`,
      { headers }
    )
    const rates = await rateRes.json()
    const rate = Array.isArray(rates) ? rates[0] : null

    // Sem faixa cadastrada para o CEP -> bloqueia o cálculo
    if (!rate) {
      return new Response(JSON.stringify({
        data: null,
        error: 'CEP de destino inválido: fora das faixas de entrega',
      }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }

    const settingsRes = await fetch(
      `${supabaseUrl}/rest/v1/platform_settings?select=insurance_percentage&order=id.asc&limit=1`,
      { headers }
    )
    const settings = await settingsRes.json()
    const insurancePct = Number(settings?.[0]?.insurance_percentage ?? 5)

    const basePrice = Number(rate.price)
    const includedKg = Number(rate.max_weight_kg ?? 1)
    const weight = Math.max(0.15, Number(weightKg) || 0.15)
    const declaredValue = Math.max(0, Number(itemPrice) || 0)

    // Acima de 1kg: R$ 5,00 a cada 1kg extra, arredondando para cima
    const extraKg = Math.max(0, weight - includedKg)
    const extraBlocks = Math.ceil(extraKg)
    const weightFee = extraBlocks * 5

    const insuranceFee = declaredValue * (insurancePct / 100)
    const cost = Number((basePrice + weightFee + insuranceFee).toFixed(2))

    return new Response(JSON.stringify({
      data: {
        cost,
        estimatedDays: rate.estimated_days,
        breakdown: {
          base: Number(basePrice.toFixed(2)),
          weightFee: Number(weightFee.toFixed(2)),
          extraBlocks,
          insuranceFee: Number(insuranceFee.toFixed(2)),
          insurancePct,
        },
        fromCep: from,
        toCep: to,
      },
      error: null,
    }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
  } catch (error) {
    return new Response(JSON.stringify({ data: null, error: error.message }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})
