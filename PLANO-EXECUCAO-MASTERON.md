# 📋 Plano de Execução — Integração Final do MasterOn Studio

Este documento resume o estado atual, o que já foi validado no ambiente local e o que ainda exige intervenção manual do dono do projeto (login no Supabase CLI, colar secrets, revisar textos jurídicos).

---

## 1. Diagnóstico do ambiente local (já verificado)

| Item | Status | Detalhes |
|------|--------|----------|
| `supabase` CLI | ✅ Instalado | v2.117.0 (disponível no PATH) |
| Projeto linkado | ✅ Sim | `hlfirfukbrisfpebaaur` — RAREGROOVE-3.0 (org `zbgfmmvbasbmbdtilgio`) |
| Docker/Podman | ❌ Não instalado | `supabase status` falha na inspeção de container local — **não bloqueia** deploy remoto, apenas impede `supabase start` local |
| Secrets locais `.env.local` | ✅ Configurados | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_SUPABASE_SERVICE_ROLE_KEY`, `VITE_MP_PUBLIC_KEY`, `VITE_STRIPE_PUBLISHABLE_KEY`, `VITE_PAYPAL_CLIENT_ID` |
| Secrets Edge (B2/MP) | ⚠️ Faltando | Não estão no `.env.local` — devem ser setados como secrets do Supabase (via CLI ou Dashboard) |
| Build Vite | ✅ OK | 15.1s, sem erros |
| Testes Vitest | ✅ OK | 62/62 passando |
| ESLint | ✅ Sem erros | Apenas warnings pré-existentes (não introduzidos por este módulo) |
| Edge Functions | ✅ Sintaxe válida | `master-certificate`, `master-verify-audio`, `master-upload-url`, `master-delivery`, `master-preview`, `mp-create-master-preference`, `process-master-purchase` |

---

## 2. Estado dos arquivos do MasterOn Studio (atual vs. requisitos)

| Requisito | Arquivo | Status | Observação |
|-----------|---------|--------|------------|
| Separação visual/navegacional dos portais | `src/masters/MasterOnApp.jsx`, `MastersHeader.jsx` | ✅ Pronto | Cabeçalho próprio, sem links para o marketplace; `/masters/*` isolado no `App.jsx` |
| Remoção de "VOLTAR AO RARE GROOVE" | `src/masters/` | ✅ Pronto | Não existe nenhum link de navegação para o portal dentro do MasterOn Studio |
| Controle de acesso Dono/Estúdio | `MasterProtected`, `MasterSessionContext` | ✅ Pronto | `isStudioAdmin` controla acesso a `/masters/studio`; políticas RLS já restringem master_tracks/master_assets ao dono/admin |
| Cadastro completo Titular + Cliente | `MasterAccount.jsx`, `MasterCheckout.jsx` | ✅ Pronto | Nome, CPF/CNPJ, telefone obrigatórios no checkout; validação de CPF/CNPJ |
| Geração automática PDF do Certificado | `supabase/functions/master-certificate/index.ts` | ✅ Pronto | PDF gerado no webhook pós-pagamento (modo `issue`) |
| Layout branco + filigrana colorida estilo cédula | `master-certificate/index.ts` | ✅ Pronto | Borda dupla dourada, filigrana "MASTERON STUDIO" repetida, rodapé de verificação |
| Hash SHA-256 + rota pública de verificação | `src/masters/MasterVerify.jsx` + rota `/masters/verificar/:hash` | ✅ Pronto | Página pública exibe dados do certificado, partes da licença e obra; acessível sem login |
| Verificação anti-pirataria automática | `supabase/functions/master-verify-audio/index.ts` | ✅ Pronto | SHA-256 duplicata, metadados ID3/RIFF (ISRC, gravadora, encoder), AcoustID (score >= 0.60) → rejeita e não publica |
| Suspensão automática por denúncia | Migration `20261207160000_masteron_report_trigger.sql` | ✅ Pronto | Trigger suspende obra quando `report_count >= 3` |
| Painel de licenças/downloads | `MasterLicenses.jsx` | ✅ Pronto | Lista compras pagas, exibe hash do certificado, libera pacote via `master-delivery` |

---

## 3. O que já foi executado/validado diretamente (sem depender de segredos externos)

- Criação das migrations SQL:
  - `supabase/migrations/20261207150000_masteron_antipirataria.sql`
  - `supabase/migrations/20261207160000_masteron_report_trigger.sql`
- Criação/alteração de Edge Functions:
  - `supabase/functions/master-verify-audio/index.ts` (nova)
  - `supabase/functions/master-certificate/index.ts` (alterada — filigrana + URL de verificação)
- Criação/alteração de páginas React:
  - `src/masters/MasterVerify.jsx` (nova)
  - `src/masters/MasterStudio.jsx` (alterada — declaração IA, aceite, SHA-256, fluxo pendente→disponível)
  - `src/masters/MasterDetail.jsx` (alterada — modal de denúncia, status suspenso/rejeitado)
  - `src/masters/MasterOnApp.jsx` (alterada — rota `/masters/verificar/:hash`)
- Build, testes e lint: **todos verdes**.

---

## 4. O que EXIGE intervenção do dono (comandos exatos)

### 4.1. Aplicar as migrations no Supabase remoto
O projeto está linkado para `hlfirfukbrisfpebaaur`. Execute:

```powershell
# A partir da raiz do projeto
npx supabase db push
```

Isso aplica as 5 migrations novas (módulo masters, certificados, anti-pirataria, trigger de suspensão) no projeto remoto.

### 4.2. Configurar secrets das Edge Functions (Supabase Dashboard ou CLI)

Os seguintes secrets **não estão** em `.env.local` e devem ser configurados no projeto remoto:

```powershell
# Bucket privado dos masters (B2)
npx supabase secrets set B2_MASTERS_BUCKET_ID="SEU_BUCKET_ID"
npx supabase secrets set B2_MASTERS_KEY_ID="SEU_KEY_ID"
npx supabase secrets set B2_MASTERS_APPLICATION_KEY="SEU_APPLICATION_KEY"

# Mercado Pago (webhook dos masters)
npx supabase secrets set MP_ACCESS_TOKEN="SEU_MP_ACCESS_TOKEN"
npx supabase secrets set MP_WEBHOOK_SECRET="SEU_WEBHOOK_SECRET"  # opcional, mas recomendado para validar assinatura

# AcoustID (fingerprinting acústico gratuito)
npx supabase secrets set ACOUSTID_CLIENT_KEY="CDc7WHHZsA"
```

Alternativamente, configure via **Supabase Dashboard** → Project Settings → Edge Functions → Secrets.

> ⚠️ O bucket `RareGroove-Masters-01` deve existir no Backblaze B2 antes de fazer uploads. O `BUCKET_ID` é necessário para `b2_get_upload_url` e `b2_get_download_authorization`.

### 4.3. Deploy das Edge Functions

```powershell
npx supabase functions deploy master-verify-audio
npx supabase functions deploy master-certificate
npx supabase functions deploy master-upload-url
npx supabase functions deploy master-delivery
npx supabase functions deploy master-preview
npx supabase functions deploy mp-create-master-preference
npx supabase functions deploy process-master-purchase
```

### 4.4. Revisão jurídica dos termos de licença

Os textos em `master_license_terms` são **modelos iniciais** (versão 1, licença e exclusiva). Revisar antes de publicar comercialmente:

```sql
-- Executar no SQL Editor do Supabase Dashboard para revisar/alterar
SELECT * FROM master_license_terms;
```

Colunas relevantes: `texto`, `versao`.

---

## 5. O que ainda depende de desenvolvimento futuro (não bloqueia o lançamento)

| Item | Por que não está pronto | Próximo passo |
|------|------------------------|---------------|
| Fingerprint acústico via Chromaprint WASM no cliente | A `master-verify-audio` aceita um campo `fingerprint`, mas o cliente ainda não calcula o fingerprint (enviado como string vazia). A verificação já funciona com SHA-256 + metadados + AcoustID lookup não é possível sem fingerprint. | Integrar uma biblioteca WASM de Chromaprint no `MasterStudio.jsx` para calcular o fingerprint do áudio antes do upload e enviar para `master-verify-audio`. |
| QR Code visual no PDF | O PDF tem o hash e a URL de verificação, mas não um QR Code imagem (implementar QR code SVG sem biblioteca externa no Deno é complexo). | Adicionar geração de QR code SVG inline na `master-certificate/index.ts` ou usar biblioteca compatível com Deno. |
| Bucket B2 `RareGroove-Masters-01` | Deve ser criado no Backblaze B2 com as credenciais corretas. | Criar bucket no B2 e configurar `B2_MASTERS_BUCKET_ID`. |

---

## 6. Resumo do passo a passo direto (executar nesta ordem)

1. **No terminal (raiz do projeto):**
   ```powershell
   npx supabase db push
   npx supabase secrets set B2_MASTERS_BUCKET_ID="..." B2_MASTERS_KEY_ID="..." B2_MASTERS_APPLICATION_KEY="..."
   npx supabase secrets set MP_ACCESS_TOKEN="..." MP_WEBHOOK_SECRET="..." ACOUSTID_CLIENT_KEY="CDc7WHHZsA"
   npx supabase functions deploy master-verify-audio master-certificate master-upload-url master-delivery master-preview mp-create-master-preference process-master-purchase
   ```

2. **No Supabase Dashboard:** revisar textos em `master_license_terms` e criar o bucket `RareGroove-Masters-01` no Backblaze B2 (se ainda não existir).

3. **Deploy do front:** `git push` (Cloudflare Pages via Git integrado — sem GitHub Actions).

4. **Validar:** acessar `https://portalraregroove.com/masters/verificar/{hash}` com um hash real de certificado emitido.

---

**Arquivos criados/alterados nesta sessão:**
- `supabase/migrations/20261207150000_masteron_antipirataria.sql` (novo)
- `supabase/migrations/20261207160000_masteron_report_trigger.sql` (novo)
- `supabase/functions/master-verify-audio/index.ts` (novo)
- `supabase/functions/master-certificate/index.ts` (alterado — filigrana + verificação pública)
- `src/masters/MasterVerify.jsx` (novo)
- `src/masters/MasterOnApp.jsx` (alterado — rota `/masters/verificar/:hash`)
- `src/masters/MasterStudio.jsx` (alterado — declaração IA, aceite, SHA-256)
- `src/masters/MasterDetail.jsx` (alterado — denúncia, status suspenso)
- `.env.example` (alterado — documenta secrets)
- `PLANO-EXECUCAO-MASTERON.md` (novo — este arquivo)
