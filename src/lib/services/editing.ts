import path from "node:path";
import { all, get, nowIso, run, uid } from "../db";
import { progress } from "../queue";
import { storagePath } from "../storage";
import { ensureLocalSource } from "./source";
import { extractAudio, probe } from "../video/ffmpeg";
import { getTranscriptionProvider } from "../ai/transcribe";
import { getTranslationProvider } from "../ai/translate";
import { detetarElementos } from "../ai/elements";
import { renderEditedVideo } from "../video/edit";
import { DEFAULT_SUBTITLE_STYLE, type SubtitleStyle } from "../video/subtitles";
import { enviarRemoto, storageRemotoConfigurado } from "../storage-remote";
import { shouldWatermark, featuresForUser, recordCost } from "../billing";
import type { Job } from "../queue";
import type { Project } from "./projects";

/** Executa o job de edição profissional: vídeo completo ou resumo com elementos. */
export async function runEditJob(job: Job) {
  const payload = JSON.parse(job.payload_json) as {
    projectId: string;
    subtitleLang?: string;
    style?: Partial<SubtitleStyle>;
    modo?: "completo" | "resumo";
  };
  const project = get<Project>("SELECT * FROM projects WHERE id=? AND user_id=?", payload.projectId, job.user_id);
  if (!project) throw new Error("Projecto não encontrado.");
  if (!project.storage_path && !project.remote_path) throw new Error("Vídeo de origem não encontrado.");

  progress(job.id, 5, "a_preparar_edicao");
  const video = await ensureLocalSource(project);
  const meta = await probe(video);
  const workDir = `projects/${project.user_id}/${project.id}`;
  const modo = payload.modo ?? "completo";

  progress(job.id, 15, "a_transcrever");
  let segments: { start: number; end: number; text: string }[] = [];
  const audioRel = `${workDir}/audio.wav`;
  const audioAbs = storagePath(audioRel);
  if (meta.hasAudio) {
    try {
      await extractAudio(video, audioAbs, 0, meta.duration);
      const result = await getTranscriptionProvider().transcribe(audioAbs);
      segments = result.segments;
      run("UPDATE projects SET detected_language=?, updated_at=? WHERE id=?", result.language, nowIso(), project.id);
    } catch (e) {
      console.warn("[edit] transcrição falhou:", (e as Error).message);
    }
  }

  progress(job.id, 40, "a_detetar_elementos");
  const elementos = detetarElementos(segments);

  progress(job.id, 50, "a_preparar_legendas");
  const target = payload.subtitleLang ?? "pt";
  const translator = getTranslationProvider();
  const translated: { start: number; end: number; text: string }[] = [];
  for (const seg of segments) {
    let text = seg.text;
    if (target !== "pt" && target !== "pt-AO") {
      try {
        const r = await translator.translate(seg.text, target, project.detected_language ?? "pt");
        text = r.text;
      } catch { text = seg.text; }
    }
    translated.push({ start: seg.start, end: seg.end, text });
  }

  // Se for resumo, cortamos para os melhores momentos (futuro: selecionar momentos).
  // Por agora usamos o vídeo completo com overlays profissionais.
  const outRel = path.posix.join(workDir, `editado_${modo}.mp4`);
  const outAbs = storagePath(outRel);
  const logoPath = path.join(process.cwd(), "public", "logo-watermark.png");

  progress(job.id, 60, "a_renderizar_edicao");
  const feat = featuresForUser(job.user_id);
  await renderEditedVideo({
    input: video,
    output: outAbs,
    elementos,
    segments: translated,
    subtitleLang: target,
    style: payload.style ?? DEFAULT_SUBTITLE_STYLE,
    maxWidth: feat.maxWidth,
    watermark: shouldWatermark(job.user_id),
    watermarkLogoPath: logoPath,
    onProgress: (p) => progress(job.id, 60 + p.pct * 0.35, "a_renderizar_edicao"),
  });

  progress(job.id, 95, "a_finalizar");
  const remotePath = `edits/${project.user_id}/${project.id}/editado_${modo}.mp4`;
  if (storageRemotoConfigurado()) {
    // O vídeo só fica visível na Biblioteca de Edição quando a cópia no Storage
    // existe a sério. Sem esta verificação, um envio falhado deixava a base de
    // dados a apontar para um ficheiro inexistente e a reprodução dava 404.
    const enviou = await enviarRemoto(remotePath, (await import("node:fs")).readFileSync(outAbs), "video/mp4");
    if (!enviou) {
      throw new Error("Falha ao guardar o vídeo editado no Storage. A tarefa vai ser repetida.");
    }
    // Guardamos o caminho do editado em edit_remote_path e NUNCA em remote_path:
    // remote_path aponta para o vídeo de origem e é usado pelo worker para
    // re-descarregar o original (sobrescrevê-lo corrompia re-renderizações).
    run("UPDATE projects SET edit_remote_path=? WHERE id=?", remotePath, project.id);
  }

  run(
    "UPDATE projects SET status='ready', thumbnail_path=?, updated_at=? WHERE id=?",
    project.thumbnail_path, nowIso(), project.id,
  );

  recordCost({
    userId: job.user_id, projectId: project.id, jobId: job.id,
    service: "ffmpeg", operation: "edit_video", units: Number((meta.duration / 60).toFixed(2)),
  });

  return {
    projectId: project.id,
    output: outRel,
    remotePath,
    modo,
    elementos: elementos.length,
    duration: meta.duration,
  };
}
