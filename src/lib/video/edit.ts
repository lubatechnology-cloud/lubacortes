import fs from "node:fs";
import path from "node:path";
import { runFfmpeg, probe } from "./ffmpeg";
import { storagePath, writeStorage } from "../storage";
import { buildAss, DEFAULT_SUBTITLE_STYLE, type SubtitleStyle } from "./subtitles";
import type { Elemento } from "../ai/elements";
import type { Segment } from "../ai/transcribe";

export type EditOptions = {
  input: string;
  output: string;
  elementos: Elemento[];
  segments: Segment[];
  subtitleLang: string;
  style?: Partial<SubtitleStyle>;
  maxWidth?: number;
  watermark?: boolean;
  watermarkLogoPath?: string;
  onProgress?: (p: { pct: number }) => void;
};

/** Escapa caminho para filtro do FFmpeg (Windows). */
function escapeFilterPath(p: string): string {
  return p.replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "\\'");
}

/**
 * Gera legendas ASS com overlays contextuais (versículos, citações, números)
 * desenhados como caixas profissionais no topo do ecrã.
 */
function buildAssComElementos(
  segments: Segment[],
  elementos: Elemento[],
  style: SubtitleStyle,
  playResX: number,
  playResY: number,
): string {
  const assBase = buildAss(segments, style, 0);

  // Estilos adicionais para os elementos contextuais (injetados antes de [Events]).
  const estilosElementos = `
Style: Elemento,${style.font},${Math.round(style.fontSize * 0.62)},&H00FFFFFF,&H000000FF,&H00000000,&H80000000,1,0,0,0,100,100,0,0,3,4,2,8,40,40,40,1
Style: ElementoRef,${style.font},${Math.round(style.fontSize * 0.52)},&H0000D7FF,&H000000FF,&H00000000,&H80000000,1,0,0,0,100,100,0,0,3,3,2,8,40,40,40,1
`;

  // Eventos de diálogo para cada elemento: caixa com ícone + texto de referência.
  const eventos: string[] = [];
  for (const el of elementos) {
    const start = Math.max(0, el.inicio);
    const end = Math.max(start + 1.5, el.fim);
    const h = (t: number) => {
      const s = Math.max(0, t);
      return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}.${String(Math.floor((s % 1) * 100)).padStart(2, "0")}`;
    };
    // Caixa de destaque no topo: ícone + referência (ex.: 📖 João 3:16)
    const texto = `${el.icone} ${el.texto}`.replace(/\{/g, "(").replace(/\}/g, ")");
    eventos.push(
      `Dialogue: 0,${h(start)},${h(end)},Elemento,,0,0,0,,{\\an8\\pos(${Math.round(playResX / 2)},${Math.round(playResY * 0.14)})\\fad(250,250)\\bord4\\shad0\\1c&H00FFFFFF\\3c&H00000000\\4c&H80000000}${texto}`,
    );
    // Referência secundária (livro/capítulo) por baixo, mais pequena.
    if (el.referencia && el.referencia !== el.texto) {
      eventos.push(
        `Dialogue: 0,${h(start)},${h(end)},ElementoRef,,0,0,0,,{\\an8\\pos(${Math.round(playResX / 2)},${Math.round(playResY * 0.2)})\\fad(250,250)\\1c&H0000D7FF}${el.referencia}`,
      );
    }
  }

  if (!eventos.length) return assBase;
  // Injetar estilos antes de [Events] e eventos no fim da secção [Events].
  const comEstilos = assBase.replace("[Events]", `${estilosElementos}\n[Events]`);
  return comEstilos + "\n" + eventos.join("\n") + "\n";
}

/**
 * Renderiza o vídeo editado: legendas + overlays contextuais + transições suaves.
 * Mantém o enquadramento original (sem cortar para 9:16) — é o vídeo completo/resumo.
 */
export async function renderEditedVideo(opts: EditOptions): Promise<{ output: string; duration: number }> {
  const meta = await probe(opts.input);
  const style: SubtitleStyle = { ...DEFAULT_SUBTITLE_STYLE, ...(opts.style ?? {}) };
  const playResX = 1080;
  const playResY = 1920;

  // Gera o ASS com legendas + elementos contextuais.
  const assRel = path.posix.join(path.dirname(opts.output), `${path.basename(opts.output, ".mp4")}.ass`);
  const ass = buildAssComElementos(opts.segments, opts.elementos, style, playResX, playResY);
  writeStorage(assRel, Buffer.from(ass, "utf8"));

  const assAbs = storagePath(assRel);
  const filters: string[] = [];
  // Escalar para largura máxima mantendo proporção, sem cortar.
  const maxW = opts.maxWidth ?? 1280;
  filters.push(`scale='min(${maxW},iw)':-2`);
  if (opts.segments.length || opts.elementos.length) {
    filters.push(`subtitles=filename='${escapeFilterPath(assAbs)}'`);
  }
  filters.push("setsar=1");

  const logo = opts.watermarkLogoPath;
  const comLogo = Boolean(opts.watermark && logo && fs.existsSync(logo));
  let grafico: string[];
  let mapas: string[];
  if (comLogo) {
    const cadeia =
      `[0:v]${filters.join(",")}[base];` +
      `movie='${escapeFilterPath(logo!)}',scale=112:-2,format=rgba,colorchannelmixer=aa=0.58[marca];` +
      `[base][marca]overlay=x=W-w-30:y=30:format=auto[out]`;
    grafico = ["-filter_complex", cadeia];
    mapas = ["-map", "[out]", "-map", "0:a?"];
  } else {
    grafico = ["-vf", filters.join(",")];
    mapas = [];
  }

  fs.mkdirSync(path.dirname(opts.output), { recursive: true });
  await runFfmpeg(
    [
      "-i", opts.input,
      ...grafico,
      ...mapas,
      "-af", "highpass=f=80,loudnorm=I=-16:TP=-1.5:LRA=11",
      "-c:v", "libx264", "-preset", "fast", "-crf", "20",
      "-pix_fmt", "yuv420p", "-profile:v", "high", "-level", "4.1",
      "-c:a", "aac", "-b:a", "128k", "-ar", "48000",
      "-movflags", "+faststart",
      "-max_muxing_queue_size", "1024",
      opts.output,
    ],
    { onProgress: opts.onProgress ? (p) => opts.onProgress!({ pct: p.pct }) : undefined, totalSeconds: meta.duration },
  );

  return { output: opts.output, duration: meta.duration };
}
