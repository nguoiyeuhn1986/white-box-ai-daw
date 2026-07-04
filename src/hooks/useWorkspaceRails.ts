"use client";

import { useCallback, useSyncExternalStore } from "react";
import {
  getLeftRailExpanded,
  getRightRailExpanded,
  setLeftRailExpanded,
  setRightRailExpanded,
  subscribeWorkspaceRails,
  toggleLeftRail,
  toggleRightRail,
} from "@/lib/workspaceRailStore";

export function useWorkspaceRails() {
  const leftExpanded = useSyncExternalStore(
    subscribeWorkspaceRails,
    getLeftRailExpanded,
    () => false
  );

  const rightExpanded = useSyncExternalStore(
    subscribeWorkspaceRails,
    getRightRailExpanded,
    () => false
  );

  return {
    leftExpanded,
    rightExpanded,
    toggleLeftRail: useCallback(() => toggleLeftRail(), []),
    toggleRightRail: useCallback(() => toggleRightRail(), []),
    setLeftExpanded: useCallback((v: boolean) => setLeftRailExpanded(v), []),
    setRightExpanded: useCallback((v: boolean) => setRightRailExpanded(v), []),
  };
}
