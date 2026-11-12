"use client";

import { useState } from "react";
import type { FeedRelatedIdea } from "@/lib/types";
import { domainLabel } from "./domain";
import { postJson } from "./api";
import { RefreshIcon } from "./icons";

interface ExhaustedCardProps {
  domains: string[];
  weakest: FeedRelatedIdea[];
  onResurface: () => void;
  onOpenNote: (noteId: string) => void;
  onOpenSettings: () => void;
}

export default function ExhaustedCard({ domains, weakest, onResurface, onOpenNote, onOpenSettings }: ExhaustedCardProps) {
  const [loading, setLoading] = useState(false);
  const [refreshLoading, setRefreshLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function resurface() {
    setLoading(true);
    setError(null);
    try {
      const result = await postJson<{ resurfaced: FeedRelatedIdea[] }>("/api/feed/resurface", { limit: 5 });
      if (result.resurfaced.length === 0) {
        setMessage("Expand an idea first, then its weakest cards can come back around.");
        return;
      }
      onResurface();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not run reuptake");
    } finally {
      setLoading(false);
    }
  }

  async function refresh() {
    setRefreshLoading(true);
    setError(null);
    try {
      const result = await postJson<{ notes: number }>("/api/vault/reindex");
      setMessage(`Vault re-indexed · ${result.notes} notes found.`);
      onResurface();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not refresh the vault");
    } finally {
      setRefreshLoading(false);
    }
  }

  const domainText = domains.length > 0 ? domains.map(domainLabel).join(" + ") : "your vault";
  return (
    <section data-testid="exhausted-card" className="feed-card rounded-2xl px-5 py-7 text-center">
      <div className="mx-auto grid h-14 w-14 place-items-center rounded-full border border-[var(--accent)]/15 bg-[var(--accent)]/[0.06]">
        <svg viewBox="0 0 24 24" className="h-6 w-6 text-[var(--accent-ink)]" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
          <path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H11v14H6.5A2.5 2.5 0 0 0 4 21.5v-14Z" strokeLinejoin="round" />
          <path d="M20 7.5A2.5 2.5 0 0 0 17.5 5H13v14h4.5a2.5 2.5 0 0 1 2.5 2.5v-14Z" strokeLinejoin="round" />
        </svg>
      </div>
      <h2 className="mt-3 font-serif text-[21px] font-semibold tracking-tight text-stone-900">You&apos;ve seen everything</h2>
      <p className="mx-auto mt-1.5 max-w-[42ch] text-[13.5px] leading-relaxed text-stone-500">No unseen ideas remain in {domainText}. That is a good place to be. Run reuptake to bring your weakest ideas back, add fresh notes to the vault, or widen your domains.</p>
      {weakest.length > 0 && (
        <div className="mx-auto mt-4 flex max-w-[46ch] flex-wrap justify-center gap-1.5">
          {weakest.map((idea) => <button key={`weak-${idea.id}`} type="button" onClick={() => onOpenNote(idea.id)} className="chip">{domainLabel(idea.domain)} · {idea.title}</button>)}
        </div>
      )}
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
        <button type="button" onClick={resurface} disabled={loading} className="inline-flex h-9 items-center justify-center rounded-xl bg-[var(--accent)] px-3.5 text-[12.5px] font-semibold text-white shadow-sm transition hover:bg-[var(--accent-ink)] disabled:opacity-60">{loading ? "Running reuptake…" : "Reuptake weakest ideas"}</button>
        <button type="button" onClick={refresh} disabled={refreshLoading} className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--line)] bg-white/60 px-3 text-[12.5px] font-medium text-stone-600 transition hover:border-[var(--accent)]/40 hover:text-[var(--accent-ink)] disabled:opacity-60">
          <RefreshIcon className="h-3.5 w-3.5" />{refreshLoading ? "Refreshing…" : "Refresh vault"}
        </button>
        <button type="button" onClick={onOpenSettings} className="inline-flex h-9 items-center justify-center rounded-xl px-3 text-[12.5px] font-medium text-stone-500 transition hover:bg-white/70 hover:text-stone-800">Change domains</button>
      </div>
      {message && <p className="mt-3 text-[12px] text-[var(--accent-ink)]">{message}</p>}
      {error && <p className="mt-3 text-[12px] text-red-600">{error}</p>}
    </section>
  );
}
