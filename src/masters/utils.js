// Helpers puros do módulo /masters — sem Supabase, sem React.

export const MASTER_REFERENCE_PREFIX = 'MASTER-';
export const PAID_ASSET_KINDS = ['master_wav', 'instrumental', 'letra_pdf', 'certificado'];
export const PREVIEW_KIND = 'preview_mp3';

export function masterReference(purchaseId) {
  return `${MASTER_REFERENCE_PREFIX}${purchaseId}`;
}

export function purchaseIdFromReference(reference) {
  if (typeof reference !== 'string') return null;
  if (!reference.startsWith(MASTER_REFERENCE_PREFIX)) return null;
  const id = reference.slice(MASTER_REFERENCE_PREFIX.length);
  return /^[0-9a-f-]{36}$/i.test(id) ? id : null;
}

export function priceForModalidade(track, modalidade) {
  if (!track || (modalidade !== 'licenca' && modalidade !== 'exclusiva')) return null;
  const value = Number(modalidade === 'licenca' ? track.preco_licenca : track.preco_exclusiva);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

export function modalidadeLabel(modalidade) {
  if (modalidade === 'licenca') return 'Licença de uso';
  if (modalidade === 'exclusiva') return 'Exclusiva';
  return modalidade || '';
}

export function formatCurrency(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(number);
}

export function formatDuration(duracao) {
  if (duracao == null || duracao === '') return '—';
  const text = String(duracao).trim();
  if (/^\d+$/.test(text)) {
    const total = Number(text);
    const minutes = Math.floor(total / 60);
    const seconds = total % 60;
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return text;
}

/** Resolve o identificador da rota /masters/purchase/:paymentId */
export function resolvePurchaseRouteParam(param, searchParams) {
  const fromParam = purchaseIdFromReference(param);
  if (fromParam) return { purchaseId: fromParam, paymentId: null };

  const fromQuery = purchaseIdFromReference(searchParams?.get?.('external_reference'));
  if (fromQuery) return { purchaseId: fromQuery, paymentId: param || null };

  return { purchaseId: null, paymentId: param || null };
}

export function isPreviewKind(kind) {
  return kind === PREVIEW_KIND;
}

export function fileNameFor(kind, title) {
  const labels = {
    master_wav: 'master',
    instrumental: 'instrumental',
    letra_pdf: 'letra',
    certificado: 'certificado',
    preview_mp3: 'previa',
  };
  const base = String(title || 'master')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase() || 'master';
  const extensions = { letra_pdf: 'pdf', preview_mp3: 'mp3', master_wav: 'wav' };
  const ext = extensions[kind] || (kind === 'certificado' ? 'pdf' : 'wav');
  return `${base}-${labels[kind] || kind}.${ext}`;
}
