import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Download, FileCheck2, Loader2, LockKeyhole, ReceiptText, ShieldCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../lib/supabase';
import { useMasterSession } from './MasterSessionContext';
import { formatCurrency, modalidadeLabel } from './utils';

const LABELS = {
  master_wav: 'Áudio principal',
  instrumental: 'Instrumental',
  letra_pdf: 'Letra / ficha técnica',
  certificado: 'Certificado e Termo de Licenciamento',
};

export default function MasterLicenses() {
  const { user } = useMasterSession();
  const [purchases, setPurchases] = useState([]);
  const [loading, setLoading] = useState(true);
  const [deliveries, setDeliveries] = useState({});
  const [opening, setOpening] = useState(null);

  useEffect(() => {
    if (!user) return;
    let active = true;
    (async () => {
      const { data, error } = await supabase.from('master_purchases')
        .select('id, order_id, modalidade, valor, status, granted_at, payment_id, certificate_hash, track_id, master_tracks(title, artista, capa)')
        .eq('buyer_id', user.id)
        .in('status', ['pago'])
        .order('granted_at', { ascending: false });
      if (!active) return;
      if (error) toast.error('Não foi possível carregar suas licenças.', { description: error.message });
      setPurchases(data || []);
      setLoading(false);
    })();
    return () => { active = false; };
  }, [user]);

  const openPackage = async (purchase) => {
    setOpening(purchase.id);
    try {
      const { data, error } = await supabase.functions.invoke('master-delivery', {
        body: { track_id: purchase.track_id },
      });
      if (error || data?.error) throw new Error(data?.error || error?.message);
      setDeliveries((prev) => ({ ...prev, [purchase.id]: data }));
    } catch (err) {
      toast.error('Não foi possível liberar os arquivos.', { description: err?.message });
    } finally {
      setOpening(null);
    }
  };

  if (loading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <Loader2 className="animate-spin text-gold-premium" size={34} />
      </div>
    );
  }

  return (
    <main className="max-w-5xl mx-auto px-4 md:px-8 py-12 pb-24">
      <p className="text-[10px] uppercase tracking-[0.35em] text-gold-premium/70">MasterOn Studio</p>
      <h1 className="mt-2 text-3xl md:text-5xl font-black uppercase tracking-tight">Minhas Licenças</h1>
      <p className="mt-3 text-sm text-white/45 max-w-2xl">
        Seus certificados, áudios e documentos ficam disponíveis aqui imediatamente após a confirmação do pagamento.
      </p>

      {purchases.length === 0 ? (
        <div className="glass-card mt-10 rounded-2xl border border-gold-premium/15 p-12 text-center">
          <FileCheck2 size={40} className="mx-auto text-gold-premium/50 mb-4" />
          <p className="text-lg font-semibold">Você ainda não possui licenças.</p>
          <p className="text-sm text-white/40 mt-2">Escolha uma master na vitrine para emitir seu certificado.</p>
          <Link to="/masters" className="inline-block mt-6 text-xs uppercase tracking-widest text-gold-premium">
            Ver vitrine →
          </Link>
        </div>
      ) : (
        <div className="mt-10 space-y-5">
          {purchases.map((purchase) => {
            const track = purchase.master_tracks || {};
            const delivery = deliveries[purchase.id];
            return (
              <section key={purchase.id} className="glass-card rounded-2xl border border-gold-premium/15 p-5 md:p-7">
                <div className="flex flex-wrap items-start gap-4">
                  <span className="w-16 h-16 rounded-xl overflow-hidden border border-gold-premium/20 bg-white/[0.03] flex items-center justify-center shrink-0">
                    {track.capa ? <img src={track.capa} alt="" className="w-full h-full object-cover" /> : <FileCheck2 size={22} className="text-gold-premium/60" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[10px] uppercase tracking-widest text-gold-premium/70">{modalidadeLabel(purchase.modalidade)}</p>
                    <h2 className="text-lg font-black uppercase tracking-tight truncate">{track.title || 'Master'}</h2>
                    <p className="text-xs text-white/40">{track.artista}</p>
                    <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[10px] text-white/35 uppercase tracking-widest">
                      <span>Pedido {purchase.order_id || purchase.id.slice(0, 8)}</span>
                      <span>{formatCurrency(purchase.valor)}</span>
                      <span>{purchase.granted_at ? new Date(purchase.granted_at).toLocaleString('pt-BR') : ''}</span>
                    </div>
                    {purchase.certificate_hash && (
                      <p className="mt-2 text-[9px] text-white/25 font-mono truncate">
                        SHA-256: {purchase.certificate_hash}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => openPackage(purchase)}
                    disabled={opening === purchase.id}
                    className="px-4 py-3 rounded-xl border border-gold-premium/40 bg-gold-premium/10 text-[10px] font-black uppercase tracking-widest text-gold-premium hover:bg-gold-premium/20 disabled:opacity-50 flex items-center gap-2"
                  >
                    {opening === purchase.id ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                    Abrir pacote
                  </button>
                </div>

                {delivery && (
                  <div className="mt-6 border-t border-white/10 pt-5 animate-fade-in">
                    <div className="flex items-center gap-2 text-emerald-400 mb-4">
                      <ShieldCheck size={15} />
                      <span className="text-[11px] uppercase tracking-widest">Arquivos liberados · links válidos por {delivery.expiresIn}s</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {(delivery.files || []).map((file) => (
                        <a
                          key={file.kind}
                          href={file.url}
                          target="_blank"
                          rel="noreferrer"
                          download={file.filename}
                          className="group flex items-center gap-3 rounded-xl border border-gold-premium/15 bg-gold-premium/[0.04] p-4 hover:border-gold-premium/40 transition-colors"
                        >
                          <span className="w-9 h-9 rounded-lg bg-gold-premium/10 flex items-center justify-center text-gold-premium shrink-0">
                            {file.kind === 'certificado' ? <ReceiptText size={16} /> : <Download size={16} />}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-xs font-bold">{LABELS[file.kind] || file.kind}</span>
                            <span className="block text-[10px] text-white/35 truncate">{file.filename}</span>
                          </span>
                          <Download size={14} className="text-gold-premium/60 group-hover:text-gold-premium" />
                        </a>
                      ))}
                    </div>
                    {delivery.license && (
                      <p className="mt-4 flex items-start gap-2 text-[10px] text-white/35 leading-relaxed">
                        <LockKeyhole size={13} className="shrink-0 mt-0.5" />
                        {delivery.license.texto}
                      </p>
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </main>
  );
}
