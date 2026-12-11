"use client";

import { useState } from "react";
import type { FeedIdea, Stats } from "@/lib/types";
import { api } from "./api";
import { XIcon } from "./icons";
import Sheet from "./Sheet";

interface InterestComposerProps {
  idea: FeedIdea;
  onClose: () => void;
  onSaved: (stats: Stats) => void;
}

// 16px on phones: iOS Safari zooms the page when focusing anything smaller.
const FIELD = "mt-1 w-full rounded-xl border border-[var(--line)] bg-white/70 px-3 py-2.5 text-base text-stone-800 outline-none transition focus:border-[var(--accent)]/50 sm:text-[14px]";

export default function InterestComposer({ idea, onClose, onSaved }: InterestComposerProps) {
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(event?: React.FormEvent) {
    event?.preventDefault();
    if (!title.trim() || saving) {
      if (!title.trim()) setError("Give the card a short title.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const result = await api<{ stats: Stats }>("/api/interests", {
        method: "POST",
        body: JSON.stringify({
          kind: "card",
          noteId: idea.noteId,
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
    <Sheet onClose={onClose} closeLabel="Close card composer" labelledBy="card-title" maxWidth="max-w-[520px]">
      <form onSubmit={save}>
        <div className="flex items-start gap-3">
          <div>
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-stone-500">Interest card</p>
            <h2 id="card-title" className="mt-0.5 font-serif text-[21px] font-semibold tracking-tight text-stone-900">What caught your attention?</h2>
            <p className="mt-1 text-[12px] leading-relaxed text-stone-500">
              Linked to <span className="font-medium text-stone-700">{idea.noteTitle}</span>. Cards are sent to the nightly Hermes review, not to the vault.
            </p>
          </div>
          <button type="button" onClick={onClose} className="-mr-2 -mt-1 ml-auto grid h-10 w-10 shrink-0 place-items-center rounded-full text-stone-500 transition hover:bg-white/70 hover:text-stone-800" aria-label="Close">
            <XIcon className="h-4 w-4" />
          </button>
        </div>

        <label className="mt-4 block">
          <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-stone-500">Title</span>
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={200}
            data-autofocus
            enterKeyHint="next"
            placeholder="e.g. Entropy and market disorder"
            className={FIELD}
          />
        </label>

        <label className="mt-3 block">
          <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-stone-500">Notes / why it matters</span>
          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            maxLength={4000}
            rows={5}
            placeholder="A thought, question, or connection you want Hermes to explore."
            className={`${FIELD} resize-y leading-relaxed`}
          />
        </label>

        {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-[12px] text-red-700">{error}</p>}

        <div className="mt-4 flex items-center justify-end gap-2 border-t border-[var(--line)] pt-4">
          <button type="button" onClick={onClose} className="h-10 rounded-xl px-3 text-[13px] font-medium text-stone-500 transition hover:bg-white/70 hover:text-stone-800">Cancel</button>
          <button type="submit" disabled={saving || !title.trim()} className="inline-flex h-10 items-center justify-center rounded-xl bg-[var(--accent)] px-4 text-[13px] font-semibold text-white shadow-sm transition hover:bg-[var(--accent-ink)] disabled:opacity-60">
            {saving ? "Saving…" : "Save card"}
          </button>
        </div>
      </form>
    </Sheet>
  );
}
