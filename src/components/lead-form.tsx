"use client";

import { useState } from "react";
import { ArrowRight, Check } from "lucide-react";
import { post } from "@/lib/client/api";
import { Alert, Spinner } from "@/components/ui";

const INTERESSES = [
  "CRIADOR — 3.500 Kz/mês",
  "PROFISSIONAL — 7.500 Kz/mês",
  "AGÊNCIA — 17.500 Kz/mês",
  "Pacotes de minutos",
  "Ainda não sei, quero orientação",
];

export function LeadForm() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [feito, setFeito] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const dados = Object.fromEntries(new FormData(form).entries());
    setError("");
    setLoading(true);
    try {
      await post("/api/leads", dados);
      form.reset();
      setFeito(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  if (feito) {
    return (
      <div className="flex flex-col items-center gap-3 py-6 text-center">
        <span className="grid h-12 w-12 place-items-center rounded-full bg-emerald-500/15 text-emerald-400"><Check size={24} /></span>
        <p className="text-lg font-bold">Pedido recebido.</p>
        <p className="max-w-md text-sm muted">Vamos falar consigo pelo WhatsApp indicado. Se preferir, comece já pelo corte gratuito.</p>
        <button className="btn-ghost !text-xs" onClick={() => setFeito(false)}>Enviar outro pedido</button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
      <input name="nome" className="input" placeholder="O seu nome" required minLength={2} maxLength={80} />
      <input name="contacto" className="input" placeholder="WhatsApp (ex.: 244 9XX XXX XXX)" required minLength={6} maxLength={40} />
      <select name="interesse" className="input sm:col-span-2" defaultValue={INTERESSES[INTERESSES.length - 1]}>
        {INTERESSES.map((i) => <option key={i} value={i}>{i}</option>)}
      </select>
      <textarea name="mensagem" className="input sm:col-span-2" rows={3} maxLength={500} placeholder="Conte-nos que tipo de vídeos produz (opcional)" />
      <input name="empresa" className="hidden" tabIndex={-1} autoComplete="off" aria-hidden="true" />
      <div className="sm:col-span-2">
        <button className="btn-primary w-full !px-6" disabled={loading}>
          {loading ? <Spinner /> : null}
          Quero ser contactado
          {!loading && <ArrowRight size={16} />}
        </button>
      </div>
      {error && <div className="sm:col-span-2"><Alert tone="error">{error}</Alert></div>}
      <p className="text-[11px] muted sm:col-span-2">Usamos o contacto apenas para responder ao seu pedido. Sem spam.</p>
    </form>
  );
}
