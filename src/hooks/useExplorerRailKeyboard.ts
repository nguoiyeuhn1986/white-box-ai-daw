"use client";

import { useEffect } from "react";
import { useMusicStore } from "@/store/useMusicStore";

/** Toggle Project Explorer rail with E (when not typing in a field). */
export function useExplorerRailKeyboard() {
  const toggleExplorerRail = useMusicStore((s) => s.toggleExplorerRail);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "e" || event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      toggleExplorerRail();
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleExplorerRail]);
}
