"use client";

import { useSyncExternalStore } from "react";
import {
  getWorkstationBottomOpenServerSnapshot,
  getWorkstationBottomOpenSnapshot,
  getWorkstationBottomTabServerSnapshot,
  getWorkstationBottomTabSnapshot,
  getWorkstationNavTabServerSnapshot,
  getWorkstationNavTabSnapshot,
  subscribeWorkstation,
} from "@/lib/workstationStore";
import type {
  WorkstationBottomTab,
  WorkstationNavTab,
} from "@/types/compositionWorkstation";

export function useWorkstationPanel() {
  const bottomOpen = useSyncExternalStore(
    subscribeWorkstation,
    getWorkstationBottomOpenSnapshot,
    getWorkstationBottomOpenServerSnapshot
  );
  const bottomTab = useSyncExternalStore(
    subscribeWorkstation,
    getWorkstationBottomTabSnapshot,
    getWorkstationBottomTabServerSnapshot
  );
  const navTab = useSyncExternalStore(
    subscribeWorkstation,
    getWorkstationNavTabSnapshot,
    getWorkstationNavTabServerSnapshot
  );

  return { bottomOpen, bottomTab, navTab };
}

export type { WorkstationBottomTab, WorkstationNavTab };
