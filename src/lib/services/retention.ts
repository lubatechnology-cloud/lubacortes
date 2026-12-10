import fs from "node:fs";
import { all, run } from "../db";
import { storagePath } from "../storage";
import { removerRemotoPrefixo } from "../storage-remote";

/**
 * Retenção de vídeos: tudo o que pertence a um projecto (vídeo de origem,
 * cortes, edições e miniaturas) é apagado RETENTION_HOURS horas (72h por
 * defeito) depois da criação do projecto — no Storage remoto, no disco do
 * worker e na base de dados. Os registos financeiros (minute_ledger,
 * api_usage, payments) NÃO são apagados: são histórico sem ficheiros.
 *
 * Os cortes, momentos e legendas têm ON DELETE CASCADE sobre projects,
 * por isso apagar o projecto apaga tudo o que depende dele.
 */

const HORAS = (() => {
  const n = Number(process.env.RETENTION_HOURS);
  return Number.isFinite(n) && n > 0 ? n : 72;
})();

export function limiteRetencaoIso(): string {
  return new Date(Date.now() - HORAS * 3_600_000).toISOString();
}

function removerLocalPrefixo(prefixo: string) {
  try {
    fs.rmSync(storagePath(prefixo), { recursive: true, force: true });
  } catch {
    /* filesystem do worker é efémero; ignorar falhas */
  }
}

/** Apaga projectos (e os seus vídeos em todos os sítios) mais antigos que a retenção. */
export async function apagarVideosExpirados(): Promise<{ projetos: number; horas: number }> {
  const limite = limiteRetencaoIso();
  const projetos = all<{ id: string; user_id: string }>(
    "SELECT id, user_id FROM projects WHERE created_at < ? LIMIT 200",
    limite,
  );
  for (const p of projetos) {
    // Pastas do projecto no bucket: ficheiros de origem e miniaturas,
    // cortes gerados e vídeos editados (edits/).
    const prefixos = [
      `projects/${p.user_id}/${p.id}/`,
      `clips/${p.user_id}/${p.id}/`,
      `edits/${p.user_id}/${p.id}/`,
    ];
    for (const prefixo of prefixos) {
      await removerRemotoPrefixo(prefixo);
      removerLocalPrefixo(prefixo);
    }
    // A cascata apaga clips, moments e subtitle_segments. minute_ledger,
    // api_usage e payments ficam (histórico financeiro, sem ficheiros).
    run("DELETE FROM projects WHERE id=?", p.id);
  }
  return { projetos: projetos.length, horas: HORAS };
}
