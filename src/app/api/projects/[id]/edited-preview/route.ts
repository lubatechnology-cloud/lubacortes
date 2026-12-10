import { requireUser } from "@/lib/auth";
import { get } from "@/lib/db";
import { ApiError, fail } from "@/lib/http";
import { readStorage, statStorage } from "@/lib/storage";
import { criarUrlDownload, descarregarRemoto } from "@/lib/storage-remote";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

/** Serve o vídeo editado para pré-visualização (sem necessidade de desbloqueio). */
export async function GET(_req: Request, { params }: Ctx) {
  try {
    const user = await requireUser();
    const { id } = await params;
    let project: { edit_remote_path?: string | null; remote_path: string | null; storage_path: string | null } | undefined;
    try {
      project = get<{ edit_remote_path: string | null; remote_path: string | null; storage_path: string | null }>(
        "SELECT edit_remote_path, remote_path, storage_path FROM projects WHERE id=? AND user_id=?", id, user.id,
      );
    } catch {
      // Coluna ainda não migrada no Postgres: consulta legada.
      project = get<{ remote_path: string | null; storage_path: string | null }>(
        "SELECT remote_path, storage_path FROM projects WHERE id=? AND user_id=?", id, user.id,
      );
    }
    if (!project) throw new ApiError(404, "Projecto não encontrado.", "not_found");
    // Preferir a coluna dedicada; para registos antigos, remote_path a começar por "edits/".
    const remote = project.edit_remote_path
      ?? (project.remote_path && project.remote_path.startsWith("edits/") ? project.remote_path : null);
    if (!remote) {
      throw new ApiError(404, "Este projecto ainda não tem um vídeo editado.", "no_edit");
    }

    // Se estiver no Storage remoto, redireciona para URL assinada.
    const url = await criarUrlDownload(remote, 600);
    if (url) return Response.redirect(url, 302);

    // Fallback: servir do filesystem local.
    const rel = `projects/${user.id}/${id}/editado_completo.mp4`;
    const stat = statStorage(rel);
    if (stat) {
      const data = readStorage(rel);
      return new Response(new Uint8Array(data), {
        headers: {
          "Content-Type": "video/mp4",
          "Content-Length": String(data.length),
          "Cache-Control": "private, no-store",
        },
      });
    }
    // Último recurso: descarregar do remoto.
    const data = await descarregarRemoto(remote);
    if (!data) throw new ApiError(404, "Vídeo editado não encontrado.", "file_missing");
    return new Response(new Uint8Array(data), {
      headers: {
        "Content-Type": "video/mp4",
        "Content-Length": String(data.length),
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    return fail(e);
  }
}
