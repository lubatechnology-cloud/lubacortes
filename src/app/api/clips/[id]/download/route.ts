import { requireUser } from "@/lib/auth";
import { ApiError, fail } from "@/lib/http";
import { canDownload } from "@/lib/services/entitlements";
import { readStorage, statStorage } from "@/lib/storage";
import { criarUrlDownload, descarregarRemoto } from "@/lib/storage-remote";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Download protegido: a autorização é sempre verificada no servidor.
 * Com Storage configurado, o browser descarrega directamente do bucket
 * (URL assinada de curta duração) — nenhum byte de vídeo passa pela Vercel.
 */
export async function GET(_req: Request, { params }: Ctx) {
  try {
    const user = await requireUser();
    const { id } = await params;
    const clip = canDownload(user.id, id);
    if (!clip) throw new ApiError(403, "Este corte não está desbloqueado.", "locked");

    if (clip.remote_path) {
      const url = await criarUrlDownload(clip.remote_path, 600);
      if (url) return Response.redirect(url, 302);
    }

    let data: Buffer | null = null;
    let tamanho = 0;
    const stat = clip.storage_path ? statStorage(clip.storage_path) : null;
    if (stat && clip.storage_path) { data = readStorage(clip.storage_path); tamanho = stat.size; }
    if (!data && clip.remote_path) {
      data = await descarregarRemoto(clip.remote_path);
      tamanho = data?.length ?? 0;
    }
    if (!data) throw new ApiError(404, "Ficheiro não encontrado.", "file_missing");
    const title = String(clip.title).replace(/[^\p{L}\p{N} -]/gu, "").slice(0, 60) || "corte";
    return new Response(new Uint8Array(data), {
      headers: {
        "Content-Type": "video/mp4",
        "Content-Length": String(tamanho),
        "Content-Disposition": `attachment; filename="lubacortes-${title}.mp4"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    return fail(e);
  }
}
