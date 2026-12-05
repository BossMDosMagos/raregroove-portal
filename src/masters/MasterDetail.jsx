import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Calendar, Check, Disc3, Headphones, Music2, Play, ShieldCheck, Tag } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../lib/supabase';
import MastersHeader from './MastersHeader';
import { formatCurrency, formatDuration, modalidadeLabel } from './utils';

export default function MasterDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const audioRef = useRef(null);

  const [track, setTrack] = useState(null);
  const [terms, setTerms] = useState([]);
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isLogged, setIsLogged] = useState(false);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (active) setIsLogged(Boolean(user));
    })();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      const [{ data, error }, termsResult] = await Promise.all([
        supabase.from('master_tracks')
          .select('id, title, artista, capa, genero, ano, duracao, status, preco_licenca, preco_exclusiva')
          .eq('id', id)
          .maybeSingle(),
        supabase.from('master_license_terms').select('modalidade, versao, texto').order('modalidade'),
      ]);

      if (!active) return;
      if (error || !data) {
        setTrack(null);
      } else {
        setTrack(data);
      }
      setTerms(termsResult.data || []);
      setLoading(false);
    })();
    return () => { active = false; };
  }, [id]);

  // Prévia: URL assinada curta, somente kind preview_mp3.
  useEffect(() => {
    if (!id) return;
    let active = true;
    (async () => {
      const { data, error } = await supabase.functions.invoke('master-preview', {
        body: { track_id: id },
      });
      if (active && !error && data?.url) setPreview(data.url);
    })();
    return () => { active = false; };
  }, [id]);

  const togglePreview = async () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
      setPlaying(false);
      return;
    }
    try {
      await audio.play();
      setPlaying(true);
    } catch (err) {
      toast.error('Não foi possível reproduzir a prévia.', {
        description: err?.message,
        style: { background: '#050505', border: '1px solid #ef4444', color: '#FFF' },
      });
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0A0E17] flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-gold-premium" />
      </div>
    );
  }

  if (!track) {
    return (
      <div className="min-h-screen bg-[#0A0E17] text-white pt-16">
        <MastersHeader showLogin={!isLogged} />
        <div className="max-w-2xl mx-auto px-4 py-24 text-center">
          <Disc3 size={44} className="mx-auto text-gold-premium/50 mb-4" />
          <h1 className="text-2xl font-black uppercase tracking-wide">Master não encontrada</h1>
          <p className="text-white/40 text-sm mt-2">Ela pode ter sido vendida ou removida da vitrine.</p>
          <Link to="/masters" className="inline-flex items-center gap-2 mt-8 text-gold-premium text-xs uppercase tracking-widest">
            <ArrowLeft size={14} /> Voltar aos Masters
          </Link>
        </div>
      </div>
    );
  }

  const sold = track.status === 'vendido';

  return (
    <div className="min-h-screen bg-[#0A0E17] text-white pt-16">
      <MastersHeader showLogin={!isLogged} />

      <main className="relative max-w-[1600px] mx-auto px-4 md:px-8 pb-24">
        <div className="pointer-events-none absolute top-10 left-1/3 w-[420px] h-[420px] rounded-full bg-gold-premium/10 blur-[150px]" />

        <div className="relative pt-10">
          <button
            onClick={() => navigate('/masters')}
            className="flex items-center gap-2 text-xs uppercase tracking-widest text-white/45 hover:text-gold-premium transition-colors"
          >
            <ArrowLeft size={14} /> Vitrine de Masters
          </button>

          <div className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12">
            {/* CAPA + PRÉVIA */}
            <div className="lg:col-span-5">
              <div className="relative rounded-[2.5rem] overflow-hidden border border-gold-premium/20 shadow-[0_25px_80px_-30px_rgba(212,175,55,0.45)]">
                {track.capa ? (
                  <img src={track.capa} alt={`Capa de ${track.title}`} className="w-full aspect-square object-cover" />
                ) : (
                  <div className="w-full aspect-square flex flex-col items-center justify-center gap-4 bg-gradient-to-br from-gold-premium/20 via-[#141414] to-[#0A0E17]">
                    <Disc3 size={96} className="text-gold-premium/60 animate-[spin_16s_linear_infinite]" />
                    <span className="text-[10px] uppercase tracking-[0.35em] text-gold-premium/60">Master On Studio</span>
                  </div>
                )}
                <span className={`absolute top-5 left-5 px-3 py-1.5 rounded-full text-[10px] font-black uppercase tracking-widest border ${
                  sold
                    ? 'bg-red-500/15 border-red-500/40 text-red-300'
                    : 'bg-gold-premium/15 border-gold-premium/40 text-gold-premium'
                }`}>
                  {sold ? 'Vendida' : 'Disponível'}
                </span>
              </div>

              {/* PLAYER DE PRÉVIA */}
              <div className="glass-card mt-6 rounded-2xl border border-gold-premium/15 p-5">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={togglePreview}
                    disabled={!preview}
                    className="w-12 h-12 shrink-0 rounded-full border border-gold-premium/40 bg-gold-premium/10 flex items-center justify-center text-gold-premium hover:bg-gold-premium/20 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                    aria-label={playing ? 'Pausar prévia' : 'Reproduzir prévia'}
                  >
                    {playing ? <Music2 size={18} /> : <Play size={18} className="ml-0.5" />}
                  </button>
                  <div className="flex-1 min-w-0">
                    <p className="text-[10px] uppercase tracking-[0.25em] text-gold-premium/80">Prévia audível</p>
                    <audio
                      ref={audioRef}
                      src={preview || undefined}
                      onEnded={() => setPlaying(false)}
                      onPause={() => setPlaying(false)}
                      className="w-full mt-2 h-8"
                      style={{ accentColor: '#D4AF37' }}
                      controls
                    />
                  </div>
                </div>
                {!preview && (
                  <p className="text-[11px] text-white/35 mt-3">Prévia indisponível para esta obra.</p>
                )}
              </div>
            </div>

            {/* DETALHES + COMPRA */}
            <div className="lg:col-span-7">
              <p className="text-[10px] uppercase tracking-[0.35em] text-gold-premium/70">Gravação Master Única</p>
              <h1 className="mt-3 text-4xl md:text-6xl font-black uppercase leading-none tracking-tight">
                {track.title}
              </h1>
              <p className="mt-3 text-lg text-white/55">{track.artista}</p>

              <div className="flex flex-wrap gap-2 mt-6">
                {track.genero && <Badge icon={<Tag size={12} />}>{track.genero}</Badge>}
                {track.ano && <Badge icon={<Calendar size={12} />}>{track.ano}</Badge>}
                <Badge icon={<Headphones size={12} />}>{formatDuration(track.duracao)}</Badge>
                <Badge icon={<ShieldCheck size={12} />}>Master WAV</Badge>
              </div>

              <div className="mt-8 grid grid-cols-1 md:grid-cols-2 gap-4">
                <PriceCard
                  modalidade="licenca"
                  price={track.preco_licenca}
                  disabled={sold}
                  onClick={() => navigate(`/masters/checkout/${track.id}?modalidade=licenca`)}
                />
                <PriceCard
                  modalidade="exclusiva"
                  price={track.preco_exclusiva}
                  disabled={sold}
                  onClick={() => navigate(`/masters/checkout/${track.id}?modalidade=exclusiva`)}
                />
              </div>

              {!isLogged && !sold && (
                <p className="mt-4 text-xs text-white/40">
                  Para comprar, <Link to={`/login?redirect=/masters/checkout/${track.id}`} className="text-gold-premium underline">entre na sua conta</Link>.
                </p>
              )}

              {/* TERMOS */}
              <section className="mt-10">
                <h2 className="text-xs font-black uppercase tracking-[0.3em] text-gold-premium mb-4">
                  Termos de licenciamento
                </h2>
                <div className="space-y-3">
                  {terms.map((term) => (
                    <div key={term.modalidade} className="glass-card rounded-xl border border-white/10 p-4">
                      <div className="flex items-center justify-between gap-3">
                        <p className="text-sm font-bold">{modalidadeLabel(term.modalidade)}</p>
                        <span className="text-[9px] uppercase tracking-widest text-white/35">v{term.versao}</span>
                      </div>
                      <p className="text-xs text-white/45 mt-2 leading-relaxed">{term.texto}</p>
                    </div>
                  ))}
                </div>
              </section>

              <div className="mt-8 flex items-start gap-3 rounded-xl border border-gold-premium/15 bg-gold-premium/[0.04] p-4">
                <Check size={16} className="text-gold-premium mt-0.5 shrink-0" />
                <p className="text-xs text-white/50 leading-relaxed">
                  Entrega 100% digital: master WAV, instrumental, letra em PDF e certificado.
                  Sem frete, sem reserva de estoque e sem etiqueta de envio.
                </p>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

function Badge({ icon, children }) {
  return (
    <span className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border border-white/10 bg-white/[0.03] text-[10px] uppercase tracking-widest text-white/50">
      <span className="text-gold-premium/80">{icon}</span>
      {children}
    </span>
  );
}

function PriceCard({ modalidade, price, disabled, onClick }) {
  const exclusiva = modalidade === 'exclusiva';
  return (
    <div className={`glass-card rounded-[1.5rem] p-5 border ${
      exclusiva ? 'border-gold-premium/35 bg-gold-premium/[0.06]' : 'border-white/10'
    }`}>
      <p className="text-[10px] font-bold uppercase tracking-[0.25em] text-gold-premium/80">
        {modalidadeLabel(modalidade)}
      </p>
      <p className="mt-2 text-3xl font-black text-white">{formatCurrency(price)}</p>
      <p className="mt-2 text-[11px] text-white/40 min-h-[32px]">
        {exclusiva
          ? 'A obra sai da vitrine após a confirmação do pagamento.'
          : 'Uso em produção própria, com crédito ao artista.'}
      </p>
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        className="mt-4 w-full py-3 rounded-xl text-[11px] font-black uppercase tracking-widest bg-gold-premium text-[#0A0E17] hover:bg-gold-light disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
      >
        {disabled ? 'Indisponível' : exclusiva ? 'Adquirir exclusiva' : 'Comprar licença'}
      </button>
    </div>
  );
}
