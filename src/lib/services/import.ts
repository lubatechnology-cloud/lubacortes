import fs from "node:fs";
import path from "node:path";
import { config } from "../config";
import { get, nowIso, run } from "../db";
import { progress, type Job } from "../queue";
import { storagePath, writeStorage } from "../storage";
import { enviarRemoto } from "../storage-remote";
import { fetchToBuffer, validateSourceUrl } from "../video/url";
import { extractThumbnail, probe } from "../video/ffmpeg";
import { chargeInputMinutes, featuresForUser } from "../billing";
import type { Project } from "./projects";

/**
 * Importação de URL directa executada no WORKER, nunca na função serverless.
 * O download do vídeo, o ffprobe e a miniatura são operações pesadas.
 */
export async function runImportJob(job: Job) {
  const payload = JSON.parse(job.payload_json) as { projectId: string; url: string };
  const project = get<Project>("SELECT * FROM projects WHERE id=? AND user_id=?", payload.projectId, job.user_id);
  if (!project) throw new Error("Projecto não encontrado.");
  if (!project.source_url) throw new Error("Projecto sem URL de origem.");

  progress(job.id, 3, "a_descarregar_url");
  // Validação SSRF repetida no worker (a origem pode ter mudado desde o enqueue).
  await validateSourceUrl(project.source_url);
  const buffer = await fetchToBuffer(project.source_url, config.maxUploadBytes);

  const url = new URL(project.source_url);
  const ext = (path.extname(url.pathname).toLowerCase() || ".mp4").replace(/[^a-z0-9]/g, "") || "mp4";
  const rel = `projects/${project.user_id}/${project.id}/source.${ext}`;
  writeStorage(rel, buffer);

  // No worker com Storage configurado, guardamos também uma cópia remota.
  const remoto = await enviarRemoto(rel, buffer, `video/${ext === "webm" ? "webm" : "mp4"}`);

  progress(job.id, 7, "a_ler_metadados");
  const abs = storagePath(rel);
  const meta = await probe(abs);
  if (!meta.duration || meta.duration <= 0) throw new Error("Não foi possível ler a duração do vídeo.");
  const maxMinutos = featuresForUser(project.user_id).maxVideoMinutes;
  if (meta.duration / 60 > maxMinutos) {
    throw new Error(`Este vídeo tem ${Math.round(meta.duration / 60)} min; o seu plano permite até ${maxMinutos} min por vídeo.`);
  }
  const jaCobrado = get("SELECT 1 AS x FROM minute_ledger WHERE user_id=? AND reference_id=?", project.user_id, project.id);
  if (!jaCobrado) chargeInputMinutes(project.user_id, meta.duration, project.id, decodeURIComponent(url.pathname.split("/").pop() || url.hostname).slice(0, 120));

  let thumbRel: string | null = null;
  let thumbRemoto: string | null = null;
  try {
    thumbRel = `projects/${project.user_id}/${project.id}/thumb.jpg`;
    await extractThumbnail(abs, storagePath(thumbRel), Math.min(1, meta.duration / 4));
    if (remoto) {
      await enviarRemoto(thumbRel, fs.readFileSync(storagePath(thumbRel)), "image/jpeg");
      thumbRemoto = thumbRel;
    }
  } catch { /* miniatura é opcional */ }

  progress(job.id, 10, "a_finalizar");
  run(
    "UPDATE projects SET storage_path=?, remote_path=?, thumbnail_path=?, thumb_remote_path=?, duration=?, width=?, height=?, status='ready', error=NULL, updated_at=? WHERE id=?",
    rel, remoto ? rel : null, thumbRel, thumbRemoto, meta.duration, meta.width, meta.height, nowIso(), project.id,
  );
  return { duration: meta.duration, remoto };
}
