import { config } from "../src/lib/config";
import { ensurePostgresColumns, getDb, nowIso, uid } from "../src/lib/db";
import { claim, complete, failJob, progress, recoverStaleJobs, type Job } from "../src/lib/queue";
import { runAnalyzeJob } from "../src/lib/services/analysis";
import { runImportJob } from "../src/lib/services/import";
import { runRenderJob } from "../src/lib/services/rendering";
import { runEditJob } from "../src/lib/services/editing";
import { expireOldPayments } from "../src/lib/services/payments";
import { processDuePublications } from "../src/lib/services/publications";
import { apagarVideosExpirados } from "../src/lib/services/retention";
import { notificarSePronto } from "../src/lib/services/notifications";

const workerId = `gha_${process.pid}_${uid("")}`;
const MAX_JOBS = Number(process.env.GHA_MAX_JOBS || 8);

async function dispatch(job: Job) {
  switch (job.type) {
    case "import": return runImportJob(job);
    case "analyze": return runAnalyzeJob(job);
    case "render": return runRenderJob(job);
    case "edit": return runEditJob(job);
    case "translate": return { skipped: true };
    default: return { skipped: true };
  }
}

async function main() {
  getDb();
  // Garante colunas recentes no Postgres de produção (idempotente).
  await ensurePostgresColumns();
  // Retenção: apaga vídeos com mais de 72h antes de processar novos.
  try {
    const r = await apagarVideosExpirados();
    if (r.projetos > 0) console.log(`[retention] ${r.projetos} projecto(s) com vídeos expirados (${r.horas}h) apagados.`);
  } catch (e) {
    console.warn("[retention] falhou:", (e as Error).message);
  }
  recoverStaleJobs(workerId);
  expireOldPayments();
  processDuePublications();
  let processed = 0;
  console.log(`[gha-worker] limite=${MAX_JOBS}`);
  for (let i = 0; i < MAX_JOBS; i++) {
    const job = claim(workerId);
    if (!job) break;
    processed++;
    console.log(`[gha-worker] ▶ ${job.type} ${job.id}`);
    try {
      const result = await dispatch(job);
      complete(job.id, result);
      if (job.project_id) {
        try { await notificarSePronto(job.user_id, job.project_id); } catch { /* ignorar */ }
      }
      console.log(`[gha-worker] ✔ ${job.id}`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      progress(job.id, 0, "erro");
      failJob(job.id, msg, job.project_id, job.user_id);
      console.error(`[gha-worker] ✘ ${job.id}: ${msg.slice(0, 300)}`);
    }
  }
  console.log(`[gha-worker] processadas=${processed} em ${nowIso()} (concorrência=${config.workerConcurrency})`);
}

main().catch((e) => { console.error(e); process.exit(1); });
