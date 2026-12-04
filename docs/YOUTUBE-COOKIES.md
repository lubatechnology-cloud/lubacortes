# YouTube — resolver "Sign in to confirm you're not a bot"

## O problema

O YouTube bloqueia descargas a partir de IPs de datacenter (GitHub Actions, Vercel, etc.).
O worker tenta vários clientes do YouTube, mas quando o IP é bloqueado aparece:

```
ERROR: [youtube] VIDEO_ID: Sign in to confirm you're not a bot.
```

**A aplicação continua a funcionar** para uploads de ficheiro — apenas a importação
direta por URL do YouTube é afetada.

## A solução (5 minutos)

Exportar os cookies do YouTube do seu navegador (onde já tem sessão iniciada) e
configurá-los como um secret no GitHub. O worker passa a usar esses cookies e o
YouTube permite a descarga.

### Passo 1 — Instalar a extensão de cookies

1. Abra o Chrome/Edge
2. Vá à Chrome Web Store e instale a extensão
   **"Get cookies.txt LOCALLY"** (procure por esse nome exato)
   - Alternativa: https://chromewebstore.google.com/detail/get-cookiestxt-locally/cclelndahbckbenkjhflpdbgdldlbecc

### Passo 2 — Exportar os cookies do YouTube

1. Acesse https://www.youtube.com e **confirme que está com sessão iniciada**
2. Clique no ícone da extensão "Get cookies.txt LOCALLY"
3. Clique em **"Export"** → guarde o ficheiro `youtube.com_cookies.txt`
4. Abra o ficheiro num editor de texto e **copie todo o conteúdo**
   (começa com `# Netscape HTTP Cookie File`)

### Passo 3 — Adicionar o secret no GitHub

1. Acesse https://github.com/lubatechnology-cloud/lubacortes/settings/secrets/actions
2. Clique em **"New repository secret"**
3. Nome: `YOUTUBE_COOKIES`
4. Valor: cole todo o conteúdo do ficheiro de cookies
5. Clique em **"Add secret"**

### Passo 4 — Disparar o worker

O worker corre automaticamente a cada 5 minutos. Para testar imediatamente:

1. Acesse https://github.com/lubatechnology-cloud/lubacortes/actions/workflows/worker.yml
2. Clique em **"Run workflow"** → **"Run workflow"**

### Passo 5 — Verificar

Nos logs do workflow, procure por:

```
[youtube] detalhes da falha: ...
```

Se não aparecer nada e o job terminar com `✔`, está resolvido.

## Notas importantes

- **Cookies expiram:** ao fim de algumas semanas o Google pode invalidá-los. Repita o processo.
- **Não partilhe os cookies:** são credenciais da sua conta Google.
- **Alternativa:** carregar o ficheiro de vídeo diretamente (arrastar e largar) ignora
  completamente o YouTube e sempre funciona.

## Configuração local (opcional)

Para testar localmente, adicione ao `.env.local`:

```env
YOUTUBE_COOKIES=
```

Cole o conteúdo do ficheiro de cookies depois do `=`.
