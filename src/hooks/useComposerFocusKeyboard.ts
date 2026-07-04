"use client";

import { useEffect } from "react";
import { toggleComposerFocus } from "@/lib/composerFocusStore";

/** Toggle Focus Score Mode with F11 (IDE-style fullscreen). F is handled by useWorkspacePanelKeyboard. */
export function useComposerFocusKeyboard() {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "F11") return;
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
