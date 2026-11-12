"use client";

import { useEffect, useState } from "react";
import type { FeedIdea, Stats } from "@/lib/types";
import { api } from "./api";
import { XIcon } from "./icons";

interface InterestComposerProps {
  idea: FeedIdea;
  onClose: () => void;
  onSaved: (stats: Stats) => void;
}

export default function InterestComposer({ idea, onClose, onSaved }: InterestComposerProps) {
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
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

  async function save() {
    if (!title.trim()) {
      setError("Give the card a short title.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const result = await api<{ stats: Stats }>("/api/interests", {
        method: "POST",
        body: JSON.stringify({
          kind: "card",
          noteId: idea.id,
          title: title.trim(),
          text: text.trim() || title.trim(),
        }),
      });
      onSaved(result.stats);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the card");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      <button type="button" aria-label="Close card composer" onClick={onClose} className="absolute inset-0 bg-stone-900/30 backdrop-blur-[2px]" />
      <div role="dialog" aria-modal="true" aria-labelledby="card-title" className="rise-in relative w-full max-w-[520px] rounded-t-3xl border border-[var(--line)] bg-[var(--paper)] p-5 shadow-2xl sm:rounded-3xl sm:p-6">
        <div className="flex items-start gap-3">
          <div>
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-stone-400">Interest card</p>
            <h2 id="card-title" className="mt-0.5 font-serif text-[21px] font-semibold tracking-tight text-stone-900">What caught your attention?</h2>
            <p className="mt-1 text-[12px] leading-relaxed text-stone-500">
              Linked to <span className="font-medium text-stone-700">{idea.title}</span>. Cards are sent to the nightly Hermes review, not to the vault.
            </p>
          </div>
          <button type="button" onClick={onClose} className="ml-auto grid h-8 w-8 place-items-center rounded-full text-stone-400 transition hover:bg-white/70 hover:text-stone-700" aria-label="Close">
            <XIcon className="h-4 w-4" />
          </button>
        </div>

        <label className="mt-4 block">
          <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-stone-400">Title</span>
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={200}
            autoFocus
            placeholder="e.g. Entropy and market disorder"
            className="mt-1 w-full rounded-xl border border-[var(--line)] bg-white/70 px-3 py-2.5 text-[14px] text-stone-800 outline-none transition focus:border-[var(--accent)]/50"
          />
        </label>

        <label className="mt-3 block">
          <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-stone-400">Notes / why it matters</span>
          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            maxLength={4000}
            rows={5}
            placeholder="A thought, question, or connection you want Hermes to explore."
            className="mt-1 w-full resize-y rounded-xl border border-[var(--line)] bg-white/70 px-3 py-2.5 text-[13.5px] leading-relaxed text-stone-800 outline-none transition focus:border-[var(--accent)]/50"
          />
        </label>

        {error && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-[12px] text-red-700">{error}</p>}

        <div className="mt-4 flex items-center justify-end gap-2 border-t border-[var(--line)] pt-4">
          <button type="button" onClick={onClose} className="h-9 rounded-xl px-3 text-[12.5px] font-medium text-stone-500 transition hover:bg-white/70 hover:text-stone-800">Cancel</button>
          <button type="button" onClick={save} disabled={saving || !title.trim()} className="inline-flex h-9 items-center justify-center rounded-xl bg-[var(--accent)] px-4 text-[12.5px] font-semibold text-white shadow-sm transition hover:bg-[var(--accent-ink)] disabled:opacity-60">
            {saving ? "Saving…" : "Save card"}
          </button>
        </div>
      </div>
    </div>
  );
}
