import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Disc3, Loader2, LogIn, UserPlus, X } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../lib/supabase';
import { createProfileOnSignUp } from '../utils/profileService';
import { useMasterSession } from './MasterSessionContext';
import { formatCpfCnpj, isValidCpfCnpj, normalizeDoc } from './cadastro';

const toastStyle = {
  style: { background: '#050505', border: '1px solid #D4AF37', color: '#FFF' },
};
const inputClass =
  'w-full px-3 py-2.5 rounded-lg border border-white/10 bg-white/[0.03] text-sm text-white placeholder:text-white/20 focus:border-gold-premium/50 outline-none transition-colors';

function Campo({ label, children }) {
  return (
    <label className="block">
      <span className="block mb-1.5 text-[10px] uppercase tracking-widest text-white/45">{label}</span>
      {children}
    </label>
  );
}

export function AuthForm({ onSuccess, compact = false }) {
  const [tab, setTab] = useState('login');
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [form, setForm] = useState({
    fullName: '', email: '', password: '', document: '', phone: '',
  });
  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const submit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      if (tab === 'login') {
        const { error } = await supabase.auth.signInWithPassword({
          email: form.email.trim(), password: form.password,
        });
        if (error) throw error;
        toast.success('Bem-vindo ao MasterOn Studio.', toastStyle);
        onSuccess?.();
      } else {
        if (!form.fullName.trim()) throw new Error('Informe seu nome completo ou razão social.');
        if (!isValidCpfCnpj(form.document)) throw new Error('CPF/CNPJ inválido.');
        if (form.password.length < 6) throw new Error('A senha deve ter pelo menos 6 caracteres.');
        const { data, error } = await supabase.auth.signUp({
          email: form.email.trim(),
          password: form.password,
          options: {
            data: { full_name: form.fullName.trim(), country_code: 'BR' },
            emailRedirectTo: `${window.location.origin}/masters/auth`,
          },
        });
        if (error) throw error;
        if (data?.user) {
          await createProfileOnSignUp({
            id: data.user.id,
            country_code: 'BR',
            cpf_cnpj: normalizeDoc(form.document),
            rg: null,
          });
          await supabase.from('profiles').update({
            full_name: form.fullName.trim(),
            phone: form.phone || null,
            updated_at: new Date(),
          }).eq('id', data.user.id);
        }
        setDone(true);
      }
    } catch (err) {
      toast.error('Não foi possível concluir.', {
        description: err?.message || 'Tente novamente.',
        style: { background: '#050505', border: '1px solid #ef4444', color: '#FFF' },
      });
    } finally {
      setLoading(false);
    }
  };

  if (done) {
    return (
      <div className="text-center py-8">
        <div className="w-12 h-12 rounded-full border border-gold-premium/40 bg-gold-premium/10 flex items-center justify-center mx-auto mb-4">
          <Disc3 size={22} className="text-gold-premium" />
        </div>
        <p className="text-sm font-bold">Cadastro realizado!</p>
        <p className="text-xs text-white/45 mt-2 leading-relaxed">
          Confirme seu e-mail para ativar a conta e depois entre para salvar suas licenças.
        </p>
      </div>
    );
  }

  return (
    <div>
      <div className="flex gap-2 mb-6">
        {[
          ['login', 'Entrar', LogIn],
          ['signup', 'Cadastrar', UserPlus],
        ].map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg text-[11px] font-bold uppercase tracking-widest border transition-colors ${
              tab === key
                ? 'border-gold-premium/50 bg-gold-premium/10 text-gold-premium'
                : 'border-white/10 text-white/40 hover:text-white/70'
            }`}
          >
            <Icon size={14} /> {label}
          </button>
        ))}
      </div>

      <form onSubmit={submit} className="space-y-4">
        {tab === 'signup' && (
          <>
            <Campo label="Nome completo / razão social">
              <input className={inputClass} value={form.fullName} onChange={(e) => set('fullName', e.target.value)} placeholder="Como constará no certificado" />
            </Campo>
            <Campo label="CPF / CNPJ">
              <input
                className={inputClass} inputMode="numeric" value={form.document}
                onChange={(e) => set('document', formatCpfCnpj(e.target.value))}
                placeholder="000.000.000-00"
                maxLength={18}
              />
            </Campo>
          </>
        )}
        <Campo label="E-mail">
          <input className={inputClass} type="email" value={form.email} onChange={(e) => set('email', e.target.value)} placeholder="voce@email.com" />
        </Campo>
        <Campo label="Senha">
          <input className={inputClass} type="password" value={form.password} onChange={(e) => set('password', e.target.value)} placeholder="••••••••" />
        </Campo>
        {tab === 'signup' && (
          <Campo label="Telefone / WhatsApp (opcional)">
            <input className={inputClass} value={form.phone} onChange={(e) => set('phone', e.target.value)} placeholder="(00) 00000-0000" />
          </Campo>
        )}
        <button
          type="submit"
          disabled={loading}
          className="w-full py-3 rounded-xl bg-gold-premium text-[#0A0E17] text-[11px] font-black uppercase tracking-widest hover:bg-gold-light disabled:opacity-50 transition-colors flex items-center justify-center gap-2"
        >
          {loading ? <Loader2 size={15} className="animate-spin" /> : null}
          {tab === 'login' ? 'Entrar' : 'Criar conta'}
        </button>
        {!compact && tab === 'login' && (
          <p className="text-[10px] text-white/30 text-center">
            A mesma conta do Rare Groove é usada aqui para suas licenças.
          </p>
        )}
      </form>
    </div>
  );
}

/** Modal usado no cabeçalho e no checkout. */
export function AuthModal({ open, onClose }) {
  const { refreshProfile } = useMasterSession();
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm" onClick={onClose}>
      <div
        className="w-full max-w-md rounded-2xl border border-gold-premium/25 bg-[#0B0E14] p-6 md:p-8 shadow-2xl relative"
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" onClick={onClose} className="absolute top-4 right-4 text-white/35 hover:text-white" aria-label="Fechar">
          <X size={18} />
        </button>
        <p className="text-[10px] uppercase tracking-[0.3em] text-gold-premium/70">MasterOn Studio</p>
        <h2 className="mt-2 text-2xl font-black uppercase tracking-tight">Sua conta</h2>
        <p className="mt-2 text-xs text-white/45 mb-6">Entre ou crie uma conta para acompanhar suas licenças.</p>
        <AuthForm
          compact
          onSuccess={async () => {
            await refreshProfile?.();
            onClose?.();
          }}
        />
      </div>
    </div>
  );
}

/** Página de login/cadastro dentro do MasterOn Studio. */
export default function MasterAuth() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, openAuth, refreshProfile } = useMasterSession();
  const redirect = searchParams.get('redirect') || '/masters';

  useEffect(() => {
    if (user) {
      refreshProfile?.();
      navigate(redirect, { replace: true });
    }
  }, [user, redirect, navigate, refreshProfile]);

  return (
    <main className="min-h-[70vh] flex items-center justify-center px-4 py-16">
      <div className="w-full max-w-md rounded-2xl border border-gold-premium/20 bg-[#0B0E14] p-6 md:p-8">
        <p className="text-[10px] uppercase tracking-[0.3em] text-gold-premium/70">MasterOn Studio</p>
        <h1 className="mt-2 text-3xl font-black uppercase tracking-tight">Acesse sua conta</h1>
        <p className="mt-2 text-xs text-white/45 mb-6">Cadastre-se para guardar seus certificados e arquivos.</p>
        <AuthForm
          onSuccess={async () => {
            await refreshProfile?.();
            navigate(redirect, { replace: true });
          }}
        />
        <button type="button" onClick={openAuth} className="mt-4 w-full text-center text-[10px] uppercase tracking-widest text-white/30 hover:text-gold-premium">
          Abrir como janela
        </button>
      </div>
    </main>
  );
}
