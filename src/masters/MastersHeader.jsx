import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Disc3, LogIn, PlusCircle } from 'lucide-react';

/**
 * Cabeçalho próprio do MasterOn Studio.
 * Não depende do Navbar do marketplace — a app pode rodar isolada.
 */
export default function MastersHeader({ isLogged = false }) {
  return (
    <header className="sticky top-0 z-50 w-full border-b border-gold-premium/15 bg-[#0A0E17]/90 backdrop-blur-xl">
      <div className="max-w-[1600px] mx-auto px-4 md:px-8 h-16 flex items-center justify-between gap-4">
        <Link to="/masters" className="flex items-center gap-3 group shrink-0">
          <span className="w-9 h-9 rounded-full border border-gold-premium/40 flex items-center justify-center bg-gold-premium/10 group-hover:bg-gold-premium/20 transition-colors">
            <Disc3 size={19} className="text-gold-premium" />
          </span>
          <span className="flex flex-col leading-none">
            <span className="text-sm md:text-base font-black uppercase tracking-[0.22em] text-gold-premium">
              MasterOn Studio
            </span>
            <span className="text-[9px] uppercase tracking-[0.3em] text-white/35 mt-1">
              Gravações Master Únicas
            </span>
          </span>
        </Link>

        <nav className="flex items-center gap-2 md:gap-5">
          <Link
            to="/masters"
            className="text-[10px] md:text-xs uppercase tracking-widest text-white/55 hover:text-gold-premium transition-colors"
          >
            Vitrine
          </Link>

          {isLogged && (
            <Link
              to="/masters/studio"
              className="flex items-center gap-1.5 text-[10px] md:text-xs font-bold uppercase tracking-widest text-gold-premium/80 hover:text-gold-premium transition-colors"
            >
              <PlusCircle size={14} />
              Estúdio
            </Link>
          )}

          <Link
            to="/portal"
            className="flex items-center gap-2 text-[10px] md:text-xs uppercase tracking-widest text-white/45 hover:text-gold-premium transition-colors"
          >
            <ArrowLeft size={14} />
            <span className="hidden lg:inline">Voltar ao Rare Groove</span>
            <span className="lg:hidden">Rare Groove</span>
          </Link>

          {!isLogged && (
            <Link
              to="/login?redirect=/masters/studio"
              className="flex items-center gap-2 px-3 md:px-4 py-2 rounded-lg border border-gold-premium/40 bg-gold-premium/10 text-[10px] md:text-xs font-bold uppercase tracking-widest text-gold-premium hover:bg-gold-premium/20 transition-colors"
            >
              <LogIn size={14} />
              Entrar
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
