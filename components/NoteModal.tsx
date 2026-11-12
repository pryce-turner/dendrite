"use client";

import { useEffect, useState } from "react";
import type { FeedIdea } from "@/lib/types";
import { api } from "./api";
import { domainClasses, domainLabel } from "./domain";
import { XIcon } from "./icons";

interface NoteModalProps {
  noteId: string;
  onClose: () => void;
  onOpenNote: (noteId: string) => void;
}

interface NoteResponse {
  idea: FeedIdea;
}

export default function NoteModal({ noteId, onClose, onOpenNote }: NoteModalProps) {
  const [idea, setIdea] = useState<FeedIdea | null>(null);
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

  useEffect(() => {
    let cancelled = false;
    api<NoteResponse>(`/api/notes/${encodeURIComponent(noteId)}`)
      .then((data) => {
        if (!cancelled) setIdea(data.idea);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load note");
      });
    return () => {
      cancelled = true;
    };
  }, [noteId]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      <button type="button" aria-label="Close note" onClick={onClose} className="absolute inset-0 bg-stone-900/30 backdrop-blur-[2px]" />
      <div role="dialog" aria-modal="true" aria-label={idea?.title ?? "Note"} className="rise-in relative max-h-[88dvh] w-full max-w-[560px] overflow-y-auto rounded-t-3xl border border-[var(--line)] bg-[var(--paper)] p-5 shadow-2xl sm:rounded-3xl sm:p-6">
        <button type="button" onClick={onClose} className="absolute right-3.5 top-3.5 grid h-8 w-8 place-items-center rounded-full text-stone-400 transition hover:bg-white/70 hover:text-stone-700" aria-label="Close">
          <XIcon className="h-4 w-4" />
        </button>
        {error && <p className="py-6 text-center text-[13px] text-red-600">{error}</p>}
        {!idea && !error && (
          <div className="space-y-3 py-4">
            <div className="skeleton h-4 w-24 rounded-full" /><div className="skeleton h-7 w-3/4 rounded-lg" />
            <div className="skeleton h-3 w-full rounded-full" /><div className="skeleton h-3 w-5/6 rounded-full" />
            <div className="skeleton h-3 w-2/3 rounded-full" />
          </div>
        )}
        {idea && (
          <div className="pr-7">
            <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] ${domainClasses(idea.domain)}`}>{domainLabel(idea.domain)}</span>
            <h2 className="mt-2 font-serif text-[23px] font-semibold leading-tight tracking-tight text-stone-900">{idea.title}</h2>
            {idea.hook && <p className="mt-1.5 text-[13px] leading-relaxed text-stone-500">{idea.hook}</p>}
            {idea.keyPoints.length > 0 ? (
              <ul className="mt-4 space-y-2.5">
                {idea.keyPoints.map((point, index) => (
                  <li key={`modal-point-${index}`} className="prose-idea flex gap-2.5">
                    <span className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]/60" /><span>{point}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-4 rounded-xl border border-[var(--line)] bg-white/50 px-3.5 py-3 text-[12.5px] leading-relaxed text-stone-500">This is a concept hub: it connects ideas in the graph and is not a feed post.</p>
            )}
            {idea.deepDive && (
              <div className="mt-4 rounded-xl border border-[var(--accent)]/15 bg-[var(--accent)]/[0.045] px-3.5 py-3">
                <p className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--accent-ink)]/70">Deep dive</p>
                <p className="whitespace-pre-wrap font-serif text-[14.5px] leading-relaxed text-stone-700">{idea.deepDive}</p>
              </div>
            )}
            {idea.prerequisites.length > 0 && (
              <div className="mt-4">
                <p className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-stone-400">Builds on</p>
                <div className="flex flex-wrap gap-1.5">
                  {idea.prerequisites.map((link) => <button key={`modal-prereq-${link.id}`} type="button" className="chip" onClick={() => onOpenNote(link.id)}>{link.label}</button>)}
                </div>
              </div>
            )}
            {idea.related.length > 0 && (
              <div className="mt-4">
                <p className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-stone-400">Related concepts</p>
                <div className="flex flex-wrap gap-1.5">
                  {idea.related.map((link) => <button key={`modal-related-${link.id}`} type="button" className="chip" onClick={() => onOpenNote(link.id)}>{link.label}</button>)}
                </div>
              </div>
            )}
            {idea.sources.length > 0 && (
              <div className="mt-5 border-t border-[var(--line)] pt-3">
                <p className="mb-1 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-stone-400">Sources</p>
                {idea.sources.map((source) => (
                  <a key={source} href={source} target="_blank" rel="noreferrer noopener" className="block truncate text-[11.5px] text-stone-400 underline decoration-stone-300 underline-offset-2 hover:text-[var(--accent-ink)]">{source}</a>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
