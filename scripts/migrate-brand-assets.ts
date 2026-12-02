import fs from "node:fs";
import path from "node:path";
import { Client } from "pg";

function readKey(file: string, name: string): string {
  const line = fs.readFileSync(file, "utf8").split(/\r?\n/).find((l) => l.startsWith(name + "="));
  return line ? line.slice(name.length + 1).trim() : "";
}

async function main() {
  const url = readKey(path.join(process.cwd(), "keys.txt"), "DATABASE_URL");
  if (!url) throw new Error("DATABASE_URL não encontrada em keys.txt");
  const client = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await client.connect();
  console.log("Ligação Postgres estabelecida.");
  const sql = `
    ALTER TABLE brands ADD COLUMN IF NOT EXISTS logo_remote_path TEXT;
    ALTER TABLE brands ADD COLUMN IF NOT EXISTS intro_remote_path TEXT;
    ALTER TABLE brands ADD COLUMN IF NOT EXISTS outro_remote_path TEXT;
    ALTER TABLE clips ADD COLUMN IF NOT EXISTS logo_path TEXT;
  `;
  await client.query(sql);
  const r = await client.query<{ table_name: string; column_name: string }>(
    "SELECT table_name,column_name FROM information_schema.columns WHERE table_schema='public' AND column_name IN ('logo_remote_path','intro_remote_path','outro_remote_path','logo_path') ORDER BY table_name,column_name"
  );
  console.log("Colunas verificadas:", r.rows.map((x) => `${x.table_name}.${x.column_name}`).join(", "));
  await client.end();
}

main().catch((e) => { console.error("ERRO:", (e as Error).message); process.exit(1); });
