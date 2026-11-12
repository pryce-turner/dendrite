"use client";

import { useRef, useState } from "react";
import type { FeedIdea, Stats } from "@/lib/types";
import { api } from "./api";
import { domainClasses, domainLabel } from "./domain";
import InterestComposer from "./InterestComposer";
import { CheckIcon, ChevronIcon, SparkIcon } from "./icons";

interface PostCardProps {
  idea: FeedIdea;
  expanded: boolean;
  onToggle: () => void;
  onOpenNote: (noteId: string) => void;
  onInterestSaved: (stats: Stats) => void;
}

export default function PostCard({ idea, expanded, onToggle, onOpenNote, onInterestSaved }: PostCardProps) {
  const [showDeepDive, setShowDeepDive] = useState(false);
  const [selectedText, setSelectedText] = useState("");
  const [savingHighlight, setSavingHighlight] = useState(false);
  const [cardOpen, setCardOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);

  function captureSelection() {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed) return;
    const root = contentRef.current;
    if (!root || !selection.anchorNode || !selection.focusNode) return;
    if (!root.contains(selection.anchorNode) || !root.contains(selection.focusNode)) return;
    const text = selection.toString().trim();
    if (text) setSelectedText(text.slice(0, 2000));
  }

  function onSelectionEnd() {
    window.setTimeout(captureSelection, 0);
  }

  async function saveHighlight() {
    if (!selectedText || savingHighlight) return;
    setSavingHighlight(true);
    setNotice(null);
    try {
      const result = await api<{ stats: Stats }>("/api/interests", {
        method: "POST",
        body: JSON.stringify({ kind: "highlight", noteId: idea.id, text: selectedText }),
      });
      onInterestSaved(result.stats);
      setSelectedText("");
      window.getSelection()?.removeAllRanges();
      setNotice("Highlight saved to the interest inbox.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not save the highlight");
    } finally {
      setSavingHighlight(false);
    }
  }

  return (
    <>
      <article className="feed-card overflow-hidden rounded-2xl" data-testid="idea-post" data-note-id={idea.id}>
        <button type="button" onClick={onToggle} aria-expanded={expanded} className="block w-full px-4 pb-3.5 pt-4 text-left sm:px-5">
          <span className="flex items-center gap-2">
            <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] ${domainClasses(idea.domain)}`}>{domainLabel(idea.domain)}</span>
            {idea.tags.slice(0, 2).map((tag) => <span key={tag} className="text-[11px] text-stone-400">#{tag}</span>)}
            <ChevronIcon className={`ml-auto h-4 w-4 shrink-0 text-stone-400 transition-transform duration-200 ${expanded ? "rotate-180" : ""}`} />
          </span>
          <span className="mt-2 block font-serif text-[19px] font-semibold leading-snug tracking-[-0.01em] text-stone-900">{idea.title}</span>
          {idea.hook && <span className="mt-1 block text-[13.5px] leading-relaxed text-stone-500">{idea.hook}</span>}
        </button>

        {expanded && (
          <div ref={contentRef} className="rise-in border-t border-[var(--line)] px-4 pb-4 pt-3.5 sm:px-5" onMouseUp={onSelectionEnd} onTouchEnd={onSelectionEnd}>
            <div className="prose-idea">
              <p className="mb-2 flex items-center gap-2 font-sans text-[10.5px] font-semibold uppercase tracking-[0.14em] text-stone-400">Key points</p>
              <ul className="space-y-2.5">
                {idea.keyPoints.map((point, index) => (
                  <li key={`${idea.id}-point-${index}`} className="flex gap-2.5">
                    <span className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]/60" />
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            </div>

            {idea.prerequisites.length > 0 && (
              <div className="mt-4">
                <p className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-stone-400">Builds on</p>
                <div className="flex flex-wrap gap-1.5">
                  {idea.prerequisites.map((link) => <button key={`prereq-${link.id}`} type="button" onClick={() => onOpenNote(link.id)} className="chip">{link.label}</button>)}
                </div>
              </div>
            )}

            {idea.related.length > 0 && (
              <div className="mt-4">
                <p className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-stone-400">Related concepts</p>
                <div className="flex flex-wrap gap-1.5">
                  {idea.related.map((link) => <button key={`related-${link.id}`} type="button" onClick={() => onOpenNote(link.id)} className="chip">{link.label}</button>)}
                </div>
              </div>
            )}

            {selectedText && (
              <div className="rise-in mt-4 rounded-xl border border-[var(--accent)]/20 bg-[var(--accent)]/[0.04] px-3 py-2.5">
                <p className="line-clamp-2 text-[12px] italic leading-relaxed text-stone-600">“{selectedText}”</p>
                <div className="mt-2 flex items-center gap-2">
                  <button type="button" onClick={saveHighlight} disabled={savingHighlight} className="inline-flex h-7 items-center rounded-lg bg-[var(--accent)] px-2.5 text-[11px] font-semibold text-white disabled:opacity-60">
                    {savingHighlight ? "Saving…" : "Save highlight"}
                  </button>
                  <button type="button" onClick={() => { setSelectedText(""); window.getSelection()?.removeAllRanges(); }} className="text-[11px] text-stone-400 hover:text-stone-700">Clear</button>
                </div>
              </div>
            )}

            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--line)] pt-3">
              <span className="inline-flex items-center gap-1 text-[11px] text-stone-400"><CheckIcon className="h-3 w-3" />{idea.seen ? "Seen · eligible for review" : "Added to your review queue"}</span>
              <div className="ml-auto flex items-center gap-1.5">
                <button type="button" onClick={() => setCardOpen(true)} className="inline-flex items-center gap-1 rounded-full border border-[var(--line)] bg-white/60 px-2.5 py-1 text-[11px] font-medium text-stone-600 transition hover:border-[var(--accent)]/40 hover:text-[var(--accent-ink)]">
                  Make card
                </button>
                {idea.deepDive && (
                  <button type="button" onClick={() => setShowDeepDive((value) => !value)} aria-expanded={showDeepDive} className="inline-flex items-center gap-1.5 rounded-full border border-[var(--line)] bg-white/60 px-2.5 py-1 text-[11px] font-medium text-stone-600 transition hover:border-[var(--accent)]/40 hover:text-[var(--accent-ink)]">
                    <SparkIcon className="h-3.5 w-3.5" />{showDeepDive ? "Hide deep dive" : "Go deeper"}
                  </button>
                )}
              </div>
            </div>

            {notice && <p className="mt-2 rounded-lg bg-[var(--accent)]/[0.06] px-3 py-2 text-[11.5px] text-[var(--accent-ink)]">{notice}</p>}

            {showDeepDive && idea.deepDive && (
              <div className="rise-in mt-3 rounded-xl border border-[var(--accent)]/15 bg-[var(--accent)]/[0.045] px-3.5 py-3">
                <div className="mb-1.5 flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--accent-ink)]/70">
                  <SparkIcon className="h-3 w-3" />Deep dive
                </div>
                <p className="whitespace-pre-wrap font-serif text-[14.5px] leading-relaxed text-stone-700">{idea.deepDive}</p>
              </div>
            )}

            {idea.sources.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1">
                {idea.sources.slice(0, 3).map((source) => (
                  <a key={source} href={source} target="_blank" rel="noreferrer noopener" className="truncate text-[11px] text-stone-400 underline decoration-stone-300 underline-offset-2 hover:text-[var(--accent-ink)]">Source</a>
                ))}
              </div>
            )}
          </div>
        )}
      </article>

      {cardOpen && <InterestComposer idea={idea} onClose={() => setCardOpen(false)} onSaved={onInterestSaved} />}
    </>
  );
}
