"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { api, post } from "@/lib/client/api";
import { zipSync } from "fflate";
import { Alert, Progress, Spinner, StatusBadge } from "@/components/ui";
import { SUBTITLE_LANGUAGES } from "@/lib/ai/languages-client";
import { VIDEO_FORMATS } from "@/lib/video/formats-client";
import { Wand2, Download, Lock, Unlock, Clock, Sparkles, RefreshCw, Loader2, Pencil, Focus, Play, PackageOpen } from "lucide-react";
import { ClipEditor } from "@/components/clip-editor";
import { AiEditor } from "@/components/ai-editor";
import { ClipPlayer } from "@/components/clip-player";

export type Project = { id: string; title: string; status: string; duration: number | null; width: number | null; height: number | null; detected_language: string | null; error: string | null; source_type: string; created_at?: string; updated_at?: string };
export type Moment = { id: string; start_sec: number; end_sec: number; title: string; description: string; reason: string; score: number; category: string; emocao?: string; intensidade?: number };
export type Clip = {
  id: string; title: string; description: string; start_sec: number; end_sec: number; duration: number;
  format: string; subtitle_lang: string; status: string; is_unlocked: number; unlock_kind: string | null; storage_path: string | null;
};
export type Job = { id: string; type: string; status: string; progress: number; stage: string | null; error: string | null; created_at?: string; updated_at?: string; payload?: Record<string, unknown> };
export type Account = { credits: number; freeUsed: boolean; features: PlanFeatures | null };
export type Detail = { project: Project; moments: Moment[]; clips: Clip[]; jobs: Job[]; account?: Account };
export type PlanFeatures = {
  plan: { id: string; name: string };
  maxWidth: number;
  autofocusLevel: "none" | "basic" | "tracking" | "group";
  subtitleStyles: number;
  animatedSubtitles: boolean;
  customBranding: boolean;
  multipleUsers: boolean;
  batchExport: boolean;
  priority: number;
  autoPublish: boolean;
  maxVideoMinutes: number;
  watermarks: boolean;
};

function fmt(s: number) { const v = Math.floor(s); return `${String(Math.floor(v / 60)).padStart(2, "0")}:${String(v % 60).padStart(2, "0")}`; }

