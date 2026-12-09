import fs from "node:fs";
import path from "node:path";
import ytdlp from "youtube-dl-exec";
import { storagePath, writeStorage } from "../storage";
import { enviarRemoto } from "../storage-remote";
import { ffmpegBin } from "./ffmpeg";

export type YouTubeDownload = {
  caminhoLocal: string;
  caminhoRemoto: string;
  titulo: string;
  duracao: number;
};

const CLIENTES = [
  ["android"],          // Funciona sem cookies na maioria dos vídeos
  ["android_vr"],       // Alternativa quando o Android é bloqueado
  ["tv_embedded"],
  ["web_safari"],
  ["ios"],
  ["web_safari", "android"],
  ["mweb"],
  ["tv"],
  ["web"],
];

function caminhoCookies(): string | null {
  const conteudo = process.env.YOUTUBE_COOKIES;
  if (!conteudo || !conteudo.includes("Netscape HTTP Cookie File")) return null;
  const rel = ".system/youtube-cookies.txt";
  writeStorage(rel, Buffer.from(conteudo, "utf8"));
  return storagePath(rel);
}

/** Tenta vários clientes públicos do YouTube; usa cookies próprios apenas se fornecidos. */
async function extrair(url: string, opcoes: Record<string, unknown>) {
  const erros: string[] = [];
  const cookies = caminhoCookies();
  // O WARP corre em modo proxy no worker (ver worker.yml): só o tráfego do
  // yt-dlp passa pela VPN, através de YTDLP_PROXY. Sem a variável, saída directa.
  const proxy = process.env.YTDLP_PROXY;
  for (const clientes of CLIENTES) {
    try {
      return await ytdlp(url, {
        ...opcoes,
        extractorArgs: [`youtube:player_client=${clientes.join(",")}`],
        ...(cookies ? { cookies } : {}),
        ...(proxy ? { proxy } : {}),
      });
    } catch (e) {
      const msg = (e as Error).message ?? String(e);
      erros.push(`${clientes.join("+")}: ${msg.slice(0, 200)}`);
      // Continuar SEMPRE para o próximo cliente: um formato indisponível num
      // cliente não significa que os outros não tenham esse mesmo vídeo.
    }
  }
  console.warn("[youtube] detalhes da falha:", erros.slice(-3).join(" | "));
  throw new Error(
    "Não foi possível importar este vídeo do YouTube a partir dos nossos servidores " +
    "(o YouTube bloqueou o acesso automático). Carregue o ficheiro do vídeo para continuar — " +
    "é só arrastar e largar.",
  );
}

export async function baixarYouTube(
  url: string,
  userId: string,
  projectId: string,
): Promise<YouTubeDownload> {
  const rel = `projects/${userId}/${projectId}/source.mp4`;
  const abs = storagePath(rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });

  const info = await extrair(url, {
    dumpSingleJson: true,
    noWarnings: true,
    skipDownload: true,
    noPlaylist: true,
    jsRuntimes: "node",
  }) as { title?: string; duration?: number };

  await extrair(url, {
    output: abs,
    // Formato simples e compatível com todos os clientes (incluindo Android).
    format: "best[ext=mp4]/best",
    mergeOutputFormat: "mp4",
    ffmpegLocation: ffmpegBin(),
    jsRuntimes: "node",
    noPlaylist: true,
    noWarnings: true,
  });

  const finalPath = fs.existsSync(abs) ? abs : `${abs}.mp4`;
  if (!fs.existsSync(finalPath)) throw new Error("O yt-dlp não produziu um ficheiro de vídeo.");

  const caminhoRemoto = `uploads/${userId}/${projectId}/source.mp4`;
  const buffer = fs.readFileSync(finalPath);
  await enviarRemoto(caminhoRemoto, buffer, "video/mp4");
  if (finalPath !== abs) fs.renameSync(finalPath, abs);

  return {
    caminhoLocal: rel,
    caminhoRemoto,
    titulo: String(info.title ?? "Vídeo do YouTube").slice(0, 120),
    duracao: Number(info.duration ?? 0),
  };
}
