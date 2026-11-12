"use client";

import { useEffect, useState } from "react";
import type { InterestRecord, Stats } from "@/lib/types";
import { api } from "./api";
import { domainLabel } from "./domain";
import { InboxIcon, XIcon } from "./icons";

interface InterestsPanelProps {
  onClose: () => void;
  onStats: (stats: Stats) => void;
}

interface InterestsResponse {
  items: InterestRecord[];
  unsent: number;
}

interface SendResponse {
  count: number;
  file: string;
  stats: Stats;
}

export default function InterestsPanel({ onClose, onStats }: InterestsPanelProps) {
  const [items, setItems] = useState<InterestRecord[]>([]);
  const [unsent, setUnsent] = useState(0);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  async function load() {
    try {
      const data = await api<InterestsResponse>("/api/interests");
      setItems(data.items);
      setUnsent(data.unsent);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load interests");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function send() {
    setSending(true);
    setError(null);
    setMessage(null);
    try {
      const data = await api<SendResponse>("/api/interests/send", { method: "POST" });
      onStats(data.stats);
      setMessage(`Sent ${data.count} signal${data.count === 1 ? "" : "s"} to data/${data.file}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not hand off interests");
    } finally {
      setSending(false);
    }
  }

  async function remove(id: string) {
    setError(null);
    try {
      const data = await api<{ stats: Stats }>(`/api/interests/${encodeURIComponent(id)}`, { method: "DELETE" });
      onStats(data.stats);
      setItems((current) => {
        const next = current.filter((item) => item.id !== id);
        setUnsent(next.filter((item) => !item.sentAt).length);
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove interest");
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      <button type="button" aria-label="Close interests" onClick={onClose} className="absolute inset-0 bg-stone-900/25 backdrop-blur-[2px]" />
      <div role="dialog" aria-modal="true" aria-labelledby="interests-title" className="rise-in relative max-h-[88dvh] w-full max-w-[560px] overflow-y-auto rounded-t-3xl border border-[var(--line)] bg-[var(--paper)] p-5 shadow-2xl sm:rounded-3xl sm:p-6">
        <div className="flex items-start gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--accent)]/10 text-[var(--accent-ink)]">
            <InboxIcon className="h-[18px] w-[18px]" />
          </span>
          <div>
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-stone-400">Interest inbox</p>
            <h2 id="interests-title" className="mt-0.5 font-serif text-[22px] font-semibold tracking-tight text-stone-900">Seed the dream</h2>
            <p className="mt-1 text-[12px] leading-relaxed text-stone-500">
              Highlights and cards stay here until you hand them to Hermes. Sending writes a markdown digest under <code>data/handoff/</code>.
            </p>
          </div>
          <button type="button" onClick={onClose} className="ml-auto grid h-8 w-8 place-items-center rounded-full text-stone-400 transition hover:bg-white/70 hover:text-stone-700" aria-label="Close">
            <XIcon className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 flex items-center gap-2">
          <span className="text-[12px] font-medium text-stone-600">{unsent} waiting</span>
          <button type="button" onClick={send} disabled={sending || unsent === 0} className="ml-auto inline-flex h-9 items-center justify-center rounded-xl bg-[var(--accent)] px-3.5 text-[12.5px] font-semibold text-white shadow-sm transition hover:bg-[var(--accent-ink)] disabled:opacity-45">
            {sending ? "Sending…" : "Send to Hermes"}
          </button>
        </div>

        {message && <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-[12px] text-emerald-800">{message}</p>}
        {error && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-[12px] text-red-700">{error}</p>}

        <div className="mt-4 space-y-2.5">
          {loading && <div className="skeleton h-20 rounded-xl" />}
          {!loading && items.length === 0 && (
            <div className="rounded-xl border border-dashed border-[var(--line)] px-4 py-8 text-center">
              <p className="text-[13px] text-stone-500">Nothing captured yet.</p>
              <p className="mt-1 text-[11.5px] text-stone-400">Select text in an open idea to save a highlight, or use “Make card”.</p>
            </div>
          )}
          {items.map((item) => (
            <article key={item.id} className={`rounded-xl border px-3.5 py-3 ${item.sentAt ? "border-[var(--line)] bg-white/35" : "border-[var(--line)] bg-white/70"}`}>
              <div className="flex items-center gap-2">
                <span className="rounded-full border border-[var(--line)] bg-white/70 px-2 py-0.5 text-[9.5px] font-semibold uppercase tracking-[0.1em] text-stone-500">
                  {item.kind === "highlight" ? "Highlight" : "Card"}
                </span>
                <span className="truncate text-[11px] text-stone-400">{item.noteTitle} · {domainLabel(item.domain)}</span>
                {item.sentAt && <span className="ml-auto shrink-0 text-[10px] font-medium text-emerald-700">Sent</span>}
                <button type="button" onClick={() => void remove(item.id)} className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-stone-300 transition hover:bg-red-50 hover:text-red-500 ${item.sentAt ? "" : "ml-auto"}`} aria-label="Remove interest">
                  <XIcon className="h-3 w-3" />
                </button>
              </div>
              {item.title && <h3 className="mt-1.5 font-serif text-[15.5px] font-semibold text-stone-900">{item.title}</h3>}
              <p className={`mt-1 whitespace-pre-wrap text-[12.5px] leading-relaxed ${item.kind === "highlight" ? "border-l-2 border-[var(--accent)]/30 pl-2.5 italic text-stone-600" : "text-stone-600"}`}>
                {item.text}
              </p>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}
