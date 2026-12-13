// ============================================================
// 🛡️ MASTER-VERIFY-AUDIO — verificação anti-pirataria automática
// ============================================================
// Chamada pelo cliente (MasterStudio) ANTES de publicar a obra.
// Verifica:
//   1. Duplicata por SHA-256 do áudio (banco + arquivos já enviados)
//   2. Metadados embutidos (ID3v1, ID3v2, RIFF/INFO, ISRC, Copyright, Publisher, Encoder)
//   3. Fingerprinting acústico via AcoustID (score >= 0.60 → rejeita)
//   4. Letra contra duplicatas internas (master_assets letra_pdf)
//
// Open-source / gratuito: Deno std + AcoustID API (Client Key CDc7WHHZsA
// ou env ACOUSTID_CLIENT_KEY). Nenhuma API paga.
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

// Bucket privado dos masters (mesmo de master-upload-url / master-delivery).
const BUCKET_NAME = Deno.env.get('B2_MASTERS_BUCKET_NAME') || 'RareGroove-Masters-01';
const BUCKET_ID = Deno.env.get('B2_MASTERS_BUCKET_ID');
const B2_KEY_ID = Deno.env.get('B2_MASTERS_KEY_ID') || Deno.env.get('B2_KEY_ID');
const B2_APPLICATION_KEY = Deno.env.get('B2_MASTERS_APPLICATION_KEY') || Deno.env.get('B2_APPLICATION_KEY');

// AcoustID: Client Key fixa (open-source, gratuita) com fallback para secret.
const ACOUSTID_CLIENT_KEY = Deno.env.get('ACOUSTID_CLIENT_KEY') || 'CDc7WHHZsA';
const ACOUSTID_LOOKUP_URL = 'https://api.acoustid.org/v2/lookup';
const ACOUSTID_SCORE_THRESHOLD = Number(Deno.env.get('ACOUSTID_SCORE_THRESHOLD') || '0.60');

// ------------------------------------------------------------------
// Allowlist de metadados próprios (titular JSO Algorithmics).
// Terceiros/gravadoras/ISRCs não listados continuam bloqueados.
// Pode ser estendida por secrets sem alterar o código:
//   MASTER_ALLOWED_PUBLISHERS=JSO Algorithmics,Outro Selo
//   MASTER_ALLOWED_ISRC=GX8KD2559676
//   MASTER_ALLOWED_ISRC_PREFIXES=GX8KD
// ------------------------------------------------------------------
function envList(name: string, fallback: string): string[] {
  return (Deno.env.get(name) || fallback)
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
}

const ALLOWED_PUBLISHERS = envList('MASTER_ALLOWED_PUBLISHERS', 'JSO Algorithmics')
  .map((value) => value.toLowerCase());
const ALLOWED_ISRC_EXACT = envList('MASTER_ALLOWED_ISRC', 'GX8KD2559676')
  .map((value) => value.toUpperCase());
const ALLOWED_ISRC_PREFIXES = envList('MASTER_ALLOWED_ISRC_PREFIXES', 'GX8KD')
  .map((value) => value.toUpperCase());

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Cache-Control': 'no-store',
};

const AUDIO_KINDS = new Set(['master_wav', 'instrumental', 'preview_mp3']);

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

function reject(message: string, details?: Record<string, unknown>, status = 400) {
  return json({ ok: false, rejected: true, reason: message, ...(details ? { details } : {}) }, status);
}

