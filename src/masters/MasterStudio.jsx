import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, CheckCircle2, Disc3, FileAudio, FileText, Image as ImageIcon,
  Loader2, Save, ShieldCheck, Trash2, UploadCloud,
} from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../lib/supabase';
import { formatCurrency, modalidadeLabel } from './utils';
import { useMasterSession } from './MasterSessionContext';
import { formatCpfCnpj } from './cadastro';
import { downloadCertificatePreview } from './certificatePreview';

/**
 * Área real de cadastro e upload do MasterOn Studio.
 *
 * Dados gravados em tabelas existentes:
 *  - master_tracks  (capa é URL pública; demais campos são colunas reais)
 *  - master_assets  (b2_key aponta para o bucket privado de masters)
 *
 * Upload de capa: bucket público items-images (usado pelo marketplace).
 * Upload de arquivos: Edge Function master-upload-url + envio direto ao B2,
 * no mesmo padrão de duas etapas do GrooveflixUploader.
 */
const ASSET_FIELDS = [
  {
    kind: 'master_wav', label: 'Áudio principal (WAV / MP3)',
    hint: 'Arquivo master de alta fidelidade entregue ao comprador.',
    accept: '.wav,.mp3,.flac,.ogg,.m4a,audio/*', icon: FileAudio,
  },
  {
    kind: 'instrumental', label: 'Instrumental',
    hint: 'Versão sem voz, quando houver.',
    accept: '.wav,.mp3,.flac,.ogg,.m4a,audio/*', icon: FileAudio,
  },
  {
    kind: 'preview_mp3', label: 'Prévia audível (MP3)',
    hint: 'Trecho curto tocado na vitrine. Não é entregue no pacote pago.',
    accept: '.mp3,audio/mpeg', icon: FileAudio,
  },
  {
    kind: 'letra_pdf', label: 'Letra / ficha técnica (PDF)',
    hint: 'Letra, créditos e dados técnicos da gravação.',
    accept: '.pdf,application/pdf', icon: FileText,
  },
];

// O certificado NÃO é enviado pelo dono: é gerado após o pagamento.
const PACKAGE_KINDS = new Set(ASSET_FIELDS.map((f) => f.kind));

const EMPTY_FORM = {
  title: '', artista: '', genero: '', ano: '', duracao: '',
  preco_licenca: '', preco_exclusiva: '',
  declared_ai_tool: '',
  declared_ai_accepted: false,
};

const toastStyle = {
  style: { background: '#050505', border: '1px solid #D4AF37', color: '#FFF' },
};

