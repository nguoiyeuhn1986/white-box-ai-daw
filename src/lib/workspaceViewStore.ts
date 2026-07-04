import {
  DEFAULT_WORKSPACE_VIEW,
  WORKSPACE_VIEW_LAYOUTS,
  normalizeWorkspaceViewMode,
  type WorkspaceViewMode,
} from "@/types/workspaceView";
import { setPanelOpenState } from "@/lib/panelLayoutStore";
import { collapseWorkspaceRails } from "@/lib/workspaceRailStore";

const STORAGE_KEY = "white-box-workspace-view";

let mode: WorkspaceViewMode = DEFAULT_WORKSPACE_VIEW;
const listeners = new Set<() => void>();

const SERVER_WORKSPACE_VIEW: WorkspaceViewMode = DEFAULT_WORKSPACE_VIEW;

function emit() {
  listeners.forEach((listener) => listener());
}

function readMode(): WorkspaceViewMode {
  if (typeof localStorage === "undefined") {
    return DEFAULT_WORKSPACE_VIEW;
  }
  try {
    return normalizeWorkspaceViewMode(localStorage.getItem(STORAGE_KEY));
  } catch {
    return DEFAULT_WORKSPACE_VIEW;
  }
}

if (typeof localStorage !== "undefined") {
  mode = readMode();
}

function syncCollapsiblePanels(next: WorkspaceViewMode) {
  const layout = WORKSPACE_VIEW_LAYOUTS[next];
  setPanelOpenState("notation", layout.showNotation);
  setPanelOpenState("full_score", layout.showFullScore);
  setPanelOpenState("ai_workspace", false);
  setPanelOpenState("mixer", false);
  setPanelOpenState("global_timeline", layout.showBottomTimeline);
  setPanelOpenState("harmony_analysis", layout.showBottomHarmony);
}

export function getWorkspaceViewSnapshot(): WorkspaceViewMode {
  return mode;
}

export function getWorkspaceViewServerSnapshot(): WorkspaceViewMode {
  return SERVER_WORKSPACE_VIEW;
}

export function subscribeWorkspaceView(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function hydrateWorkspaceViewFromStorage(): void {
  const next = readMode();
  if (next === mode) return;
  mode = next;
  syncCollapsiblePanels(mode);
  collapseWorkspaceRails();
  emit();
}

export function setWorkspaceView(next: WorkspaceViewMode): void {
  if (next === mode) return;
  mode = next;
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore
    }
  }
  syncCollapsiblePanels(next);
  collapseWorkspaceRails();
  emit();
}

export function getWorkspaceViewLayout(view: WorkspaceViewMode = mode) {
  return WORKSPACE_VIEW_LAYOUTS[view];
}

if (typeof localStorage !== "undefined") {
  syncCollapsiblePanels(mode);
}
