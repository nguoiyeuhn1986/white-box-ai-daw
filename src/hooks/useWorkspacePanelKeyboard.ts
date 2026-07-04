"use client";

import { useEffect } from "react";
import { toggleComposerFocus } from "@/lib/composerFocusStore";
import { toggleWorkspaceMenuPanel } from "@/lib/workspacePanelStore";
import { toggleAiSuggestionsTab } from "@/lib/composeMainTabStore";
import { setWorkspaceView } from "@/lib/workspaceViewStore";

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT" ||
    target.isContentEditable
  );
}

/** Panel + focus shortcuts: F E I Shift+H T M A */
export function useWorkspacePanelKeyboard() {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target)) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;

      const key = event.key.toLowerCase();

      switch (key) {
        case "f":
          if (event.shiftKey) return;
          event.preventDefault();
          toggleComposerFocus();
          return;
        case "e":
          event.preventDefault();
          toggleWorkspaceMenuPanel("explorer");
          return;
        case "i":
          event.preventDefault();
          toggleWorkspaceMenuPanel("inspector");
          return;
        case "h":
          if (event.shiftKey) {
            event.preventDefault();
            toggleWorkspaceMenuPanel("harmonyLane");
            return;
          }
          event.preventDefault();
          toggleWorkspaceMenuPanel("timeline");
          return;
        case "t":
          event.preventDefault();
          toggleWorkspaceMenuPanel("trackManager");
          return;
        case "m":
          event.preventDefault();
          toggleWorkspaceMenuPanel("mixer");
          return;
        case "a":
          event.preventDefault();
          setWorkspaceView("compose");
          toggleWorkspaceMenuPanel("aiSuggestions");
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
