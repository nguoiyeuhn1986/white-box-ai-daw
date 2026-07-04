"use client";

import { useSyncExternalStore } from "react";
import {
  dismissAiSuggestion,
  getAiSuggestionDismissServerSnapshot,
  getAiSuggestionDismissSnapshot,
  subscribeAiSuggestionDismiss,
} from "@/lib/aiSuggestionDismissStore";

export function useAiSuggestionDismiss() {
  const history = useSyncExternalStore(
    subscribeAiSuggestionDismiss,
    getAiSuggestionDismissSnapshot,
    getAiSuggestionDismissServerSnapshot
  );

  return {
    history,
    dismissedIds: history.map((h) => h.id),
    dismiss: dismissAiSuggestion,
  };
}
