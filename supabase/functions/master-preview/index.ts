// ============================================================
// 🎧 PRÉVIA PÚBLICA — clipe por trava de tempo
// ============================================================
// Duas operações:
//
//  POST { track_id }              → JSON com a URL da prévia
//  GET  ?track_id=..&stream=1     → proxy do áudio principal,
//                                   limitado aos bytes equivalentes
//                                   ao tempo de prévia configurado
//
// A prévia NÃO gera arquivo extra: usa o master já enviado ao B2.
// O proxy nunca entrega o arquivo inteiro — apenas o trecho
// configurado em master_tracks.preview_seconds (10 a 600 s).
// Faixas antigas com preview_mp3 continuam usando o arquivo curto
// já existente, sem proxy.
//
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

const PREVIEW_MIN_SECONDS = 10;
const PREVIEW_MAX_SECONDS = 600;
const PREVIEW_DEFAULT_SECONDS = 60;
// Margem sobre o trecho: garante que o player consiga tocar o tempo
// inteiro mesmo em MP3 VBR, sem nunca chegar perto do arquivo todo.
const PREVIEW_BYTES_SLACK = 1.15;
const PREVIEW_URL_TTL_SECONDS = 300;

const AUDIO_EXTENSIONS = ['.mp3', '.wav', '.flac', '.ogg', '.m4a', '.aac'];

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, range',
  'Access-Control-Expose-Headers': 'accept-ranges, content-length, content-range, content-type',
};

const AUDIO_CONTENT_TYPES: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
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

function clampPreviewSeconds(value: unknown) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return PREVIEW_DEFAULT_SECONDS;
  return Math.min(PREVIEW_MAX_SECONDS, Math.max(PREVIEW_MIN_SECONDS, Math.round(parsed)));
}

function parseDurationText(value: unknown) {
  const parts = String(value ?? '').trim().split(':').map((part) => Number(part));
  if (parts.length < 2 || parts.length > 3 || parts.some((part) => !Number.isFinite(part))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] * 3600 + parts[1] * 60 + parts[2];
}

/** Duração real da master: metadados da verificação primeiro, campo manual depois. */
function trackDurationSeconds(track: any) {
  const verified = Number(track?.verification_meta?.duracao_segundos);
  if (Number.isFinite(verified) && verified > 0) return verified;
  return parseDurationText(track?.duracao);
}

function previewBytes(totalBytes: number, totalSeconds: number, previewSeconds: number) {
  if (!(totalBytes > 0) || !(totalSeconds > 0)) return 0;
  const fraction = Math.min(1, previewSeconds / totalSeconds);
  return Math.max(1, Math.min(totalBytes, Math.ceil(totalBytes * fraction * PREVIEW_BYTES_SLACK)));
}

let cachedB2Auth: any = null;
let cachedB2AuthExpiry = 0;

async function b2Auth() {
  if (cachedB2Auth && Date.now() < cachedB2AuthExpiry) return cachedB2Auth;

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
  const auth = await res.json();
  cachedB2Auth = auth;
  cachedB2AuthExpiry = Date.now() + 30 * 60 * 1000;
  return auth;
}

async function b2DownloadAuth(auth: any, key: string, ttlSeconds: number) {
  const res = await fetch(`${auth.apiUrl}/b2api/v2/b2_get_download_authorization`, {
    method: 'POST',
    headers: { Authorization: auth.authorizationToken, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      bucketId: BUCKET_ID,
      fileNamePrefix: key, // escopo exato do arquivo
      validDurationInSeconds: ttlSeconds,
    }),
  });
  if (!res.ok) throw new Error(`b2_get_download_authorization failed: ${res.status}`);
  return res.json();
}

