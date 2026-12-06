"use client";

import { useEffect, useRef, useState } from "react";
import type { Stats } from "@/lib/types";
import { api } from "./api";

const MAX_HIGHLIGHT = 2000;
const SETTLE_MS = 250;

export interface HighlightController {
  contentRef: React.RefObject<HTMLDivElement | null>;
  selectedText: string;
  saving: boolean;
  notice: string | null;
  save: () => void;
  clear: () => void;
}

/**
 * Text-selection highlighting for a single note. Put `contentRef` on the
 * element whose text is selectable, then render `HighlightBar` and
 * `HighlightNotice`. Selections are picked up from `selectionchange`, which
 * (unlike touchend) also fires when a phone user drags the selection handles.
 * A collapsed selection keeps the captured text, since tapping "Save
 * highlight" itself clears the selection.
 */
export function useHighlight(
  noteId: string | undefined,
  onSaved: (stats: Stats) => void,
  active = true,
): HighlightController {
  const contentRef = useRef<HTMLDivElement | null>(null);
  const [selectedText, setSelectedText] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!active) return;
    let timer = 0;
    const capture = () => {
      const selection = window.getSelection();
      const root = contentRef.current;
      if (!selection || selection.isCollapsed || !root) return;
      if (!selection.anchorNode || !selection.focusNode) return;
      if (!root.contains(selection.anchorNode) || !root.contains(selection.focusNode)) return;
      const text = selection.toString().trim();
      if (text) setSelectedText(text.slice(0, MAX_HIGHLIGHT));
    };
    const onChange = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(capture, SETTLE_MS);
    };
    document.addEventListener("selectionchange", onChange);
    return () => {
      document.removeEventListener("selectionchange", onChange);
      window.clearTimeout(timer);
    };
  }, [active]);

  function clear() {
    setSelectedText("");
    const selection = window.getSelection();
    const root = contentRef.current;
    // Only drop a selection that belongs to this note, not one elsewhere on the page.
    if (selection && root && selection.anchorNode && root.contains(selection.anchorNode)) selection.removeAllRanges();
  }

  async function save() {
    if (!selectedText || !noteId || saving) return;
    setSaving(true);
    setNotice(null);
    try {
      const result = await api<{ stats: Stats }>("/api/interests", {
        method: "POST",
        body: JSON.stringify({ kind: "highlight", noteId, text: selectedText }),
      });
      onSaved(result.stats);
      clear();
      setNotice("Highlight saved. Hermes turns it into a flash card on its Sunday run.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not save the highlight");
    } finally {
      setSaving(false);
    }
  }

  return { contentRef, selectedText, saving, notice, save, clear };
}

export function HighlightBar({
  text,
  saving,
  onSave,
  onClear,
}: {
  text: string;
  saving: boolean;
  onSave: () => void;
  onClear: () => void;
}) {
  if (!text) return null;
  return (
    <div className="rise-in mt-4 rounded-xl border border-[var(--accent)]/20 bg-[var(--accent)]/[0.04] px-3 py-2.5">
      <p className="line-clamp-2 text-[12px] italic leading-relaxed text-stone-600">“{text}”</p>
      <div className="mt-2 flex items-center gap-2">
        <button type="button" onClick={onSave} disabled={saving} className="inline-flex h-9 items-center rounded-lg bg-[var(--accent)] px-3 text-[12px] font-semibold text-white disabled:opacity-60">
          {saving ? "Saving…" : "Save highlight"}
        </button>
        <button type="button" onClick={onClear} className="h-9 rounded-lg px-2 text-[12px] text-stone-500 hover:text-stone-800">Clear</button>
      </div>
    </div>
  );
}

export function HighlightNotice({ notice }: { notice: string | null }) {
  return (
    <div aria-live="polite">
      {notice && <p className="mt-2 rounded-lg bg-[var(--accent)]/[0.06] px-3 py-2 text-[11.5px] text-[var(--accent-ink)]">{notice}</p>}
    </div>
  );
}
