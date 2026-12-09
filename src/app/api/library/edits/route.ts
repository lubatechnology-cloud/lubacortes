import { requireUser } from "@/lib/auth";
import { all } from "@/lib/db";
import { fail, ok } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await requireUser();
    // Projetos que têm um vídeo editado: coluna nova edit_remote_path ou,
    // para registos antigos, remote_path a começar por "edits/".
    const projects = all<{
      id: string; title: string; duration: number | null; thumbnail_path: string | null;
      edit_remote_path: string | null; remote_path: string | null; detected_language: string | null; created_at: string;
    }>(
      "SELECT id, title, duration, thumbnail_path, edit_remote_path, remote_path, detected_language, created_at FROM projects WHERE user_id=? AND (edit_remote_path IS NOT NULL OR remote_path LIKE 'edits/%') ORDER BY created_at DESC LIMIT 200",
      user.id,
    );
    return ok({ edits: projects });
  } catch (e) {
    return fail(e);
  }
}
