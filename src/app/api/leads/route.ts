import { z } from "zod";
import { fail, ok, readJson } from "@/lib/http";
import { createLead } from "@/lib/services/leads";

export const dynamic = "force-dynamic";

const schema = z.object({
  nome: z.string().trim().min(2).max(80),
  contacto: z.string().trim().min(6).max(40),
  interesse: z.string().trim().max(60).optional(),
  mensagem: z.string().trim().max(500).optional(),
  // Honeypot: invisível para pessoas, preenchido por bots.
  empresa: z.string().max(80).optional(),
});

export async function POST(req: Request) {
  try {
    const data = schema.parse(await readJson(req));
    if (data.empresa) return ok({ recebido: true }, 201);
    const lead = await createLead(data);
    return ok({ id: lead.id }, 201);
  } catch (e) {
    return fail(e);
  }
}