function fileSize(bytes) {
  if (!Number.isFinite(bytes)) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

async function sha256File(file) {
  const buffer = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/** Chama a Edge Function de verificação anti-pirataria antes de publicar. */
async function requestAudioVerification(trackId, b2Key, kind, declaredAiTool, declaredAiAccepted) {
  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token;
  if (!token) throw new Error('Sessão expirada. Entre novamente.');

  const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL || 'https://hlfirfukbrisfpebaaur.supabase.co'}/functions/v1/master-verify-audio`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      apikey: import.meta.env.VITE_SUPABASE_ANON_KEY || '',
    },
    body: JSON.stringify({
      track_id: trackId,
      kind,
      b2_key: b2Key,
      fingerprint: '', // fingerprint acústico enviado pelo cliente quando disponível (WASM Chromaprint)
      declared_ai_tool: declaredAiTool,
      declared_ai_accepted: declaredAiAccepted,
    }),
  });
  const info = await response.json().catch(() => ({}));
  // Rejeições de verificação vêm com ok=false/rejected=true (HTTP 400).
  // Devolvemos o corpo para o chamador exibir o motivo real ao usuário.
  if (info.rejected) return info;
  if (!response.ok) throw new Error(info.message || info.error || `Erro ${response.status}`);
  return info;
}

const VERIFICATION_REASON_LABELS = {
  audio_duplicado: 'Este áudio já está cadastrado em outra master.',
  metadados_comerciais: 'O arquivo contém metadados de faixa comercial (gravadora/ISRC/copyright).',
  obra_fonografica_cadastrada: 'Este fonograma já foi identificado em base pública (AcoustID).',
  erro_interno: 'Falha interna na verificação. Tente novamente.',
};

export default function MasterStudio() {
  const { id: editId } = useParams();
  const navigate = useNavigate();
  const { user: sessionUser, profile, isStudioAdmin } = useMasterSession();

  const [user, setUser] = useState(sessionUser);
  const [form, setForm] = useState(EMPTY_FORM);
  const [files, setFiles] = useState({});
  const [coverFile, setCoverFile] = useState(null);
  const [coverPreview, setCoverPreview] = useState(null);
  const [trackId, setTrackId] = useState(editId || null);
  const [trackStatus, setTrackStatus] = useState(null);
  const [assets, setAssets] = useState([]);
  const [currentCapa, setCurrentCapa] = useState('');
  const [myTracks, setMyTracks] = useState([]);
  const [terms, setTerms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(null);
  const [approving, setApproving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [verificationResult, setVerificationResult] = useState(null);
  const [audioHash, setAudioHash] = useState(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const { data: { user: current } } = await supabase.auth.getUser();
      if (!active) return;
      setUser(current);
      if (!current) { setLoading(false); return; }

      const [tracksRes, termsRes] = await Promise.all([
        supabase.from('master_tracks')
          .select('id, title, status, capa, preco_licenca, preco_exclusiva, created_at')
          .eq('owner_id', current.id)
          .order('created_at', { ascending: false }),
        supabase.from('master_license_terms').select('modalidade, versao, texto').order('modalidade'),
      ]);
      if (!active) return;
      setMyTracks(tracksRes.data || []);
      setTerms(termsRes.data || []);
      setLoading(false);
    })();
    return () => { active = false; };
  }, []);

  // Edição: carrega a obra e os assets do próprio dono (RLS garante).
  useEffect(() => {
    if (!editId || !user) return;
    let active = true;
    (async () => {
      setLoading(true);
      const [trackRes, assetsRes] = await Promise.all([
        supabase.from('master_tracks').select('*').eq('id', editId).maybeSingle(),
        supabase.from('master_assets').select('kind, b2_key, checksum').eq('track_id', editId),
      ]);
      if (!active) return;
      const track = trackRes.data;
      if (track) {
        setForm({
          title: track.title || '', artista: track.artista || '', genero: track.genero || '',
          ano: track.ano == null ? '' : String(track.ano), duracao: track.duracao || '',
          preco_licenca: String(track.preco_licenca ?? ''),
          preco_exclusiva: String(track.preco_exclusiva ?? ''),
        });
        setTrackId(track.id);
        setTrackStatus(track.status || null);
        setCurrentCapa(track.capa || '');
      }
      setAssets(assetsRes.data || []);
      setLoading(false);
    })();
    return () => { active = false; };
  }, [editId, user]);

  // Limpa o preview de objeto quando a capa troca.
  useEffect(() => () => {
    if (coverPreview) URL.revokeObjectURL(coverPreview);
  }, [coverPreview]);

  const handleField = (e) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
  };

  const handleFile = (kind, e) => {
    const file = e.target.files?.[0] || null;
    setFiles((prev) => ({ ...prev, [kind]: file }));
    setSaved(false);
  };

  const handleCover = (e) => {
    const file = e.target.files?.[0] || null;
    if (coverPreview) URL.revokeObjectURL(coverPreview);
    setCoverFile(file);
    setCoverPreview(file ? URL.createObjectURL(file) : null);
    setSaved(false);
  };

  /** Envia direto ao B2 usando URL + token da Edge Function (2 etapas). */
  const uploadToB2 = useCallback(async (file, track, kind, onProgress) => {
    const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || 'https://hlfirfukbrisfpebaaur.supabase.co';
    const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';
    const { data: { session } } = await supabase.auth.getSession();
    const token = session?.access_token;
    if (!token) throw new Error('Sessão expirada. Entre novamente.');

    const response = await fetch(`${supabaseUrl}/functions/v1/master-upload-url`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
        'apikey': supabaseAnonKey,
      },
      body: JSON.stringify({ track_id: track, kind, filename: file.name }),
    });
    const info = await response.json();
    if (!response.ok) throw new Error(info.error || `Erro ${response.status}`);

    await new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', info.uploadUrl, true);
      xhr.setRequestHeader('Authorization', info.uploadAuthToken);
      xhr.setRequestHeader('X-Bz-File-Name', encodeURIComponent(info.b2_key));
      xhr.setRequestHeader('Content-Type', file.type || 'b2/x-auto');
      xhr.setRequestHeader('X-Bz-Content-Sha1', 'do_not_verify');
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && onProgress) {
          onProgress(Math.round((event.loaded / event.total) * 100));
        }
      };
      xhr.onload = () => {
        if (xhr.status === 200) resolve();
        else reject(new Error(`Falha no upload (${xhr.status})`));
      };
      xhr.onerror = () => reject(new Error('Erro de rede no upload'));
      xhr.send(file);
    });

    return info.b2_key;
  }, []);

  const refreshMyTracks = useCallback(async (uid) => {
    const { data } = await supabase.from('master_tracks')
      .select('id, title, status, capa, preco_licenca, preco_exclusiva, created_at')
      .eq('owner_id', uid)
      .order('created_at', { ascending: false });
    setMyTracks(data || []);
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!user) return;

    const titulo = form.title.trim();
    const artista = form.artista.trim();
    const licenca = Number(form.preco_licenca);
    const exclusiva = Number(form.preco_exclusiva);
    if (!titulo || !artista) {
      toast.error('Informe título e artista/crédito da obra.', toastStyle);
      return;
    }
    if (!(licenca > 0) || !(exclusiva > 0)) {
      toast.error('Informe valores válidos para as duas modalidades.', toastStyle);
      return;
    }

    const hasMasterAsset = ASSET_FIELDS.some(f => f.kind === 'master_wav' && (files[f.kind] || assets.some(a => a.kind === f.kind)));
    if (!hasMasterAsset) {
      toast.error('Envie o áudio principal da master.', toastStyle);
      return;
    }

    if (!form.declared_ai_accepted) {
      toast.error('Você deve aceitar a responsabilidade autoral da obra antes de publicar.', toastStyle);
      return;
    }

    // Calcula SHA-256 do áudio principal no cliente (detecção rápida de duplicata).
    let calculatedHash = null;
    if (files.master_wav) {
      try {
        calculatedHash = await sha256File(files.master_wav);
        setAudioHash(calculatedHash);
      } catch (err) {
        toast.error('Não foi possível calcular a impressão digital do áudio.', {
          description: err?.message,
          style: { background: '#050505', border: '1px solid #ef4444', color: '#FFF' },
        });
        return;
      }
    }

    setSaving(true);
    setSaved(false);
    setVerificationResult(null);
    try {
      const payload = {
        title: titulo,
        artista,
        genero: form.genero.trim() || null,
        ano: form.ano ? Number(form.ano) : null,
        duracao: form.duracao.trim() || null,
        preco_licenca: licenca,
        preco_exclusiva: exclusiva,
        declared_ai_tool: form.declared_ai_tool.trim() || null,
        declared_ai_accepted: form.declared_ai_accepted === true,
      };

      let currentId = trackId;
      if (currentId) {
        const { error } = await supabase.from('master_tracks').update(payload).eq('id', currentId);
        if (error) throw error;
      } else {
        const { data, error } = await supabase.from('master_tracks')
          .insert({ ...payload, owner_id: user.id, status: 'pendente' })
          .select('id')
          .single();
        if (error) throw error;
        currentId = data.id;
        setTrackId(currentId);
      }

      // Capa → bucket público já existente no projeto.
      let capaUrl = currentCapa;
      if (coverFile) {
        const ext = (coverFile.name.split('.').pop() || 'jpg').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
        const path = `${user.id}/masters/${currentId}/capa.${ext || 'jpg'}`;
        const { error: uploadError } = await supabase.storage
          .from('items-images')
          .upload(path, coverFile, { upsert: true, contentType: coverFile.type });
        if (uploadError) throw uploadError;
        const { data: publicData } = supabase.storage.from('items-images').getPublicUrl(path);
        capaUrl = publicData?.publicUrl || '';
        const { error: capaError } = await supabase.from('master_tracks')
          .update({ capa: capaUrl }).eq('id', currentId);
        if (capaError) throw capaError;
        setCurrentCapa(capaUrl);
      }

      // Arquivos → B2 privado + registro real em master_assets.
      let masterB2Key = null;
      for (const field of ASSET_FIELDS) {
        const file = files[field.kind];
        if (!file) continue;
        setUploadProgress({ kind: field.kind, percent: 0 });
        const b2Key = await uploadToB2(file, currentId, field.kind, (percent) =>
          setUploadProgress({ kind: field.kind, percent })
        );
        const { error: assetError } = await supabase.from('master_assets').upsert(
          { track_id: currentId, kind: field.kind, b2_key: b2Key, checksum: null },
          { onConflict: 'track_id,kind' }
        );
        if (assetError) throw assetError;
        if (field.kind === 'master_wav') masterB2Key = b2Key;
      }
      setUploadProgress(null);

      // 🛡️ Verificação anti-pirataria automática antes de publicar.
      // Executa sempre que houver áudio novo OU quando a obra ainda está pendente
      // (ex.: tentativa anterior falhou). Obras já publicadas sem troca de áudio
      // não precisam ser reenviadas à verificação.
      const existingMasterKey = assets.find((a) => a.kind === 'master_wav')?.b2_key || null;
      const verificationKey = masterB2Key || existingMasterKey;
      const mustVerify = Boolean(verificationKey) && (Boolean(masterB2Key) || trackStatus === 'pendente');

      if (mustVerify) {
        const verification = await requestAudioVerification(
          currentId,
          verificationKey,
          'master_wav',
          form.declared_ai_tool.trim() || null,
          form.declared_ai_accepted === true
        );
        setVerificationResult(verification);
        if (!verification.approved) {
          // Rejeitado: não publica. Mantém o status como 'pendente' para o dono corrigir.
          setSaving(false);
          const motivos = verification.details?.motivos;
          const motivo = Array.isArray(motivos)
            ? motivos.join(' · ')
            : (verification.message || VERIFICATION_REASON_LABELS[verification.reason] || verification.reason);
          toast.error('Master não publicada pela verificação anti-pirataria.', {
            description: String(motivo || 'Verifique o arquivo e tente novamente.'),
            style: { background: '#050505', border: '1px solid #ef4444', color: '#FFF' },
          });
          return;
        }
        setTrackStatus('disponivel');
      }

      const { data: freshAssets } = await supabase.from('master_assets')
        .select('kind, b2_key, checksum').eq('track_id', currentId);
      setAssets(freshAssets || []);
      setFiles({});
      await refreshMyTracks(user.id);
      setSaved(true);
      toast.success(
        mustVerify ? 'Master verificada e publicada na vitrine.' : 'Master atualizada.',
        toastStyle
      );
      if (!editId) navigate(`/masters/studio/${currentId}`, { replace: true });
    } catch (err) {
      setUploadProgress(null);
      toast.error('Não foi possível salvar a master.', {
        description: err?.message,
        style: { background: '#050505', border: '1px solid #ef4444', color: '#FFF' },
      });
    } finally {
      setSaving(false);
    }
  };

  const removeAsset = async (kind) => {
    if (!trackId) return;
    const { error } = await supabase.from('master_assets')
      .delete().eq('track_id', trackId).eq('kind', kind);
    if (error) {
      toast.error('Não foi remover o arquivo.', { description: error.message, ...toastStyle });
      return;
    }
    setAssets((prev) => prev.filter((a) => a.kind !== kind));
    toast.success('Arquivo removido do pacote.', toastStyle);
  };

  const removeTrack = async (targetId) => {
    if (!window.confirm('Excluir esta master e todos os seus arquivos do catálogo?')) return;
    const { error } = await supabase.from('master_tracks').delete().eq('id', targetId);
    if (error) {
      toast.error('Não foi possível excluir.', {
        description: error.message.includes('foreign key')
          ? 'Esta obra já possui vendas registradas e não pode ser excluída.'
          : error.message,
        ...toastStyle,
      });
      return;
    }
    if (targetId === trackId) {
      navigate('/masters/studio', { replace: true });
      setTrackId(null);
      setTrackStatus(null);
      setForm(EMPTY_FORM);
      setAssets([]);
      setCurrentCapa('');
    }
    await refreshMyTracks(user.id);
    toast.success('Master excluída.', toastStyle);
  };

  /** Exceção administrativa: publica uma obra pendente/rejeitada sem refazer a análise. */
  const approveManually = async (targetId = trackId) => {
    const id = targetId || trackId;
    if (!isStudioAdmin || !id) return;
    if (!window.confirm('Aprovar manualmente esta master e publicá-la na vitrine?')) return;

    setApproving(true);
    try {
      const { error } = await supabase.rpc('master_admin_approve_track', { p_track_id: id });
      if (error) throw error;
      if (id === trackId) {
        setTrackStatus('disponivel');
        setSaved(true);
      }
      await refreshMyTracks(user.id);
      toast.success('Master aprovada manualmente e publicada na vitrine.', toastStyle);
    } catch (err) {
      toast.error('Não foi possível aprovar manualmente.', {
        description: err?.message,
        style: { background: '#050505', border: '1px solid #ef4444', color: '#FFF' },
      });
    } finally {
      setApproving(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <Loader2 className="animate-spin text-gold-premium" size={34} />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-24 text-center">
        <Disc3 size={40} className="mx-auto text-gold-premium/50 mb-4" />
        <h1 className="text-2xl font-black uppercase">Estúdio restrito</h1>
        <p className="text-sm text-white/45 mt-2">Entre na sua conta para cadastrar masters.</p>
        <Link to="/masters/auth?redirect=%2Fmasters%2Fstudio" className="inline-block mt-6 text-xs uppercase tracking-widest text-gold-premium underline">
          Entrar
        </Link>
      </div>
    );
  }

  return (
    <main className="relative max-w-[1600px] mx-auto px-4 md:px-8 py-12 pb-24">
      <div className="pointer-events-none absolute top-0 right-1/4 w-[360px] h-[360px] rounded-full bg-gold-premium/[0.07] blur-[130px]" />

      <div className="relative flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[10px] uppercase tracking-[0.35em] text-gold-premium/70">MasterOn Studio</p>
          <h1 className="mt-2 text-3xl md:text-5xl font-black uppercase tracking-tight">
            {editId ? 'Editar master' : 'Cadastrar master'}
          </h1>
          <p className="mt-3 text-sm text-white/45 max-w-2xl">
            Preencha os dados e envie os arquivos. A obra é verificada e publicada na vitrine após o envio.
          </p>
        </div>
        <Link to="/masters" className="flex items-center gap-2 text-xs uppercase tracking-widest text-white/45 hover:text-gold-premium">
          <ArrowLeft size={14} /> Ver vitrine
        </Link>
      </div>

      <form onSubmit={handleSubmit} className="relative mt-10 grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* DADOS DA OBRA */}
        <section className="lg:col-span-7 min-w-0 space-y-5">
          <div className="glass-card rounded-2xl border border-gold-premium/15 p-5 md:p-7">
            <h2 className="text-xs font-black uppercase tracking-[0.25em] text-gold-premium mb-5">
              1. Informações da master
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Título da obra" required>
                <input name="title" value={form.title} onChange={handleField} placeholder="Ex.: Neon Rain" className={inputClass} />
              </Field>
              <Field label="Artista / crédito" required>
                <input name="artista" value={form.artista} onChange={handleField} placeholder="Ex.: MasterOn Studio" className={inputClass} />
              </Field>
              <Field label="Gênero">
                <input name="genero" value={form.genero} onChange={handleField} placeholder="Ex.: Synthwave" className={inputClass} />
              </Field>
              <Field label="Ano">
                <input name="ano" type="number" min="1900" max="2100" value={form.ano} onChange={handleField} placeholder="2026" className={inputClass} />
              </Field>
              <Field label="Duração">
                <input name="duracao" value={form.duracao} onChange={handleField} placeholder="03:42" className={inputClass} />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Licença (R$)" required>
                  <input name="preco_licenca" type="number" min="0" step="0.01" value={form.preco_licenca} onChange={handleField} placeholder="49.90" className={inputClass} />
                </Field>
                <Field label="Exclusiva (R$)" required>
                  <input name="preco_exclusiva" type="number" min="0" step="0.01" value={form.preco_exclusiva} onChange={handleField} placeholder="890.00" className={inputClass} />
                </Field>
              </div>
            </div>
          </div>

          {/* CAPA */}
          <div className="glass-card rounded-2xl border border-white/10 p-5 md:p-7">
            <h2 className="text-xs font-black uppercase tracking-[0.25em] text-gold-premium mb-5 flex items-center gap-2">
              <ImageIcon size={14} /> 2. Capa da master
            </h2>
            <div className="flex flex-col sm:flex-row gap-5 items-start">
              <div className="w-32 h-32 shrink-0 rounded-xl overflow-hidden border border-gold-premium/20 bg-white/[0.03] flex items-center justify-center">
                {coverPreview || currentCapa ? (
                  <img src={coverPreview || currentCapa} alt="Capa" className="w-full h-full object-cover" />
                ) : (
                  <ImageIcon size={30} className="text-white/20" />
                )}
              </div>
              <div className="flex-1 w-full">
                <label className="flex items-center justify-center gap-2 w-full px-4 py-3 rounded-xl border border-gold-premium/30 bg-gold-premium/[0.05] text-xs font-bold uppercase tracking-widest text-gold-premium cursor-pointer hover:bg-gold-premium/10 transition-colors">
                  <UploadCloud size={16} />
                  {coverFile ? coverFile.name : 'Escolher imagem (JPG/PNG)'}
                  <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleCover} className="hidden" />
                </label>
                <p className="mt-2 text-[11px] text-white/35">
                  A capa é pública para exibição na vitrine. Os áudios e documentos ficam no bucket privado.
                </p>
              </div>
            </div>
          </div>

          {/* ARQUIVOS */}
          <div className="glass-card rounded-2xl border border-gold-premium/15 p-5 md:p-7">
            <h2 className="text-xs font-black uppercase tracking-[0.25em] text-gold-premium mb-5 flex items-center gap-2">
              <UploadCloud size={14} /> 3. Arquivos do pacote
            </h2>
            <div className="space-y-3">
              {ASSET_FIELDS.map((field) => {
                const existing = assets.find((a) => a.kind === field.kind);
                const selected = files[field.kind];
                const Icon = field.icon;
                return (
                  <div key={field.kind} className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-9 h-9 rounded-lg bg-gold-premium/10 flex items-center justify-center text-gold-premium shrink-0">
                          <Icon size={17} />
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-bold">{field.label}</p>
                          <p className="text-[11px] text-white/35">{field.hint}</p>
                        </div>
                      </div>
                      <label className="px-3 py-2 rounded-lg border border-gold-premium/30 text-[10px] font-bold uppercase tracking-widest text-gold-premium cursor-pointer hover:bg-gold-premium/10 transition-colors">
                        {selected ? 'Trocar' : existing ? 'Substituir' : 'Enviar'}
                        <input type="file" accept={field.accept} onChange={(e) => handleFile(field.kind, e)} className="hidden" />
                      </label>
                    </div>
                    {(selected || existing) && (
                      <div className="mt-3 flex items-center gap-3 text-[11px] text-white/45">
                        <span className="truncate">
                          {selected ? `${selected.name} (${fileSize(selected.size)})` : existing?.b2_key.split('/').pop()}
                        </span>
                        {existing && !selected && (
                          <button type="button" onClick={() => removeAsset(field.kind)} className="text-red-400/70 hover:text-red-400 flex items-center gap-1">
                            <Trash2 size={12} /> remover
                          </button>
                        )}
                      </div>
                    )}
                    {uploadProgress?.kind === field.kind && (
                      <div className="mt-2 h-1 rounded-full bg-white/10 overflow-hidden">
                        <div className="h-full bg-gold-premium transition-all" style={{ width: `${uploadProgress.percent}%` }} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* DECLARAÇÃO DE AUTORIA E IA */}
          <div className="glass-card rounded-2xl border border-gold-premium/15 p-5 md:p-7">
            <h2 className="text-xs font-black uppercase tracking-[0.25em] text-gold-premium mb-5 flex items-center gap-2">
              <ShieldCheck size={14} /> 4. Declaração de autoria e IA
            </h2>
            <div className="space-y-4">
              <div className="bg-white/[0.02] rounded-xl p-4 border border-white/5">
                <p className="text-xs text-white/45 leading-relaxed mb-3">
                  Este fonograma foi gerado com apoio de Inteligência Artificial. Você declara ser o
                  titular dos direitos desta gravação master e que não utiliza metadados, ISRC ou
                  áudio de terceiros protegidos por direitos autorais. A verificação automática
                  analisa impressão digital (SHA-256), metadados embutidos e fingerprinting acústico
                  antes de publicar.
                </p>
                <Field label="Ferramenta de IA utilizada (opcional)">
                  <input
                    name="declared_ai_tool"
                    value={form.declared_ai_tool}
                    onChange={handleField}
                    placeholder="Ex.: Suno, Udio, outra ou —"
                    className={inputClass}
                  />
                </Field>
                <label className="flex items-center gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.declared_ai_accepted === true}
                    onChange={(e) => setForm((prev) => ({ ...prev, declared_ai_accepted: e.target.checked }))}
                    className="rounded border-white/30 text-gold-premium focus:ring-gold-premium bg-[#0A0E17] focus:border-gold-premium/50"
                  />
                  <span className="text-sm text-white leading-relaxed">
                    Declaro que sou o autor/titular desta gravação master e assumo a
                    responsabilidade autoral por seu conteúdo. Entendo que obras identificadas como
                    cópias de terceiros serão rejeitadas e removidas automaticamente.
                  </span>
                </label>
                {!form.declared_ai_accepted && (
                  <p className="text-[10px] text-red-400/70 italic">
                    O aceite é obrigatório para publicar a master.
                  </p>
                )}
              </div>
              {audioHash && (
                <div className="flex items-center gap-2 text-[10px] text-emerald-400">
                  <CheckCircle2 size={13} />
                  <span>Impressão digital do áudio calculada: {audioHash.slice(0, 16)}…</span>
                </div>
              )}
              {verificationResult && verificationResult.approved && (
                <div className="flex items-center gap-2 text-[10px] text-emerald-400">
                  <CheckCircle2 size={13} />
                  <span>Verificação anti-pirataria aprovada — obra publicada.</span>
                </div>
              )}
              {verificationResult && !verificationResult.approved && (
                <div className="flex items-center gap-2 text-[10px] text-red-400">
                  <AlertTriangle size={13} />
                  <span>Verificação não aprovada — ver o erro acima.</span>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* RESUMO + AÇÕES + LISTA */}
        <aside className="lg:col-span-5 min-w-0 space-y-5">
          {/* RESUMO em fluxo normal: nada de sticky/fixed para não cobrir
              os cards de Termos e Minhas Masters durante o scroll. */}
          <div className="glass-card rounded-2xl border border-gold-premium/20 p-5 md:p-7">
            <h2 className="text-xs font-black uppercase tracking-[0.25em] text-gold-premium mb-5">Resumo</h2>
            <div className="space-y-2 text-xs text-white/50">
              <div className="flex justify-between"><span>Obra</span><span className="text-white/85 truncate max-w-[60%]">{form.title || '—'}</span></div>
              <div className="flex justify-between"><span>Crédito</span><span className="text-white/85 truncate max-w-[60%]">{form.artista || '—'}</span></div>
              <div className="flex justify-between"><span>{modalidadeLabel('licenca')}</span><span className="text-gold-premium font-bold">{formatCurrency(form.preco_licenca || 0)}</span></div>
              <div className="flex justify-between"><span>{modalidadeLabel('exclusiva')}</span><span className="text-gold-premium font-bold">{formatCurrency(form.preco_exclusiva || 0)}</span></div>
              <div className="flex justify-between">
                <span>Arquivos no pacote</span>
                <span className="text-white/85">{assets.filter((a) => PACKAGE_KINDS.has(a.kind)).length}/{ASSET_FIELDS.length}</span>
              </div>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="mt-6 w-full py-4 rounded-xl bg-gold-premium text-[#0A0E17] text-xs font-black uppercase tracking-widest hover:bg-gold-light disabled:opacity-50 transition-colors flex items-center justify-center gap-2"
            >
              {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
              {saving ? 'Salvando...' : editId ? 'Salvar alterações' : 'Publicar master'}
            </button>

            {isStudioAdmin && trackId && ['pendente', 'rejeitado'].includes(trackStatus) && (
              <button
                type="button"
                onClick={approveManually}
                disabled={approving || saving}
                className="mt-3 w-full py-3 rounded-xl border border-amber-400/40 bg-amber-400/10 text-[10px] font-black uppercase tracking-widest text-amber-300 hover:bg-amber-400/20 disabled:opacity-50 transition-colors flex items-center justify-center gap-2"
              >
                {approving ? <Loader2 size={14} className="animate-spin" /> : <ShieldCheck size={14} />}
                {approving ? 'Aprovando...' : 'Aprovar manualmente (Dono/Admin)'}
              </button>
            )}

            {saved && (
              <p className="mt-3 flex items-center gap-2 text-[11px] text-emerald-400">
                <CheckCircle2 size={14} /> Salva e disponível na vitrine.
              </p>
            )}
            {trackId && (
              <Link to={`/masters/${trackId}`} className="mt-3 block text-center text-[10px] uppercase tracking-widest text-white/40 hover:text-gold-premium">
                Ver página da master →
              </Link>
            )}
          </div>

          {/* TERMOS VIGENTES + TITULAR + PRÉVIA DO CERTIFICADO */}
          <div className="glass-card rounded-2xl border border-gold-premium/15 p-5">
            <h2 className="text-xs font-black uppercase tracking-[0.25em] text-gold-premium mb-3">
              Termos vigentes e titular
            </h2>
            <div className="space-y-2 text-[11px] text-white/45 leading-relaxed">
              <p>
                <span className="text-white/70 font-bold">Licenciante (titular):</span>{' '}
                {profile?.full_name || 'Josemyr da Silva Olegário'} — CPF {formatCpfCnpj(profile?.cpf_cnpj || '93125224772')}
              </p>
              <p>
                <span className="text-white/70 font-bold">Fonograma:</span> gerado com apoio de Inteligência Artificial
                (Plataforma Suno), gravação master única e irrepetível.
              </p>
              <p>
                <span className="text-white/70 font-bold">Certificado:</span> emitido automaticamente em PDF após a
                confirmação do pagamento, com os dados do titular e do adquirente — sem preenchimento manual.
              </p>
              {terms.map((term) => (
                <p key={term.modalidade}>
                  <span className="text-white/70 font-bold">{modalidadeLabel(term.modalidade)} v{term.versao}:</span>{' '}
                  {term.texto}
                </p>
              ))}
            </div>
            <button
              type="button"
              onClick={() => downloadCertificatePreview({ profile, track: form })}
              className="mt-4 w-full py-3 rounded-xl border border-gold-premium/40 bg-gold-premium/10 text-[10px] font-black uppercase tracking-widest text-gold-premium hover:bg-gold-premium/20 transition-colors"
            >
              Pré-visualizar modelo do certificado (PDF)
            </button>
          </div>

          {/* OBRAS DO ESTÚDIO */}
          <div className="glass-card rounded-2xl border border-white/10 p-5">
            <h2 className="text-xs font-black uppercase tracking-[0.25em] text-gold-premium mb-4">
              Minhas masters ({myTracks.length})
            </h2>
            {myTracks.length === 0 ? (
              <p className="text-xs text-white/35">Nenhuma master cadastrada ainda.</p>
            ) : (
              <div className="space-y-2">
                {myTracks.map((track) => (
                  <div key={track.id} className="flex items-center gap-3 rounded-lg border border-white/10 bg-white/[0.02] p-2.5">
                    <span className="w-9 h-9 rounded-md bg-gold-premium/10 flex items-center justify-center overflow-hidden shrink-0">
                      {track.capa ? <img src={track.capa} alt="" className="w-full h-full object-cover" /> : <Disc3 size={15} className="text-gold-premium/60" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold truncate">{track.title}</p>
                      <p className="text-[9px] uppercase tracking-widest text-white/35">{track.status}</p>
                    </div>
                    {isStudioAdmin && ['pendente', 'rejeitado'].includes(track.status) && (
                      <button
                        type="button"
                        onClick={() => approveManually(track.id)}
                        disabled={approving}
                        className="text-amber-300/80 hover:text-amber-300 disabled:opacity-50"
                        title="Aprovar manualmente (Dono/Admin)"
                        aria-label="Aprovar manualmente"
                      >
                        <ShieldCheck size={14} />
                      </button>
                    )}
                    <button type="button" onClick={() => navigate(`/masters/studio/${track.id}`)} className="text-[10px] uppercase tracking-widest text-gold-premium hover:text-gold-light">
                      editar
                    </button>
                    <button type="button" onClick={() => removeTrack(track.id)} className="text-red-400/70 hover:text-red-400" aria-label="Excluir master">
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </form>
    </main>
  );
}

const inputClass =
  'w-full px-3 py-2.5 rounded-lg border border-white/10 bg-white/[0.03] text-sm text-white placeholder:text-white/20 focus:border-gold-premium/50 outline-none transition-colors';

function Field({ label, required, children }) {
  return (
    <label className="block">
      <span className="block mb-1.5 text-[10px] uppercase tracking-widest text-white/45">
        {label}{required && <span className="text-gold-premium"> *</span>}
      </span>
      {children}
    </label>
  );
}
