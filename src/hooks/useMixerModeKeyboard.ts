"use client";

import { useEffect } from "react";
import { useMusicStore } from "@/store/useMusicStore";

/** Toggle Mixer Mode with M (when not typing in a field). */
export function useMixerModeKeyboard() {
  const toggleMixerMode = useMusicStore((s) => s.toggleMixerMode);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "m" || event.ctrlKey || event.metaKey || event.altKey) {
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
      toggleMixerMode();
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleMixerMode]);
}
