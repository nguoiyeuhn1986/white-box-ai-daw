"use client";

import { useEffect } from "react";
import { useMusicStore } from "@/store/useMusicStore";

/** Toggle Form Timeline with T (when not typing in a field). */
export function useFormTimelineKeyboard() {
  const toggleFormTimeline = useMusicStore((s) => s.toggleFormTimeline);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "t" || event.ctrlKey || event.metaKey || event.altKey) {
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
      toggleFormTimeline();
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleFormTimeline]);
}
