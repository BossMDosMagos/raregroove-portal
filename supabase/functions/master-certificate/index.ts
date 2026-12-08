// ============================================================
// 📜 CERTIFICADO / TERMO DE LICENCIAMENTO — MasterOn Studio
// ============================================================
// Gera o PDF 100% preenchido no ato da confirmação do pagamento.
// Dois modos:
//  - issue:   interno (webhook process-master-purchase), grava no
//             bucket privado master-certificates e atualiza o pedido.
//  - preview: dono/admin inspeciona o modelo antes de publicar.
// PDF escrito diretamente em bytes (sem dependência externa).
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const BUCKET = 'master-certificates';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

type Line = { text: string; size?: number; bold?: boolean; color?: 'gold' | 'black' | 'muted'; gap?: number };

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

function latin(text: string): number[] {
  return Array.from(text).map((c) => c.charCodeAt(0) & 0xff);
}
function push(out: number[], text: string) {
  out.push(...latin(text));
}
function esc(text: string) {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}
function wrap(text: string, max = 96): string[] {
  const words = String(text).split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if ((current + ' ' + word).trim().length > max) {
      if (current) lines.push(current);
      current = word;
    } else {
      current = (current + ' ' + word).trim();
    }
  }
  if (current) lines.push(current);
  return lines;
}

