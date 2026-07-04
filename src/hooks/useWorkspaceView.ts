"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import {
  getWorkspaceViewLayout,
  getWorkspaceViewServerSnapshot,
  getWorkspaceViewSnapshot,
  hydrateWorkspaceViewFromStorage,
  setWorkspaceView,
  subscribeWorkspaceView,
} from "@/lib/workspaceViewStore";
import type { WorkspaceViewMode } from "@/types/workspaceView";

export function useWorkspaceView() {
  const view = useSyncExternalStore(
    subscribeWorkspaceView,
    getWorkspaceViewSnapshot,
    getWorkspaceViewServerSnapshot
  );

  useEffect(() => {
    hydrateWorkspaceViewFromStorage();
  }, []);

  const layout = getWorkspaceViewLayout(view);

  const setView = useCallback((next: WorkspaceViewMode) => {
    setWorkspaceView(next);
  }, []);

  return { view, layout, setView };
}
