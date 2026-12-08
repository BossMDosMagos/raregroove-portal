import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CheckCircle2, Disc3, FileText, LockKeyhole, ShieldCheck, AlertTriangle } from 'lucide-react';
import { supabase } from '../lib/supabase';

export default function MasterVerify() {
  const { code } = useParams();
  const [certificate, setCertificate] = useState(null);
  const [purchase, setPurchase] = useState(null);
  const [track, setTrack] = useState(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (!code) {
      setNotFound(true);
      setLoading(false);
      return;
    }
    let active = true;
    (async () => {
      try {
        // Tenta buscar pelo verification_code primeiro (código curto: MST-XXXXXXXX)
        // Se não encontrar, tenta pelo certificate_hash (SHA-256 de 64 chars)
        const isHash = /^[0-9a-f]{64}$/i.test(code);
        const { data: p, error: pErr } = await supabase
          .from('master_purchases')
          .select('id, order_id, modalidade, valor, status, granted_at, accepted_at, certificate_hash, certificate_path, verification_code, track_id, buyer_id')
          .is(isHash ? 'certificate_hash' : 'verification_code', code)
          .maybeSingle();
        if (pErr) throw pErr;
        if (!p) {
          if (active) { setNotFound(true); setLoading(false); }
          return;
        }
        setPurchase(p);

        // Busca os dados da obra e do comprador
        const [tRes, bRes] = await Promise.all([
          supabase.from('master_tracks').select('title, genero, ano, duracao, capa').eq('id', p.track_id).maybeSingle(),
          supabase.from('profiles').select('id, full_name, cpf_cnpj, email').eq('id', p.buyer_id).maybeSingle(),
        ]);
        if (tRes.data) setTrack(tRes.data);
        setCertificate({
          orderId: p.order_id || p.id,
          hash: p.certificate_hash,
          verificationCode: p.verification_code,
          issuedAt: p.granted_at,
          acceptedAt: p.accepted_at,
          buyerName: bRes?.data?.full_name || '—',
          buyerDoc: bRes?.data?.cpf_cnpj || '—',
          buyerEmail: bRes?.data?.email || '—',
        });
      } catch (err) {
        console.error('[master-verify] Erro:', err);
      } finally {
        if (active) setLoading(false);
      }
    });
    return () => { active = false; };
  }, [code]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0A0E17] flex flex-col items-center justify-center gap-3">
        <Disc3 size={34} className="animate-spin text-gold-premium" />
        <p className="text-xs uppercase tracking-widest text-white/40">Verificando certificado...</p>
      </div>
    );
  }

  if (notFound || !certificate) {
    return (
      <div className="min-h-screen bg-[#0A0E17] text-white flex flex-col items-center justify-center px-4 text-center">
        <AlertTriangle size={42} className="text-amber-500/70 mb-4" />
        <h1 className="text-2xl font-black uppercase">Certificado não encontrado</h1>
        <p className="text-sm text-white/40 mt-2 max-w-md">
          O código de verificação informado não corresponde a nenhum certificado válido emitido pelo MasterOn Studio.
        </p>
        <Link to="/masters" className="mt-8 text-xs uppercase tracking-widest text-gold-premium underline">
          ← Voltar à vitrine
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0A0E17] text-white pt-20 pb-24">
      <main className="max-w-3xl mx-auto px-4 md:px-8">
        <div className="flex items-center justify-between mb-8">
          <div>
            <p className="text-[10px] uppercase tracking-[0.35em] text-gold-premium/70">Verificação de autenticidade</p>
            <h1 className="text-3xl md:text-5xl font-black uppercase tracking-tight">Certificado válido</h1>
          </div>
          <div className="flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/5 p-2">
            <CheckCircle2 className="text-emerald-400" size={16} />
            <span className="text-[10px] font-black uppercase tracking-widest text-emerald-400">Verificado</span>
          </div>
        </div>

        <div className="glass-card rounded-2xl border border-emerald-500/20 p-6 md:p-9 shadow-[0_0_40px_-15px_rgba(16,185,129,0.25)]">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section>
              <h2 className="text-xs font-black uppercase tracking-[0.25em] text-gold-premium mb-4 border-b border-white/10 pb-2">
                Autenticidade
              </h2>
              <div className="space-y-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-white/45">Código de verificação</span>
                  <span className="font-mono text-xs text-white/70 break-all">{certificate.verificationCode}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-white/45">Código de autenticidade (SHA-256)</span>
                  <span className="font-mono text-xs text-white/70 break-all">{certificate.hash}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-white/45">Pedido / protocolo</span>
                  <span className="text-white/85 font-bold">{certificate.orderId}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-white/45">Status do certificado</span>
                  <span className="text-emerald-400 font-bold text-xs uppercase">Válido · emitido eletronicamente</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-white/45">Emitido em</span>
                  <span className="text-white/85">{certificate.issuedAt ? new Date(certificate.issuedAt).toLocaleString('pt-BR') : '—'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-white/45">Aceite eletrônico</span>
                  <span className="text-white/85">{certificate.acceptedAt ? new Date(certificate.acceptedAt).toLocaleString('pt-BR') : '—'}</span>
                </div>
                <div className="flex justify-between mt-3 pt-3 border-t border-white/10">
                  <span className="text-white/45">Verificado em</span>
                  <span className="text-xs text-white/70">{new Date().toLocaleString('pt-BR')}</span>
                </div>
              </div>
            </section>

            <section className="lg:col-span-2">
              <h2 className="text-xs font-black uppercase tracking-[0.25em] text-gold-premium mb-4 border-b border-white/10 pb-2">
                Partes do termo de licenciamento
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
                  <p className="text-[10px] uppercase tracking-widest text-gold-premium/80 mb-2">Licenciante (titular do fonograma)</p>
                  <p className="text-sm font-bold text-white">Josemyr da Silva Olegário</p>
                  <p className="text-[11px] text-white/40 mt-1">{certificate.buyerDoc}</p>
                  <p className="text-[11px] text-white/40 mt-1">{certificate.buyerEmail}</p>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
                  <p className="text-[10px] uppercase tracking-widest text-gold-premium/80 mb-2">Licenciado (adquirente)</p>
                  <p className="text-sm font-bold text-white">{certificate.buyerName}</p>
                  <p className="text-[11px] text-white/40 mt-1">{certificate.buyerDoc}</p>
                  <p className="text-[11px] text-white/40 mt-1">{certificate.buyerEmail}</p>
                </div>
              </div>
            </section>

            <section className="lg:col-span-2">
              <h2 className="text-xs font-black uppercase tracking-[0.25em] text-gold-premium mb-4 border-b border-white/10 pb-2">
                Obra / fonograma
              </h2>
              <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
                <p className="text-[10px] uppercase tracking-widest text-gold-premium/80 mb-2">Título da obra</p>
                <p className="text-sm font-bold text-white">{track?.title || '—'}</p>
                <p className="text-[11px] text-white/40 mt-1">{track?.genero || '—'} &bull; {track?.ano || '—'} &bull; {track?.duracao || '—'}</p>
                <p className="mt-3 text-[10px] text-white/40 italic">
                  Gerado com apoio de Inteligência Artificial (Plataforma Suno) — gravação master única e irrepetível.
                </p>
              </div>
            </section>
          </div>

          <div className="mt-6 flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.02] p-4">
            <ShieldCheck size={14} className="text-gold-premium shrink-0" />
            <p className="text-xs text-white/50 leading-relaxed">
              Este certificado é um documento eletrônico emitido pelo MasterOn Studio. O código de verificação e o hash SHA-256
              acima permitem confirmar a autenticidade a qualquer momento nesta página. Não há assinatura manuscrita, nos termos
              da Medida Provisória nº 2.200-2/2001.
            </p>
          </div>

          <div className="mt-8 flex gap-4">
            <Link to={`/masters/${purchase.track_id}`} className="flex-1 py-3 rounded-xl border border-gold-premium/40 bg-gold-premium/10 text-[10px] font-bold uppercase tracking-widest text-gold-premium text-center hover:bg-gold-premium/20 transition-colors">
              Ver obra na vitrine
            </Link>
            <Link to="/masters" className="flex-1 py-3 rounded-xl border border-white/10 bg-white/[0.03] text-[10px] font-bold uppercase tracking-widest text-white/50 text-center hover:bg-white/5 transition-colors">
              Voltar à vitrine
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
