"use client";

import { useEffect, useSyncExternalStore } from "react";
import {
  dismissAiSuggestion,
  getAiSuggestionDismissServerSnapshot,
  getAiSuggestionDismissSnapshot,
  hydrateAiSuggestionDismissFromStorage,
  subscribeAiSuggestionDismiss,
} from "@/lib/aiSuggestionDismissStore";

export function useAiSuggestionDismiss() {
  const history = useSyncExternalStore(
    subscribeAiSuggestionDismiss,
    getAiSuggestionDismissSnapshot,
    getAiSuggestionDismissServerSnapshot
  );

  useEffect(() => {
    hydrateAiSuggestionDismissFromStorage();
  }, []);

  return {
    history,
    dismissedIds: history.map((h) => h.id),
    dismiss: dismissAiSuggestion,
  };
}
