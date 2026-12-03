/**
 * Dispara o worker no GitHub Actions quando uma tarefa entra na fila.
 * Evita depender do cron (que o GitHub executa de forma muito irregular).
 */
let ultimoDispatch = 0;

export function dispatchWorker(force = false): void {
  const token = process.env.GITHUB_ACTIONS_TOKEN || process.env.GITHUB_TOKEN;
  if (!token) return;
  // Evita disparar 12 vezes seguidas quando a análise cria vários cortes.
  if (!force && Date.now() - ultimoDispatch < 60_000) return;
  ultimoDispatch = Date.now();
  const repo = process.env.GITHUB_WORKER_REPO || "lubatechnology-cloud/lubacortes";
  const workflow = process.env.GITHUB_WORKER_FILE || "worker.yml";
  const ref = process.env.GITHUB_WORKER_REF || "main";
  fetch(`https://api.github.com/repos/${repo}/actions/workflows/${workflow}/dispatches`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "lubacortes-dispatch",
    },
    body: JSON.stringify({ ref }),
  })
    .then((r) => { if (!r.ok) console.warn("[dispatch] GitHub devolveu", r.status); })
    .catch((e) => console.warn("[dispatch] falhou:", (e as Error).message));
}
