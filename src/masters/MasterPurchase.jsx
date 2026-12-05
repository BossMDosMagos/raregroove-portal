import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Download, FileText, Loader2, LockKeyhole, PackageCheck, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../lib/supabase';
import { fileNameFor, formatCurrency, modalidadeLabel, resolvePurchaseRouteParam } from './utils';

const KIND_LABELS = {
  master_wav: 'Master WAV',
  instrumental: 'Instrumental',
  letra_pdf: 'Letra (PDF)',
  certificado: 'Certificado',
};

export default function MasterPurchase() {
  const { paymentId: routeParam } = useParams();
  const [searchParams] = useSearchParams();

  const [purchase, setPurchase] = useState(null);
  const [delivery, setDelivery] = useState(null);
  const [mpStatus, setMpStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [tries, setTries] = useState(0);
  const timerRef = useRef(null);

  const resolved = resolvePurchaseRouteParam(routeParam, searchParams);
  const routeFailure = ['failure', 'pending'].includes(searchParams.get('status'));

  const loadPurchase = useCallback(async () => {
    try {
      let query = supabase.from('master_purchases').select(
        'id, track_id, modalidade, valor, payment_id, status, granted_at'
      );

      let result;
      if (resolved.purchaseId) {
        result = await query.eq('id', resolved.purchaseId).maybeSingle();
      } else if (resolved.paymentId) {
        result = await query.eq('payment_id', resolved.paymentId).maybeSingle();
        if (!result.data) {
          const alt = searchParams.get('collection_id');
          if (alt) result = await query.eq('payment_id', alt).maybeSingle();
        }
      } else {
        setNotFound(true);
        setLoading(false);
        return null;
      }

      if (result.error) throw result.error;
      if (!result.data) {
        setNotFound(true);
      } else {
        setPurchase(result.data);
        setNotFound(false);
      }
      setLoading(false);
      return result.data || null;
    } catch (err) {
      setLoading(false);
      toast.error('Não foi possível consultar a compra.', { description: err?.message });
      return null;
    }
  }, [resolved.purchaseId, resolved.paymentId, searchParams]);

  useEffect(() => {
    loadPurchase();
  }, [loadPurchase]);

  // Consulta o status no MP apenas para feedback (a fonte da verdade é o webhook).
  useEffect(() => {
    const id = purchase?.payment_id || resolved.paymentId;
    if (!id || purchase?.status === 'pago') return;
    let active = true;
    (async () => {
      const { data } = await supabase.functions.invoke('verify-payment-status', {
        body: { provider: 'mercado_pago', paymentId: String(id) },
      });
      if (active && data?.status) setMpStatus(data.status);
    })();
    return () => { active = false; };
  }, [purchase?.payment_id, purchase?.status, resolved.paymentId]);

  // Enquanto pendente, faz polling no status gravado pelo webhook.
  useEffect(() => {
    if (!purchase || purchase.status !== 'pendente' || tries >= 40) return;
    timerRef.current = setTimeout(async () => {
      const fresh = await loadPurchase();
      setTries((value) => value + 1);
      if (fresh && fresh.status !== 'pendente') setTries(40);
    }, 3000);
    return () => clearTimeout(timerRef.current);
  }, [purchase, tries, loadPurchase]);

  // Compra paga → entrega via master-delivery (que valida o buyer novamente).
  useEffect(() => {
    if (purchase?.status !== 'pago' || delivery) return;
    let active = true;
    (async () => {
      const { data, error } = await supabase.functions.invoke('master-delivery', {
        body: { track_id: purchase.track_id },
      });
      if (!active) return;
      if (error || data?.error) {
        toast.error('Não foi possível liberar os arquivos.', {
          description: data?.error || error?.message,
          style: { background: '#050505', border: '1px solid #ef4444', color: '#FFF' },
        });
        return;
      }
      setDelivery(data);
    })();
    return () => { active = false; };
  }, [purchase?.status, purchase?.track_id, delivery]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0A0E17] flex flex-col items-center justify-center gap-3">
        <Loader2 className="animate-spin text-gold-premium" size={34} />
        <p className="text-xs uppercase tracking-widest text-white/40">Consultando sua compra...</p>
      </div>
    );
  }

  if (notFound) {
    return (
      <div className="min-h-screen bg-[#0A0E17] text-white flex flex-col items-center justify-center px-4 text-center">
        <AlertTriangle size={42} className="text-amber-500/70 mb-4" />
        <h1 className="text-2xl font-black uppercase">Compra não encontrada</h1>
        <p className="text-sm text-white/40 mt-2 max-w-md">
          Confira se você está logado com a conta que fez a compra. O processamento pode levar alguns segundos.
        </p>
        <Link to="/masters" className="mt-8 text-xs uppercase tracking-widest text-gold-premium">
          ← Voltar aos Masters
        </Link>
      </div>
    );
  }

  const status = purchase.status;
  const files = delivery?.files || [];

  return (
    <div className="min-h-screen bg-[#0A0E17] text-white pt-28 pb-24">
      <main className="max-w-4xl mx-auto px-4 md:px-8">
        <p className="text-[10px] uppercase tracking-[0.35em] text-gold-premium/70">Entrega digital</p>
        <h1 className="mt-2 text-3xl md:text-5xl font-black uppercase tracking-tight">
          {status === 'pago' ? 'Sua master está pronta' : 'Acompanhe sua compra'}
        </h1>

        {/* STATUS */}
        <div className={`mt-8 rounded-2xl border p-5 flex items-start gap-4 ${
          status === 'pago'
            ? 'border-emerald-500/30 bg-emerald-500/[0.06]'
            : status === 'recusado' || status === 'cancelado'
              ? 'border-red-500/30 bg-red-500/[0.05]'
              : 'border-gold-premium/25 bg-gold-premium/[0.05]'
        }`}>
          {status === 'pago' ? <CheckCircle2 className="text-emerald-400 shrink-0" size={22} /> :
            status === 'recusado' || status === 'cancelado'
              ? <AlertTriangle className="text-red-400 shrink-0" size={22} />
              : <Loader2 className="text-gold-premium animate-spin shrink-0" size={22} />}
          <div>
            <p className="text-sm font-bold">
              {status === 'pago' && 'Pagamento confirmado — downloads liberados.'}
              {status === 'pendente' && (routeFailure ? 'Pagamento pendente ou não aprovado.' : 'Aguardando confirmação do Mercado Pago...')}
              {status === 'recusado' && 'Exclusiva vendida a outro comprador. Reembolso em processamento.'}
              {status === 'cancelado' && 'Pagamento cancelado ou recusado.'}
            </p>
            <p className="text-xs text-white/40 mt-1">
              {status === 'pendente' && mpStatus ? `Status MP: ${mpStatus}` :
                status === 'pago' && purchase.granted_at
                  ? `Liberado em ${new Date(purchase.granted_at).toLocaleString('pt-BR')}`
                  : `Referência: MASTER-${purchase.id}`}
            </p>
          </div>
        </div>

        {/* RESUMO */}
        <div className="glass-card mt-6 rounded-2xl border border-white/10 p-5 md:p-7">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/10">
            <div>
              <p className="text-[10px] uppercase tracking-widest text-white/40">Modalidade</p>
              <p className="text-sm font-bold text-gold-premium">{modalidadeLabel(purchase.modalidade)}</p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-widest text-white/40">Valor</p>
              <p className="text-sm font-bold">{formatCurrency(purchase.valor)}</p>
            </div>
            {purchase.payment_id && (
              <div>
                <p className="text-[10px] uppercase tracking-widest text-white/40">Pagamento</p>
                <p className="text-sm font-mono text-white/70">{purchase.payment_id}</p>
              </div>
            )}
          </div>

          {status === 'pago' && (
            <div className="pt-6">
              <div className="flex items-center gap-2 mb-4">
                <PackageCheck size={18} className="text-gold-premium" />
                <h2 className="text-xs font-black uppercase tracking-[0.25em]">Pacote de arquivos</h2>
              </div>

              {files.length === 0 ? (
                <p className="text-sm text-white/50">Preparando os arquivos...</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {files.map((file) => (
                    <a
                      key={file.kind}
                      href={file.url}
                      download={fileNameFor(file.kind, file.filename)}
                      target="_blank"
                      rel="noreferrer"
                      className="group flex items-center gap-3 rounded-xl border border-gold-premium/15 bg-gold-premium/[0.04] p-4 hover:border-gold-premium/40 hover:bg-gold-premium/[0.08] transition-all"
                    >
                      <span className="w-10 h-10 rounded-lg bg-gold-premium/10 flex items-center justify-center text-gold-premium shrink-0">
                        <FileText size={18} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-bold">{KIND_LABELS[file.kind] || file.kind}</span>
                        <span className="block text-[10px] text-white/35 truncate">{file.filename}</span>
                        {file.checksum && (
                          <span className="block text-[9px] text-white/25 font-mono truncate mt-0.5">sha256: {file.checksum}</span>
                        )}
                      </span>
                      <Download size={16} className="text-gold-premium/60 group-hover:text-gold-premium shrink-0" />
                    </a>
                  ))}
                </div>
              )}

              {delivery?.license && (
                <div className="mt-6 rounded-xl border border-white/10 bg-white/[0.02] p-4">
                  <div className="flex items-center gap-2 mb-2">
                    <ShieldCheck size={15} className="text-gold-premium" />
                    <p className="text-xs font-bold uppercase tracking-widest">
                      Termo de licenciamento · v{delivery.license.versao}
                    </p>
                  </div>
                  <p className="text-xs text-white/45 leading-relaxed">{delivery.license.texto}</p>
                </div>
              )}

              <p className="mt-5 flex items-center gap-2 text-[11px] text-white/35">
                <LockKeyhole size={13} /> Links assinados de curta duração — não compartilhe.
              </p>
            </div>
          )}
        </div>

        <div className="mt-10 flex flex-wrap gap-4">
          <Link to="/masters" className="text-xs font-bold uppercase tracking-widest text-gold-premium hover:text-gold-light transition-colors">
            ← Ver mais Masters
          </Link>
        </div>
      </main>
    </div>
  );
}
