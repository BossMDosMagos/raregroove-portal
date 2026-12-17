// MARKER_BUILD_VERIFY_20261217
import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, Calendar, Check, Disc3, Flag, Headphones, ListMusic, Music2, Play, ShieldCheck, Tag,
} from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../lib/supabase';
import { formatCurrency, formatDuration, modalidadeLabel } from './utils';

const REPORT_SUSPEND_THRESHOLD = 3;

function previewLabel(seconds) {
  const total = Math.max(1, Math.round(Number(seconds) || 0));
  if (total < 60) return `${total} segundos`;
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  if (!rest) return minutes === 1 ? '1 minuto' : `${minutes} minutos`;
  return `${minutes} min ${rest}s`;
}

const toastStyle = {
  style: { background: '#050505', border: '1px solid #D4AF37', color: '#FFF' },
};

export default function MasterDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const audioRef = useRef(null);
  // Rastreia o src j├í definido no elemento <audio> para evitar que o React
  // redefina o src via renderiza├º├úo (o que interromperia um play() em andamento).
  const audioSrcRef = useRef(null);

  const [track, setTrack] = useState(null);
  const [albumTracks, setAlbumTracks] = useState([]);
  const [terms, setTerms] = useState([]);
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isLogged, setIsLogged] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [reportDescription, setReportDescription] = useState('');
  const [reporting, setReporting] = useState(false);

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
          .select('id, title, artista, capa, genero, ano, duracao, status, preco_licenca, preco_exclusiva, report_count, album_id, album_title, album_artist, track_number')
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

  // Faixas irm├ús quando a master pertence a um ├ílbum.
  useEffect(() => {
    if (!track?.album_id) {
      setAlbumTracks([]);
      return;
    }
    let active = true;
    (async () => {
      const { data } = await supabase.from('master_tracks')
        .select('id, title, track_number, duracao, status')
        .eq('album_id', track.album_id)
        .order('track_number', { ascending: true });
      if (active) setAlbumTracks(data || []);
    })();
    return () => { active = false; };
  }, [track?.album_id]);

  // URL do proxy retornada pela Edge Function (requer bearer token). N├úo ├®
  // colocada direta no <audio src> porque a tag <audio> n├úo envia o token de
  // sess├úo; o ├íudio ├® buscado via fetch com token e vira um blob URL local.
  const proxyUrlRef = useRef(null);

  // Pr├®via: URL curta. Faixas novas usam o ├íudio principal limitado
  // por preview_seconds; faixas antigas usam o preview_mp3 existente.
  useEffect(() => {
    if (!id) return;
    proxyUrlRef.current = null;
    setPreview(null);
    let active = true;
    (async () => {
      const { data, error } = await supabase.functions.invoke('master-preview', {
        body: { track_id: id },
      });
      if (!active) return;
      if (error) {
        console.error('[preview] invoke error', error);
        return;
      }
      if (data?.url) {
        proxyUrlRef.current = data.url;
        const seconds = Number(data.previewSeconds);
        setPreview({ url: null, seconds: Number.isFinite(seconds) && seconds > 0 ? seconds : null });
      } else {
        console.error('[preview] invoke sem url', data);
      }
    })();
    return () => { active = false; };
  }, [id]);

  // Busca o trecho de pr├®via com o token da sess├úo e cria um blob URL local
  // que o <audio> consegue tocar sem expor o master completo.
  const fetchPreviewBlob = async () => {
    if (!proxyUrlRef.current) return;
    const { data: { session } } = await supabase.auth.getSession();
    const token = session?.access_token;
    const res = await fetch(proxyUrlRef.current, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) throw new Error(`Falha ao buscar pr├®via (${res.status})`);
    const blob = await res.blob();
    const blobUrl = URL.createObjectURL(blob);
    // Define o src direto no DOM ANTES de atualizar o estado React, para que o
    // play() seguinte n├úo seja interrompido por um novo load do <audio>.
    // O src s├│ ├® definido se ainda n├úo estiver neste elemento (evita re-load desnecess├írio).
    if (audioRef.current && audioRef.current.src !== blobUrl) {
      audioRef.current.src = blobUrl;
      audioSrcRef.current = blobUrl;
    }
    setPreview((prev) => (prev ? { ...prev, url: blobUrl } : { url: blobUrl, seconds: prev?.seconds || null }));
    return blobUrl;
  };

  const previewLimit = preview?.seconds || null;

  // Revoga o blob URL da pr├®via quando mudar ou ao desmontar o componente.
  useEffect(() => {
    return () => {
      if (preview?.url) URL.revokeObjectURL(preview.url);
    };
  }, [preview?.url]);

  const togglePreview = async () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
      setPlaying(false);
      return;
    }
    if (!audioSrcRef.current && proxyUrlRef.current) {
      try {
        await fetchPreviewBlob();
      } catch (err) {
        toast.error('N├úo foi poss├¡vel carregar a pr├®via.', {
          description: err?.message,
          style: { background: '#050505', border: '1px solid #ef4444', color: '#FFF' },
        });
        return;
      }
    }
    if (previewLimit && audio.currentTime >= previewLimit - 0.5) {
      audio.currentTime = 0;
    }
    try {
      await audio.play();
      setPlaying(true);
    } catch (err) {
      toast.error('N├úo foi poss├¡vel reproduzir a pr├®via.', {
        description: err?.message,
        style: { background: '#050505', border: '1px solid #ef4444', color: '#FFF' },
      });
    }
  };

  /** Trava de tempo: a pr├®via nunca avan├ºa al├®m do trecho escolhido. */
  const handlePreviewTime = () => {
    const audio = audioRef.current;
    if (!audio || !previewLimit) return;
    if (audio.currentTime >= previewLimit) {
      audio.pause();
      audio.currentTime = 0;
      setPlaying(false);
    }
  };

  const handlePreviewSeeking = () => {
    const audio = audioRef.current;
    if (!audio || !previewLimit) return;
    if (audio.currentTime >= previewLimit) {
      audio.pause();
      audio.currentTime = 0;
      setPlaying(false);
    }
  };

  const handleReport = async (e) => {
    e.preventDefault();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      navigate(`/login?redirect=/masters/${id}`);
      return;
    }
    if (!reportReason.trim()) {
      toast.error('Informe o motivo da den├║ncia.', toastStyle);
      return;
    }
    setReporting(true);
    try {
      const { error } = await supabase.from('master_copyright_reports').insert({
        track_id: id,
        reporter_id: user.id,
        reporter_email: user.email || '',
        reason: reportReason.trim(),
        description: reportDescription.trim() || null,
        status: 'aberto',
      });
      if (error) throw error;
      setReporting(false);
      setReportOpen(false);
      setReportReason('');
      setReportDescription('');
      toast.success('Den├║ncia registrada. A equipe do est├║dio ser├í notificada automaticamente.', toastStyle);
    } catch (err) {
      setReporting(false);
      toast.error('N├úo foi poss├¡vel registrar a den├║ncia.', {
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
      <div className="bg-[#0A0E17] text-white">
        <div className="max-w-2xl mx-auto px-4 py-24 text-center">
          <Disc3 size={44} className="mx-auto text-gold-premium/50 mb-4" />
          <h1 className="text-2xl font-black uppercase tracking-wide">Master n├úo encontrada</h1>
          <p className="text-white/40 text-sm mt-2">Ela pode ter sido vendida ou removida da vitrine.</p>
          <Link to="/masters" className="inline-flex items-center gap-2 mt-8 text-gold-premium text-xs uppercase tracking-widest">
            <ArrowLeft size={14} /> Voltar aos Masters
          </Link>
        </div>
      </div>
    );
  }

  const sold = track.status === 'vendido';
  const notAvailable = track.status !== 'disponivel';

  return (
    <div className="bg-[#0A0E17] text-white">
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
            {/* CAPA + PR├ëVIA */}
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
                  {sold ? 'Vendida' : 'Dispon├¡vel'}
                </span>
              </div>

              {/* PLAYER DE PR├ëVIA */}
              <div className="glass-card mt-6 rounded-2xl border border-gold-premium/15 p-5">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={togglePreview}
                    disabled={!audioSrcRef.current && !proxyUrlRef.current}
                    className="w-12 h-12 shrink-0 rounded-full border border-gold-premium/40 bg-gold-premium/10 flex items-center justify-center text-gold-premium hover:bg-gold-premium/20 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                    aria-label={playing ? 'Pausar pr├®via' : 'Reproduzir pr├®via'}
                  >
                    {playing ? <Music2 size={18} /> : <Play size={18} className="ml-0.5" />}
                  </button>
                  <div className="flex-1 min-w-0">
                    <p className="text-[10px] uppercase tracking-[0.25em] text-gold-premium/80">Pr├®via aud├¡vel</p>
                    <audio
                      ref={audioRef}
                      src={audioSrcRef.current || undefined}
                      onEnded={() => setPlaying(false)}
                      onPause={() => setPlaying(false)}
                      onTimeUpdate={handlePreviewTime}
                      onSeeking={handlePreviewSeeking}
                      preload="metadata"
                      className="w-full mt-2 h-8"
                      style={{ accentColor: '#D4AF37' }}
                      controls
                    />
                  </div>
                </div>
                {previewLimit && (
                  <p className="text-[11px] text-white/35 mt-3">
                    Trecho de {previewLabel(previewLimit)} da grava├º├úo. O arquivo completo ├® entregue ap├│s a compra.
                  </p>
                )}
                {!preview && !proxyUrlRef.current && (
                  <p className="text-[11px] text-white/35 mt-3">Pr├®via indispon├¡vel para esta obra.</p>
                )}
              </div>
            </div>

            {/* DETALHES + COMPRA */}
            <div className="lg:col-span-7">
              <p className="text-[10px] uppercase tracking-[0.35em] text-gold-premium/70">Grava├º├úo Master ├Ünica</p>
              <h1 className="mt-3 text-4xl md:text-6xl font-black uppercase leading-none tracking-tight">
                {track.title}
              </h1>
              <p className="mt-3 text-lg text-white/55">{track.artista}</p>

              {track.album_title && (
                <Link
                  to={`/masters/album/${track.album_id}`}
                  className="mt-2 inline-flex items-center gap-2 text-[11px] uppercase tracking-widest text-gold-premium/80 hover:text-gold-premium transition-colors"
                >
                  <ListMusic size={13} />
                  {track.album_title}{track.track_number ? ` ┬À faixa ${track.track_number}` : ''}
                </Link>
              )}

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
                  disabled={notAvailable}
                  onClick={() => navigate(`/masters/checkout/${track.id}?modalidade=licenca`)}
                />
                <PriceCard
                  modalidade="exclusiva"
                  price={track.preco_exclusiva}
                  disabled={notAvailable}
                  onClick={() => navigate(`/masters/checkout/${track.id}?modalidade=exclusiva`)}
                />
              </div>

              {notAvailable && track.status === 'suspenso' && (
                <div className="mt-4 rounded-xl border border-red-500/30 bg-red-500/5 p-3 flex items-start gap-3">
                  <AlertTriangle size={16} className="text-red-400 shrink-0 mt-0.5" />
                  <p className="text-sm text-red-300/90 leading-relaxed">
                    Esta obra est├í <strong>suspensa</strong> por contesta├º├úo de direitos autorais e n├úo
                    est├í dispon├¡vel para compra.
                  </p>
                </div>
              )}
              {notAvailable && track.status === 'rejeitado' && (
                <div className="mt-4 rounded-xl border border-red-500/30 bg-red-500/5 p-3 flex items-start gap-3">
                  <AlertTriangle size={16} className="text-red-400 shrink-0 mt-0.5" />
                  <p className="text-sm text-red-300/90 leading-relaxed">
                    Esta obra foi <strong>rejeitada</strong> pela verifica├º├úo anti-pirataria e n├úo est├í
                    dispon├¡vel para compra.
                  </p>
                </div>
              )}

              {!isLogged && !notAvailable && (
                <p className="mt-4 text-xs text-white/40">
                  Para comprar, <Link to={`/login?redirect=/masters/checkout/${track.id}`} className="text-gold-premium underline">entre na sua conta</Link>.
                </p>
              )}

              {/* DEN├ÜNCIA DE VIOLA├ç├âO AUTORAL */}
              <div className="mt-6 flex items-center gap-2 rounded-xl border border-gold-premium/15 bg-gold-premium/[0.03] p-3">
                <Flag size={15} className="text-amber-400/80 shrink-0" />
                <button
                  type="button"
                  onClick={() => setReportOpen(true)}
                  className="flex items-center gap-1.5 text-xs uppercase tracking-widest text-white/50 hover:text-gold-premium transition-colors"
                >
                  Denunciar viola├º├úo autoral
                </button>
                {track.report_count > 0 && (
                  <span className="ml-auto text-[10px] text-red-400/70 font-bold">
                    {track.report_count} den├║ncia{track.report_count > 1 ? 's' : ''} registrada{track.report_count > 1 ? 's' : ''}
                  </span>
                )}
              </div>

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

              {albumTracks.length > 1 && track.album_id && (
                <section className="mt-8">
                  <div className="flex items-center justify-between gap-3 mb-3">
                    <h2 className="text-xs font-black uppercase tracking-[0.3em] text-gold-premium">
                      Faixas deste ├ílbum
                    </h2>
                    <Link
                      to={`/masters/album/${track.album_id}`}
                      className="text-[10px] uppercase tracking-widest text-white/45 hover:text-gold-premium transition-colors"
                    >
                      Ver ├ílbum ÔåÆ
                    </Link>
                  </div>
                  <div className="glass-card rounded-xl border border-white/10 divide-y divide-white/[0.06] overflow-hidden">
                    {albumTracks.map((item) => {
                      const current = item.id === track.id;
                      return (
                        <Link
                          key={item.id}
                          to={`/masters/${item.id}`}
                          className={`flex items-center gap-3 px-4 py-3 hover:bg-white/[0.03] transition-colors ${
                            current ? 'bg-gold-premium/[0.05]' : ''
                          }`}
                        >
                          <span className="w-6 text-center text-[10px] font-black text-gold-premium/70 tabular-nums shrink-0">
                            {String(item.track_number || 0).padStart(2, '0')}
                          </span>
                          <p className={`text-sm truncate flex-1 ${current ? 'text-gold-premium font-bold' : 'text-white/75'}`}>
                            {item.title}
                          </p>
                          <span className="text-[10px] uppercase tracking-widest text-white/35 shrink-0">
                            {item.status === 'disponivel' ? formatDuration(item.duracao) : 'indispon├¡vel'}
                          </span>
                        </Link>
                      );
                    })}
                  </div>
                </section>
              )}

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

      {/* MODAL DE DEN├ÜNCIA */}
      {reportOpen && (
        <div className="fixed inset-0 z-[100] bg-[#050505]/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#0A0E17] border border-gold-premium/20 rounded-2xl p-6 md:p-8 w-full max-w-md shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-black uppercase tracking-widest text-gold-premium">
                Denunciar viola├º├úo autoral
              </h2>
              <button
                type="button"
                onClick={() => setReportOpen(false)}
                className="text-white/40 hover:text-white"
              >
                Ô£ò
              </button>
            </div>
            <p className="text-xs text-white/40 mb-6">
              Informe por que acredita que esta master viola direitos autorais. A den├║ncia ├®
              analisada automaticamente e pode suspender a obra da vitrine.
            </p>
            <form onSubmit={handleReport} className="space-y-3">
              <div className="space-y-1">
                <label className="block text-[10px] uppercase tracking-widest text-white/45">
                  Motivo
                </label>
                <select
                  value={reportReason}
                  onChange={(e) => setReportReason(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg border border-white/10 bg-white/[0.03] text-sm text-white focus:border-gold-premium/50 outline-none"
                >
                  <option value="">Escolha o motivo</option>
                  <option value="copia_nao_autorizada">C├│pia n├úo autorizada de obra de terceiros</option>
                  <option value="isrc_terceiro">ISRC ou metadados de grava├º├úo comercial</option>
                  <option value="sample_nao_declarado">Sample ou trecho n├úo declarado</option>
                  <option value="letra_plagiada">Letra plagiada de outra obra</option>
                  <option value="outro">Outro motivo</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="block text-[10px] uppercase tracking-widest text-white/45">
                  Descri├º├úo adicional (opcional)
                </label>
                <textarea
                  value={reportDescription}
                  onChange={(e) => setReportDescription(e.target.value)}
                  rows={3}
                  className="w-full px-3 py-2.5 rounded-lg border border-white/10 bg-white/[0.03] text-sm text-white focus:border-gold-premium/50 outline-none"
                  placeholder="Detalhes que ajudem na an├ílise..."
                />
              </div>
              <div className="flex gap-3 pt-4">
                <button
                  type="button"
                  onClick={() => setReportOpen(false)}
                  className="flex-1 py-2.5 rounded-lg border border-white/10 text-[10px] font-bold uppercase tracking-widest text-white/40 hover:bg-white/5 transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={reporting}
                  className="flex-1 py-2.5 rounded-lg bg-gold-premium text-[#0A0E17] text-[10px] font-bold uppercase tracking-widest disabled:opacity-50 transition-colors"
                >
                  {reporting ? 'Enviando...' : 'Registrar den├║ncia'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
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
          ? 'A obra sai da vitrine ap├│s a confirma├º├úo do pagamento.'
          : 'Uso em produ├º├úo pr├│pria, com cr├®dito ao artista.'}
      </p>
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        className="mt-4 w-full py-3 rounded-xl text-[11px] font-black uppercase tracking-widest bg-gold-premium text-[#0A0E17] hover:bg-gold-light disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
      >
        {disabled ? 'Indispon├¡vel' : exclusiva ? 'Adquirir exclusiva' : 'Comprar licen├ºa'}
      </button>
    </div>
  );
}
