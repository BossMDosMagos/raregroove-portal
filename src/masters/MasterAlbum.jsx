import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Calendar, Disc3, Headphones, ListMusic, Tag } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { formatCurrency, formatDuration } from './utils';

const STATUS_LABEL = {
  disponivel: 'Disponível',
  vendido: 'Vendida',
  pendente: 'Pendente',
  rejeitado: 'Rejeitada',
  suspenso: 'Suspensa',
};

/**
 * Página de álbum: agrupa as faixas enviadas juntas no Estúdio.
 * Cada faixa continua sendo uma master independente, com licença e
 * certificado próprios; o álbum é apenas a apresentação do conjunto.
 */
export default function MasterAlbum() {
  const { albumId } = useParams();
  const [tracks, setTracks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      const { data, error: err } = await supabase
        .from('master_tracks')
        .select('id, title, artista, capa, genero, ano, duracao, preco_licenca, preco_exclusiva, status, album_title, album_artist, track_number')
        .eq('album_id', albumId)
        .order('track_number', { ascending: true });
      if (!active) return;
      if (err) setError(err.message);
      else setTracks(data || []);
      setLoading(false);
    })();
    return () => { active = false; };
  }, [albumId]);

  if (loading) {
    return (
      <div className="min-h-[60vh] bg-[#0A0E17] flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-gold-premium" />
      </div>
    );
  }

  const first = tracks[0];

  if (error || !first) {
    return (
      <div className="bg-[#0A0E17] text-white">
        <div className="max-w-2xl mx-auto px-4 py-24 text-center">
          <ListMusic size={44} className="mx-auto text-gold-premium/50 mb-4" />
          <h1 className="text-2xl font-black uppercase tracking-wide">Álbum não encontrado</h1>
          <p className="text-white/40 text-sm mt-2">
            {error || 'Ele pode ter sido removido ou ainda não possui faixas publicadas.'}
          </p>
          <Link to="/masters" className="inline-flex items-center gap-2 mt-8 text-gold-premium text-xs uppercase tracking-widest">
            <ArrowLeft size={14} /> Voltar aos Masters
          </Link>
        </div>
      </div>
    );
  }

  const title = first.album_title || 'Álbum';
  const artist = first.album_artist || first.artista;
  const availableCount = tracks.filter((track) => track.status === 'disponivel').length;
  const cover = tracks.find((track) => track.capa)?.capa || first.capa;

  return (
    <div className="bg-[#0A0E17] text-white">
      <main className="relative max-w-[1400px] mx-auto px-4 md:px-8 pb-24">
        <div className="pointer-events-none absolute top-10 left-1/4 w-[420px] h-[420px] rounded-full bg-gold-premium/10 blur-[150px]" />

        <div className="relative pt-10">
          <Link
            to="/masters"
            className="inline-flex items-center gap-2 text-xs uppercase tracking-widest text-white/45 hover:text-gold-premium transition-colors"
          >
            <ArrowLeft size={14} /> Vitrine de Masters
          </Link>

          <div className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12">
            <div className="lg:col-span-4">
              <div className="relative rounded-[2.5rem] overflow-hidden border border-gold-premium/20 shadow-[0_25px_80px_-30px_rgba(212,175,55,0.45)]">
                {cover ? (
                  <img src={cover} alt={`Capa de ${title}`} className="w-full aspect-square object-cover" />
                ) : (
                  <div className="w-full aspect-square flex flex-col items-center justify-center gap-4 bg-gradient-to-br from-gold-premium/20 via-[#141414] to-[#0A0E17]">
                    <ListMusic size={96} className="text-gold-premium/60" />
                    <span className="text-[10px] uppercase tracking-[0.35em] text-gold-premium/60">Master On Studio</span>
                  </div>
                )}
                <span className="absolute top-5 left-5 px-3 py-1.5 rounded-full bg-gold-premium/15 border border-gold-premium/40 text-[10px] font-black uppercase tracking-widest text-gold-premium">
                  Álbum
                </span>
              </div>
            </div>

            <div className="lg:col-span-8">
              <p className="text-[10px] uppercase tracking-[0.35em] text-gold-premium/70">Álbum MasterOn</p>
              <h1 className="mt-3 text-4xl md:text-6xl font-black uppercase leading-none tracking-tight">
                {title}
              </h1>
              <p className="mt-3 text-lg text-white/55">{artist}</p>

              <div className="flex flex-wrap gap-2 mt-6">
                {first.genero && <Badge icon={<Tag size={12} />}>{first.genero}</Badge>}
                {first.ano && <Badge icon={<Calendar size={12} />}>{first.ano}</Badge>}
                <Badge icon={<Disc3 size={12} />}>{tracks.length} faixa(s)</Badge>
                <Badge icon={<Headphones size={12} />}>{availableCount} disponível(is)</Badge>
              </div>

              <div className="mt-8 glass-card rounded-2xl border border-gold-premium/15 overflow-hidden">
                <div className="px-4 md:px-5 py-3 border-b border-white/10 flex items-center justify-between">
                  <h2 className="text-[10px] font-black uppercase tracking-[0.25em] text-gold-premium">Faixas</h2>
                  <span className="text-[10px] text-white/35">Licenciadas individualmente</span>
                </div>
                <div className="divide-y divide-white/[0.06]">
                  {tracks.map((track) => {
                    const available = track.status === 'disponivel';
                    return (
                      <Link
                        key={track.id}
                        to={`/masters/${track.id}`}
                        className="group flex items-center gap-3 px-4 md:px-5 py-3.5 hover:bg-white/[0.03] transition-colors"
                      >
                        <span className="w-7 text-center text-[11px] font-black text-gold-premium/70 tabular-nums shrink-0">
                          {String(track.track_number || 0).padStart(2, '0')}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-bold truncate group-hover:text-gold-premium transition-colors">
                            {track.title}
                          </p>
                          <p className="text-[10px] uppercase tracking-widest text-white/35 truncate">
                            {track.status === 'disponivel' ? formatDuration(track.duracao) : STATUS_LABEL[track.status] || track.status}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-[9px] uppercase tracking-widest text-white/30">Licença</p>
                          <p className={`text-sm font-black ${available ? 'text-gold-premium' : 'text-white/30'}`}>
                            {available ? formatCurrency(track.preco_licenca) : '—'}
                          </p>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </div>

              <div className="mt-6 flex items-start gap-3 rounded-xl border border-gold-premium/15 bg-gold-premium/[0.04] p-4">
                <Disc3 size={16} className="text-gold-premium mt-0.5 shrink-0" />
                <p className="text-xs text-white/50 leading-relaxed">
                  Cada faixa deste álbum é uma gravação master única, com licença, verificação
                  anti-pirataria e certificado emitidos separadamente.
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
