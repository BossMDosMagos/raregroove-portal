import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, Disc3, FileCheck2, LogIn, LogOut, PlusCircle, UserRound } from 'lucide-react';
import { useMasterSession } from './MasterSessionContext';

/** Cabeçalho exclusivo do MasterOn Studio — sem links para o outro portal. */
export default function MastersHeader() {
  const { user, profile, isStudioAdmin, openAuth, logout } = useMasterSession();
  const [menuOpen, setMenuOpen] = useState(false);

  const nome = profile?.full_name || user?.email?.split('@')[0] || 'Minha conta';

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

          {isStudioAdmin && (
            <Link
              to="/masters/studio"
              className="flex items-center gap-1.5 text-[10px] md:text-xs font-bold uppercase tracking-widest text-gold-premium/80 hover:text-gold-premium transition-colors"
            >
              <PlusCircle size={14} />
              Estúdio
            </Link>
          )}

          {user && (
            <Link
              to="/masters/licenses"
              className="flex items-center gap-1.5 text-[10px] md:text-xs uppercase tracking-widest text-white/55 hover:text-gold-premium transition-colors"
            >
              <FileCheck2 size={14} />
              <span className="hidden sm:inline">Minhas Licenças</span>
            </Link>
          )}

          {!user ? (
            <button
              type="button"
              onClick={openAuth}
              className="flex items-center gap-2 px-3 md:px-4 py-2 rounded-lg border border-gold-premium/40 bg-gold-premium/10 text-[10px] md:text-xs font-bold uppercase tracking-widest text-gold-premium hover:bg-gold-premium/20 transition-colors"
            >
              <LogIn size={14} />
              Entrar / Cadastrar
            </button>
          ) : (
            <div className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                className="flex items-center gap-2 px-3 py-2 rounded-lg border border-white/10 bg-white/[0.03] text-[10px] md:text-xs uppercase tracking-widest text-white/65 hover:border-gold-premium/40 transition-colors"
              >
                <UserRound size={14} className="text-gold-premium" />
                <span className="max-w-[120px] truncate">{nome}</span>
                <ChevronDown size={13} />
              </button>
              {menuOpen && (
                <div className="absolute right-0 top-full mt-2 w-56 rounded-xl border border-gold-premium/20 bg-[#0B0E14] shadow-2xl p-2 z-50">
                  <Link
                    to="/masters/licenses"
                    onClick={() => setMenuOpen(false)}
                    className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-white/65 hover:bg-gold-premium/10 hover:text-gold-premium"
                  >
                    <FileCheck2 size={14} /> Minhas Licenças
                  </Link>
                  <Link
                    to="/masters/conta"
                    onClick={() => setMenuOpen(false)}
                    className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-white/65 hover:bg-gold-premium/10 hover:text-gold-premium"
                  >
                    <UserRound size={14} /> Meu Cadastro
                  </Link>
                  {isStudioAdmin && (
                    <Link
                      to="/masters/studio"
                      onClick={() => setMenuOpen(false)}
                      className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-white/65 hover:bg-gold-premium/10 hover:text-gold-premium"
                    >
                      <PlusCircle size={14} /> Estúdio
                    </Link>
                  )}
                  <button
                    type="button"
                    onClick={() => { setMenuOpen(false); logout?.(); }}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-red-300/80 hover:bg-red-500/10"
                  >
                    <LogOut size={14} /> Sair
                  </button>
                </div>
              )}
            </div>
          )}
        </nav>
      </div>
    </header>
  );
}
