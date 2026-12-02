import { z } from "zod";
import { clientIp, requireAdmin } from "@/lib/auth";
import { run } from "@/lib/db";
import { fail, ok, readJson } from "@/lib/http";
import { audit } from "@/lib/services/admin";
import { ensureLeadsTable } from "@/lib/services/leads";

export const dynamic = "force-dynamic";

const schema = z.object({
  id: z.string().trim().min(1),
  status: z.enum(["novo", "contactado", "convertido", "perdido"]),
});

export async function PATCH(req: Request) {
  try {
    const admin = await requireAdmin();
    const { id, status } = schema.parse(await readJson(req));
    ensureLeadsTable();
    run("UPDATE leads SET status=? WHERE id=?", status, id);
    audit(admin.id, "lead_status", "lead", id, { status }, clientIp(req));
    return ok({ updated: true });
  } catch (e) {
    return fail(e);
  }
}
