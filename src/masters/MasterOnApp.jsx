import React, { useEffect, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Disc3 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import ProtectedRoute from '../components/ProtectedRoute';
import MastersHeader from './MastersHeader';
import MastersVitrine from './MastersVitrine';
import MasterDetail from './MasterDetail';
import MasterStudio from './MasterStudio';
import MasterCheckout from './MasterCheckout';
import MasterPurchase from './MasterPurchase';

/**
 * MasterOn Studio — aplicação independente.
 *
 * Toda a casca (cabeçalho, navegação, rodapé e rotas) vive aqui. O portal
 * Rare Groove apenas monta esta app em /masters/*; ela não renderiza Navbar,
 * CartDrawer nem qualquer outro componente do marketplace. Para virar
 * subdomínio, basta servir esta app com o Router apontando para a raiz e
 * trocar os caminhos absolutos /masters por / neste arquivo.
 */
export default function MasterOnApp() {
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      const { data: { user: current } } = await supabase.auth.getUser();
      if (active) {
        setUser(current);
        setAuthReady(true);
      }
    })();
    return () => { active = false; };
  }, []);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#0A0E17] flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-gold-premium" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0A0E17] text-white flex flex-col">
      <MastersHeader isLogged={Boolean(user)} />

      <div className="flex-1">
        <Routes>
          <Route index element={<MastersVitrine />} />
          <Route
            path="studio"
            element={
              <ProtectedRoute isAuthenticated={Boolean(user)}>
                <MasterStudio />
              </ProtectedRoute>
            }
          />
          <Route
            path="studio/:id"
            element={
              <ProtectedRoute isAuthenticated={Boolean(user)}>
                <MasterStudio />
              </ProtectedRoute>
            }
          />
          <Route
            path="checkout/:id"
            element={
              <ProtectedRoute isAuthenticated={Boolean(user)}>
                <MasterCheckout />
              </ProtectedRoute>
            }
          />
          <Route
            path="purchase/:paymentId"
            element={
              <ProtectedRoute isAuthenticated={Boolean(user)}>
                <MasterPurchase />
              </ProtectedRoute>
            }
          />
          <Route path=":id" element={<MasterDetail />} />
          <Route path="*" element={<Navigate to="/masters" replace />} />
        </Routes>
      </div>

      <footer className="border-t border-gold-premium/15 bg-[#080B12]">
        <div className="max-w-[1600px] mx-auto px-4 md:px-8 py-8 flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Disc3 size={18} className="text-gold-premium/70" />
            <span className="text-[10px] uppercase tracking-[0.25em] text-white/45">
              MasterOn Studio · Gravações Master Únicas
            </span>
          </div>
          <a
            href="/portal"
            className="text-[10px] uppercase tracking-[0.25em] text-white/35 hover:text-gold-premium transition-colors"
          >
            Voltar ao Rare Groove
          </a>
        </div>
      </footer>
    </div>
  );
}
