import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Check, CreditCard, Disc3, Loader2, LockKeyhole, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../lib/supabase';
import PaymentGateway from '../components/PaymentGateway';
import { formatCurrency, masterReference, modalidadeLabel, priceForModalidade } from './utils';

const ERROR_MESSAGES = {
  master_indisponivel: 'Esta master não está mais disponível para compra.',
  modalidade_invalida: 'Modalidade inválida.',
  nao_pode_comprar_propria_master: 'Você não pode comprar a sua própria master.',
};

export default function MasterCheckout() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [track, setTrack] = useState(null);
  const [terms, setTerms] = useState(null);
  const [modalidade, setModalidade] = useState(
    searchParams.get('modalidade') === 'exclusiva' ? 'exclusiva' : 'licenca'
  );
  const [user, setUser] = useState(null);
  const [purchase, setPurchase] = useState(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      const [{ data: { user: authUser } }, trackResult, termsResult] = await Promise.all([
        supabase.auth.getUser(),
        supabase.from('master_tracks')
          .select('id, title, artista, capa, genero, ano, duracao, status, preco_licenca, preco_exclusiva')
          .eq('id', id)
          .maybeSingle(),
        supabase.from('master_license_terms')
          .select('modalidade, versao, texto')
          .eq('modalidade', modalidade)
          .maybeSingle(),
      ]);
      if (!active) return;
      setUser(authUser);
      setTrack(trackResult.data || null);
      setTerms(termsResult.data || null);
      setLoading(false);
    })();
    return () => { active = false; };
  }, [id, modalidade]);

  const preco = priceForModalidade(track, modalidade);

  const handleCreatePurchase = async () => {
    if (!user) {
      navigate(`/login?redirect=/masters/checkout/${id}`);
      return;
    }
    if (!track || preco == null) return;

    setCreating(true);
    const { data, error } = await supabase.rpc('master_create_purchase', {
      p_track_id: track.id,
      p_modalidade: modalidade,
    });
    setCreating(false);

    if (error) {
      const message = ERROR_MESSAGES[error.message] || error.message;
      toast.error('Não foi possível iniciar a compra', {
        description: message,
        style: { background: '#050505', border: '1px solid #ef4444', color: '#FFF' },
      });
      return;
    }
    setPurchase(data);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0A0E17] flex items-center justify-center">
        <Loader2 className="animate-spin text-gold-premium" size={34} />
      </div>
    );
  }

  if (!track || track.status !== 'disponivel') {
    return (
      <div className="min-h-screen bg-[#0A0E17] text-white flex flex-col items-center justify-center px-4 text-center">
        <Disc3 size={44} className="text-gold-premium/50 mb-4" />
        <h1 className="text-2xl font-black uppercase">Master indisponível</h1>
        <Link to="/masters" className="mt-6 text-xs uppercase tracking-widest text-gold-premium">
          ← Voltar aos Masters
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0A0E17] text-white pt-28 pb-24">
      <main className="max-w-5xl mx-auto px-4 md:px-8">
        <button
          onClick={() => navigate(`/masters/${track.id}`)}
          className="flex items-center gap-2 text-xs uppercase tracking-widest text-white/45 hover:text-gold-premium transition-colors"
        >
          <ArrowLeft size={14} /> Voltar à master
        </button>

        <div className="mt-8 mb-8">
          <p className="text-[10px] uppercase tracking-[0.35em] text-gold-premium/70">Checkout digital</p>
          <h1 className="mt-2 text-3xl md:text-5xl font-black uppercase tracking-tight">
            Finalizar aquisição
          </h1>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* ESCOLHA DA MODALIDADE */}
          <section className="lg:col-span-7 space-y-5">
            <div className="glass-card rounded-2xl border border-gold-premium/15 p-5 md:p-7">
              <h2 className="text-xs font-black uppercase tracking-[0.25em] text-gold-premium mb-5">
                1. Escolha a modalidade
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {['licenca', 'exclusiva'].map((option) => {
                  const active = modalidade === option;
                  const price = priceForModalidade(track, option);
                  return (
                    <button
                      key={option}
                      type="button"
                      onClick={() => setModalidade(option)}
                      className={`text-left rounded-xl border p-4 transition-all ${
                        active
                          ? 'border-gold-premium/60 bg-gold-premium/10'
                          : 'border-white/10 bg-white/[0.02] hover:border-white/25'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-black uppercase tracking-widest text-white/85">
                          {modalidadeLabel(option)}
                        </span>
                        <span className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                          active ? 'border-gold-premium bg-gold-premium' : 'border-white/30'
                        }`}>
                          {active && <Check size={11} className="text-[#0A0E17]" />}
                        </span>
                      </div>
                      <p className="mt-2 text-xl font-black text-gold-premium">{formatCurrency(price)}</p>
                      <p className="mt-1 text-[11px] text-white/40 leading-relaxed">
                        {option === 'exclusiva'
                          ? 'A obra é travada na confirmação do pagamento e sai da vitrine.'
                          : 'Licença não exclusiva para produção própria.'}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {terms && (
              <div className="glass-card rounded-2xl border border-white/10 p-5 md:p-7">
                <h2 className="text-xs font-black uppercase tracking-[0.25em] text-gold-premium mb-3">
                  Termo de licenciamento · v{terms.versao}
                </h2>
                <p className="text-xs text-white/45 leading-relaxed">{terms.texto}</p>
              </div>
            )}

            <div className="flex items-start gap-3 rounded-xl border border-gold-premium/15 bg-gold-premium/[0.04] p-4">
              <ShieldCheck size={16} className="text-gold-premium mt-0.5 shrink-0" />
              <p className="text-xs text-white/50 leading-relaxed">
                Compra digital: sem frete, sem reserva de estoque e sem etiqueta de envio.
                Os arquivos ficam disponíveis imediatamente após a confirmação do pagamento.
              </p>
            </div>
          </section>

          {/* RESUMO + PAGAMENTO */}
          <aside className="lg:col-span-5">
            <div className="glass-card rounded-2xl border border-gold-premium/20 p-5 md:p-7 sticky top-24">
              <h2 className="text-xs font-black uppercase tracking-[0.25em] text-gold-premium mb-5">
                2. Resumo
              </h2>

              <div className="flex items-center gap-4 pb-5 border-b border-white/10">
                {track.capa ? (
                  <img src={track.capa} alt="" className="w-16 h-16 rounded-lg object-cover border border-gold-premium/20" />
                ) : (
                  <span className="w-16 h-16 rounded-lg bg-gold-premium/10 border border-gold-premium/20 flex items-center justify-center">
                    <Disc3 size={28} className="text-gold-premium/60" />
                  </span>
                )}
                <div className="min-w-0">
                  <p className="text-sm font-bold uppercase truncate">{track.title}</p>
                  <p className="text-xs text-white/40 truncate">{track.artista}</p>
                </div>
              </div>

              <div className="py-5 space-y-2 border-b border-white/10">
                <div className="flex justify-between text-xs text-white/50">
                  <span>Modalidade</span>
                  <span className="text-white/85">{modalidadeLabel(modalidade)}</span>
                </div>
                <div className="flex justify-between text-xs text-white/50">
                  <span>Entrega</span>
                  <span className="text-white/85">Digital (B2 privado)</span>
                </div>
                <div className="flex justify-between text-xs text-white/50">
                  <span>Frete</span>
                  <span className="text-emerald-400">Grátis</span>
                </div>
              </div>

              <div className="py-5 flex items-end justify-between">
                <span className="text-xs uppercase tracking-widest text-white/45">Total</span>
                <span className="text-3xl font-black text-gold-premium">{formatCurrency(preco)}</span>
              </div>

              {!purchase ? (
                <button
                  type="button"
                  onClick={handleCreatePurchase}
                  disabled={creating || preco == null}
                  className="w-full py-4 rounded-xl bg-gold-premium text-[#0A0E17] text-xs font-black uppercase tracking-widest hover:bg-gold-light disabled:opacity-50 transition-colors flex items-center justify-center gap-2"
                >
                  {creating ? <Loader2 size={16} className="animate-spin" /> : <CreditCard size={16} />}
                  Continuar para pagamento
                </button>
              ) : (
                <div className="animate-fade-in">
                  <div className="flex items-center gap-2 text-[11px] text-emerald-400 mb-4">
                    <LockKeyhole size={14} />
                    Compra reservada · {masterReference(purchase.id)}
                  </div>
                  <PaymentGateway
                    amount={purchase.valor}
                    selectedGateway="mercado_pago"
                    digital
                    externalReference={masterReference(purchase.id)}
                    metadata={{
                      itemTitle: `Master: ${track.title} — ${modalidadeLabel(modalidade)}`,
                      buyerEmail: user?.email,
                      buyerName: user?.user_metadata?.full_name || 'Comprador',
                      trackId: track.id,
                      modalidade,
                      buyerId: user.id,
                      purchaseId: purchase.id,
                      kind: 'master',
                    }}
                    onError={(err) => toast.error(err?.message || 'Erro ao abrir o pagamento')}
                  />
                </div>
              )}
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
