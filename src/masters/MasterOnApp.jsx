import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Disc3 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import MastersHeader from './MastersHeader';
import MastersVitrine from './MastersVitrine';
import MasterDetail from './MasterDetail';
import MasterStudio from './MasterStudio';
import MasterCheckout from './MasterCheckout';
import MasterPurchase from './MasterPurchase';
import MasterAuth, { AuthModal } from './MasterAuth';
import MasterAccount from './MasterAccount';
import MasterLicenses from './MasterLicenses';
import MasterVerify from './MasterVerify';
import { MasterSessionProvider } from './MasterSessionContext';

/**
 * MasterOn Studio — aplicação independente.
 * A casca, a navegação e a sessão vivem aqui; nenhum componente do
 * marketplace (Navbar/CartDrawer) é renderizado nestas rotas.
 */
function MasterProtected({ user, ready, adminOnly, isStudioAdmin, children }) {
  const location = useLocation();
  if (!ready) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-gold-premium" />
      </div>
    );
  }
  if (!user) {
    const target = `${location.pathname}${location.search}`;
    return <Navigate to={`/masters/auth?redirect=${encodeURIComponent(target)}`} replace />;
  }
  if (adminOnly && !isStudioAdmin) return <Navigate to="/masters" replace />;
  return children;
}

export default function MasterOnApp() {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);

  const loadProfile = useCallback(async (userId) => {
    if (!userId) { setProfile(null); return; }
    const { data } = await supabase.from('profiles')
      .select('id, full_name, cpf_cnpj, email, phone, rg, is_admin, country_code')
      .eq('id', userId).maybeSingle();
    setProfile(data || null);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      const { data: { user: current } } = await supabase.auth.getUser();
      if (!active) return;
      setUser(current);
      await loadProfile(current?.id);
      if (active) setAuthReady(true);
    })();
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      setUser(session?.user || null);
      loadProfile(session?.user?.id);
    });
    return () => { active = false; subscription.unsubscribe(); };
  }, [loadProfile]);

  const isStudioAdmin = Boolean(profile?.is_admin);
  const openAuth = useCallback(() => setAuthOpen(true), []);

  const session = useMemo(() => ({
    user, profile, isStudioAdmin, authReady,
    refreshProfile: () => loadProfile(user?.id),
    openAuth,
    logout: async () => { await supabase.auth.signOut(); setUser(null); setProfile(null); },
  }), [user, profile, isStudioAdmin, authReady, loadProfile, openAuth]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#0A0E17] flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-gold-premium" />
      </div>
    );
  }

  return (
    <MasterSessionProvider value={session}>
      <div className="min-h-screen bg-[#0A0E17] text-white flex flex-col">
        <MastersHeader />

        <div className="flex-1">
          <Routes>
            <Route index element={<MastersVitrine />} />
            <Route path="auth" element={<MasterAuth />} />
            <Route
              path="studio"
              element={
                <MasterProtected user={user} ready={authReady} adminOnly isStudioAdmin={isStudioAdmin}>
                  <MasterStudio />
                </MasterProtected>
              }
            />
            <Route
              path="studio/:id"
              element={
                <MasterProtected user={user} ready={authReady} adminOnly isStudioAdmin={isStudioAdmin}>
                  <MasterStudio />
                </MasterProtected>
              }
            />
            {/* Checkout público: o próprio checkout abre login/cadastro quando necessário. */}
            <Route path="checkout/:id" element={<MasterCheckout />} />
            <Route
              path="purchase/:paymentId"
              element={
                <MasterProtected user={user} ready={authReady}>
                  <MasterPurchase />
                </MasterProtected>
              }
            />
            <Route
              path="licenses"
              element={
                <MasterProtected user={user} ready={authReady}>
                  <MasterLicenses />
                </MasterProtected>
              }
            />
            <Route
              path="conta"
              element={
                <MasterProtected user={user} ready={authReady}>
                  <MasterAccount />
                </MasterProtected>
              }
            />
            <Route path="verificar-certificado/:code" element={<MasterVerify />} />
            <Route path="verificar/:hash" element={<MasterVerify />} />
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
            <span className="text-[10px] uppercase tracking-[0.25em] text-white/25">
              Certificados emitidos eletronicamente · © {new Date().getFullYear()}
            </span>
          </div>
        </footer>

        <AuthModal open={authOpen} onClose={() => setAuthOpen(false)} />
      </div>
    </MasterSessionProvider>
  );
}
