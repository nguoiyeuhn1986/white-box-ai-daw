"use client";

import { useEffect } from "react";
import { toggleComposerFocus } from "@/lib/composerFocusStore";
import { toggleAiSuggestionsTab } from "@/lib/composeMainTabStore";
import { setWorkspaceView } from "@/lib/workspaceViewStore";
import {
  toggleTimelineDockTab,
  toggleProductionDockTab,
  toggleWorkspacePanel,
} from "@/lib/workspaceLayoutStore";

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT" ||
    target.isContentEditable
  );
}

/** Panel + focus shortcuts: F E I H M A */
export function useWorkspacePanelKeyboard() {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target)) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;

      const key = event.key.toLowerCase();

      switch (key) {
        case "f":
          event.preventDefault();
          toggleComposerFocus();
          return;
        case "e":
          event.preventDefault();
          toggleWorkspacePanel("explorer");
          return;
        case "i":
          event.preventDefault();
          toggleWorkspacePanel("inspectorContext");
          return;
        case "h":
          event.preventDefault();
          toggleTimelineDockTab("harmony");
          return;
        case "t":
          event.preventDefault();
          toggleProductionDockTab("tracks");
          return;
        case "m":
          event.preventDefault();
          toggleProductionDockTab("mixer");
          return;
        case "a":
          event.preventDefault();
          setWorkspaceView("compose");
          toggleAiSuggestionsTab();
          return;
        default:
          return;
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
