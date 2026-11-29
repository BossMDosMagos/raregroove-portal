import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Save, Truck, Plus, Trash2, MapPin, ShieldCheck, Loader2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { toast } from 'sonner';

const novaFaixa = () => ({
  _key: `nova-${Date.now()}-${Math.random()}`,
  cep_start: '',
  cep_end: '',
  price: '',
  estimated_days: '7',
  max_weight_kg: '1',
  active: true,
});

export default function AdminShipping() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [rates, setRates] = useState([]);
  const [removedIds, setRemovedIds] = useState([]);
  const [originCep, setOriginCep] = useState('');
  const [insurancePct, setInsurancePct] = useState('5');

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const { data: taxas, error: taxasError } = await supabase
          .from('shipping_rates')
          .select('*')
          .order('cep_start', { ascending: true });
        if (taxasError) throw taxasError;
        setRates((taxas || []).map(r => ({ ...r, _key: r.id })));

        const { data: settings, error: settingsError } = await supabase
          .from('platform_settings')
          .select('default_shipping_from_cep, insurance_percentage')
          .eq('id', 1)
          .maybeSingle();
        if (settingsError) throw settingsError;
        setOriginCep(settings?.default_shipping_from_cep || '');
        setInsurancePct(String(settings?.insurance_percentage ?? 5));
      } catch (error) {
        toast.error('Erro ao carregar configurações de frete', { description: error.message });
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  const alterar = (key, campo, valor) => {
    setRates(prev => prev.map(r => r._key === key ? { ...r, [campo]: valor } : r));
  };

  const remover = (key) => {
    const alvo = rates.find(r => r._key === key);
    if (alvo?.id) setRemovedIds(prev => [...prev, alvo.id]);
    setRates(prev => prev.filter(r => r._key !== key));
  };

  const salvar = async () => {
    setSaving(true);
    try {
      // Removidos
      if (removedIds.length) {
        const { error } = await supabase.from('shipping_rates').delete().in('id', removedIds);
        if (error) throw error;
      }

      for (const r of rates) {
        const payload = {
          cep_start: String(r.cep_start || '').replace(/\D/g, '').padEnd(8, '0').slice(0, 8),
          cep_end: String(r.cep_end || '').replace(/\D/g, '').padEnd(8, '0').slice(0, 8),
          price: Number(r.price) || 0,
          estimated_days: Number(r.estimated_days) || 7,
          max_weight_kg: Number(r.max_weight_kg) || 2,
          active: Boolean(r.active),
        };
        if (r.id) {
          const { error } = await supabase.from('shipping_rates').update(payload).eq('id', r.id);
          if (error) throw error;
        } else {
          const { error } = await supabase.from('shipping_rates').insert([payload]);
          if (error) throw error;
        }
      }

      const { error: settingsError } = await supabase
        .from('platform_settings')
        .update({
          default_shipping_from_cep: originCep,
          insurance_percentage: Number(insurancePct) || 0,
        })
        .eq('id', 1);
      if (settingsError) throw settingsError;

      toast.success('Configurações de frete salvas!');
      setRemovedIds([]);
      const { data: novas } = await supabase.from('shipping_rates').select('*').order('cep_start', { ascending: true });
      setRates((novas || []).map(r => ({ ...r, _key: r.id })));
    } catch (error) {
      toast.error('Erro ao salvar', { description: error.message });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#050505] flex items-center justify-center">
        <Loader2 className="animate-spin text-[#D4AF37]" size={40} />
      </div>
    );
  }

  const inputCls = 'w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-sm text-white focus:border-[#D4AF37]/60 outline-none transition-all';

  return (
    <div className="min-h-screen bg-[#050505] text-white py-12 px-4 md:px-8 pt-28">
      <div className="max-w-6xl mx-auto space-y-8">
        <button onClick={() => navigate('/admin')} className="flex items-center gap-2 text-white/40 hover:text-[#D4AF37] text-xs font-black uppercase tracking-widest transition-colors">
          <ArrowLeft size={16} /> Voltar ao painel
        </button>

        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 border-b border-[#D4AF37]/20 pb-8">
          <div>
            <div className="flex items-center gap-3 mb-3">
              <Truck className="text-[#D4AF37]" size={22} />
              <span className="text-[10px] font-black uppercase tracking-[0.25em] text-[#D4AF37]">Administração</span>
            </div>
            <h1 className="text-4xl md:text-5xl font-black uppercase tracking-tighter">
              Configurações de <span className="text-[#D4AF37]">Frete</span>
            </h1>
            <p className="text-white/40 text-sm mt-2">Faixas por CEP de destino usadas no cálculo automático do checkout.</p>
          </div>
          <button
            onClick={salvar}
            disabled={saving}
            className="flex items-center gap-3 bg-[#D4AF37] text-black px-8 py-4 rounded-2xl text-[11px] font-black uppercase tracking-widest hover:shadow-[0_0_30px_rgba(212,175,55,0.3)] transition-all disabled:opacity-50"
          >
            {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />} Salvar
          </button>
        </div>

        {/* Configurações gerais */}
        <div className="glass-card rounded-[2rem] p-8 grid grid-cols-1 md:grid-cols-2 gap-6">
          <div>
            <label className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-[#D4AF37]/70 mb-2">
              <MapPin size={13} /> CEP de origem (despacho)
            </label>
            <input value={originCep} onChange={e => setOriginCep(e.target.value)} placeholder="00000000" className={inputCls} />
            <p className="text-white/30 text-[10px] mt-2">Origem dos despachos (atualmente Rio de Janeiro — 20000-000).</p>
          </div>
          <div>
            <label className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-[#D4AF37]/70 mb-2">
              <ShieldCheck size={13} /> Seguro sobre o valor do item (%)
            </label>
            <input type="number" step="0.1" min="0" value={insurancePct} onChange={e => setInsurancePct(e.target.value)} className={inputCls} />
            <p className="text-white/30 text-[10px] mt-2">Adicionado ao frete como proteção da mídia.</p>
          </div>
        </div>

        {/* Faixas */}
        <div className="glass-card rounded-[2rem] p-8 space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-black uppercase tracking-tighter">Faixas de CEP</h2>
            <button
              onClick={() => setRates(prev => [...prev, novaFaixa()])}
              className="flex items-center gap-2 bg-white/5 border border-white/10 px-4 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest text-white/60 hover:text-[#D4AF37] hover:border-[#D4AF37]/40 transition-all"
            >
              <Plus size={14} /> Nova faixa
            </button>
          </div>

          <div className="space-y-4">
            {rates.map((r, index) => (
              <div key={r._key} className="grid grid-cols-2 md:grid-cols-6 gap-3 items-end bg-white/[0.02] border border-white/5 rounded-2xl p-4">
                <div>
                  <label className="text-[9px] text-white/40 font-black uppercase tracking-widest block mb-1">CEP início</label>
                  <input value={r.cep_start} onChange={e => alterar(r._key, 'cep_start', e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className="text-[9px] text-white/40 font-black uppercase tracking-widest block mb-1">CEP fim</label>
                  <input value={r.cep_end} onChange={e => alterar(r._key, 'cep_end', e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className="text-[9px] text-white/40 font-black uppercase tracking-widest block mb-1">Preço (R$)</label>
                  <input type="number" step="0.01" min="0" value={r.price} onChange={e => alterar(r._key, 'price', e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className="text-[9px] text-white/40 font-black uppercase tracking-widest block mb-1">Prazo (dias)</label>
                  <input type="number" min="1" value={r.estimated_days} onChange={e => alterar(r._key, 'estimated_days', e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className="text-[9px] text-white/40 font-black uppercase tracking-widest block mb-1">Peso incl. (kg)</label>
                  <input type="number" step="0.1" min="0.1" value={r.max_weight_kg} onChange={e => alterar(r._key, 'max_weight_kg', e.target.value)} className={inputCls} />
                </div>
                <div className="flex items-center gap-2 justify-between">
                  <label className="flex items-center gap-2 text-[10px] text-white/60 cursor-pointer">
                    <input type="checkbox" checked={r.active} onChange={e => alterar(r._key, 'active', e.target.checked)} className="accent-[#D4AF37]" />
                    Ativa
                  </label>
                  <button onClick={() => remover(r._key)} title="Remover faixa" className="w-9 h-9 flex items-center justify-center rounded-xl border border-red-500/20 text-red-400 hover:bg-red-500/10 transition-all">
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            ))}
            {rates.length === 0 && (
              <p className="text-center text-white/30 text-sm py-8">Nenhuma faixa cadastrada. Clique em "Nova faixa".</p>
            )}
          </div>
        </div>

        <div className="glass-card rounded-[2rem] p-8 text-sm text-white/50 leading-relaxed">
          <p className="font-black uppercase tracking-widest text-[#D4AF37] mb-3">Como o valor é calculado</p>
          <p>Preço da faixa do CEP de destino · peso incluído no preço base: até 1 kg (aprox. 6 CDs a 0,15 kg cada) · acima disso, R$ 5,00 a cada 1 kg extra, arredondando para cima · seguro configurado sobre o valor do item. CEPs inválidos ou fora das faixas bloqueiam o cálculo e o checkout. O resultado é embutido no pagamento.</p>
        </div>
      </div>
    </div>
  );
}
