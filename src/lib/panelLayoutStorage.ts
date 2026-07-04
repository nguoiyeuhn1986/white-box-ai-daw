import {
  DEFAULT_PANEL_OPEN,
  PANEL_IDS,
  type PanelId,
  type PanelLayoutState,
} from "@/types/panelLayout";

const STORAGE_KEY = "white-box-panel-layout";

export function loadPanelLayout(): PanelLayoutState {
  if (typeof localStorage === "undefined") {
    return { ...DEFAULT_PANEL_OPEN };
  }

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PANEL_OPEN };

    const parsed = JSON.parse(raw) as Partial<PanelLayoutState>;
    const merged = { ...DEFAULT_PANEL_OPEN };
    for (const id of PANEL_IDS) {
      if (typeof parsed[id] === "boolean") {
        merged[id] = parsed[id]!;
      }
    }
    return merged;
  } catch {
    return { ...DEFAULT_PANEL_OPEN };
  }
}

export function savePanelLayout(state: PanelLayoutState): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore quota / private mode
  }
}

export function setPanelOpen(
  panelId: PanelId,
  open: boolean,
  current?: PanelLayoutState
): PanelLayoutState {
  const next = { ...(current ?? loadPanelLayout()), [panelId]: open };
  savePanelLayout(next);
  return next;
}