function isValidTrackKey(key: string, trackId: string) {
  if (!key.startsWith(`masters/${trackId}/`)) return false;
  const lower = key.toLowerCase();
  return AUDIO_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

function contentTypeFor(key: string) {
  const dot = key.lastIndexOf('.');
  const ext = dot >= 0 ? key.slice(dot).toLowerCase() : '';
  return AUDIO_CONTENT_TYPES[ext] || 'application/octet-stream';
}

/** Lê o track_id e devolve a obra somente se ela estiver publicada. */
async function loadPublicTrack(trackId: string) {
  const admin = adminClient();
  const { data, error } = await admin
    .from('master_tracks')
    .select('id, status, duracao, preview_seconds, verification_meta')
    .eq('id', trackId)
    .maybeSingle();
  if (error) throw error;
  if (!data || data.status !== 'disponivel') return null;
  return data;
}

async function loadAssets(trackId: string) {
  const admin = adminClient();
  const { data, error } = await admin
    .from('master_assets')
    .select('kind, b2_key, checksum')
    .eq('track_id', trackId)
    .in('kind', ['preview_mp3', 'master_wav']);
  if (error) throw error;
  return {
    preview: (data || []).find((asset: any) => asset.kind === 'preview_mp3') || null,
    master: (data || []).find((asset: any) => asset.kind === 'master_wav') || null,
  };
}

/** Escreve no máximo `limit` bytes no cliente, mesmo se o B2 ignorar o Range. */
function limitStream(body: ReadableStream<Uint8Array> | null, limit: number) {
  if (!body) return null;
  const reader = body.getReader();
  let sent = 0;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (sent >= limit) {
        controller.close();
        await reader.cancel().catch(() => {});
        return;
      }
      const { done, value } = await reader.read();
      if (done) { controller.close(); return; }
      const remaining = limit - sent;
      if (value.byteLength > remaining) {
        controller.enqueue(value.subarray(0, remaining));
        sent = limit;
        controller.close();
        await reader.cancel().catch(() => {});
        return;
      }
      sent += value.byteLength;
      controller.enqueue(value);
    },
    async cancel(reason) {
      await reader.cancel(reason).catch(() => {});
    },
  });
}

function parseRangeHeader(rangeHeader: string | null, maxBytes: number) {
  if (!rangeHeader) return { start: 0, end: maxBytes - 1 };
  const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
  if (!match) return null;

  const [, rawStart, rawEnd] = match;
  if (rawStart === '' && rawEnd !== '') {
    const suffix = Number(rawEnd);
    if (!Number.isFinite(suffix) || suffix <= 0) return null;
    return { start: Math.max(0, maxBytes - suffix), end: maxBytes - 1 };
  }

  const start = Number(rawStart || 0);
  const end = rawEnd === '' ? maxBytes - 1 : Math.min(Number(rawEnd), maxBytes - 1);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) return null;
  return { start, end };
}

async function signedB2Url(key: string) {
  const auth = await b2Auth();
  const downloadAuth = await b2DownloadAuth(auth, key, PREVIEW_URL_TTL_SECONDS);
  const base = String(auth.downloadUrl || B2_NATIVE_URL).replace(/\/$/, '');
  return {
    url: `${base}/file/${BUCKET_NAME}/${key}?Authorization=${downloadAuth.authorizationToken}`,
    expiresIn: downloadAuth.validDurationInSeconds,
  };
}

/** HEAD na URL assinada para descobrir o tamanho real do arquivo. */
async function b2FileSize(url: string) {
  const head = await fetch(url, { method: 'HEAD' });
  const fromHead = Number(head.headers.get('content-length') || 0);
  if (Number.isFinite(fromHead) && fromHead > 0) return fromHead;

  const probe = await fetch(url, { headers: { Range: 'bytes=0-0' } });
  const contentRange = probe.headers.get('content-range') || '';
  if (probe.body) await probe.body.cancel().catch(() => {});
  const total = /\/(\d+)\s*$/.exec(contentRange);
  return total ? Number(total[1]) : 0;
}

