"use client";

import { useEffect, useState } from "react";
import type { NoteView } from "@/lib/types";
import { api } from "./api";
import { domainClasses, domainLabel } from "./domain";
import { XIcon } from "./icons";
import Sheet from "./Sheet";
import { sourceLabel } from "./sources";

interface NoteModalProps {
  noteId: string;
  onClose: () => void;
  onOpenNote: (noteId: string) => void;
}

interface NoteResponse {
  note: NoteView;
}

/**
 * The sheet stays mounted while the reader follows links between notes, so
 * focus still returns to whatever opened it; only the body is keyed by note.
 */
export default function NoteModal({ noteId, onClose, onOpenNote }: NoteModalProps) {
  return (
    <Sheet onClose={onClose} closeLabel="Close note" labelledBy="note-title" scrollKey={noteId}>
      <button type="button" onClick={onClose} className="absolute right-3 top-3 grid h-10 w-10 place-items-center rounded-full text-stone-500 transition hover:bg-white/70 hover:text-stone-800" aria-label="Close">
        <XIcon className="h-4 w-4" />
      </button>
      <NoteBody key={noteId} noteId={noteId} onOpenNote={onOpenNote} />
    </Sheet>
  );
}

function NoteBody({ noteId, onOpenNote }: { noteId: string; onOpenNote: (noteId: string) => void }) {
  const [idea, setIdea] = useState<NoteView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api<NoteResponse>(`/api/notes/${encodeURIComponent(noteId)}`)
      .then((data) => {
        if (!cancelled) setIdea(data.note);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load note");
      });
    return () => {
      cancelled = true;
    };
  }, [noteId]);

  if (error) return <p id="note-title" className="py-6 text-center text-[13px] text-red-600">{error}</p>;

  if (!idea) {
    return (
      <div className="space-y-3 py-4" aria-busy="true">
        <span id="note-title" className="sr-only">Loading note</span>
        <div className="skeleton h-4 w-24 rounded-full" /><div className="skeleton h-7 w-3/4 rounded-lg" />
        <div className="skeleton h-3 w-full rounded-full" /><div className="skeleton h-3 w-5/6 rounded-full" />
        <div className="skeleton h-3 w-2/3 rounded-full" />
      </div>
    );
  }

  return (
    <div className="pr-8">
      <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] ${domainClasses(idea.domain)}`}>{domainLabel(idea.domain)}</span>
      <h2 id="note-title" className="mt-2 font-serif text-[23px] font-semibold leading-tight tracking-tight text-stone-900">{idea.title}</h2>
      {idea.hook && <p className="mt-1.5 text-[13px] leading-relaxed text-stone-500">{idea.hook}</p>}
      {idea.cards.length > 0 ? (
        <ol className="mt-4 space-y-2.5" data-testid="note-cards">
          {idea.cards.map((card) => (
            <li key={card.key} className="rounded-xl border border-[var(--line)] bg-white/55 px-3.5 py-3">
              <p className="font-serif text-[15.5px] font-semibold leading-snug text-stone-900">{card.front}</p>
              <p className="prose-idea mt-1 whitespace-pre-wrap">{card.back}</p>
            </li>
          ))}
        </ol>
      ) : (
        <p className="mt-4 rounded-xl border border-[var(--line)] bg-white/50 px-3.5 py-3 text-[12.5px] leading-relaxed text-stone-500">This is a concept hub: it connects ideas in the graph and has no cards of its own.</p>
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
            <a key={source} href={source} target="_blank" rel="noreferrer noopener" title={source} className="block truncate py-0.5 text-[12px] text-stone-500 underline decoration-stone-300 underline-offset-2 hover:text-[var(--accent-ink)]">{sourceLabel(source)}</a>
          ))}
        </div>
      )}
    </div>
  );
}
