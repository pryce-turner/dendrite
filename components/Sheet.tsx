"use client";

import { useEffect } from "react";
import { useDialog } from "./useDialog";

interface SheetProps {
  onClose: () => void;
  /** Accessible name for the backdrop's close action. */
  closeLabel: string;
  labelledBy?: string;
  label?: string;
  maxWidth?: string;
  /** Changing this scrolls the sheet back to the top (e.g. navigating notes). */
  scrollKey?: string;
  children: React.ReactNode;
}

/**
 * A bottom sheet on phones and a centred dialog from `sm` up. Content scrolls
 * inside the sheet without chaining to the page, and clears the home indicator.
 */
export default function Sheet({ onClose, closeLabel, labelledBy, label, maxWidth = "max-w-[560px]", scrollKey, children }: SheetProps) {
  const ref = useDialog<HTMLDivElement>(onClose);

  useScrollReset(ref, scrollKey);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <button type="button" tabIndex={-1} aria-label={closeLabel} onClick={onClose} className="absolute inset-0 bg-stone-900/30 backdrop-blur-[2px]" />
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-label={labelledBy ? undefined : label}
        className={`rise-in relative max-h-[88dvh] w-full ${maxWidth} overflow-y-auto overscroll-contain rounded-t-3xl border border-[var(--line)] bg-[var(--paper)] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl focus:outline-none sm:rounded-3xl sm:p-6`}
      >
        {children}
      </div>
    </div>
  );
}

function useScrollReset(ref: React.RefObject<HTMLElement | null>, key: string | undefined) {
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = 0;
  }, [ref, key]);
}
