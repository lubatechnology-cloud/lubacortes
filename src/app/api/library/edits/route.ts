import { requireUser } from "@/lib/auth";
import { all } from "@/lib/db";
import { fail, ok } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await requireUser();
    type EditRow = {
      id: string; title: string; duration: number | null; thumbnail_path: string | null;
      edit_remote_path?: string | null; remote_path: string | null; detected_language: string | null; created_at: string;
    };
    let projects: EditRow[];
    try {
      // Projetos que têm um vídeo editado: coluna nova edit_remote_path ou,
      // para registos antigos, remote_path a começar por "edits/".
      projects = all<EditRow>(
        "SELECT id, title, duration, thumbnail_path, edit_remote_path, remote_path, detected_language, created_at FROM projects WHERE user_id=? AND (edit_remote_path IS NOT NULL OR remote_path LIKE 'edits/%') ORDER BY created_at DESC LIMIT 200",
        user.id,
      );
    } catch {
      // Coluna ainda não migrada no Postgres (o worker cria-a no próximo
      // ciclo): consulta legada sem edit_remote_path, sem erro 500.
      projects = all<EditRow>(
        "SELECT id, title, duration, thumbnail_path, NULL AS edit_remote_path, remote_path, detected_language, created_at FROM projects WHERE user_id=? AND remote_path LIKE 'edits/%' ORDER BY created_at DESC LIMIT 200",
        user.id,
      );
    }
    return ok({ edits: projects });
  } catch (e) {
    return fail(e);
  }
}
