import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Crown, Disc3, Headphones, Music2, Sparkles } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { formatCurrency, formatDuration } from './utils';

function Cover({ track }) {
  if (track.capa) {
    return (
      <img
        src={track.capa}
        alt={`Capa de ${track.title}`}
        className="w-full aspect-square object-cover rounded-2xl border border-gold-premium/20"
        loading="lazy"
      />
    );
  }
  return (
    <div className="w-full aspect-square rounded-2xl border border-gold-premium/20 bg-gradient-to-br from-gold-premium/20 via-[#141414] to-[#0A0E17] flex flex-col items-center justify-center gap-3 overflow-hidden relative">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_30%,rgba(212,175,55,0.18),transparent_60%)]" />
      <Disc3 size={64} className="text-gold-premium/70 animate-[spin_12s_linear_infinite] relative" />
      <span className="relative text-[9px] uppercase tracking-[0.3em] text-gold-premium/60">
        Master On Studio
      </span>
    </div>
  );
}

export default function MastersVitrine() {
  const [tracks, setTracks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      const { data, error: err } = await supabase
        .from('master_tracks')
        .select('id, title, artista, capa, genero, ano, duracao, preco_licenca, preco_exclusiva, status, album_id, album_title, track_number')
        .eq('status', 'disponivel')
        .order('created_at', { ascending: false });
      if (!active) return;
      if (err) setError(err.message);
      else setTracks(data || []);
      setLoading(false);
    })();
    return () => { active = false; };
  }, []);

  return (
    <div className="bg-[#0A0E17] text-white">
      <main className="relative max-w-[1600px] mx-auto px-4 md:px-8 pb-24">
        {/* Glows dourados */}
        <div className="pointer-events-none absolute -top-20 left-1/4 w-[420px] h-[420px] rounded-full bg-gold-premium/10 blur-[140px]" />
        <div className="pointer-events-none absolute top-64 right-0 w-[360px] h-[360px] rounded-full bg-gold-premium/[0.06] blur-[130px]" />

        {/* HERO */}
        <section className="relative pt-14 md:pt-20 pb-10 md:pb-14 text-center">
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full border border-gold-premium/30 bg-gold-premium/5 text-gold-premium mb-6">
            <Crown size={14} />
            <span className="text-[10px] font-bold uppercase tracking-[0.28em]">MasterOn Studio</span>
          </div>
          <h1 className="text-4xl md:text-6xl lg:text-7xl font-black uppercase tracking-tight leading-[1.05]">
            <span className="text-luxury">Gravações Master</span>
            <br />Únicas
          </h1>
          <div className="mx-auto mt-6 h-px w-40 bg-gradient-to-r from-transparent via-gold-premium to-transparent" />
          <p className="mx-auto mt-6 max-w-2xl text-sm md:text-base text-white/50 leading-relaxed">
            Obras originais criadas com IA. Arquivos master de altíssima fidelidade,
            instrumentais, letras e certificado de autoria — licenciamento imediato.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3 text-[10px] uppercase tracking-widest text-white/40">
            <span className="flex items-center gap-2 px-3 py-1.5 rounded-full border border-white/10 bg-white/[0.03]">
              <Headphones size={13} className="text-gold-premium" /> Master WAV
            </span>
            <span className="flex items-center gap-2 px-3 py-1.5 rounded-full border border-white/10 bg-white/[0.03]">
              <Music2 size={13} className="text-gold-premium" /> Instrumental
            </span>
            <span className="flex items-center gap-2 px-3 py-1.5 rounded-full border border-white/10 bg-white/[0.03]">
              <Sparkles size={13} className="text-gold-premium" /> Certificado
            </span>
          </div>
        </section>

        {error && (
          <div className="glass-card rounded-xl border border-red-500/30 bg-red-500/5 p-4 text-sm text-red-300">
            Não foi possível carregar a vitrine: {error}
          </div>
        )}

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6 md:gap-8">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="glass-card rounded-2xl p-4 animate-pulse">
                <div className="aspect-square rounded-xl bg-white/5" />
                <div className="h-4 mt-4 w-2/3 rounded bg-white/10" />
                <div className="h-3 mt-2 w-1/2 rounded bg-white/5" />
              </div>
            ))}
          </div>
        ) : tracks.length === 0 ? (
          <div className="glass-card rounded-2xl border border-gold-premium/15 p-12 text-center">
            <Disc3 size={40} className="mx-auto text-gold-premium/50 mb-4" />
            <p className="text-lg font-semibold">Nenhuma master disponível no momento.</p>
            <p className="text-sm text-white/40 mt-2">Novas gravações entram em breve.</p>
          </div>
        ) : (
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6 md:gap-8">
            {tracks.map((track, index) => (
              <Link
                key={track.id}
                to={`/masters/${track.id}`}
                className="group glass-card rounded-2xl p-4 md:p-5 border-gold-premium/10 hover:border-gold-premium/40 transition-all duration-300 hover:-translate-y-1 animate-fade-in"
                style={{ animationDelay: `${index * 35}ms` }}
              >
                <div className="relative overflow-hidden rounded-2xl">
                  <div className="transition-transform duration-500 group-hover:scale-[1.03]">
                    <Cover track={track} />
                  </div>
                  {track.album_title && (
                    <span className="absolute top-3 left-3 px-2 py-1 rounded-full bg-[#0A0E17]/85 border border-gold-premium/30 text-[9px] font-bold uppercase tracking-widest text-gold-premium">
                      Álbum
                    </span>
                  )}
                  <span className="absolute top-3 right-3 px-2 py-1 rounded-full bg-[#0A0E17]/85 border border-gold-premium/30 text-[9px] font-bold uppercase tracking-widest text-gold-premium">
                    Disponível
                  </span>
                </div>

                <div className="mt-5">
                  <h2 className="text-base font-bold uppercase tracking-wide truncate group-hover:text-gold-premium transition-colors">
                    {track.title}
                  </h2>
                  <p className="text-xs text-white/45 mt-1 truncate">{track.artista}</p>
                  {track.album_title && (
                    <p className="mt-1 text-[10px] uppercase tracking-widest text-gold-premium/70 truncate">
                      Álbum: {track.album_title}{track.track_number ? ` · faixa ${track.track_number}` : ''}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2 mt-3">
                    {track.genero && (
                      <span className="text-[9px] uppercase tracking-widest px-2 py-1 rounded border border-white/10 text-white/45">
                        {track.genero}
                      </span>
                    )}
                    {track.ano && (
                      <span className="text-[9px] uppercase tracking-widest px-2 py-1 rounded border border-white/10 text-white/45">
                        {track.ano}
                      </span>
                    )}
                    <span className="text-[9px] uppercase tracking-widest px-2 py-1 rounded border border-white/10 text-white/45">
                      {formatDuration(track.duracao)}
                    </span>
                  </div>
                  <div className="mt-5 pt-4 border-t border-white/10 flex items-end justify-between gap-2">
                    <div>
                      <p className="text-[9px] uppercase tracking-widest text-white/35">Licença a partir de</p>
                      <p className="text-base font-black text-gold-premium">
                        {formatCurrency(track.preco_licenca)}
                      </p>
                    </div>
                    <span className="text-[10px] font-bold uppercase tracking-widest text-white/50 group-hover:text-gold-premium transition-colors">
                      Ver master →
                    </span>
                  </div>
                </div>
              </Link>
            ))}
          </section>
        )}
      </main>
    </div>
  );
}
