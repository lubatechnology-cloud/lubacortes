# Deploy — Lubacortes

Este guia leva o projeto do seu repositório GitHub para produção no Vercel + worker (GitHub Actions / Railway).

> ⚠️ **Todos os valores secretos estão em `keys.txt` (não versionado).** Substitua os placeholders abaixo pelos valores reais ao configurar o Vercel e o GitHub Actions.

## Pré-requisitos

- Conta no Vercel
- Conta no Supabase (PostgreSQL + Storage)
- Chave da Groq (transcrição/tradução, camada gratuita)

---

## Passo 1 — Enviar código para o GitHub

```bash
git remote add origin https://github.com/lubatechnology-cloud/lubacortes.git
git branch -M main
git push -u origin main
```

---

## Passo 2 — Criar projeto no Vercel

1. Acesse https://vercel.com/dashboard
2. **Add New Project** → importe `lubatechnology-cloud/lubacortes`
3. Framework: **Next.js** (detetado automaticamente)
4. Build: `npm run build` · Install: `npm install`
5. Clique em **Deploy**

> O deploy automático já está configurado em `.github/workflows/vercel-deploy.yml` — basta o secret `VERCEL_TOKEN`.

---

## Passo 3 — Variáveis de ambiente

### No Vercel (Settings → Environment Variables)
### No GitHub (Settings → Secrets and variables → Actions)

Adicione nestes dois locais:

| Chave | Valor |
|---|---|
| `APP_URL` | URL do site (ex.: `https://lubacortes-mu.vercel.app`) |
| `APP_SECRET` | string longa e aleatória |
| `DATABASE_URL` | ver `keys.txt` |
| `SUPABASE_URL` | ver `keys.txt` |
| `SUPABASE_SERVICE_ROLE_KEY` | ver `keys.txt` |
| `SUPABASE_STORAGE_BUCKET` | nome do bucket privado no Supabase Storage |
| `WORKER_API_TOKEN` | ver `keys.txt` |
| `PAYMENT_TEST_CONFIRM_TOKEN` | ver `keys.txt` |
| `PAYMENT_WEBHOOK_SECRET` | ver `keys.txt` |
| `TRANSCRIPTION_PROVIDER` | `groq` |
| `TRANSLATION_PROVIDER` | `groq` |
| `GROQ_API_KEY` | ver `keys.txt` |
| `GROQ_TRANSCRIBE_MODEL` | `whisper-large-v3-turbo` |
| `GROQ_CHAT_MODEL` | `openai/gpt-oss-20b` |
| `GROQ_BASE_URL` | `https://api.groq.com/openai/v1` |
| `SMTP_URL` | ver `keys.txt` |
| `MAIL_FROM` | `noreply@lubacortes.local` |
| `APP_SECRET` | string secreta |
| `VERCEL_TOKEN` | token do Vercel (apenas no GitHub Actions) |
| `YOUTUBE_COOKIES` | cookies do YouTube — ver `docs/YOUTUBE-COOKIES.md` |

---

## Passo 4 — Supabase (banco + storage)

1. Crie um projeto no Supabase
2. Execute `docs/postgres-schema.sql` no SQL Editor
3. Crie um **bucket privado** no Storage
4. Defina `SUPABASE_STORAGE_BUCKET` com o nome do bucket

---

## Passo 5 — Worker (processamento de vídeo)

O worker **não roda na Vercel**. Já está configurado em `.github/workflows/worker.yml`
(corre a cada 5 minutos via cron). Verifique se os secrets do Passo 3 estão definidos.

Para testar: https://github.com/lubatechnology-cloud/lubacortes/actions/workflows/worker.yml → **Run workflow**

**Importação do YouTube:** se aparecer "Sign in to confirm you're not a bot",
siga `docs/YOUTUBE-COOKIES.md`. O worker usa os cookies do secret `YOUTUBE_COOKIES`.

---

## Passo 6 — Verificar

Acesse o site e confirme:
- Página inicial carrega
- Registo e login funcionam
- Upload de vídeo cria projeto
- Análise e renderização processam (via worker)

---

## Comandos úteis

```bash
npm run check:deploy   # validar configuração
npm run db:init        # inicializar BD local
npm run db:seed        # criar admin
npm run test           # testes
npm run build          # build de produção
```

---

## Resolução de problemas

| Problema | Solução |
|---|---|
| Build falha por falta de env | Defina as variáveis no Vercel |
| Worker não processa | Verifique `DATABASE_URL` e `WORKER_API_TOKEN` nos secrets |
| YouTube bloqueia vídeo | Configure `YOUTUBE_COOKIES` (ver `docs/YOUTUBE-COOKIES.md`) |
| Vídeos não renderizam | Confirme `FFMPEG_PATH` e `FFPROBE_PATH` no worker |
| Push bloqueado por segredos | Nunca comite valores de `keys.txt` — use placeholders |