export function ProjectWorkspace({ initial }: { initial: Detail }) {
  const [data, setData] = useState(initial);
  const [lang, setLang] = useState("pt");
  const [format, setFormat] = useState("reels");
  const [karaoke, setKaraoke] = useState(false);
  const [autofocusMode, setAutofocusMode] = useState<"center" | "model" | "manual">("center");
  const [groupFocus, setGroupFocus] = useState(false);
  const [manualFocus, setManualFocus] = useState({ x: 0.5, y: 0.5 });
  const [maxClips, setMaxClips] = useState(6);
  const [editingClip, setEditingClip] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [credits, setCredits] = useState(initial.account?.credits ?? 0);
  const [freeUsed, setFreeUsed] = useState(initial.account?.freeUsed ?? false);
  const [features, setFeatures] = useState<PlanFeatures | null>(initial.account?.features ?? null);
  const [modo, setModo] = useState<"escolher" | "auto" | "editar" | "edicao">("escolher");
  const [modoEdicaoVideo, setModoEdicaoVideo] = useState<"completo" | "resumo">("completo");
  const [playerIndex, setPlayerIndex] = useState<number | null>(null);
  const [selecionados, setSelecionados] = useState<string[]>([]);
  const [aDescarregar, setADescarregar] = useState(false);
  const [agora, setAgora] = useState(Date.now());
  const cortesRef = useRef<HTMLDivElement>(null);
  const processamentoRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    // Uma única chamada: o endpoint do projeto já inclui o resumo da conta.
    const d = await api<Detail>(`/api/projects/${initial.project.id}`);
    setData(d);
    if (d.account) {
      setCredits(d.account.credits);
      setFreeUsed(d.account.freeUsed);
      setFeatures(d.account.features);
    } else {
      // Compatibilidade com deploys antigos que ainda não devolvem `account`.
      const a = await api<Account>("/api/account");
      setCredits(a.credits); setFreeUsed(a.freeUsed); setFeatures(a.features);
    }
  }, [initial.project.id]);

  useEffect(() => { load().catch(() => {}); }, [load]);

  const processing = data.project.status === "importing" || data.project.status === "analyzing" ||
    data.clips.some((c) => c.status === "queued" || c.status === "rendering");

  // Quando começa a gerar cortes, desce para a área de processamento.
  useEffect(() => {
    if (processing) processamentoRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [processing]);
  // Quando aparecem cortes prontos, desce para a grelha de cortes.
  useEffect(() => {
    if (data.clips.length > 0) cortesRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [data.clips.length]);

  const [liveProgress, setLiveProgress] = useState<number | null>(null);
  const jobAtivo = data.jobs.find((j) => ["queued", "running"].includes(j.status));

  // Temporizador: mostra ao utilizador quanto tempo já passou e quanto falta.
  useEffect(() => {
    if (!jobAtivo) return;
    setAgora(Date.now());
    const t = setInterval(() => setAgora(Date.now()), 1000);
    return () => clearInterval(t);
  }, [jobAtivo?.id]);
  const inicioJob = jobAtivo?.created_at ? new Date(jobAtivo.created_at).getTime() : agora;
  const decorrido = jobAtivo ? Math.max(0, Math.floor((agora - inicioJob) / 1000)) : 0;
  const progressoAtual = liveProgress ?? jobAtivo?.progress ?? 0;
  const restante = jobAtivo && progressoAtual > 2
    ? Math.max(0, Math.round((decorrido * (100 - progressoAtual)) / progressoAtual))
    : null;

  // Progresso em tempo real por SSE. Se a ligação cair, usa um fallback LENTO
  // (10 s e só com a tab visível) — nunca o polling de 1,5 s de antes.
  useEffect(() => {
    if (!jobAtivo) return;
    const es = new EventSource(`/api/jobs/${jobAtivo.id}/events`);
    let fallback: ReturnType<typeof setInterval> | undefined;
    const iniciarFallback = () => {
      if (fallback !== undefined) return;
      fallback = setInterval(() => {
        if (document.visibilityState === "visible") load().catch(() => {});
      }, 10000);
    };
    const pararFallback = () => {
      if (fallback !== undefined) { clearInterval(fallback); fallback = undefined; }
    };
    es.onmessage = (e) => {
      try {
        const ev = JSON.parse(e.data) as { progress: number; terminal: boolean };
        setLiveProgress(ev.progress);
        if (ev.terminal) { es.close(); pararFallback(); load().catch(() => {}); }
      } catch { /* ignorar */ }
    };
    es.onerror = () => { es.close(); iniciarFallback(); };
    const onVis = () => {
      if (document.visibilityState === "visible" && es.readyState === EventSource.CLOSED) iniciarFallback();
      else if (document.visibilityState !== "visible") pararFallback();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => { es.close(); pararFallback(); document.removeEventListener("visibilitychange", onVis); };
  }, [jobAtivo?.id, load]);

  async function generate() {
    setBusy(true); setError(""); setMsg("");
    try {
      await post(`/api/projects/${initial.project.id}/analyze`, {
        subtitleLang: lang, formatId: format, maxClips,
        style: { karaoke, animation: "fade", autofocusMode },
        autofocusMode,
        manualFocus: autofocusMode === "manual" ? manualFocus : undefined,
        groupFocus,
        stylePreset: "opus",
      });
      setMsg("Análise iniciada. A IA está a transcrever e a identificar os melhores momentos…");
      await load();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  async function gerarEdicao() {
    setBusy(true); setError(""); setMsg("");
    try {
      await post(`/api/projects/${initial.project.id}/edit`, {
        subtitleLang: lang,
        modo: modoEdicaoVideo,
        style: { karaoke, animation: "fade", autofocusMode },
      });
      setMsg("Edição profissional iniciada. A IA está a criar o vídeo com elementos contextuais e transições…");
      await load();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  async function unlock(clipId: string, mode: "free" | "credit") {
    setError(""); setMsg("");
    try {
      await post(`/api/clips/${clipId}/unlock`, { mode });
      setMsg(mode === "free" ? "Corte gratuito desbloqueado!" : "Corte desbloqueado com 1 crédito.");
      await load();
    } catch (e) { setError((e as Error).message); }
  }

  async function descarregarSelecionados() {
    if (!selecionados.length) return;
    setError(""); setMsg(""); setADescarregar(true);
    try {
      const res = await fetch("/api/clips/download-selected", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ ids: selecionados }),
      });
      const j = await res.json().catch(() => ({})) as {
        ok?: boolean; data?: { urls: { name: string; url: string }[] }; error?: { message?: string };
      };
      if (!res.ok || !j.data?.urls) {
        throw new Error(j.error?.message ?? "Não foi possível preparar o download.");
      }
      // O ZIP é montado no browser: a Vercel só devolveu URLs assinadas.
      const ficheiros: Record<string, Uint8Array> = {};
      for (const item of j.data.urls) {
        const r = await fetch(item.url, { credentials: "same-origin" });
        if (!r.ok) throw new Error(`Falha ao descarregar ${item.name}.`);
        ficheiros[item.name] = new Uint8Array(await r.arrayBuffer());
      }
      const zip = zipSync(ficheiros, { level: 1 });
      const blob = new Blob([new Uint8Array(zip)], { type: "application/zip" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = "lubacortes-cortes.zip"; a.click();
      URL.revokeObjectURL(url);
      setMsg(`${selecionados.length} corte(s) descarregados num ficheiro ZIP.`);
    } catch (e) { setError((e as Error).message); }
    finally { setADescarregar(false); }
  }

  const p = data.project;
  const tempoTotal = p.created_at && p.updated_at
    ? Math.max(0, Math.round((new Date(p.updated_at).getTime() - new Date(p.created_at).getTime()) / 1000))
    : null;
  const analyzeJob = data.jobs.find((j) => j.type === "analyze");
  const editJob = data.jobs.find((j) => j.type === "edit");
  const stageMap: Record<string, string> = {
    a_ler_metadados: "A ler metadados do vídeo", a_detectar_cenas: "A detectar mudanças de cena",
    a_detectar_pausas: "A detectar pausas e fronteiras de frases", a_transcrever: "A transcrever o áudio",
    a_identificar_momentos: "A identificar momentos com IA", a_criar_cortes: "A criar os cortes", a_finalizar: "A finalizar",
    a_preparar_edicao: "A preparar a edição profissional", a_detetar_elementos: "A detetar versículos e citações",
    a_preparar_legendas: "A preparar legendas e tradução", a_renderizar_edicao: "A renderizar com elementos na tela",
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href="/projectos" className="text-xs text-blue-500 hover:underline">← Voltar aos projectos</Link>
          <h1 className="mt-1 text-2xl font-extrabold">{p.title}</h1>
          <p className="text-sm muted">
            {p.duration ? `${fmt(p.duration)} · ` : ""}{p.width ? `${p.width}×${p.height}` : "—"}
            {p.detected_language ? ` · idioma: ${p.detected_language}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {data.clips.length > 0 && (
            <button className="btn-ghost !text-xs" onClick={() => { setModo("auto"); setMaxClips(Math.min(12, data.clips.length + 4)); }}>
              <Wand2 size={14} /> Gerar mais cortes
            </button>
          )}
          {data.clips.length > 0 && (
            <button className="btn-ghost !text-xs" onClick={() => setModo(modo === "editar" ? "escolher" : "editar")}>
              <Sparkles size={14} /> {modo === "editar" ? "Ver resultados" : "Editar com IA"}
            </button>
          )}
          <button className="btn-ghost !text-xs" onClick={() => setModo(modo === "edicao" ? "escolher" : "edicao")}>
            <Wand2 size={14} /> {modo === "edicao" ? "Ver cortes" : "Edição profissional"}
          </button>
          <StatusBadge status={p.status} />
        </div>
      </div>

      {error && <Alert tone="error">{error}</Alert>}
      {msg && <Alert tone="success">{msg}</Alert>}
      {p.error && <Alert tone="error">Erro no projecto: {p.error}</Alert>}

      {p.status === "failed" && <Alert tone="error">O processamento falhou. Pode tentar novamente com outras opções abaixo.</Alert>}

      {(p.status === "ready" && data.moments.length === 0 && modo === "escolher" && !processing) && (
        <div>
        <div className="grid gap-4 md:grid-cols-2">
          <button className="card card-hover p-6 text-left" onClick={() => setModo("auto")}>
            <span className="mb-3 grid h-11 w-11 place-items-center rounded-xl bg-blue-500/10 text-blue-500"><Wand2 size={20} /></span>
            <h2 className="text-lg font-bold">Gerar cortes automaticamente</h2>
            <p className="mt-1 text-sm muted">A IA encontra os melhores momentos e cria vários cortes prontos a publicar. Escolha idioma, formato, qualidade e quantidade.</p>
            <span className="btn-primary mt-5 !text-xs">Continuar com cortes automáticos</span>
          </button>
          <button className="card card-hover p-6 text-left" onClick={() => setModo("editar")}>
            <span className="mb-3 grid h-11 w-11 place-items-center rounded-xl bg-cyan-500/10 text-cyan-500"><Sparkles size={20} /></span>
            <h2 className="text-lg font-bold">Editar com IA</h2>
            <p className="mt-1 text-sm muted">Diga o que quer mudar em linguagem natural. O assistente usa ferramentas open-source para aplicar formato, legendas, enquadramento e títulos.</p>
            <span className="btn-ghost mt-5 !text-xs">Abrir assistente de edição</span>
          </button>
        </div>
        <p className="mt-3 flex items-center justify-center gap-1.5 text-[11px] muted"><Clock size={12} className="shrink-0 text-amber-500" /> Os vídeos são apagados automaticamente 72 horas após a criação — descarregue os que quiser guardar.</p>
        </div>
      )}

      {modo === "editar" && (
        <div>
          <button className="btn-ghost mb-3 !text-xs" onClick={() => setModo("escolher")}>← Escolher outro modo</button>
          {data.clips.length === 0 ? (
            <div className="card p-6">
              <p className="text-sm muted">Ainda não há cortes para editar. Gere primeiro os cortes automáticos.</p>
              <button className="btn-primary mt-4 !text-xs" onClick={() => setModo("auto")}>Gerar cortes automáticos</button>
            </div>
          ) : (
            <AiEditor clipId={data.clips[0].id} clips={data.clips.map((c) => ({ id: c.id, title: c.title }))} onApplied={() => load().catch(() => {})} />
          )}
        </div>
      )}

      {modo === "edicao" && (
        <div>
          <button className="btn-ghost mb-3 !text-xs" onClick={() => setModo("escolher")}>← Voltar aos cortes</button>
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="card overflow-hidden lg:col-span-2">
              <div className="aspect-video bg-black">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/projects/${p.id}/thumbnail`} alt="Miniatura do vídeo" className="h-full w-full object-contain" />
              </div>
              <div className="p-4">
                <h3 className="font-bold">Edição profissional com IA</h3>
                <p className="mt-1 text-xs muted">
                  Cria um vídeo editado com os melhores momentos, legendas sincronizadas e elementos
                  contextuais na tela — versículos, citações, números e referências aparecem
                  automaticamente quando são mencionados na fala.
                </p>
                <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
                  <span className="badge bg-blue-500/10 text-blue-500">📖 Versículos</span>
                  <span className="badge bg-cyan-500/10 text-cyan-500">💬 Citações</span>
                  <span className="badge bg-emerald-500/10 text-emerald-500">📊 Números</span>
                  <span className="badge bg-violet-500/10 text-violet-500">✨ Transições</span>
                </div>
              </div>
            </div>
            <div className="card p-5">
              <h2 className="mb-4 flex items-center gap-2 text-lg font-bold"><Wand2 size={19} className="text-blue-500" /> Configurar edição</h2>
              <div className="space-y-4">
                <div>
                  <label className="label">Modo do vídeo</label>
                  <select className="input" value={modoEdicaoVideo} onChange={(e) => setModoEdicaoVideo(e.target.value as "completo" | "resumo")}>
                    <option value="completo">Vídeo completo editado</option>
                    <option value="resumo">Resumo com os melhores momentos</option>
                  </select>
                  <p className="mt-1 text-[11px] muted">
                    {modoEdicaoVideo === "completo"
                      ? "O vídeo inteiro com legendas e elementos contextuais."
                      : "Só os melhores momentos ligados por transições."}
                  </p>
                </div>
                <div>
                  <label className="label">Idioma das legendas</label>
                  <select className="input" value={lang} onChange={(e) => setLang(e.target.value)}>
                    {SUBTITLE_LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
                  </select>
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" className="accent-blue-500" checked={karaoke} onChange={(e) => setKaraoke(e.target.checked)} />
                  Legendas dinâmicas estilo karaoke
                </label>
                <button className="btn-primary w-full" onClick={gerarEdicao} disabled={busy}>
                  {busy ? <Spinner /> : <Wand2 size={16} />} Gerar vídeo editado
                </button>
                <p className="text-[11px] muted">
                  A IA transcreve a fala, deteta versículos e citações, e sobrepõe esses elementos
                  no vídeo com um acabamento profissional.
                </p>
                <p className="flex items-center gap-1.5 text-[11px] muted"><Clock size={12} className="shrink-0 text-amber-500" /> O vídeo editado fica disponível por 72 horas — depois é apagado automaticamente.</p>
              </div>
            </div>
          </div>
        </div>
      )}

      {(p.status === "ready" && data.moments.length === 0 && modo === "auto") && (
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="card overflow-hidden lg:col-span-2">
            <div className="aspect-video bg-black">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/api/projects/${p.id}/thumbnail`} alt="Miniatura do vídeo" className="h-full w-full object-contain" />
            </div>
            <div className="p-4 text-xs muted">Vídeo importado com sucesso. Configure a análise abaixo.</div>
          </div>
          <div className="card p-5">
            <h2 className="mb-4 flex items-center gap-2 text-lg font-bold"><Wand2 size={19} className="text-blue-500" /> Configurar geração</h2>
            <div className="space-y-4">
              <div><label className="label">Idioma das legendas</label>
                <select className="input" value={lang} onChange={(e) => setLang(e.target.value)}>
                  {SUBTITLE_LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
                </select>
              </div>
              <div><label className="label">Formato de exportação</label>
                <select className="input" value={format} onChange={(e) => setFormat(e.target.value)}>
                  {VIDEO_FORMATS.map((f) => {
                    const locked = features && (
                      (features.plan.id === "plan_free" && f.aspect !== "9:16") ||
                      (features.plan.id === "plan_creator" && f.aspect === "4:5")
                    );
                    return <option key={f.id} value={f.id} disabled={Boolean(locked)}>{f.label} — {f.aspect}{locked ? " (bloqueado)" : ""}</option>;
                  })}
                </select>
              </div>
              <div><label className="label">Quantidade de cortes: {maxClips}</label>
                <input type="range" min={1} max={12} value={maxClips} onChange={(e) => setMaxClips(Number(e.target.value))} className="w-full accent-blue-500" />
              </div>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={karaoke} onChange={(e) => setKaraoke(e.target.checked)} className="accent-blue-500" /> Legendas dinâmicas estilo karaoke</label>
              <div className="rounded-xl border p-3" style={{ borderColor: "var(--border)" }}>
                <label className="label flex items-center gap-1.5"><Focus size={13} /> Autofoco</label>
                <select className="input !py-2 !text-xs" value={autofocusMode} onChange={(e) => setAutofocusMode(e.target.value as typeof autofocusMode)}>
                  <option value="center">Centro</option>
                  <option value="manual" disabled={features?.autofocusLevel === "none"}>Foco manual</option>
                  <option value="model" disabled={!features || ["none", "basic"].includes(features.autofocusLevel)}>Rastreamento de rosto (modelo)</option>
                </select>
                {features && (
                  <label className="mt-2 flex items-center gap-2 text-xs">
                    <input type="checkbox" className="accent-blue-500" checked={groupFocus} disabled={features.autofocusLevel !== "group"}
                      onChange={(e) => setGroupFocus(e.target.checked)} />
                    Detecção de vários participantes {features.autofocusLevel !== "group" && "(plano Agência)"}
                  </label>
                )}
                {autofocusMode === "manual" && (
                  <div className="mt-2 space-y-2">
                    <label className="flex items-center gap-2 text-xs">X <input type="range" min={0} max={1} step={0.01} className="w-full accent-blue-500" value={manualFocus.x} onChange={(e) => setManualFocus({ ...manualFocus, x: Number(e.target.value) })} /></label>
                    <label className="flex items-center gap-2 text-xs">Y <input type="range" min={0} max={1} step={0.01} className="w-full accent-blue-500" value={manualFocus.y} onChange={(e) => setManualFocus({ ...manualFocus, y: Number(e.target.value) })} /></label>
                  </div>
                )}
              </div>
              <button className="btn-primary w-full" onClick={generate} disabled={busy}>{busy ? <Spinner /> : <Sparkles size={16} />} Gerar cortes com IA</button>
              <p className="text-[11px] muted">A análise combina transcrição, semântica, pausas e mudanças de cena. Os cortes nunca dividem uma frase.</p>
            </div>
          </div>
        </div>
      )}

      {(processing || editJob?.status === "running" || editJob?.status === "queued") && (
        <div className="card p-6" ref={processamentoRef}>
          <div className="mb-4 flex items-center gap-3">
            {(analyzeJob?.status === "failed" || editJob?.status === "failed") ? <RefreshCw size={20} className="text-rose-400" /> : <Loader2 size={20} className="animate-spin text-blue-500" />}
            <div><h2 className="font-bold">{editJob && ["queued","running"].includes(editJob.status) ? "A editar o seu vídeo com IA" : "A processar o seu vídeo"}</h2>
              <p className="text-xs muted">{stageMap[(editJob && ["queued","running"].includes(editJob.status) ? editJob.stage : analyzeJob?.stage) ?? ""] ?? (data.clips.some((c) => c.status === "rendering") ? "A renderizar cortes" : "A preparar a análise")}</p>
            </div>
            <div className="ml-auto text-right">
              <p className="text-sm font-bold text-blue-500">{progressoAtual}%</p>
              <p className="font-mono text-[11px] muted" aria-live="polite">
                ⏱ {fmt(decorrido)} decorrido{restante !== null ? ` · ~${fmt(restante)} restante` : " · a calcular…"}
              </p>
            </div>
          </div>
          <Progress value={progressoAtual} />
          <div className="mt-4 grid gap-2 text-[11px] muted sm:grid-cols-5">
            {(editJob && ["queued","running"].includes(editJob.status)
              ? ["Transcrição", "Elementos", "Legendas", "Renderização", "Finalizar"]
              : ["Análise", "Transcrição", "Detecção de momentos", "Tradução", "Renderização"]
            ).map((s, i) => (
              <div key={s} className={`rounded-lg border px-2 py-2 text-center ${(liveProgress ?? (editJob && ["queued","running"].includes(editJob.status) ? editJob.progress : analyzeJob?.progress) ?? 0) > i * 20 ? "border-blue-500/40 text-blue-500" : ""}`} style={{ borderColor: "var(--border)" }}>{s}</div>
            ))}
          </div>
          <p className="mt-3 text-xs muted">Pode sair desta página — o processamento continua em segundo plano e avisamos quando estiver pronto.</p>
          {(analyzeJob?.error || editJob?.error) && <div className="mt-4"><Alert tone="error">{(editJob && ["queued","running"].includes(editJob.status) ? editJob.error : analyzeJob?.error) ?? ""}</Alert></div>}
        </div>
      )}

      {data.moments.length > 0 && (
        <div className="card p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div><h2 className="text-lg font-bold">Momentos identificados pela IA</h2>
              <p className="mt-1 text-xs muted">Cada corte respeita as fronteiras das frases e inclui o motivo da selecção.</p></div>
            {tempoTotal !== null && <span className="badge bg-blue-500/10 text-blue-500">⏱ Processado em {fmt(tempoTotal)}</span>}
          </div>
          <div className="space-y-2">
            {data.moments.map((m) => (
              <div key={m.id} className="rounded-xl border p-4" style={{ borderColor: "var(--border)" }}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{m.title}</span>
                  <span className="badge bg-blue-500/10 text-blue-500">{fmt(m.start_sec)} – {fmt(m.end_sec)}</span>
                  <span className="badge bg-cyan-500/10 text-cyan-500">Relevância {(m.score * 100).toFixed(0)}%</span>
                  <span className="badge bg-violet-500/10 text-violet-500">{m.category}</span>
                  {m.emocao && m.emocao !== "neutro" && (
                    <span className="badge bg-rose-500/10 text-rose-500">Emoção: {m.emocao} · {Math.round((m.intensidade ?? 0) * 100)}%</span>
                  )}
                </div>
                <p className="mt-2 text-xs muted">{m.reason}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {data.clips.length > 0 && (
        <div ref={cortesRef}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold">Cortes gerados <span className="text-sm muted">({data.clips.length})</span></h2>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs muted">Créditos: <strong className="text-blue-500">{credits}</strong> · Corte gratuito: {freeUsed ? "usado" : "disponível"}</span>
              {selecionados.length > 0 && (
                <button className="btn-primary !px-3 !py-1.5 !text-xs" onClick={descarregarSelecionados} disabled={aDescarregar}>
                  {aDescarregar ? <Spinner /> : <PackageOpen size={13} />} Descarregar {selecionados.length} selecionado(s)
                </button>
              )}
            </div>
          </div>
          <p className="mb-3 text-xs muted">Clique na miniatura para reproduzir qualquer corte aqui na plataforma. Escolha os cortes que quer desbloquear e descarregar.</p>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.clips.map((c) => {
              const unlocked = Boolean(c.is_unlocked);
              const ready = c.status === "ready";
              const job = data.jobs.find((j) => j.type === "render" && (j.payload as { clipId?: string })?.clipId === c.id);
              return (
                <div key={c.id} className="card overflow-hidden">
                  <div className="relative aspect-[9/16] max-h-72 bg-slate-900">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/api/clips/${c.id}/thumbnail`} alt="" className="h-full w-full object-cover" />
                    {ready && (
                      <button className="absolute inset-0 grid place-items-center bg-black/25 transition hover:bg-black/10" onClick={() => setPlayerIndex(data.clips.findIndex((x) => x.id === c.id))} aria-label={`Reproduzir ${c.title}`}>
                        <span className="grid h-14 w-14 place-items-center rounded-full bg-white/90 text-slate-900 shadow-lg"><Play size={22} fill="currentColor" /></span>
                      </button>
                    )}
                    {!unlocked && <span className="pointer-events-none absolute bottom-2 left-2 badge bg-black/70 text-white"><Lock size={12} /> PRÉ-VISUALIZAÇÃO</span>}
                    {unlocked && <span className="pointer-events-none absolute left-2 top-2 badge bg-emerald-500/90 text-white"><Unlock size={12} /> {c.unlock_kind === "free" ? "GRÁTIS" : "DESBLOQUEADO"}</span>}
                    {!ready && <div className="absolute inset-0 grid place-items-center bg-black/60"><div className="text-center text-white"><Spinner size={22} /><p className="mt-2 text-xs">A renderizar… {job?.progress ?? 0}%</p></div></div>}
                  </div>
                  <div className="p-4">
                    {ready && (
                      <label className="mb-3 flex items-center gap-2 text-xs">
                        <input
                          type="checkbox" className="accent-blue-500"
                          checked={selecionados.includes(c.id)}
                          onChange={(e) => setSelecionados((s) => e.target.checked ? [...s, c.id] : s.filter((x) => x !== c.id))}
                        />
                        Selecionar para descarregar
                      </label>
                    )}
                    <h3 className="line-clamp-2 text-sm font-bold">{c.title}</h3>
                    <div className="mt-2 flex flex-wrap gap-2 text-[11px] muted">
                      <span className="flex items-center gap-1"><Clock size={12} /> {Math.round(c.duration)}s</span>
                      <span>{c.format}</span><span>{c.subtitle_lang}</span>
                    </div>
                    <div className="mt-4 flex flex-col gap-2">
                      {ready && unlocked && (
                        <a href={`/api/clips/${c.id}/download`} className="btn-primary w-full !py-2 !text-xs"><Download size={14} /> Descarregar</a>
                      )}
                      {ready && !unlocked && !freeUsed && (
                        <button onClick={() => unlock(c.id, "free")} className="btn-primary w-full !py-2 !text-xs"><Sparkles size={14} /> Escolher como corte grátis</button>
                      )}
                      {ready && !unlocked && (
                        <button onClick={() => unlock(c.id, "credit")} disabled={credits < 1} className="btn-ghost w-full !py-2 !text-xs"><Unlock size={14} /> Desbloquear com 1 crédito</button>
                      )}
                      {ready && <button onClick={() => setPlayerIndex(data.clips.findIndex((x) => x.id === c.id))} className="btn-ghost w-full !py-2 !text-xs"><Play size={14} /> Reproduzir aqui</button>}
                      <button onClick={() => setEditingClip(c.id)} className="btn-ghost w-full !py-2 !text-xs"><Pencil size={14} /> Editar legendas / enquadramento</button>
                      {!ready && job?.status === "failed" && <p className="text-xs text-rose-400">{job.error}</p>}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          {!freeUsed && <p className="mt-4 text-center text-xs muted">Escolha um corte para desbloquear gratuitamente — apenas uma vez por conta.</p>}
        </div>
      )}

      {editingClip && (
        <ClipEditor
          clipId={editingClip}
          onClose={() => setEditingClip(null)}
          onSaved={() => load().catch(() => {})}
        />
      )}

      {playerIndex !== null && data.clips[playerIndex] && (
        <ClipPlayer
          clips={data.clips.filter((c) => c.status === "ready").map((c) => ({ id: c.id, title: c.title, duration: c.duration, is_unlocked: c.is_unlocked }))}
          index={data.clips.filter((c) => c.status === "ready").findIndex((c) => c.id === data.clips[playerIndex].id)}
          onIndex={(i) => {
            const prontos = data.clips.filter((c) => c.status === "ready");
            setPlayerIndex(data.clips.findIndex((c) => c.id === prontos[i].id));
          }}
          onClose={() => setPlayerIndex(null)}
        />
      )}
    </div>
  );
}
