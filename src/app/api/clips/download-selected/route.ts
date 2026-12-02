import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { ApiError, fail, ok, readJson } from "@/lib/http";
import { canDownload } from "@/lib/services/entitlements";
import { criarUrlDownload } from "@/lib/storage-remote";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const schema = z.object({ ids: z.array(z.string().min(1)).min(1).max(24) });

type ClipLike = { id: string; title: string; remote_path: string | null };

/**
 * Devolve apenas URLs assinadas dos cortes já autorizados. O ZIP é montado no
 * browser: nenhum ficheiro é carregado na função serverless.
 */
export async function POST(req: Request) {
  try {
    const user = await requireUser();
    const { ids } = schema.parse(await readJson(req));
    const unicos = [...new Set(ids)];
    const bloqueados: string[] = [];
    const urls: { name: string; url: string }[] = [];

    for (const [i, id] of unicos.entries()) {
      const clip = canDownload(user.id, id) as ClipLike | null;
      if (!clip) { bloqueados.push(id); continue; }
      const titulo = String(clip.title).replace(/[^\p{L}\p{N} -]/gu, "").slice(0, 48) || "corte";
      const assinada = clip.remote_path ? await criarUrlDownload(clip.remote_path, 900) : null;
      urls.push({
        name: `${String(i + 1).padStart(2, "0")}-${titulo}.mp4`,
        // Sem Storage configurado, a rota de download serve o ficheiro local.
        url: assinada ?? `/api/clips/${clip.id}/download`,
      });
    }

    if (bloqueados.length) {
      throw new ApiError(402, `${bloqueados.length} corte(s) ainda não estão desbloqueados.`, "locked_selected");
    }
    if (!urls.length) throw new ApiError(400, "Nenhum corte seleccionado.", "empty_selection");

    return ok({ urls });
  } catch (e) {
    return fail(e);
  }
}
