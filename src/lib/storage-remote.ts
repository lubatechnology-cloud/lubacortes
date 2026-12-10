import { config } from "./config";

function base(): { url: string; key: string; bucket: string } | null {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const bucket = process.env.SUPABASE_STORAGE_BUCKET;
  if (!url || !key || !bucket) return null;
  return { url: url.replace(/\/$/, ""), key, bucket };
}

/** Indica se o Storage remoto está configurado (produção). Em dev local devolve false. */
export function storageRemotoConfigurado(): boolean {
  return base() !== null;
}

async function comRetry<T>(fn: () => Promise<T>, tentativas = 3): Promise<T> {
  let ultimo: unknown;
  for (let i = 0; i < tentativas; i++) {
    try { return await fn(); } catch (e) {
      ultimo = e;
      if (i < tentativas - 1) await new Promise((r) => setTimeout(r, 800 * (i + 1)));
    }
  }
  throw ultimo;
}

function headers(key: string) {
  return { apikey: key, Authorization: `Bearer ${key}` };
}

/** Cria URL de upload assinada para o browser enviar o ficheiro directamente. */
export async function criarUrlUpload(caminho: string): Promise<string> {
  const c = base();
  if (!c) throw new Error("Supabase Storage não configurado.");
  const res = await fetch(
    `${c.url}/storage/v1/object/upload/sign/${c.bucket}/${caminho}`,
    { method: "POST", headers: { ...headers(c.key), "x-upsert": "true" } },
  );
  if (!res.ok) throw new Error(`Falha ao criar upload (${res.status}): ${(await res.text()).slice(0, 200)}`);
  const data = (await res.json()) as { url?: string; token?: string };
  if (!data.url) throw new Error("O Storage não devolveu URL de upload.");
  if (data.url.startsWith("http")) return data.url;
  const rel = data.url.startsWith("/") ? data.url : `/${data.url}`;
  return rel.startsWith("/storage/v1") ? `${c.url}${rel}` : `${c.url}/storage/v1${rel}`;
}

/** Envia um buffer para o bucket (servidor/worker). */
export async function enviarRemoto(caminho: string, dados: Buffer, contentType = "application/octet-stream") {
  const c = base();
  if (!c) return false;
  const res = await comRetry(() => fetch(`${c.url}/storage/v1/object/${c.bucket}/${caminho}`, {
    method: "POST",
    headers: { ...headers(c.key), "Content-Type": contentType, "x-upsert": "true" },
    body: new Uint8Array(dados),
  }));
  return res.ok;
}

/**
 * Cria uma URL assinada para leitura directa pelo browser.
 * O vídeo NÃO passa pela função serverless: o browser descarrega do Storage.
 * Devolve null quando o Storage não está configurado (dev local com ficheiros).
 */
export async function criarUrlDownload(caminho: string, expiresIn = 600): Promise<string | null> {
  const c = base();
  if (!c) return null;
  const alvo = encodeURI(caminho).replace(/%2F/gi, "/");
  try {
    const res = await comRetry(() => fetch(`${c.url}/storage/v1/object/sign/${c.bucket}/${alvo}`, {
      method: "POST",
      headers: { ...headers(c.key), "Content-Type": "application/json" },
      body: JSON.stringify({ expiresIn }),
    }), 2);
    if (!res.ok) {
      console.warn(`[storage] falha ao assinar ${caminho}: HTTP ${res.status}`);
      return null;
    }
    const data = await res.json() as { signedURL?: string; signedUrl?: string; url?: string; token?: string };
    const rel = data.signedURL ?? data.signedUrl ?? data.url;
    if (rel) {
      if (/^https?:\/\//i.test(rel)) return rel;
      if (rel.startsWith("/storage/v1")) return `${c.url}${rel}`;
      if (rel.startsWith("/object")) return `${c.url}/storage/v1${rel}`;
      return `${c.url}${rel.startsWith("/") ? "" : "/"}${rel}`;
    }
    if (data.token) return `${c.url}/storage/v1/object/sign/${c.bucket}/${alvo}?token=${data.token}`;
    return null;
  } catch (e) {
    console.warn("[storage] assinatura falhou:", (e as Error).message);
    return null;
  }
}

/** Descarga um objecto do bucket (servidor/worker). */
export async function descarregarRemoto(caminho: string): Promise<Buffer | null> {
  const c = base();
  if (!c) return null;
  const res = await comRetry(() => fetch(`${c.url}/storage/v1/object/${c.bucket}/${caminho}`, {
    headers: headers(c.key),
  }));
  if (!res.ok) {
    console.warn(`[storage] falha ao descarregar ${caminho}: HTTP ${res.status} ${(await res.text()).slice(0, 160)}`);
    return null;
  }
  return Buffer.from(await res.arrayBuffer());
}

/** Apaga um objecto do bucket (usado pela retenção de 72h). */
export async function removerRemoto(caminho: string): Promise<boolean> {
  const c = base();
  if (!c) return false;
  try {
    const res = await comRetry(() => fetch(`${c.url}/storage/v1/object/${c.bucket}/${encodeURI(caminho)}`, {
      method: "DELETE",
      headers: headers(c.key),
    }));
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Apaga TODOS os objectos sob um ou vários prefixos (pastas) do bucket.
 * Usa a eliminação em massa da API do Supabase Storage.
 */
export async function removerRemotoPrefixo(prefixos: string | string[]): Promise<boolean> {
  const c = base();
  if (!c) return false;
  const lista = Array.isArray(prefixos) ? prefixos : [prefixos];
  try {
    const res = await comRetry(() => fetch(`${c.url}/storage/v1/object/${c.bucket}`, {
      method: "POST",
      headers: { ...headers(c.key), "Content-Type": "application/json" },
      body: JSON.stringify({ prefixes: lista }),
    }));
    return res.ok;
  } catch {
    return false;
  }
}
