import { requireUser } from "@/lib/auth";
import { get } from "@/lib/db";
import { ApiError, fail } from "@/lib/http";
import type { Job } from "@/lib/queue";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

// 3 s entre leituras em vez de 1 s, com limite de vida da ligação.
const INTERVALO_MS = 3000;
const DURACAO_MAX_MS = 150_000;

export async function GET(req: Request, { params }: Ctx) {
  try {
    const user = await requireUser();
    const { id } = await params;
    const job = get<Job>("SELECT * FROM jobs WHERE id=? AND user_id=?", id, user.id);
    if (!job) throw new ApiError(404, "Tarefa não encontrada.", "not_found");

    const encoder = new TextEncoder();
    let timer: ReturnType<typeof setInterval> | undefined;
    let limite: ReturnType<typeof setTimeout> | undefined;
    let fechado = false;

    const stream = new ReadableStream({
      start(controller) {
        const encerrar = () => {
          if (fechado) return;
          fechado = true;
          if (timer) clearInterval(timer);
          if (limite) clearTimeout(limite);
          try { controller.close(); } catch { /* já fechado */ }
        };
        const enviar = () => {
          const atual = get<Job>("SELECT * FROM jobs WHERE id=? AND user_id=?", id, user.id);
          if (!atual) { encerrar(); return; }
          const terminal = ["succeeded", "failed", "cancelled"].includes(atual.status);
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({
            status: atual.status, progress: atual.progress, stage: atual.stage, error: atual.error, terminal,
          })}\n\n`));
          if (terminal) encerrar();
        };
        enviar();
        timer = setInterval(enviar, INTERVALO_MS);
        limite = setTimeout(encerrar, DURACAO_MAX_MS);
        req.signal.addEventListener("abort", encerrar);
      },
      cancel() {
        fechado = true;
        if (timer) clearInterval(timer);
        if (limite) clearTimeout(limite);
      },
    });
    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  } catch (e) { return fail(e); }
}
