"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import {
  getPanelLayoutServerSnapshot,
  getPanelLayoutSnapshot,
  hydratePanelLayoutFromStorage,
  setPanelOpenState,
  subscribePanelLayout,
  togglePanelState,
} from "@/lib/panelLayoutStore";
import { DEFAULT_PANEL_OPEN, type PanelId } from "@/types/panelLayout";

export function useCollapsiblePanel(panelId: PanelId) {
  const layout = useSyncExternalStore(
    subscribePanelLayout,
    getPanelLayoutSnapshot,
    getPanelLayoutServerSnapshot
  );

  useEffect(() => {
    hydratePanelLayoutFromStorage();
  }, []);

  const isOpen = layout[panelId] ?? DEFAULT_PANEL_OPEN[panelId];

  const setOpen = useCallback(
    (open: boolean) => setPanelOpenState(panelId, open),
    [panelId]
  );

  const toggle = useCallback(() => togglePanelState(panelId), [panelId]);

  return { isOpen, toggle, setOpen, hydrated: true };
}
