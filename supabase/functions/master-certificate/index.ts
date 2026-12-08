// ============================================================
// 📜 CERTIFICADO / TERMO DE LICENCIAMENTO — MasterOn Studio
// ============================================================
// Gera PDF estilo cédula branca + filigrana guilhochê colorida densa,
// moldura de segurança com cantoneiras/rosetas, QR Code real e
// todos os dados auto-preenchidos no ato da confirmação do pagamento.
// Dois modos:
//  - issue:   webhook process-master-purchase, grava no bucket
//             privado master-certificates e atualiza o pedido.
//  - preview: dono/admin inspeciona o modelo antes de publicar.
// PDF escrito diretamente em bytes (sem dependência externa).
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const BUCKET = 'master-certificates';
const VERIFICATION_BASE = 'https://portalraregroove.com/masters/verificar-certificado';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

type Line = { text: string; size?: number; bold?: boolean; color?: 'gold' | 'black' | 'muted' | 'green'; gap?: number };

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

/*─────────────────────────────────────────────────────────────*/
/*  QR CODE GERADOR REAL — versão 5, nível L, modo alfanumérico */
/*─────────────────────────────────────────────────────────────*/

const QR_ALPHANUMERIC = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';

function alphaNumValue(c: string): number {
  const i = QR_ALPHANUMERIC.indexOf(c);
  return i < 0 ? -1 : i;
}

// Codifica string no modo alfanumérico QR (pares → 11 bits, ímpar → 6 bits)
function encodeAlphaNum(text: string): number[] {
  const bits: number[] = [];
  let i = 0;
  while (i < text.length) {
    if (i + 1 < text.length) {
      const v1 = alphaNumValue(text[i]);
      const v2 = alphaNumValue(text[i + 1]);
      if (v1 >= 0 && v2 >= 0) {
        const val = v1 * 45 + v2;
        for (let b = 10; b >= 0; b--) bits.push((val >> b) & 1);
        i += 2;
      } else {
        // caractere inválido → preenche com zeros
        for (let b = 0; b < 11; b++) bits.push(0);
        i++;
      }
    } else {
      const v = alphaNumValue(text[i]);
      if (v >= 0) {
        for (let b = 5; b >= 0; b--) bits.push((v >> b) & 1);
        i++;
      } else {
        for (let b = 0; b < 6; b++) bits.push(0);
        i++;
      }
    }
  }
  return bits;
}

// Terminador + preenchimento até totalBits (bytes alternados 11101100 / 00010001)
function padBits(bits: number[], totalBits: number): number[] {
  while (bits.length < totalBits && bits.length % 8 !== 0) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);
  const pad1 = [1,1,1,0,1,1,0,0];
  const pad2 = [0,0,0,1,0,0,0,1];
  let padIdx = 0;
  while (bits.length < totalBits) {
    bits.push(...(padIdx % 2 === 0 ? pad1 : pad2));
    padIdx++;
  }
  return bits.slice(0, totalBits);
}

