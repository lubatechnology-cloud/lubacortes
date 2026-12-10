"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/client/api";
import { Alert, EmptyState, Spinner } from "@/components/ui";
import { Clock, Play, Wand2 } from "lucide-react";
import { ClipPlayer } from "@/components/clip-player";

type Edit = {
  id: string; title: string; duration: number | null; thumbnail_path: string | null;
  remote_path: string | null; detected_language: string | null; created_at: string;
};

export default function EditLibraryPage() {
  const [edits, setEdits] = useState<Edit[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [playerId, setPlayerId] = useState<string | null>(null);

  useEffect(() => {
    api<{ edits: Edit[] }>("/api/library/edits")
      .then((r) => setEdits(r.edits))
      .catch((e) => setError((e as Error).message))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="flex justify-center py-20"><Spinner size={28} /></div>;
  if (error) return <Alert tone="error">{error}</Alert>;

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">Biblioteca de edição</h1>
          <p className="text-sm muted">Os seus vídeos editados com IA — elementos contextuais e acabamento profissional.</p>
          <p className="mt-1 flex items-center gap-1.5 text-[11px] muted"><Clock size={12} className="shrink-0 text-amber-500" /> Os vídeos são apagados automaticamente 72 horas após a criação — descarregue os que quiser guardar.</p>
        </div>
        <Link href="/biblioteca" className="btn-ghost !text-xs">Ver biblioteca de cortes</Link>
      </div>

      {edits.length === 0 ? (
        <EmptyState
          title="Nenhum vídeo editado"
          description="Crie um vídeo editado com IA a partir de um projeto para o ver aqui."
          action={<Link href="/dashboard" className="btn-primary">Novo projeto</Link>}
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {edits.map((e) => (
            <div key={e.id} className="card overflow-hidden">
              <div className="relative aspect-video bg-gradient-to-br from-violet-900 to-blue-600">
                {e.thumbnail_path ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={`/api/projects/${e.id}/thumbnail`} alt="" className="h-full w-full object-cover" />
                ) : (
                  <div className="grid h-full place-items-center"><Wand2 size={40} className="text-white/40" /></div>
                )}
                <button className="absolute inset-0 grid place-items-center bg-black/25 transition hover:bg-black/10" onClick={() => setPlayerId(e.id)} aria-label={`Reproduzir ${e.title}`}>
                  <span className="grid h-12 w-12 place-items-center rounded-full bg-white/90 text-slate-900 shadow-lg"><Play size={18} fill="currentColor" /></span>
                </button>
                <span className="pointer-events-none absolute bottom-2 left-2 badge bg-black/60 text-white"><Wand2 size={12} /> EDIÇÃO IA</span>
              </div>
              <div className="p-4">
                <h3 className="line-clamp-2 text-sm font-bold">{e.title}</h3>
                <div className="mt-2 flex flex-wrap gap-2 text-[11px] muted">
                  {e.duration && <span className="flex items-center gap-1"><Clock size={12} /> {Math.round(e.duration)}s</span>}
                  {e.detected_language && <span>{e.detected_language}</span>}
                </div>
                <div className="mt-4 flex items-center justify-between">
                  <span className="text-[11px] muted">{new Date(e.created_at).toLocaleDateString("pt-AO")}</span>
                  <div className="flex gap-2">
                    <button onClick={() => setPlayerId(e.id)} className="btn-ghost !px-3 !py-1.5 !text-xs"><Play size={13} /> Ver</button>
                    <Link href={`/projecto/${e.id}`} className="btn-primary !px-3 !py-1.5 !text-xs">Abrir</Link>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {playerId && edits.some((e) => e.id === playerId) && (
        <ClipPlayer
          clips={edits.map((e) => ({
            id: e.id, title: e.title, duration: e.duration ?? 0, is_unlocked: 1,
            previewUrl: `/api/projects/${e.id}/edited-preview`,
            thumbnailUrl: `/api/projects/${e.id}/thumbnail`,
          }))}
          index={edits.findIndex((e) => e.id === playerId)}
          onIndex={(i) => setPlayerId(edits[i].id)}
          onClose={() => setPlayerId(null)}
        />
      )}
    </div>
  );
}
