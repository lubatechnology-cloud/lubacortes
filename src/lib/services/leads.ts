import { all, get, nowIso, run, uid } from "../db";

export type Lead = {
  id: string;
  nome: string;
  contacto: string;
  interesse: string | null;
  mensagem: string | null;
  origem: string;
  status: string;
  created_at: string;
};

export type LeadInput = {
  nome: string;
  contacto: string;
  interesse?: string;
  mensagem?: string;
};

let tabelaPronta = false;

/**
 * Em desenvolvimento a tabela já vem de schema.sql. Em produção (Postgres na
 * Vercel) não há migração automática, por isso garantimo-la aqui, de forma
 * idempotente e apenas uma vez por processo.
 */
export function ensureLeadsTable(): void {
  if (tabelaPronta) return;
  run(`CREATE TABLE IF NOT EXISTS leads (
    id TEXT PRIMARY KEY,
    nome TEXT NOT NULL,
    contacto TEXT NOT NULL,
    interesse TEXT,
    mensagem TEXT,
    origem TEXT NOT NULL DEFAULT 'site',
    status TEXT NOT NULL DEFAULT 'novo',
    created_at TEXT NOT NULL
  )`);
  tabelaPronta = true;
}

/** Nunca deixa o painel administrativo falhar por causa dos leads. */
export function listLeadsSafe(limite = 200): Lead[] {
  try {
    ensureLeadsTable();
    return listLeads(limite);
  } catch {
    return [];
  }
}

/**
 * Regista um pedido de contacto vindo da landing page e, se configurado,
 * reencaminha-o para a automação (Supabase Edge Function ou n8n) para
 * alimentar o funil de vendas e o aviso no WhatsApp do operador.
 */
export async function createLead(input: LeadInput): Promise<Lead> {
  ensureLeadsTable();
  const id = uid("led_");
  const now = nowIso();
  run(
    "INSERT INTO leads (id,nome,contacto,interesse,mensagem,origem,status,created_at) VALUES (?,?,?,?,?,?,'novo',?)",
    id,
    input.nome,
    input.contacto,
    input.interesse ?? null,
    input.mensagem ?? null,
    "site",
    now,
  );

  const hook = process.env.LEADS_WEBHOOK_URL;
  if (hook) {
    try {
      await fetch(hook, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          marca: "lubacortes",
          nome: input.nome,
          contato: input.contacto,
          interesse: input.interesse ?? null,
          origem: "site",
        }),
        signal: AbortSignal.timeout(4000),
      });
    } catch {
      // A automação é best-effort: o lead já está guardado na base local.
    }
  }

  return get<Lead>("SELECT * FROM leads WHERE id=?", id)!;
}

export function listLeads(limite = 100): Lead[] {
  return all<Lead>("SELECT * FROM leads ORDER BY created_at DESC LIMIT ?", limite);
}