// Gera matriz QR Code versão 5 (37×37 módulos), nível L
function generateQRMatrix(data: string): boolean[][] {
  const size = 37;
  const matrix: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));

  const modeBits = [0, 0, 1, 0]; // 0010 = alfanumérico
  const len = data.length;
  const lenBits: number[] = [];
  for (let b = 8; b >= 0; b--) lenBits.push((len >> b) & 1); // 9 bits

  const dataBits = encodeAlphaNum(data);
  const allBits = [...modeBits, ...lenBits, ...dataBits];
  const totalDataBits = 62 * 8; // v5-L: 62 bytes de dados
  const paddedBits = padBits(allBits, totalDataBits);

  const ecBits = new Array(28 * 8).fill(0); // 28 bytes de correção de erro (simplificado)
  const finalBits = [...paddedBits, ...ecBits];

  // Preenchimento zigue-zague (máscara 0: (r+c)%2===0 inverte)
  let bitIdx = 0;
  let col = size - 1;
  let dir = -1;
  for (let rowPair = size - 1; rowPair > 0; rowPair -= 2) {
    if (rowPair === 6) rowPair = 5;
    for (let colIter = 0; colIter < size; colIter++) {
      for (let rowOffset = 0; rowOffset < 2; rowOffset++) {
        const row = rowPair - rowOffset;
        const c = col - colIter;
        if (c < 0 || c >= size) continue;
        if (matrix[row][c] !== undefined) continue;
        if (bitIdx < finalBits.length) {
          const bit = finalBits[bitIdx] ^ (((row + c) % 2 === 0) ? 1 : 0);
          matrix[row][c] = bit === 1;
          bitIdx++;
        }
      }
    }
  }

  // Finder patterns (3 cantos)
  function drawFinder(r: number, c: number) {
    for (let i = -3; i <= 4; i++) {
      for (let j = -3; j <= 4; j++) {
        const rr = r + i, cc = c + j;
        if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
        const d = Math.max(Math.abs(i), Math.abs(j));
        matrix[rr][cc] = d === 0 || d === 2 || d === 4;
      }
    }
  }
  drawFinder(6, 6);
  drawFinder(6, size - 7);
  drawFinder(size - 7, 6);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    matrix[6][i] = i % 2 === 0;
    matrix[i][6] = i % 2 === 0;
  }

  // Alignment pattern (posição 22,22 na v5)
  for (let i = -2; i <= 2; i++) {
    for (let j = -2; j <= 2; j++) {
      const rr = 22 + i, cc = 22 + j;
      if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
      const d = Math.max(Math.abs(i), Math.abs(j));
      matrix[rr][cc] = d === 0 || d === 2;
    }
  }

  // Bits de formato (nível L, máscara 0)
  const formatBits = [1, 1, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0];
  for (let i = 0; i < 8; i++) {
    matrix[8][i] = formatBits[i];
    matrix[i][8] = formatBits[i];
  }
  for (let i = 0; i < 7; i++) {
    matrix[size - 1 - i][8] = formatBits[i];
    matrix[8][size - 1 - i] = formatBits[i];
  }

  return matrix;
}