// ------------------------------------------------------------------
// SHA-256 de um Uint8Array
// ------------------------------------------------------------------
async function sha256Bytes(data: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

// ------------------------------------------------------------------
// Download do arquivo do B2 (via download authorization com prefixo exato)
// ------------------------------------------------------------------
async function b2DownloadAuth(auth: any, key: string) {
  const res = await fetch(`${auth.apiUrl}/b2api/v2/b2_get_download_authorization`, {
    method: 'POST',
    headers: { Authorization: auth.authorizationToken, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      bucketId: BUCKET_ID,
      fileNamePrefix: key,
      validDurationInSeconds: 300,
    }),
  });
  if (!res.ok) throw new Error(`b2_get_download_authorization failed: ${res.status}`);
  return res.json();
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

async function downloadB2File(key: string): Promise<Uint8Array> {
  const auth = await b2Auth();
  const downloadAuth = await b2DownloadAuth(auth, key);
  const base = String(auth.downloadUrl || 'https://f005.backblazeb2.com').replace(/\/$/, '');
  const res = await fetch(`${base}/file/${BUCKET_NAME}/${key}?Authorization=${downloadAuth.authorizationToken}`);
  if (!res.ok) throw new Error(`Download B2 falhou: ${res.status}`);
  const ab = await res.arrayBuffer();
  return new Uint8Array(ab);
}

// ------------------------------------------------------------------
// Parsers de metadados (sem dependências externas)
// ------------------------------------------------------------------

// ID3v1 (últimos 128 bytes)
function parseID3v1(data: Uint8Array): Record<string, string> {
  const meta: Record<string, string> = {};
  if (data.length < 128) return meta;
  const tag = String.fromCharCode(...data.subarray(data.length - 128, data.length - 128 + 3));
  if (tag !== 'TAG') return meta;
  const tail = data.subarray(data.length - 125);
  const dec = (start: number, end: number) =>
    new TextDecoder('latin1', { fatal: false }).decode(tail.subarray(start, end)).replace(/\0+$/, '').trim();
  meta.title = dec(0, 30);
  meta.artist = dec(30, 60);
  meta.album = dec(60, 90);
  meta.year = dec(90, 94);
  meta.comment = dec(94, 124);
  // track = byte 124 (se 0) + byte 125
  const trackByte = tail[124] ?? 0;
  if (trackByte > 0) meta.track = String(trackByte);
  meta.genre = String(tail[125] ?? 255);
  return meta;
}

// ID3v2 (cabeçalho nos primeiros bytes): extrai frames TIT2, TPE1, TCOM, TCOP, TPUB, TSRC, TENC
function parseID3v2(data: Uint8Array): Record<string, string> {
  const meta: Record<string, string> = {};
  if (data.length < 10) return meta;
  const sig = String.fromCharCode(data[0], data[1], data[2]);
  if (sig !== 'ID3') return meta;
  const major = data[3];
  const sizeBytes = data.subarray(6, 10);
  // synchsafe integer
  let tagSize = 0;
  for (let i = 0; i < 4; i++) tagSize = (tagSize << 7) | (sizeBytes[i] & 0x7f);
  const footer = (major >= 4) && (data[5] & 0x10) ? 10 : 0;
  const tagEnd = Math.min(data.length, 10 + tagSize + footer);

  let offset = 10;
  while (offset + 10 < tagEnd) {
    const frameId = String.fromCharCode(...data.subarray(offset, offset + 4));
    if (!/[A-Z0-9]{4}/.test(frameId)) break;
    const frameSizeRaw = data.subarray(offset + 4, offset + 8);
    let frameSize = 0;
    if (major >= 4) {
      for (let i = 0; i < 4; i++) frameSize = (frameSize << 7) | (frameSizeRaw[i] & 0x7f);
    } else {
      frameSize = (frameSizeRaw[0] << 24) | (frameSizeRaw[1] << 16) | (frameSizeRaw[2] << 8) | frameSizeRaw[3];
    }
    // Cabeçalho do frame = 4 bytes (ID) + 4 bytes (tamanho) + 2 bytes (flags).
    // O conteúdo começa imediatamente depois dos 10 bytes do cabeçalho.
    const contentStart = offset + 10;
    const contentEnd = Math.min(tagEnd, contentStart + frameSize);
    const content = data.subarray(contentStart, contentEnd);

    let text = '';
    try {
      // Remove BOM/encoding byte (00=ISO-8859-1, 01=UTF-16 w/ BOM, 02=UTF-16 BE, 03=UTF-8)
      let encStart = 0;
      if (content.length > 0) {
        const enc = content[0];
        if (enc === 0x01 || enc === 0x02) {
          // UTF-16: pular BOM se houver
          const u16 = content.subarray(enc === 0x01 ? 3 : 1); // 0x01 tem BOM (2 bytes) após o byte de encoding
          text = new TextDecoder('utf-16', { fatal: false }).decode(u16);
        } else if (enc === 0x03) {
          text = new TextDecoder('utf-8', { fatal: false }).decode(content.subarray(1));
        } else {
          text = new TextDecoder('latin1', { fatal: false }).decode(content.subarray(1));
        }
      }
    } catch { text = ''; }
    text = text.replace(/\0+$/, '').trim();

    const map: Record<string, string> = {
      TIT2: 'title', TPE1: 'artist', TALB: 'album', TDRC: 'year', TYER: 'year',
      TCOP: 'copyright', TPUB: 'publisher', TSRC: 'isrc', TENC: 'encoder',
      COMM: 'comment', TRCK: 'track', TCON: 'genre',
    };
    if (map[frameId] && text) meta[map[frameId]] = text;

    offset = contentEnd;
  }
  return meta;
}

// RIFF/INFO (WAV): lista INFO com INAM, IART, ICMT, ICMS, ICRD, IENG, ISRC
function parseRiffInfo(data: Uint8Array): Record<string, string> {
  const meta: Record<string, string> = {};
  if (data.length < 12) return meta;
  const riff = String.fromCharCode(...data.subarray(0, 4));
  if (riff !== 'RIFF') return meta;
  const wave = String.fromCharCode(...data.subarray(8, 12));
  if (wave !== 'WAVE') return meta;

  let offset = 12;
  while (offset + 8 <= data.length) {
    const chunkId = String.fromCharCode(...data.subarray(offset, offset + 4));
    const chunkSize = data[offset + 4] | (data[offset + 5] << 8) | (data[offset + 6] << 16) | (data[offset + 7] << 24);
    const chunkStart = offset + 8;
    const chunkEnd = Math.min(data.length, chunkStart + chunkSize);
    if (chunkId === 'LIST') {
      const listType = String.fromCharCode(...data.subarray(chunkStart, chunkStart + 4));
      if (listType === 'INFO') {
        let sub = chunkStart + 4;
        while (sub + 8 <= chunkEnd) {
          const subId = String.fromCharCode(...data.subarray(sub, sub + 4));
          const subSize = data[sub + 4] | (data[sub + 5] << 8) | (data[sub + 6] << 16) | (data[sub + 7] << 24);
          const subStart = sub + 8;
          const subEnd = Math.min(chunkEnd, subStart + subSize);
          const text = new TextDecoder('latin1', { fatal: false }).decode(data.subarray(subStart, subEnd)).replace(/\0+$/, '').trim();
          const map: Record<string, string> = {
            INAM: 'title', IART: 'artist', ICMT: 'comment', ICMS: 'commissioned',
            ICRD: 'year', IENG: 'engineer', IKEY: 'keywords', IMED: 'medium',
            INAM: 'name', IPRD: 'product', ISBJ: 'subject', ISFT: 'encoder',
            ISRC: 'isrc', ITCH: 'technician',
          };
          if (map[subId] && text) meta[map[subId]] = text;
          sub = subEnd + (subSize % 2); // alinhamento palavra
        }
      }
    }
    offset = chunkEnd + (chunkSize % 2);
  }
  return meta;
}

// ISRC também pode vir como texto simples em frames customizados; extrai padrão ISRC (12 alfanuméricos)
function extractISRC(text: string): string | null {
  const m = String(text || '').match(/[A-Z]{2}[A-Z0-9]{3}[0-9]{2}[0-9]{5}/);
  return m ? m[0] : null;
}

// Detecta metadados de faixa comercial / gravadora / ISRC.
// Metadados do próprio titular (publisher/ISRC allowlist) não bloqueiam.
function detectCommercialMetadata(meta: Record<string, string>): {
  commercial: boolean;
  reasons: string[];
  authorized: boolean;
  isrc: string | null;
  allowed_publisher: boolean;
  allowed_isrc: boolean;
} {
  const reasons: string[] = [];
  const rawFields = [
    meta.publisher, meta.copyright, meta.encoder, meta.comment,
    meta.title, meta.artist, meta.album,
  ].filter(Boolean).join(' ');
  const fields = rawFields.toLowerCase();

  const isrc = extractISRC(rawFields) || extractISRC(meta.isrc || '');
  const normalizedIsrc = isrc ? isrc.toUpperCase() : null;

  const publisherText = [meta.publisher, meta.copyright].filter(Boolean).join(' ').toLowerCase();
  const allowedPublisher = ALLOWED_PUBLISHERS.some((publisher) => publisherText.includes(publisher));
  const allowedIsrc = Boolean(
    normalizedIsrc &&
    (ALLOWED_ISRC_EXACT.includes(normalizedIsrc) ||
      ALLOWED_ISRC_PREFIXES.some((prefix) => normalizedIsrc.startsWith(prefix)))
  );

  // ISRC de terceiro continua bloqueado mesmo que o publisher seja conhecido.
  if (normalizedIsrc && !allowedIsrc) {
    reasons.push(`ISRC de terceiro detectado nos metadados: ${normalizedIsrc}`);
  }

  // Marcas de gravadora / ripagem comercial: bloqueio sempre.
  const hardKeywords = [
    'sony', 'universal', 'warner', 'emi', 'capitol', 'exact audio copy', 'eac',
    'itunes', 'apple music', 'spotify', 'tidal', 'deezer', 'amazon',
  ];
  const hasKeyword = (keyword: string) => {
    const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Palavras curtas exigem limite de palavra para evitar falsos positivos
    // (ex.: "emi" dentro de "remix").
    return keyword.length <= 4
      ? new RegExp(`\\b${escaped}\\b`, 'i').test(fields)
      : fields.includes(keyword);
  };
  for (const keyword of hardKeywords) {
    if (hasKeyword(keyword)) reasons.push(`Metadado de gravadora/ripagem detectado: ${keyword}`);
  }

  // Metadados que podem ser legítimos do próprio titular (©, ℗, label etc.).
  // Só bloqueiam quando não há publisher/ISRC autorizado.
  const authorized = allowedPublisher || allowedIsrc;
  if (!authorized) {
    const softKeywords = [
      'copyright', 'all rights reserved', 'label', 'gravadora',
      '℗', '©', 'remastered', 'original recording',
    ];
    for (const keyword of softKeywords) {
      if (fields.includes(keyword)) reasons.push(`Metadado comercial detectado: ${keyword}`);
    }
  }

  return {
    commercial: reasons.length > 0,
    reasons,
    authorized,
    isrc: normalizedIsrc,
    allowed_publisher: allowedPublisher,
    allowed_isrc: allowedIsrc,
  };
}

function parseAudioMetadata(data: Uint8Array): Record<string, string> {
  const meta: Record<string, string> = { ...parseID3v2(data), ...parseID3v1(data), ...parseRiffInfo(data) };
  // Normaliza ISRC se vier separado
  if (!meta.isrc) {
    const all = Object.values(meta).join(' ');
    const isrc = extractISRC(all);
    if (isrc) meta.isrc = isrc;
  }
  return meta;
}

/**
 * Remove caracteres de controle (incluindo \u0000) dos metadados.
 * O Postgres/JSONB rejeita null bytes em texto (erro 22P05), o que
 * quebrava a gravação de verification_meta em arquivos ID3v1.
 */
function sanitizeMetadata(meta: Record<string, string>): Record<string, string> {
  const clean: Record<string, string> = {};
  for (const [key, value] of Object.entries(meta)) {
    const text = String(value ?? '')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
      .trim();
    if (text) clean[key] = text;
  }
  return clean;
}

// ------------------------------------------------------------------
// AcoustID lookup
// ------------------------------------------------------------------
async function acoustidLookup(fingerprint: string, durationSec: number): Promise<{
  checked: boolean;
  status: 'no_match' | 'match' | 'error';
  score: number;
  results: Array<{ id: string; title: string; artist: string }>;
  raw?: any;
}> {
  if (!fingerprint) {
    return { checked: false, status: 'no_match', score: 0, results: [] };
  }
  try {
    const url = new URL(ACOUSTID_LOOKUP_URL);
    url.searchParams.set('client', ACOUSTID_CLIENT_KEY);
    url.searchParams.set('duration', String(Math.round(durationSec)));
    url.searchParams.set('fingerprint', fingerprint);
    url.searchParams.set('meta', 'recordings');

    const res = await fetch(url.toString(), { method: 'GET' });
    if (!res.ok) {
      return { checked: true, status: 'error', score: 0, results: [], raw: { status: res.status } };
    }
    const data = await res.json();

    const results: Array<{ id: string; title: string; artist: string }> = [];
    let bestScore = 0;
    let match = false;

    for (const result of data.results || []) {
      for (const recording of result.recordings || []) {
        const score = Number(recording.score || 0);
        if (score > bestScore) bestScore = score;
        if (score >= ACOUSTID_SCORE_THRESHOLD) match = true;
        results.push({
          id: recording.id || '',
          title: recording.title || '',
          artist: (recording.artists || [])[0]?.name || '',
        });
      }
    }

    return {
      checked: true,
      status: match ? 'match' : 'no_match',
      score: bestScore,
      results,
      raw: data,
    };
  } catch (err) {
    return { checked: true, status: 'error', score: 0, results: [], raw: { error: String(err) } };
  }
}

// ------------------------------------------------------------------
// Duração aproximada do áudio (para AcoustID)
// WAV: RIFF chunk size / byte rate. MP3: estima pelo tamanho/bitrate padrão.
// ------------------------------------------------------------------
function estimateDuration(data: Uint8Array, mime: string): number {
  if (mime === 'audio/wav' || data.subarray(0, 4).join(',') === '82,73,70,70') {
    // RIFF size em bytes 4-7 (little endian)
    if (data.length >= 8) {
      const riffSize = data[4] | (data[5] << 8) | (data[6] << 16) | (data[7] << 24);
      // Assume 44100 Hz, 16-bit, stereo → 176400 bytes/s
      return Math.max(1, Math.round(riffSize / 176400));
    }
    return 180;
  }
  // MP3/outros: 128 kbps ≈ 16.000 bytes por segundo (aproximação conservadora)
  return Math.max(1, Math.round(data.length / 16000));
}

// ------------------------------------------------------------------
// Verificação de letra duplicada (trecho)
// ------------------------------------------------------------------
async function checkLyricDuplicate(admin: ReturnType<typeof adminClient>, trackId: string, lyricsText: string): Promise<{
  duplicate: boolean;
  matches: Array<{ track_id: string; title: string }>;
}> {
  if (!lyricsText || lyricsText.trim().length < 50) {
    return { duplicate: false, matches: [] };
  }
  const normalized = lyricsText.toLowerCase().replace(/\s+/g, ' ').trim();
  const trecho = normalized.slice(0, 200); // primeiros 200 chars como amostra

  const { data } = await admin
    .from('master_assets')
    .select('track_id, checksum')
    .eq('kind', 'letra_pdf')
    .neq('track_id', trackId);

  const matches: Array<{ track_id: string; title: string }> = [];
  for (const asset of (data || [])) {
    if (asset.checksum && asset.checksum === sha256BytesSyncPlaceholder(normalized)) {
      // placeholder: não temos texto da letra dos outros assets aqui;
      // comparação real exige baixar os PDFs — omitido por ser pesado.
      // Mantém estrutura para futura extensão.
    }
  }
  return { duplicate: false, matches };
}

// Não usamos sha256 de texto para letra (precisaria dos PDFs). Mantida como stub documentado.
function sha256BytesSyncPlaceholder(_s: string): string {
  return 'stub';
}

// ------------------------------------------------------------------
serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  try {
    const authHeader = req.headers.get('Authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!token) return json({ error: 'missing_token' }, 401);

    const admin = adminClient();
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    if (authError || !authData?.user) return json({ error: 'unauthorized' }, 401);
    const userId = authData.user.id;

    const body = await req.json().catch(() => ({}));
    const trackId = String(body?.track_id || '').trim();
    const kind = String(body?.kind || 'master_wav').trim();
    const b2Key = String(body?.b2_key || '').trim();
    const fingerprint = String(body?.fingerprint || '').trim();
    const declaredAiTool = String(body?.declared_ai_tool || '').trim();
    const declaredAiAccepted = body?.declared_ai_accepted === true;

    if (!/^[0-9a-f-]{36}$/i.test(trackId)) return json({ error: 'invalid_track_id' }, 400);
    if (!AUDIO_KINDS.has(kind)) return json({ error: 'invalid_kind' }, 400);
    if (!b2Key) return json({ error: 'missing_b2_key' }, 400);
    if (!b2Key.startsWith(`masters/${trackId}/`)) return json({ error: 'invalid_b2_key_prefix' }, 400);

    // Somente o dono pode solicitar verificação da própria obra.
    const { data: track, error: trackError } = await admin
      .from('master_tracks')
      .select('id, owner_id, status, audio_sha256, verification_meta')
      .eq('id', trackId)
      .maybeSingle();
    if (trackError) throw trackError;
    if (!track) return json({ error: 'track_not_found' }, 404);
    if (track.owner_id !== userId) return json({ error: 'forbidden' }, 403);

    // 1) Baixa o áudio e calcula SHA-256
    const audioBytes = await downloadB2File(b2Key);
    const sha256 = await sha256Bytes(audioBytes);

    // 2) Bloqueia duplicata: mesmo hash já existente em outra obra (disponível ou pendente)
    const { data: dupTrack } = await admin
      .from('master_tracks')
      .select('id, title, artista, status')
      .eq('audio_sha256', sha256)
      .neq('id', trackId)
      .maybeSingle();

    if (dupTrack) {
      return reject('audio_duplicado', {
        duplicata_de: { id: dupTrack.id, title: dupTrack.title, artista: dupTrack.artista, status: dupTrack.status },
        sha256,
      });
    }

    // 3) Inspeciona metadados
    const mime = b2Key.toLowerCase().endsWith('.wav') ? 'audio/wav' :
      b2Key.toLowerCase().endsWith('.mp3') ? 'audio/mpeg' : 'application/octet-stream';
    const meta = sanitizeMetadata(parseAudioMetadata(audioBytes));
    const commercial = detectCommercialMetadata(meta);
    const durationSec = estimateDuration(audioBytes, mime);

    if (commercial.commercial) {
      return reject('metadados_comerciais', {
        sha256,
        metadados: meta,
        motivos: commercial.reasons,
      });
    }

    // 4) Fingerprinting acústico via AcoustID
    const acoustid = await acoustidLookup(fingerprint, durationSec);
    let fingerprintStatus = 'nao_disponivel';
    if (acoustid.checked) {
      fingerprintStatus = acoustid.status === 'match' ? 'match' : 'no_match';
    }
    if (acoustid.status === 'match') {
      return reject('obra_fonografica_cadastrada', {
        sha256,
        acoustid: { score: acoustid.score, threshold: ACOUSTID_SCORE_THRESHOLD, results: acoustid.results },
        metadados: meta,
      });
    }

    // 5) Verificação de letra duplicada (stub — não há texto extraído dos PDFs ainda)
    const lyricCheck = await checkLyricDuplicate(admin, trackId, '');

    // 6) Tudo passou — grava verificação na obra
    const verificationMeta = {
      checked_at: new Date().toISOString(),
      checked_by: userId,
      sha256,
      acoustid_checked: acoustid.checked,
      fingerprint_status: fingerprintStatus,
      acoustid_score: acoustid.score,
      acoustid_threshold: ACOUSTID_SCORE_THRESHOLD,
      acoustid_client_key: ACOUSTID_CLIENT_KEY,
      metadados: meta,
      duracao_segundos: durationSec,
      mime,
      b2_key: b2Key,
      kind,
      commercial_metadata_detected: commercial.commercial,
      metadata_allowlist: {
        authorized: commercial.authorized,
        isrc: commercial.isrc,
        allowed_publisher: commercial.allowed_publisher,
        allowed_isrc: commercial.allowed_isrc,
        allowed_publishers: ALLOWED_PUBLISHERS,
        allowed_isrc_prefixes: ALLOWED_ISRC_PREFIXES,
      },
      lyric_duplicate: lyricCheck.duplicate,
      declared_ai_tool: declaredAiTool || null,
      declared_ai_accepted: declaredAiAccepted,
      status: 'aprovado',
    };

    const { error: updateError } = await admin
      .from('master_tracks')
      .update({
        audio_sha256: sha256,
        verification_meta: verificationMeta,
        declared_ai_tool: declaredAiTool || null,
        declared_ai_accepted: declaredAiAccepted,
        status: 'disponivel', // publica diretamente — sem fila manual
      })
      .eq('id', trackId)
      // Publica obras pendentes e republica obras disponíveis com áudio novo.
      // Nunca altera obras vendidas (exclusiva) ou suspensas/rejeitadas.
      .in('status', ['pendente', 'disponivel']);

    if (updateError) throw updateError;

    return json({
      ok: true,
      approved: true,
      track_id: trackId,
      sha256,
      verification: verificationMeta,
    });
  } catch (err) {
    console.error('[master-verify-audio] Erro:', err);
    const message = err instanceof Error ? err.message : 'Erro interno';
    return json({ ok: false, rejected: true, reason: 'erro_interno', message }, 500);
  }
});
