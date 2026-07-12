"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { COMPOSER_FOCUS_LAYOUT } from "@/types/composerFocus";
import {
  getComposerFocusServerSnapshot,
  getComposerFocusSnapshot,
  getComposerFocusSuggestionsExpanded,
  hydrateComposerFocusFromStorage,
  setComposerFocus,
  setComposerFocusSuggestionsExpanded,
  subscribeComposerFocus,
  toggleComposerFocus,
  toggleComposerFocusSuggestions,
} from "@/lib/composerFocusStore";
import { getWorkspaceViewLayout } from "@/lib/workspaceViewStore";
import { useWorkspaceView } from "@/hooks/useWorkspaceView";

export function useComposerFocus() {
  useEffect(() => {
    hydrateComposerFocusFromStorage();
  }, []);

  const active = useSyncExternalStore(
    subscribeComposerFocus,
    getComposerFocusSnapshot,
    getComposerFocusServerSnapshot
  );

  const suggestionsExpanded = useSyncExternalStore(
    subscribeComposerFocus,
    getComposerFocusSuggestionsExpanded,
    () => false
  );

  const { view } = useWorkspaceView();
  const workspaceLayout = getWorkspaceViewLayout(view);
  const layout = active ? COMPOSER_FOCUS_LAYOUT : workspaceLayout;

  const enable = useCallback(() => setComposerFocus(true), []);
  const disable = useCallback(() => setComposerFocus(false), []);
  const toggle = useCallback(() => toggleComposerFocus(), []);
  const toggleSuggestions = useCallback(() => toggleComposerFocusSuggestions(), []);
  const setSuggestionsExpanded = useCallback(
    (expanded: boolean) => setComposerFocusSuggestionsExpanded(expanded),
    []
  );

  return {
    active,
    layout,
    suggestionsExpanded,
    enable,
    disable,
    toggle,
    toggleSuggestions,
    setSuggestionsExpanded,
  };
}
