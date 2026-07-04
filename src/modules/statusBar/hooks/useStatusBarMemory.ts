"use client";

import { useEffect, useState } from "react";
import {
  readBrowserMemoryMetrics,
  STATUS_BAR_MEMORY_UNAVAILABLE,
  type StatusBarMemoryMetrics,
} from "@/lib/statusBar";

/** Client-only memory metrics; SSR and first paint stay unavailable to avoid hydration mismatch. */
export function useStatusBarMemory(): StatusBarMemoryMetrics {
  const [memory, setMemory] = useState<StatusBarMemoryMetrics>(
    STATUS_BAR_MEMORY_UNAVAILABLE
  );

  useEffect(() => {
    const refresh = () => {
      const next = readBrowserMemoryMetrics();
      setMemory((prev) =>
        prev.value === next.value && prev.available === next.available
          ? prev
          : next
      );
    };

    refresh();
    const id = window.setInterval(refresh, 4000);
    return () => window.clearInterval(id);
  }, []);

  return memory;
}
