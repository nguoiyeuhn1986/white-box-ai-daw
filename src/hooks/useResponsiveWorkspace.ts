"use client";

import { useEffect } from "react";
import {
  getWorkspaceViewSnapshot,
  setWorkspaceView,
} from "@/lib/workspaceViewStore";

const NARROW_BREAKPOINT = 1200;

/** Prefer Compose mode on narrow screens — split layouts are no longer used. */
export function useResponsiveWorkspace() {
  useEffect(() => {
    const apply = () => {
      if (window.innerWidth < NARROW_BREAKPOINT) {
        const view = getWorkspaceViewSnapshot();
        if (view === "orchestration") {
          setWorkspaceView("compose");
        }
      }
    };

    apply();
    window.addEventListener("resize", apply);
    return () => window.removeEventListener("resize", apply);
  }, []);
}
