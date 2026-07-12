import type { ComposerFocusSnapshot } from "@/types/composerFocus";
import { DEFAULT_PANEL_OPEN } from "@/types/panelLayout";
import { DEFAULT_WORKSPACE_VIEW } from "@/types/workspaceView";
import {
  getPanelLayoutSnapshot,
  setPanelLayoutBulk,
  setPanelOpenState,
} from "@/lib/panelLayoutStore";
import {
  getComposeMainTabSnapshot,
  setComposeMainTab,
} from "@/lib/composeMainTabStore";
import {
  applyWorkspaceLayoutState,
  getWorkspaceLayoutSnapshot,
  setWorkspacePanelVisible,
} from "@/lib/workspaceLayoutStore";
import {
  getWorkspaceViewSnapshot,
  setWorkspaceView,
} from "@/lib/workspaceViewStore";
import {
  getScoreEditorViewSnapshot,
  setFocusInspectorVisible,
  type ScoreEditorViewState,
} from "@/lib/scoreEditorViewStore";
import { DEFAULT_COMPOSE_MAIN_TAB } from "@/types/composeMainTab";

const STORAGE_KEY = "white-box-composer-focus";
const SNAPSHOT_KEY = "white-box-composer-focus-snapshot";

let active = false;
let suggestionsExpanded = false;
let snapshot: ComposerFocusSnapshot | null = null;

const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

function readActive(): boolean {
  if (typeof localStorage === "undefined") return false;
  try {
    return localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function persistActive(next: boolean) {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
  } catch {
    // ignore
  }
}

function persistSnapshot(next: ComposerFocusSnapshot | null) {
  if (typeof sessionStorage === "undefined") return;
  try {
    if (!next) {
      sessionStorage.removeItem(SNAPSHOT_KEY);
      return;
    }
    sessionStorage.setItem(SNAPSHOT_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
}

function readPersistedSnapshot(): ComposerFocusSnapshot | null {
  if (typeof sessionStorage === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ComposerFocusSnapshot;
    if (!parsed?.workspaceView || !parsed?.panelLayout) return null;
    return parsed;
  } catch {
    return null;
  }
}

function applyFocusPanels() {
  setPanelOpenState("ai_dashboard", false);
  setPanelOpenState("ai_conductor", false);
  setPanelOpenState("ai_workspace", false);
  setPanelOpenState("global_timeline", false);
  setPanelOpenState("harmony_analysis", false);
  setPanelOpenState("mixer", false);
  setPanelOpenState("notation", true);
  setPanelOpenState("full_score", false);
}

function applyFocusWorkspaceLayout(): void {
  const current = getWorkspaceLayoutSnapshot();
  const inspectorVisible = getScoreEditorViewSnapshot().focusInspectorVisible;
  applyWorkspaceLayoutState(
    {
      ...current,
      panels: {
        ...current.panels,
        explorer: { ...current.panels.explorer, visible: false, floating: false },
        timeline: { ...current.panels.timeline, visible: false, floating: false },
        score: { ...current.panels.score, visible: true, floating: false },
        inspectorContext: {
          ...current.panels.inspectorContext,
          visible: inspectorVisible,
          floating: false,
        },
        inspectorAi: { ...current.panels.inspectorAi, visible: false, floating: false },
        trackManager: { ...current.panels.trackManager, visible: false, floating: false },
        mixer: { ...current.panels.mixer, visible: false, floating: false },
      },
    },
    { persist: false }
  );
}

function enterFocus() {
  snapshot = {
    workspaceView: getWorkspaceViewSnapshot(),
    panelLayout: { ...getPanelLayoutSnapshot() },
    workspaceLayout: structuredClone(getWorkspaceLayoutSnapshot()),
    composeMainTab: getComposeMainTabSnapshot(),
    scoreEditorView: structuredClone(getScoreEditorViewSnapshot()),
  };
  persistSnapshot(snapshot);
  setWorkspaceView("compose");
  setComposeMainTab(DEFAULT_COMPOSE_MAIN_TAB);
  applyFocusPanels();
  applyFocusWorkspaceLayout();
  suggestionsExpanded = false;
  active = true;
  persistActive(true);
  emit();
}

function exitFocus() {
  const restored = snapshot ?? readPersistedSnapshot();
  if (restored) {
    setWorkspaceView(restored.workspaceView);
    setPanelLayoutBulk(restored.panelLayout);
    if (restored.workspaceLayout) {
      applyWorkspaceLayoutState(restored.workspaceLayout);
    }
    if (restored.composeMainTab) {
      setComposeMainTab(restored.composeMainTab);
    }
  } else {
    setWorkspaceView(DEFAULT_WORKSPACE_VIEW);
    setPanelLayoutBulk({ ...DEFAULT_PANEL_OPEN });
  }
  snapshot = null;
  persistSnapshot(null);
  suggestionsExpanded = false;
  active = false;
  persistActive(false);
  emit();
}

export function hydrateComposerFocusFromStorage(): void {
  if (typeof localStorage === "undefined") return;
  if (!readActive()) return;
  if (active) return;
  active = true;
  snapshot = readPersistedSnapshot();
  applyFocusPanels();
  applyFocusWorkspaceLayout();
  setWorkspaceView("compose");
  emit();
}

export function getComposerFocusSnapshot(): boolean {
  return active;
}

export function getComposerFocusServerSnapshot(): boolean {
  return false;
}

export function getComposerFocusSuggestionsExpanded(): boolean {
  return suggestionsExpanded;
}

export function subscribeComposerFocus(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setComposerFocus(next: boolean): void {
  if (next === active) return;
  if (next) enterFocus();
  else exitFocus();
}

export function toggleComposerFocus(): void {
  setComposerFocus(!active);
}

export function toggleComposerFocusSuggestions(): void {
  suggestionsExpanded = !suggestionsExpanded;
  emit();
}

export function setComposerFocusSuggestionsExpanded(expanded: boolean): void {
  if (expanded === suggestionsExpanded) return;
  suggestionsExpanded = expanded;
  emit();
}

/** Toggle contextual inspector while Focus Score Mode is active. */
export function toggleFocusInspector(): void {
  const next = !getScoreEditorViewSnapshot().focusInspectorVisible;
  setFocusInspectorVisible(next);
  if (!active) return;
  setWorkspacePanelVisible("inspectorContext", next, { persist: false });
  emit();
}

export function getFocusInspectorVisible(): boolean {
  return getScoreEditorViewSnapshot().focusInspectorVisible;
}

/** Test-only: read captured snapshot for assertions. */
export function getComposerFocusCapturedSnapshot(): ComposerFocusSnapshot | null {
  return snapshot;
}

/** Test-only */
export function resetComposerFocusForTests(): void {
  active = false;
  snapshot = null;
  suggestionsExpanded = false;
  emit();
}

export type { ScoreEditorViewState };
