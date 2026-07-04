"use client";

import { useSyncExternalStore } from "react";
import {
  getComposeMainTabServerSnapshot,
  getComposeMainTabSnapshot,
  setComposeMainTab,
  subscribeComposeMainTab,
  toggleAiSuggestionsTab,
} from "@/lib/composeMainTabStore";
import type { ComposeMainTabId } from "@/types/composeMainTab";

export function useComposeMainTab() {
  const tab = useSyncExternalStore(
    subscribeComposeMainTab,
    getComposeMainTabSnapshot,
    getComposeMainTabServerSnapshot
  );

  return {
    tab,
    setTab: setComposeMainTab,
    toggleAiSuggestions: toggleAiSuggestionsTab,
  };
}

export type { ComposeMainTabId };