async function streamPreview(req: Request, trackId: string) {
  const track = await loadPublicTrack(trackId);
  if (!track) return json({ error: 'preview_unavailable' }, 404, 'no-store');

  const assets = await loadAssets(trackId);
  const asset = assets.master || assets.preview;
  if (!asset || !isValidTrackKey(String(asset.b2_key), trackId)) {
    return json({ error: 'preview_unavailable' }, 404, 'no-store');
  }

  const key = String(asset.b2_key);
  const signed = await signedB2Url(key);
  const totalBytes = await b2FileSize(signed.url);
  if (!(totalBytes > 0)) return json({ error: 'preview_unavailable' }, 502, 'no-store');

  // preview_mp3 já é um clipe curto: entrega inteiro.
  let maxBytes = totalBytes;
  if (asset.kind === 'master_wav') {
    const seconds = clampPreviewSeconds(track.preview_seconds);
    const totalSeconds = trackDurationSeconds(track);
    maxBytes = previewBytes(totalBytes, totalSeconds, seconds);
    if (!(maxBytes > 0)) {
      return json({ error: 'preview_unavailable', reason: 'duration_unknown' }, 404, 'no-store');
    }
  }

  const range = parseRangeHeader(req.headers.get('range'), maxBytes);
  if (!range) {
    return new Response(null, {
      status: 416,
      headers: { ...corsHeaders, 'Content-Range': `bytes */${totalBytes}`, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' },
    });
  }
  if (range.start >= maxBytes) {
    return new Response(null, {
      status: 416,
      headers: { ...corsHeaders, 'Content-Range': `bytes */${totalBytes}`, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' },
    });
  }

  // HEAD: informa apenas o tamanho do trecho liberado, sem corpo.
  if (req.method === 'HEAD') {
    return new Response(null, {
      status: 200,
      headers: {
        ...corsHeaders,
        'Content-Type': contentTypeFor(key),
        'Content-Length': String(maxBytes),
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'private, max-age=0, no-store',
      },
    });
  }

  const upstream = await fetch(signed.url, {
    headers: { Range: `bytes=${range.start}-${range.end}` },
  });
  if (!upstream.ok && upstream.status !== 206) {
    return json({ error: 'preview_unavailable', upstream: upstream.status }, 502, 'no-store');
  }

  const length = range.end - range.start + 1;
  const headers: Record<string, string> = {
    ...corsHeaders,
    'Content-Type': upstream.headers.get('content-type') || contentTypeFor(key),
    'Content-Length': String(length),
    'Content-Range': `bytes ${range.start}-${range.end}/${totalBytes}`,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, max-age=0, no-store',
  };
  const status = req.headers.get('range') ? 206 : 200;
  return new Response(limitStream(upstream.body, length), { status, headers });
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const url = new URL(req.url);

    // GET/HEAD: proxy do áudio para o <audio> do navegador.
    if (req.method === 'GET' || req.method === 'HEAD') {
      const trackId = String(url.searchParams.get('track_id') || '').trim();
      if (!/^[0-9a-f-]{36}$/i.test(trackId)) {
        return json({ error: 'invalid_track_id' }, 400, 'no-store');
      }
      return await streamPreview(req, trackId);
    }

    if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

    const body = await req.json().catch(() => ({}));
    const trackId = String(body?.track_id || body?.trackId || '').trim();
    if (!/^[0-9a-f-]{36}$/i.test(trackId)) {
      return json({ error: 'invalid_track_id' }, 400, 'no-store');
    }

    const track = await loadPublicTrack(trackId);
    if (!track) return json({ error: 'preview_unavailable' }, 404, 'no-store');

    const assets = await loadAssets(trackId);

    // Legado: arquivo de prévia curto já enviado pelo dono.
    if (assets.preview && isValidTrackKey(String(assets.preview.b2_key), trackId)) {
      const signed = await signedB2Url(String(assets.preview.b2_key));
      return json({
        url: signed.url,
        expiresIn: signed.expiresIn,
        checksum: assets.preview.checksum,
        previewSeconds: null,
        kind: 'preview_mp3',
        storage: 'b2_native',
      });
    }

    // Novo: trava de tempo sobre o áudio principal.
    if (!assets.master || !isValidTrackKey(String(assets.master.b2_key), trackId)) {
      return json({ error: 'preview_unavailable' }, 404, 'no-store');
    }

    const seconds = clampPreviewSeconds(track.preview_seconds);
    const streamUrl = `${String(SUPABASE_URL).replace(/\/$/, '')}/functions/v1/master-preview?track_id=${encodeURIComponent(trackId)}&stream=1`;

    return json({
      url: streamUrl,
      expiresIn: PREVIEW_URL_TTL_SECONDS,
      checksum: assets.master.checksum,
      previewSeconds: seconds,
      kind: 'master_wav',
      storage: 'b2_proxy',
    });
  } catch (err) {
    console.error('[master-preview] Erro:', err);
    const message = err instanceof Error ? err.message : 'Erro interno';
    return json({ error: message }, 500, 'no-store');
  }
});
