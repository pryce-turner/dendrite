"use client";

import { useCallback, useEffect, useState } from "react";
import type { InterestRecord, Stats } from "@/lib/types";
import { api } from "./api";
import { domainLabel } from "./domain";
import { InboxIcon, XIcon } from "./icons";
import Sheet from "./Sheet";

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
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [removing, setRemoving] = useState<Set<string>>(new Set());
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const unsent = items.filter((item) => !item.sentAt).length;

  const load = useCallback(async () => {
    try {
      const data = await api<InterestsResponse>("/api/interests");
      setItems(data.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load interests");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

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
    if (removing.has(id)) return;
    setError(null);
    setRemoving((current) => new Set(current).add(id));
    try {
      const data = await api<{ stats: Stats }>(`/api/interests/${encodeURIComponent(id)}`, { method: "DELETE" });
      onStats(data.stats);
      setItems((current) => current.filter((item) => item.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove interest");
    } finally {
      setRemoving((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
    }
  }

  return (
    <Sheet onClose={onClose} closeLabel="Close interests" labelledBy="interests-title">
      <div className="flex items-start gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--accent)]/10 text-[var(--accent-ink)]">
          <InboxIcon className="h-[18px] w-[18px]" />
        </span>
        <div className="min-w-0">
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-stone-500">Interest inbox</p>
          <h2 id="interests-title" className="mt-0.5 font-serif text-[22px] font-semibold tracking-tight text-stone-900">Seed the dream</h2>
          <p className="mt-1 text-[12px] leading-relaxed text-stone-500">
            Highlights become flash cards on Hermes&apos;s Sunday run, sent or not. Cards and Go shallower signals stay here until you hand them to Hermes; sending writes a markdown digest under <code>data/handoff/</code>.
          </p>
        </div>
        <button type="button" onClick={onClose} className="-mr-2 -mt-1 ml-auto grid h-10 w-10 shrink-0 place-items-center rounded-full text-stone-500 transition hover:bg-white/70 hover:text-stone-800" aria-label="Close">
          <XIcon className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-4 flex items-center gap-2">
        <span className="text-[12px] font-medium text-stone-600">{unsent} waiting</span>
        <button type="button" onClick={send} disabled={sending || unsent === 0} className="ml-auto inline-flex h-10 items-center justify-center rounded-xl bg-[var(--accent)] px-3.5 text-[13px] font-semibold text-white shadow-sm transition hover:bg-[var(--accent-ink)] disabled:opacity-45">
          {sending ? "Sending…" : "Send to Hermes"}
        </button>
      </div>

      <div aria-live="polite">
        {message && <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-[12px] text-emerald-800">{message}</p>}
        {error && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-[12px] text-red-700">{error}</p>}
      </div>

      <div className="mt-4 space-y-2.5">
        {loading && <div className="skeleton h-20 rounded-xl" />}
        {!loading && items.length === 0 && (
          <div className="rounded-xl border border-dashed border-[var(--line)] px-4 py-8 text-center">
            <p className="text-[13px] text-stone-500">Nothing captured yet.</p>
            <p className="mt-1 text-[11.5px] text-stone-500">Select text in an open idea to save a highlight, use “Make card”, or tap “Go shallower”.</p>
          </div>
        )}
        {items.map((item) => (
          <article key={item.id} className={`rounded-xl border border-[var(--line)] px-3.5 py-3 ${item.sentAt ? "bg-white/35" : "bg-white/70"}`}>
            <div className="flex items-center gap-2">
              <span className="shrink-0 rounded-full border border-[var(--line)] bg-white/70 px-2 py-0.5 text-[9.5px] font-semibold uppercase tracking-[0.1em] text-stone-500">
                {item.kind === "highlight" ? "Highlight" : item.kind === "shallower" ? "Go shallower" : "Card"}
              </span>
              <span className="min-w-0 truncate text-[11px] text-stone-500">{item.noteTitle} · {domainLabel(item.domain)}</span>
              {item.sentAt && <span className="ml-auto shrink-0 text-[10px] font-medium text-emerald-700">Sent</span>}
              <button
                type="button"
                onClick={() => void remove(item.id)}
                disabled={removing.has(item.id)}
                className={`-my-2 -mr-2 grid h-9 w-9 shrink-0 place-items-center rounded-full text-stone-400 transition hover:bg-red-50 hover:text-red-500 disabled:opacity-40 ${item.sentAt ? "" : "ml-auto"}`}
                aria-label={`Remove ${item.kind} from ${item.noteTitle}`}
              >
                <XIcon className="h-3.5 w-3.5" />
              </button>
            </div>
            {item.title && <h3 className="mt-1.5 font-serif text-[15.5px] font-semibold text-stone-900">{item.title}</h3>}
            <p className={`mt-1 whitespace-pre-wrap break-words text-[12.5px] leading-relaxed ${item.kind === "highlight" ? "border-l-2 border-[var(--accent)]/30 pl-2.5 italic text-stone-600" : "text-stone-600"}`}>
              {item.text}
            </p>
            {item.kind === "highlight" && (
              <p className={`mt-1.5 text-[11px] ${item.cardConcept ? "font-medium text-emerald-700" : "text-stone-400"}`}>
                {item.cardConcept ? `Flash card: ${item.cardConcept}` : "Becomes a flash card on Hermes's Sunday run"}
              </p>
            )}
          </article>
        ))}
      </div>
    </Sheet>
  );
}