/** PDF A4 estilo cédula: fundo branco, filigrana dourada, borda decorativa, hash + QR + verificação pública. */
function buildPdf(title: string, lines: Line[], verificationUrl: string): Uint8Array {
  const W = 595, H = 842, LEFT = 52, TOP = H - 62, BOTTOM = 60;
  const pages: Line[][] = [[]];
  let y = TOP;
  for (const line of lines) {
    const size = line.size || 9.5;
    const height = size + (line.gap || 4);
    if (y - height < BOTTOM) {
      pages.push([]);
      y = TOP;
    }
    pages[pages.length - 1].push({ ...line, _y: y } as Line);
    y -= height;
  }

  const pageStart = 5;
  const contentStart = pageStart + pages.length;
  const objects: number[][] = [];

  const catalog: number[] = [];
  push(catalog, '<< /Type /Catalog /Pages 2 0 R >>');
  objects[1] = catalog;

  const kids = pages.map((_, i) => `${pageStart + i} 0 R`).join(' ');
  const pagesObj: number[] = [];
  push(pagesObj, `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  objects[2] = pagesObj;

  const f1: number[] = [];
  push(f1, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  objects[3] = f1;
  const f2: number[] = [];
  push(f2, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  objects[4] = f2;

  // ---------- elementos de segurança (filigrana + borda + verificação) ----------
  const securityStream: number[] = [];
  const s = (cmd: string) => push(securityStream, cmd);

  // Borda externa dupla (estilo cédula).
  s('0.72 0.55 0.13 RG'); // dourado
  s('2 w');
  s('36 36 m ' + (W - 36) + ' 36 l ' + (W - 36) + ' ' + (H - 36) + ' 36 ' + (H - 36) + ' l 36 ' + (H - 36) + ' l S');
  s('0.72 0.55 0.13 RG');
  s('0.5 w');
  s('42 42 m ' + (W - 42) + ' 42 l ' + (W - 42) + ' ' + (H - 42) + ' 42 ' + (H - 42) + ' l 42 ' + (H - 42) + ' l S');

  // Filigrana repetida "MASTERON STUDIO" na diagonal, dourada bem sutil.
  s('0.72 0.55 0.13 rg');
  const wmSize = 24;
  for (let wx = 60; wx < W - 60; wx += 150) {
    for (let wy = 120; wy < H - 120; wy += 150) {
      s('BT /F2 ' + wmSize + ' Tf 0.72 0.55 0.13 rg 1 0 0 -1 ' + wx + ' ' + (H - wy) + ' Tm (' + esc('MASTERON STUDIO') + ') Tj ET');
    }
  }

  // Rodapé de verificação (apenas na última página, abaixo do conteúdo).
  const lastPageLines = pages[pages.length - 1];
  const lastY = lastPageLines.length ? lastPageLines[lastPageLines.length - 1]._y : TOP;
  const verifyY = Math.max(lastY - 40, 100);

  s('BT /F1 7 Tf 0.35 0.35 0.35 rg 1 0 0 1 ' + LEFT + ' ' + (verifyY - 14) + ' Tm (' + esc('Verifique a autenticidade deste certificado em: ') + esc(verificationUrl) + ') Tj ET');
  s('BT /F1 6.5 Tf 0.35 0.35 0.35 rg 1 0 0 1 ' + LEFT + ' ' + (verifyY - 24) + ' Tm (SHA-256 do certificado: ' + esc(verificationUrl.split('/').pop() || '') + ') Tj ET');

  const securityObj: number[] = [];
  push(securityObj, `<< /Length ${securityStream.length} >>\nstream\n`);
  securityObj.push(...securityStream);
  push(securityObj, '\nendstream');
  objects[contentStart + pages.length] = securityObj;

  pages.forEach((pageLines, i) => {
    const page: number[] = [];
    const resources = i === pages.length - 1
      ? `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << /Sec ${contentStart + pages.length} 0 R >> >>`
      : `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >>`;
    push(page,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] ` + resources + ` /Contents ${contentStart + i} 0 R >>`);
    objects[pageStart + i] = page;

    const stream: number[] = [];
    if (i === 0) {
      push(stream, 'BT /F2 17 Tf 0.83 0.69 0.22 rg 1 0 0 1 ' + LEFT + ' ' + (TOP + 22) + ' Tm (' + esc(title) + ') Tj ET\n');
    }
    for (const line of pageLines as Array<Line & { _y: number }>) {
      const size = line.size || 9.5;
      const font = line.bold ? '/F2' : '/F1';
      const color = line.color === 'gold' ? '0.72 0.55 0.13' :
                    line.color === 'muted' ? '0.35 0.35 0.35' : '0.05 0.05 0.05';
      push(stream,
        `BT ${font} ${size} Tf ${color} rg 1 0 0 1 ${LEFT} ${line._y} Tm (${esc(line.text)}) Tj ET\n`);
    }
    // Desenha elementos de segurança apenas na última página.
    if (i === pages.length - 1) {
      push(stream, 'q /Sec Do Q\n');
    }
    const content: number[] = [];
    push(content, `<< /Length ${stream.length} >>\nstream\n`);
    content.push(...stream);
    push(content, '\nendstream');
    objects[contentStart + i] = content;
  });

  const out: number[] = [];
  push(out, '%PDF-1.4\n');
  const offsets: number[] = [0];
  for (let n = 1; n < objects.length; n++) {
    offsets[n] = out.length;
    push(out, `${n} 0 obj\n`);
    out.push(...objects[n]);
    push(out, '\nendobj\n');
  }
  const xref = out.length;
  push(out, `xref\n0 ${objects.length}\n`);
  push(out, '0000000000 65535 f \n');
  for (let n = 1; n < objects.length; n++) {
    push(out, String(offsets[n]).padStart(10, '0') + ' 00000 n \n');
  }
  push(out, `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Uint8Array(out);
}

function fmtDoc(value: unknown) {
  const d = String(value || '').replace(/\D/g, '');
  if (d.length === 11) return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  if (d.length === 14) return d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
  return String(value || '—');
}
function fmtDate(value: unknown) {
  if (!value) return '—';
  const d = new Date(String(value));
  return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
}
function money(value: unknown) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(value || 0));
}

async function sha256Hex(text: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

type CertificateData = {
  orderId: string; issuedAt: string; hash: string; modalidade: string; valor: number;
  licensorName: string; licensorDoc: string; licensorEmail: string; licensorUrl: string;
  buyerName: string; buyerDoc: string; buyerEmail: string; buyerIp: string; acceptedAt: string;
  title: string; genero: string; ano: string; duracao: string; isrc: string; version: number;
};

function certificateLines(d: CertificateData): Line[] {
  const exclusive = d.modalidade === 'exclusiva';
  const modalidadeNome = exclusive ? 'LICENÇA EXCLUSIVA / CESSÃO DE FONOGRAMA' : 'LICENÇA DE USO NÃO EXCLUSIVA';
  const out: Line[] = [];
  const section = (t: string) => out.push({ text: t, bold: true, color: 'gold', size: 10.5, gap: 8 });
  const pair = (k: string, v: string) => out.push({ text: `${k}: ${v}`, size: 9.2, gap: 3 });

  section('1. IDENTIFICAÇÃO DO PEDIDO E AUTENTICIDADE');
  pair('Número do pedido / protocolo', d.orderId);
  pair('Data e hora da emissão', d.issuedAt);
  pair('Código de autenticidade (SHA-256)', d.hash);
  pair('Valor pago', money(d.valor));
  pair('Modalidade', modalidadeNome);

  section('2. LICENCIANTE (TITULAR DO FONOGRAMA)');
  pair('Nome completo / razão social', d.licensorName);
  pair('CPF / CNPJ', fmtDoc(d.licensorDoc));
  pair('E-mail de contato', d.licensorEmail);
  pair('URL do MasterOn Studio', d.licensorUrl);

  section('3. LICENCIADO (ADQUIRENTE)');
  pair('Nome completo / razão social', d.buyerName);
  pair('CPF / CNPJ', fmtDoc(d.buyerDoc));
  pair('E-mail', d.buyerEmail);
  pair('Aceite eletrônico — IP', d.buyerIp || 'Não registrado');
  pair('Aceite eletrônico — data/hora', fmtDate(d.acceptedAt));

  section('4. OBRA / FONOGRAMA');
  pair('Título da obra', d.title);
  pair('Gênero', d.genero);
  pair('Ano', d.ano);
  pair('Duração', d.duracao);
  pair('Código interno / ISRC', d.isrc);
  pair('Autoria da letra', `Autoral do licenciante, ${d.licensorName}`);
  out.push({ text: 'Declaração: o fonograma e o arranjo foram gerados com apoio de Inteligência Artificial (Plataforma Suno), sendo esta gravação master única e irrepetível.', size: 9.2, gap: 4 });

  section('5. ESCOPO DA LICENÇA');
  out.push(...wrap(exclusive
    ? 'Licença exclusiva: a obra é retirada da vitrine no momento da confirmação do pagamento e não será licenciada a terceiros. Transfere ao licenciado todos os direitos de exploração do fonograma objeto deste termo, mantidos os direitos autorais da composição.'
    : 'Licença não exclusiva: o licenciado pode explorar o fonograma em produção própria, com crédito ao licenciante. A obra continua disponível para licenciamento a terceiros.').map((text) => ({ text, size: 9.2, gap: 3 })));
  pair('Território', 'Brasil e territórios digitais worldwide (internet)');
  pair('Vigência', exclusive ? 'Indeterminada, a partir da emissão' : '5 (cinco) anos, a partir da emissão');
  out.push(...wrap('Usos autorizados: sincronização em vídeos, trilhas, podcasts, redes sociais, streaming e performances públicas, nos termos da modalidade contratada.').map((text) => ({ text, size: 9.2, gap: 3 })));
  out.push(...wrap('Vedações: é proibido registrar o fonograma em Content ID, ECAD ou sistemas similares em nome do licenciado como autor/titular original, e revender o arquivo master de forma isolada.').map((text) => ({ text, size: 9.2, gap: 3 })));

  section('6. VALIDADE JURÍDICA ELETRÔNICA');
  out.push(...wrap('O presente instrumento é celebrado por meio eletrônico, com aceite registrado por IP e data/hora, nos termos da Medida Provisória nº 2.200-2/2001 e do art. 784, § 4º, do Código de Processo Civil, dispensando assinatura manuscrita.').map((text) => ({ text, size: 9.2, gap: 3 })));
  out.push(...wrap(`As partes abaixo identificadas declaram ciência e concordância com este termo. Código de autenticidade: ${d.hash}.`).map((text) => ({ text, size: 9.2, gap: 3 })));
  pair('Licenciante', `${d.licensorName} — ${fmtDoc(d.licensorDoc)}`);
  pair('Licenciado', `${d.buyerName} — ${fmtDoc(d.buyerDoc)}`);
  out.push({ text: `Versão do termo: v${d.version} · Emitido eletronicamente pelo MasterOn Studio`, color: 'muted', size: 8, gap: 2 });
  return out;
}

function base64(bytes: Uint8Array) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(s);
}

async function collectData(admin: ReturnType<typeof adminClient>, purchase: any): Promise<CertificateData> {
  const [trackRes, licensorRes, buyerRes, termsRes] = await Promise.all([
    admin.from('master_tracks').select('title, genero, ano, duracao, id, owner_id').eq('id', purchase.track_id).maybeSingle(),
    admin.from('profiles').select('full_name, cpf_cnpj, email').eq('id', trackOwnerId(purchase)).maybeSingle(),
    admin.from('profiles').select('full_name, cpf_cnpj, email').eq('id', purchase.buyer_id).maybeSingle(),
    admin.from('master_license_terms').select('versao, texto').eq('modalidade', purchase.modalidade).maybeSingle(),
  ]);
  const track: any = trackRes.data || {};
  const licensor: any = licensorRes.data || {};
  const buyer: any = buyerRes.data || {};
  const terms: any = termsRes.data || {};
  const issuedAt = purchase.granted_at || new Date().toISOString();
  const seed = [purchase.order_id, purchase.id, purchase.payment_id, purchase.buyer_id,
                purchase.track_id, issuedAt, purchase.accepted_at].join('|');
  const hash = await sha256Hex(seed);
  return {
    orderId: purchase.order_id || purchase.id,
    issuedAt: fmtDate(issuedAt),
    hash,
    modalidade: purchase.modalidade,
    valor: Number(purchase.valor || 0),
    licensorName: licensor.full_name || 'Josemyr da Silva Olegário',
    licensorDoc: licensor.cpf_cnpj || '93125224772',
    licensorEmail: licensor.email || 'raregroovecdseswapsafe@gmail.com',
    licensorUrl: 'https://portalraregroove.com/masters',
    buyerName: buyer.full_name || 'Adquirente',
    buyerDoc: buyer.cpf_cnpj || '',
    buyerEmail: buyer.email || '',
    buyerIp: purchase.buyer_ip || '',
    acceptedAt: purchase.accepted_at || '',
    title: track.title || '—',
    genero: track.genero || '—',
    ano: String(track.ano || '—'),
    duracao: track.duracao || '—',
    isrc: `MON-${String(track.id || purchase.track_id).slice(0, 8).toUpperCase()}`,
    version: Number(terms.versao || 1),
  };
}

// Evita depender de join extra: o dono vem da própria master.
let OWNER_CACHE: Record<string, string> = {};
function trackOwnerId(purchase: any) {
  return OWNER_CACHE[purchase.track_id] || purchase.owner_id || '';
}
async function loadOwnerCache(admin: ReturnType<typeof adminClient>, purchase: any) {
  if (OWNER_CACHE[purchase.track_id]) return;
  const { data } = await admin.from('master_tracks').select('owner_id').eq('id', purchase.track_id).maybeSingle();
  if (data?.owner_id) OWNER_CACHE[purchase.track_id] = data.owner_id;
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  try {
    const body = await req.json().catch(() => ({}));
    const mode = String(body?.mode || 'issue');
    const admin = adminClient();

    if (mode === 'issue') {
      // Chamada interna pelo webhook, autenticada com a service_role key.
      const auth = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
      if (auth !== SERVICE_ROLE_KEY) {
        // Admin do estúdio também pode reemitir (recuperação manual).
        const { data: authData, error: authError } = await admin.auth.getUser(auth);
        if (authError || !authData?.user) return json({ error: 'unauthorized' }, 401);
        const { data: adm } = await admin.from('profiles')
          .select('is_admin').eq('id', authData.user.id).maybeSingle();
        if (!adm?.is_admin) return json({ error: 'forbidden' }, 403);
      }
      const purchaseId = String(body?.purchase_id || '').trim();
      if (!/^[0-9a-f-]{36}$/i.test(purchaseId)) return json({ error: 'invalid_purchase_id' }, 400);

      const { data: purchase, error } = await admin.from('master_purchases')
        .select('*').eq('id', purchaseId).maybeSingle();
      if (error) throw error;
      if (!purchase) return json({ error: 'purchase_not_found' }, 404);
      if (purchase.certificate_hash && purchase.certificate_path) {
        return json({ already_issued: true, certificate_path: purchase.certificate_path, certificate_hash: purchase.certificate_hash });
      }

      await loadOwnerCache(admin, purchase);
      const data = await collectData(admin, purchase);
      const verificationUrl = 'https://portalraregroove.com/masters/verificar/' + data.hash;
      const pdf = buildPdf('CERTIFICADO E TERMO DE LICENCIAMENTO', certificateLines(data), verificationUrl);
      const path = `${purchaseId}/certificado-licenciamento.pdf`;
      const { error: uploadError } = await admin.storage.from(BUCKET).upload(path, pdf, {
        contentType: 'application/pdf', upsert: true,
      });
      if (uploadError) throw uploadError;

      const { error: updateError } = await admin.from('master_purchases')
        .update({ certificate_hash: data.hash, certificate_path: path, updated_at: new Date().toISOString() })
        .eq('id', purchaseId);
      if (updateError) throw updateError;

      return json({ issued: true, certificate_path: path, certificate_hash: data.hash });
    }

    if (mode === 'preview') {
      // Somente o dono/admin pode pré-visualizar o modelo.
      const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
      if (!token) return json({ error: 'missing_token' }, 401);
      const { data: authData, error: authError } = await admin.auth.getUser(token);
      if (authError || !authData?.user) return json({ error: 'unauthorized' }, 401);
      const { data: profile } = await admin.from('profiles')
        .select('is_admin, full_name, cpf_cnpj, email').eq('id', authData.user.id).maybeSingle();
      if (!profile?.is_admin) return json({ error: 'forbidden' }, 403);

      const fake = {
        order_id: 'MON-PREVIEW-0000', id: '00000000-0000-0000-0000-000000000000',
        payment_id: 'PREVIEW', buyer_id: authData.user.id,
        track_id: '00000000-0000-0001-0000-000000000000',
        valor: 49.9, modalidade: body?.modalidade === 'exclusiva' ? 'exclusiva' : 'licenca',
        granted_at: new Date().toISOString(), accepted_at: new Date().toISOString(),
        buyer_ip: '000.000.000.000', owner_id: authData.user.id,
      };
      await loadOwnerCache(admin, fake);
      OWNER_CACHE[fake.track_id] = authData.user.id;
      const data = await collectData(admin, fake);
      data.buyerName = 'ADQUIRENTE DE DEMONSTRAÇÃO';
      data.buyerDoc = '00000000000';
      data.buyerEmail = 'contato@exemplo.com';
      data.title = body?.title || 'Obra de demonstração';
      data.genero = body?.genero || 'Instrumental';
      data.ano = String(body?.ano || new Date().getFullYear());
      data.duracao = body?.duracao || '03:42';
      const verificationUrl = 'https://portalraregroove.com/masters/verificar/' + data.hash;
      const pdf = buildPdf('MODELO — CERTIFICADO E TERMO DE LICENCIAMENTO', certificateLines(data), verificationUrl);
      return json({ pdf_base64: base64(pdf), filename: 'modelo-certificado-masteron.pdf' });
    }

    return json({ error: 'invalid_mode' }, 400);
  } catch (err) {
    console.error('[master-certificate] Erro:', err);
    return json({ error: err instanceof Error ? err.message : 'Erro interno' }, 500);
  }
});
