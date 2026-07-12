import {
  loadPanelLayout,
  savePanelLayout,
} from "@/lib/panelLayoutStorage";
import {
  DEFAULT_PANEL_OPEN,
  type PanelId,
  type PanelLayoutState,
} from "@/types/panelLayout";

let layout: PanelLayoutState = { ...DEFAULT_PANEL_OPEN };

/** Stable reference for SSR / useSyncExternalStore server snapshot. */
const SERVER_PANEL_LAYOUT: PanelLayoutState = { ...DEFAULT_PANEL_OPEN };

const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

function readLayout(): PanelLayoutState {
  if (typeof localStorage === "undefined") {
    return { ...DEFAULT_PANEL_OPEN };
  }
  return loadPanelLayout();
}

// Do not read localStorage at module load — hydratePanelLayoutFromStorage() runs after mount.

export function getPanelLayoutSnapshot(): PanelLayoutState {
  return layout;
}

export function getPanelLayoutServerSnapshot(): PanelLayoutState {
  return SERVER_PANEL_LAYOUT;
}

export function subscribePanelLayout(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function hydratePanelLayoutFromStorage(): void {
  const next = readLayout();
  const unchanged = (Object.keys(next) as PanelId[]).every(
    (id) => next[id] === layout[id]
  );
  if (unchanged) return;
  layout = next;
  emit();
}

export function setPanelOpenState(panelId: PanelId, open: boolean): void {
  layout = { ...layout, [panelId]: open };
  savePanelLayout(layout);
  emit();
}

export function setPanelLayoutBulk(next: PanelLayoutState): void {
  layout = { ...next };
  savePanelLayout(layout);
  emit();
}

export function togglePanelState(panelId: PanelId): void {
  setPanelOpenState(panelId, !layout[panelId]);
}
