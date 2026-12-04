import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { ApiError, fail, ok, readJson } from "@/lib/http";
import { get, nowIso, run } from "@/lib/db";
import { enqueue } from "@/lib/queue";
import { featuresForUser } from "@/lib/billing";
import type { Project } from "@/lib/services/projects";

const schema = z.object({
  subtitleLang: z.string().min(2).max(10).default("pt"),
  modo: z.enum(["completo", "resumo"]).default("completo"),
  style: z.record(z.string(), z.unknown()).optional(),
});

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: Request, { params }: Ctx) {
  try {
    const user = await requireUser();
    const { id } = await params;
    const body = schema.parse(await readJson(req).catch(() => ({})));
    const project = get<Project>("SELECT * FROM projects WHERE id=? AND user_id=?", id, user.id);
    if (!project) throw new ApiError(404, "Projecto não encontrado.", "not_found");
    if (!project.storage_path && !project.remote_path) {
      throw new ApiError(409, "O vídeo ainda não foi importado.", "not_imported");
    }
    run("UPDATE projects SET status='analyzing', error=NULL, updated_at=? WHERE id=?", nowIso(), id);
    const jobId = enqueue(
      "edit",
      {
        projectId: id,
        subtitleLang: body.subtitleLang,
        modo: body.modo,
        style: body.style ?? {},
      },
      user.id,
      id,
      featuresForUser(user.id).priority,
    );
    return ok({ jobId, projectId: id }, 202);
  } catch (e) {
    return fail(e);
  }
}
