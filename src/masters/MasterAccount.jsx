import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Save, ShieldCheck, UserRound } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../lib/supabase';
import { useMasterSession } from './MasterSessionContext';
import { formatCpfCnpj, formatPhone, isValidCpfCnpj, normalizeDoc } from './cadastro';

const inputClass =
  'w-full px-3 py-2.5 rounded-lg border border-white/10 bg-white/[0.03] text-sm text-white placeholder:text-white/20 focus:border-gold-premium/50 outline-none transition-colors';
const toastStyle = {
  style: { background: '#050505', border: '1px solid #D4AF37', color: '#FFF' },
};

function Campo({ label, hint, children }) {
  return (
    <label className="block">
      <span className="block mb-1.5 text-[10px] uppercase tracking-widest text-white/45">{label}</span>
      {children}
      {hint && <span className="block mt-1 text-[10px] text-white/25">{hint}</span>}
    </label>
  );
}

export default function MasterAccount() {
  const { user, profile, refreshProfile, isStudioAdmin } = useMasterSession();
  const [form, setForm] = useState({ full_name: '', cpf_cnpj: '', phone: '' });
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!profile) return;
    setForm({
      full_name: profile.full_name || '',
      cpf_cnpj: profile.cpf_cnpj || '',
      phone: profile.phone || '',
    });
  }, [profile]);

  const save = async (e) => {
    e.preventDefault();
    if (!form.full_name.trim() || !isValidCpfCnpj(form.cpf_cnpj)) {
      toast.error('Nome e CPF/CNPJ válidos são obrigatórios para o certificado.', toastStyle);
      return;
    }
    setSaving(true);
    setSaved(false);
    try {
      const { error } = await supabase.from('profiles').update({
        full_name: form.full_name.trim(),
        cpf_cnpj: normalizeDoc(form.cpf_cnpj),
        phone: form.phone || null,
        updated_at: new Date(),
      }).eq('id', user.id);
      if (error) throw error;
      await supabase.auth.updateUser({ data: { full_name: form.full_name.trim() } });
      await refreshProfile?.();
      setSaved(true);
      toast.success('Cadastro atualizado. Seus dados serão usados nos próximos certificados.', toastStyle);
    } catch (err) {
      toast.error('Não foi possível salvar.', {
        description: err?.message,
        style: { background: '#050505', border: '1px solid #ef4444', color: '#FFF' },
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="max-w-3xl mx-auto px-4 md:px-8 py-12 pb-24">
      <p className="text-[10px] uppercase tracking-[0.35em] text-gold-premium/70">MasterOn Studio</p>
      <h1 className="mt-2 text-3xl md:text-5xl font-black uppercase tracking-tight">Meu cadastro</h1>
      <p className="mt-3 text-sm text-white/45">
        Estes dados aparecem automaticamente no Certificado e Termo de Licenciamento.
      </p>

      {isStudioAdmin && (
        <div className="mt-6 flex items-start gap-3 rounded-xl border border-gold-premium/20 bg-gold-premium/[0.05] p-4">
          <ShieldCheck size={16} className="text-gold-premium mt-0.5 shrink-0" />
          <p className="text-xs text-white/50 leading-relaxed">
            Conta Titular / Administradora do estúdio. Além do cadastro normal de masters, você pode pré-visualizar o modelo do certificado.
          </p>
        </div>
      )}

      <form onSubmit={save} className="glass-card mt-8 rounded-2xl border border-gold-premium/15 p-5 md:p-8 space-y-5">
        <div className="flex items-center gap-3 mb-2">
          <span className="w-10 h-10 rounded-full border border-gold-premium/30 bg-gold-premium/10 flex items-center justify-center text-gold-premium">
            <UserRound size={18} />
          </span>
          <div>
            <p className="text-sm font-bold">{profile?.full_name || 'Sem nome cadastrado'}</p>
            <p className="text-[11px] text-white/35">{user?.email}</p>
          </div>
        </div>

        <Campo label="Nome completo / razão social">
          <input className={inputClass} value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} placeholder="Nome que constará no certificado" />
        </Campo>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          <Campo label="CPF / CNPJ" hint="Usado como documento das partes no termo.">
            <input className={inputClass} inputMode="numeric" maxLength={18} value={form.cpf_cnpj} onChange={(e) => setForm({ ...form, cpf_cnpj: formatCpfCnpj(e.target.value) })} placeholder="000.000.000-00" />
          </Campo>
          <Campo label="Telefone / WhatsApp">
            <input className={inputClass} inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: formatPhone(e.target.value) })} placeholder="(00) 00000-0000" />
          </Campo>
        </div>
        <Campo label="E-mail" hint="Alterado na área de autenticação; exibido no certificado.">
          <input className={`${inputClass} opacity-50`} value={user?.email || ''} readOnly />
        </Campo>

        <button
          type="submit"
          disabled={saving}
          className="w-full py-4 rounded-xl bg-gold-premium text-[#0A0E17] text-xs font-black uppercase tracking-widest hover:bg-gold-light disabled:opacity-50 transition-colors flex items-center justify-center gap-2"
        >
          {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
          Salvar cadastro
        </button>
        {saved && (
          <p className="flex items-center gap-2 text-[11px] text-emerald-400">
            <CheckCircle2 size={14} /> Dados salvos.
          </p>
        )}
      </form>
    </main>
  );
}
