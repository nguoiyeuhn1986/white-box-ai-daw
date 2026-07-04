"use client";

import { useEffect } from "react";
import { toggleComposerFocus } from "@/lib/composerFocusStore";

/** Toggle Focus Score Mode with F or F11 (IDE-style). */
export function useComposerFocusKeyboard() {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const isF11 = event.key === "F11";
      const isF =
        event.key.toLowerCase() === "f" &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !event.shiftKey;
      if (!isF11 && !isF) return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      toggleComposerFocus();
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
