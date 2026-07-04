"use client";

import { useEffect } from "react";
import { setScoreEditorFocused } from "@/lib/scoreEditorFocus";

/** Tracks whether pointer/focus is inside the score editor for shortcut priority. */
export function useScoreEditorFocus() {
  useEffect(() => {
    const root = document.getElementById("notation-editor-root");
    if (!root) return;

    const onPointerDown = (event: PointerEvent) => {
      setScoreEditorFocused(root.contains(event.target as Node));
    };

    const onFocusIn = (event: FocusEvent) => {
      setScoreEditorFocused(root.contains(event.target as Node));
    };

    const onFocusOut = () => {
      requestAnimationFrame(() => {
        setScoreEditorFocused(root.contains(document.activeElement));
      });
    };

    root.addEventListener("pointerdown", onPointerDown);
    root.addEventListener("focusin", onFocusIn);
    root.addEventListener("focusout", onFocusOut);

    return () => {
      root.removeEventListener("pointerdown", onPointerDown);
      root.removeEventListener("focusin", onFocusIn);
      root.removeEventListener("focusout", onFocusOut);
      setScoreEditorFocused(false);
    };
  }, []);
}