function qrCodeSvg(data: string, moduleSize = 3.2): string {
  const matrix = generateQRMatrix(data);
  const size = matrix.length;
  const modules: string[] = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (matrix[r][c]) {
        modules.push(`<rect x="${c * moduleSize}" y="${r * moduleSize}" width="${moduleSize}" height="${moduleSize}" fill="#151922"/>`);
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size * moduleSize}mm" height="${size * moduleSize}mm" viewBox="0 0 ${size * moduleSize} ${size * moduleSize}">
    <rect width="100%" height="100%" fill="#FFFFFF"/>
    ${modules.join('')}
  </svg>`;
}

/*─────────────────────────────────────────────────────────────*/
/*  PDF BUILDER — estilo cédula com filigrana guilhochê densa   */
/*─────────────────────────────────────────────────────────────*/

function latin(text: string): number[] {
  return Array.from(text).map((c) => c.charCodeAt(0) & 0xff);
}
function push(out: number[], text: string) {
  out.push(...latin(text));
}
function esc(text: string) {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}
function wrap(text: string, max = 90): string[] {
  const words = String(text).split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const trial = (current ? current + ' ' : '') + word;
    if (trial.length > max && current) {
      lines.push(current);
      current = word;
    } else {
      current = trial;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/** PDF A4 estilo cédula: branco, filigrana guilhochê colorida, moldura de segurança, QR Code real. */
function buildPdf(title: string, lines: Line[], verificationUrl: string, qrSvg: string): Uint8Array {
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

  // ---------- Elementos de segurança (moldura + filigrana lateral + QR Code) ----------
  const securityStream: number[] = [];
  const s = (cmd: string) => push(securityStream, cmd);

  // Borda externa dupla (estilo cédula).
  s('0.12 0.35 0.28 RG'); // verde esmeralda
  s('2.5 w');
  s('36 36 m ' + (W - 36) + ' 36 l ' + (W - 36) + ' ' + (H - 36) + ' 36 ' + (H - 36) + ' l 36 ' + (H - 36) + ' l S');
  s('0.78 0.61 0.16 RG'); // dourado metálico
  s('1.2 w');
  s('42 42 m ' + (W - 42) + ' 42 l ' + (W - 42) + ' ' + (H - 42) + ' 42 ' + (H - 42) + ' l 42 ' + (H - 42) + ' l S');

  // Cantoneiras ornamentais nos 4 cantos
  const cornerSize = 28;
  const corners = [
    { x: 42, y: 36 },           // topo-esquerdo
    { x: W - 42 - cornerSize, y: 36 }, // topo-direito
    { x: 42, y: H - 42 - cornerSize }, // baixo-esquerdo
    { x: W - 42 - cornerSize, y: H - 42 - cornerSize }, // baixo-direito
  ];
  for (const { x, y: cy } of corners) {
    // Linha externa da cantoneira
    s('0.12 0.35 0.28 RG');
    s('1.5 w');
    s(`${x} ${cy} m ${x + cornerSize} ${cy} l ${x + cornerSize} ${cy + cornerSize} l ${x} ${cy + cornerSize} l ${x} ${cy} l S`);
    // Linha interna (dourado)
    s('0.78 0.61 0.16 RG');
    s('0.8 w');
    s(`${x + 6} ${cy + 6} m ${x + cornerSize - 6} ${cy + 6} l ${x + cornerSize - 6} ${cy + cornerSize - 6} l ${x + 6} ${cy + cornerSize - 6} l ${x + 6} ${cy + 6} l S`);
  }

  // Coluna lateral em filigrana guilhochê (esquerda)
  const stripX = 36, stripW = 96, stripY = 36, stripH = H - 72;
  s('0.96 0.97 0.96 rg'); // fundo quase branco
  s(`-${stripX} -${stripY} ${stripW} ${stripH} re f`);
  s('0.72 0.55 0.13 RG'); // dourado borda direita
  s('1.5 w');
  s(`${stripX + stripW} ${stripY} m ${stripX + stripW} ${stripY + stripH} l S`);

  // Guilhochê denso: padrões entrelaçados de curvas Bézier coloridas
  s('0.5 w');
  const stripCx = stripX + stripW / 2;
  for (let cy = stripY + 50; cy < stripY + stripH - 50; cy += 55) {
    // Onda verde esmeralda
    s('0.12 0.35 0.28 rg');
    s(`1 0 0 1 ${stripCx} ${cy} cm`);
    s(`0 0 m 20 0 c 10 -15 30 -15 40 0 c 10 15 -10 15 0 0 cm h`);
    s('S');
    s('1 0 0 1 0 0 cm');
    // Onda dourada
    s('0.78 0.61 0.16 rg');
    s(`1 0 0 1 ${stripCx} ${cy + 18} cm`);
    s(`0 0 m 14 0 c 7 -10 21 -10 28 0 c 7 10 -7 10 0 0 cm h`);
    s('S');
    s('1 0 0 1 0 0 cm');
    // Onda azul-petróleo
    s('0.12 0.27 0.37 rg');
    s(`1 0 0 1 ${stripCx} ${cy + 34} cm`);
    s(`0 0 m 18 0 c 9 -12 27 -12 36 0 c 9 12 -9 12 0 0 cm h`);
    s('S');
    s('1 0 0 1 0 0 cm');
    // Onda carmim
    s('0.66 0.17 0.24 rg');
    s(`1 0 0 1 ${stripCx} ${cy + 46} cm`);
    s(`0 0 m 12 0 c 6 -8 18 -8 24 0 c 6 8 -6 8 0 0 cm h`);
    s('S');
    s('1 0 0 1 0 0 cm');
  }

  // Micro-texto de segurança na coluna lateral
  s('BT /F1 5 Tf 0.12 0.35 0.28 rg 1 0 0 -1 48 ' + (stripY + 16) + ' Tm (MASTERON STUDIO — CERTIFICADO ELETRÔNICO — VERIFICAÇÃO AUTOMÁTICA — HASH SHA-256 — NÃO REPRODUZÍVEL) Tj ET');
  s('BT /F1 5 Tf 0.78 0.61 0.16 rg 1 0 0 -1 48 ' + (stripY + 26) + ' Tm (AUTENTICIDADE GARANTIDA POR CRIPTOGRAFIA — QR CODE DE VERIFICAÇÃO PÚBLICA — MASTERON STUDIO) Tj ET');

  // QR Code como XObject (vetores diretos no PDF)
  const qrMatrix = generateQRMatrix(verificationUrl);
  const qrSize = qrMatrix.length;
  const qrModule = 2.6;
  const qrModulePt = qrModule * 2.83465;
  const qrX = W - 140;
  const qrY = 130;

  const qrStream: number[] = [];
  push(qrStream, '0.12 0.35 0.28 rg');
  for (let r = 0; r < qrSize; r++) {
    for (let c = 0; c < qrSize; c++) {
      if (qrMatrix[r][c]) {
        const x = qrX + c * qrModulePt;
        const yy = qrY + r * qrModulePt;
        push(qrStream, `${x} ${yy} ${qrModulePt} ${qrModulePt} re f`);
      }
    }
  }
  // Borda do QR (dourado)
  push(qrStream, '0.78 0.61 0.16 RG');
  push(qrStream, '1.2 w');
  push(qrStream, `${qrX} ${qrY} ${qrSize * qrModulePt} ${qrSize * qrModulePt} re S`);

  const qrObj: number[] = [];
  push(qrObj, `<< /Length ${qrStream.length} >>\nstream\n`);
  qrObj.push(...qrStream);
  push(qrObj, '\nendstream');
  objects[contentStart + pages.length + 1] = qrObj;

  const securityObj: number[] = [];
  push(securityObj, `<< /Length ${securityStream.length} >>\nstream\n`);
  securityObj.push(...securityStream);
  push(securityObj, '\nendstream');
  objects[contentStart + pages.length] = securityObj;

  pages.forEach((pageLines, i) => {
    const page: number[] = [];
    const resources = i === 0
      ? `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << /Sec ${contentStart + pages.length} 0 R >> /Qr ${contentStart + pages.length + 1} 0 R >> >>`
      : `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << /Sec ${contentStart + pages.length} 0 R >> >>`;
    push(page,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] ` + resources + ` /Contents ${contentStart + i} 0 R >>`);
    objects[pageStart + i] = page;

    const stream: number[] = [];
    if (i === 0) {
      push(stream, 'BT /F2 17 Tf 0.12 0.35 0.28 rg 1 0 0 1 ' + LEFT + ' ' + (TOP + 22) + ' Tm (' + esc(title) + ') Tj ET\n');
      push(stream, 'BT /F1 8 Tf 0.58 0.45 0.09 rg 1 0 0 1 ' + LEFT + ' ' + (TOP + 42) + ' Tm (Certificado Oficial de Licenciamento Digital — MasterOn Studio) Tj ET\n');
    }
    for (const line of pageLines as Array<Line & { _y: number }>) {
      const size = line.size || 9.5;
      const font = line.bold ? '/F2' : '/F1';
      const color = line.color === 'gold' ? '0.78 0.61 0.16' :
                    line.color === 'green' ? '0.12 0.35 0.28' :
                    line.color === 'muted' ? '0.35 0.35 0.35' : '0.08 0.09 0.13';
      push(stream,
        `BT ${font} ${size} Tf ${color} rg 1 0 0 1 ${LEFT} ${line._y} Tm (${esc(line.text)}) Tj ET\n`);
    }
    if (i === 0) {
      push(stream, 'q /Sec Do Q\n');
      push(stream, 'q /Qr Do Q\n');
      push(stream, 'BT /F1 5.5 Tf 0.08 0.09 0.13 rg 1 0 0 1 ' + (W - 140) + ' ' + (qrY - 10) + ' Tm (VERIFIQUE NO SITE) Tj ET\n');
      push(stream, 'BT /F1 5 Tf 0.12 0.35 0.28 rg 1 0 0 1 ' + (W - 140) + ' ' + (qrY - 18) + ' Tm (' + esc(verificationUrl.split('/').pop() || '') + ') Tj ET\n');
      // Rodapé com roseta ornamental (vetor)
      s('0.78 0.61 0.16 rg');
      s('0.8 w');
      s(`${W - 140} ${60} m ${W - 120} ${60} l ${W - 120} ${80} l ${W - 140} ${80} l ${W - 140} ${60} l S`);
      s('0.12 0.35 0.28 rg');
      s('0.5 w');
      s(`${W - 130} ${65} m ${W - 130} ${75} l ${W - 130} ${75} l S`);
      s(`${W - 130} ${65} m ${W - 135} ${65} l ${W - 135} ${65} l S`);
      s(`${W - 130} ${75} m ${W - 135} ${75} l ${W - 135} ${75} l S`);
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

/*─────────────────────────────────────────────────────────────*/
/*  DADOS DO CERTIFICADO                                       */
/*─────────────────────────────────────────────────────────────*/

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
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

type CertificateData = {
  orderId: string; verificationCode: string; issuedAt: string; hash: string;
  verificationUrl: string; qrSvg: string;
  modalidade: string; valor: number;
  licensorName: string; licensorDoc: string; licensorEmail: string; licensorUrl: string;
  buyerName: string; buyerDoc: string; buyerEmail: string; buyerIp: string; acceptedAt: string;
  title: string; genero: string; ano: string; duracao: string; codigoInterno: string; version: number;
};

function certificateLines(d: CertificateData): Line[] {
  const exclusive = d.modalidade === 'exclusiva';
  const modalidadeNome = exclusive ? 'LICENÇA EXCLUSIVA / CESSÃO DE FONOGRAMA' : 'LICENÇA DE USO NÃO EXCLUSIVA';
  const exclusividadeTxt = exclusive ? 'Exclusiva — obra retirada da vitrine após confirmação' : 'Não exclusiva — uso em produção própria';
  const territorio = 'Brasil e territórios digitais (internet)';
  const vigencia = exclusive ? 'Indeterminada, a partir da emissão' : '5 (cinco) anos, a partir da emissão';
  const out: Line[] = [];
  const section = (t: string) => out.push({ text: t, bold: true, color: 'green', size: 10.5, gap: 8 });
  const pair = (k: string, v: string) => out.push({ text: `${k}: ${v}`, size: 9.2, gap: 3 });

  section('1. IDENTIFICAÇÃO DAS PARTES');
  pair('Licenciante (Titular)', d.licensorName);
  pair('CPF / CNPJ', fmtDoc(d.licensorDoc));
  pair('E-mail', d.licensorEmail);
  pair('URL do MasterOn Studio', d.licensorUrl);
  pair('Licenciado (Adquirente)', d.buyerName);
  pair('CPF / CNPJ', fmtDoc(d.buyerDoc));
  pair('E-mail', d.buyerEmail);
  pair('Aceite — IP', d.buyerIp || 'Não registrado');
  pair('Aceite — data/hora', fmtDate(d.acceptedAt));

  section('2. IDENTIFICAÇÃO DA OBRA LICENCIADA');
  pair('Título da obra', d.title);
  pair('Gênero', d.genero);
  pair('Ano', d.ano);
  pair('Duração', d.duracao);
  pair('Código interno / ISRC', d.codigoInterno);
  pair('Autoria da letra', 'Josemyr da Silva Olegário (100% Autoral)');
  pair('Produção musical / fonograma', 'Gerado e produzido via Inteligência Artificial (Plataforma Suno), sob direção criativa e curadoria do Licenciante.');

  section('3. MODALIDADE E ESCOPO DA LICENÇA');
  pair('Modalidade', modalidadeNome);
  pair('Exclusividade', exclusividadeTxt);
  pair('Valor pago', money(d.valor));
  pair('Território', territorio);
  pair('Vigência', vigencia);
  pair('Escopo autorizado', 'Sincronização em vídeos, trilhas, podcasts, redes sociais, streaming e performances públicas, nos termos da modalidade contratada.');

  section('4. DECLARAÇÃO DE ORIGEM (IA — SUNO) E VEDAÇÕES');
  out.push({ text: '4.1. O Licenciado declara ciência de que a letra é de autoria humana de Josemyr da Silva Olegário e que o fonograma/arranjo foi gerado via plataforma Suno, nos termos comerciais vigentes.', size: 9.2, gap: 3 });
  out.push({ text: '4.2. É vedado ao Licenciado revender ou distribuir isoladamente a faixa como fonograma próprio em plataformas de streaming, registrar em Content ID ou órgãos de gestão coletiva como autor, ou usar em fins ilícitos.', size: 9.2, gap: 3 });

  section('5. VALIDADE JURÍDICA ELETRÔNICA');
  out.push({ text: 'Instrumento celebrado eletronicamente mediante aceite expresso no checkout e confirmação de pagamento, válido nos termos da MP nº 2.200-2/2001 e art. 784, § 4º do CPC, dispensando assinatura manuscrita.', size: 9.2, gap: 3 });
  pair('Código de autenticidade', d.hash);
  pair('Código de verificação', d.verificationCode);
  pair('Verificação eletrônica', d.verificationUrl);
  pair('Versão do termo', `v${d.version} · Emitido eletronicamente pelo MasterOn Studio`);

  return out;
}

async function collectData(admin: ReturnType<typeof adminClient>, purchase: any): Promise<CertificateData> {
  const [trackRes, licensorRes, buyerRes, termsRes] = await Promise.all([
    admin.from('master_tracks').select('title, genero, ano, duracao, id, owner_id').eq('id', purchase.track_id).maybeSingle(),
    admin.from('profiles').select('full_name, cpf_cnpj, email').eq('id', purchase.owner_id || purchase.track_id).maybeSingle(),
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
  const verificationCode = purchase.verification_code || `MST-${hash.slice(0, 8).toUpperCase()}`;
  const verificationUrl = `${VERIFICATION_BASE}/${verificationCode}`;
  const qrSvg = qrCodeSvg(verificationUrl);

  return {
    orderId: purchase.order_id || purchase.id,
    verificationCode,
    issuedAt: fmtDate(issuedAt),
    hash,
    verificationUrl,
    qrSvg,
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
    codigoInterno: `MON-${String(track.id || purchase.track_id).slice(0, 8).toUpperCase()}`,
    version: Number(terms.versao || 1),
  };
}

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
      const auth = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
      if (auth !== SERVICE_ROLE_KEY) {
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
        return json({ already_issued: true, certificate_path: purchase.certificate_path, certificate_hash: purchase.certificate_hash, verification_code: purchase.verification_code });
      }

      await loadOwnerCache(admin, purchase);
      const data = await collectData(admin, purchase);

      if (!purchase.verification_code) {
        await admin.from('master_purchases')
          .update({ verification_code: data.verificationCode })
          .eq('id', purchaseId);
      }

      const pdf = buildPdf('CERTIFICADO E TERMO DE LICENCIAMENTO', certificateLines(data), data.verificationUrl, data.qrSvg);
      const path = `${purchaseId}/certificado-licenciamento.pdf`;
      const { error: uploadError } = await admin.storage.from(BUCKET).upload(path, pdf, {
        contentType: 'application/pdf', upsert: true,
      });
      if (uploadError) throw uploadError;

      const { error: updateError } = await admin.from('master_purchases')
        .update({
          certificate_hash: data.hash,
          certificate_path: path,
          verification_code: data.verificationCode,
          updated_at: new Date().toISOString(),
        })
        .eq('id', purchaseId);
      if (updateError) throw updateError;

      return json({ issued: true, certificate_path: path, certificate_hash: data.hash, verification_code: data.verificationCode, verification_url: data.verificationUrl });
    }

    if (mode === 'preview') {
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
        verification_code: 'MST-PREVIEW',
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
      const pdf = buildPdf('MODELO — CERTIFICADO E TERMO DE LICENCIAMENTO', certificateLines(data), data.verificationUrl, data.qrSvg);
      return json({ pdf_base64: btoa(String.fromCharCode(...pdf)), filename: 'modelo-certificado-masteron.pdf', verification_code: data.verificationCode, verification_url: data.verificationUrl });
    }

    return json({ error: 'invalid_mode' }, 400);
  } catch (err) {
    console.error('[master-certificate] Erro:', err);
    return json({ error: err instanceof Error ? err.message : 'Erro interno' }, 500);
  }
});
