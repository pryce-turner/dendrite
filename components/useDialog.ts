"use client";

import { useEffect, useRef, useState } from "react";

// Open dialogs, innermost last. Only the top one reacts to Escape, and the body
// scroll lock is released when the last one closes.
const stack: symbol[] = [];
let savedOverflow = "";

/**
 * Modal behaviour shared by every sheet: locks page scroll, closes on Escape,
 * moves focus into the dialog and hands it back to the opener on close.
 * Attach the returned ref to the dialog element (give it tabIndex={-1}), and
 * mark a field with data-autofocus to focus it instead of the dialog.
 */
export function useDialog<T extends HTMLElement>(onClose: () => void) {
  const ref = useRef<T | null>(null);
  const onCloseRef = useRef(onClose);
  // Captured during the first render, before focus moves into the dialog, so
  // closing hands focus back to the real opener.
  const [opener] = useState(() =>
    typeof document !== "undefined" && document.activeElement instanceof HTMLElement ? document.activeElement : null,
  );

  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const id = Symbol("dialog");
    if (stack.length === 0) {
      savedOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }
    stack.push(id);

    // Focus the field marked data-autofocus, else the dialog itself. (React's
    // autoFocus would run before this hook could record the opener.)
    const node = ref.current;
    const target = node?.querySelector<HTMLElement>("[data-autofocus]") ?? node;
    target?.focus({ preventScroll: true });

    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || stack[stack.length - 1] !== id) return;
      event.preventDefault();
      onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);

    return () => {
      window.removeEventListener("keydown", onKey);
      stack.splice(stack.indexOf(id), 1);
      if (stack.length === 0) document.body.style.overflow = savedOverflow;
      if (opener && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [opener]);

  return ref;
}
