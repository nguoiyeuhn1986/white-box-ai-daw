/**
 * Phase 2Z.1A — Persisted UI State Hydration Compatibility.
 *
 * Guards against reading localStorage/sessionStorage during React initial state
 * (SSR vs client first paint), which surfaces as a hydration mismatch overlay
 * often attributed to AppSidebar / CompositionWorkstationShell.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, beforeEach, afterEach, vi } from "vitest";
import {
  hydrateWorkspaceViewFromStorage,
  getWorkspaceViewSnapshot,
  getWorkspaceViewServerSnapshot,
  setWorkspaceView,
} from "@/lib/workspaceViewStore";
import {
  hydrateScoreEditorViewFromStorage,
  getScoreEditorViewSnapshot,
  getScoreEditorViewServerSnapshot,
  resetScoreEditorViewForTests,
} from "@/lib/scoreEditorViewStore";
import {
  hydrateComposerFocusFromStorage,
  getComposerFocusSnapshot,
  getComposerFocusServerSnapshot,
  resetComposerFocusForTests,
} from "@/lib/composerFocusStore";
import {
  hydratePanelLayoutFromStorage,
  getPanelLayoutSnapshot,
  getPanelLayoutServerSnapshot,
  setPanelLayoutBulk,
} from "@/lib/panelLayoutStore";
import { DEFAULT_PANEL_OPEN } from "@/types/panelLayout";
import { DEFAULT_WORKSPACE_VIEW } from "@/types/workspaceView";

const root = join(process.cwd(), "src");

function createStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key) => store.get(key) ?? null,
    key: (index) => [...store.keys()][index] ?? null,
    removeItem: (key) => {
      store.delete(key);
    },
    setItem: (key, value) => {
      store.set(key, value);
    },
  };
}

/** Seed a realistic "user upgraded from older build" UI storage snapshot. */
function seedStalePersistedUiState(storage: Storage): void {
  storage.setItem("white-box-composer-focus-hint-seen", "1");
  storage.setItem("white-box-composer-focus", "0");
  storage.setItem("white-box-workspace-view", "orchestration");
  storage.setItem(
    "white-box-score-editor-view",
    JSON.stringify({
      layoutMode: "part",
      scrollMode: "page",
      pitchMode: "concert",
      harmonyLaneExpanded: false,
      harmonyDisplayMode: "roman",
      harmonyAnalysisMode: false,
      aiSuggestionsVisible: true,
      trackControlLaneVisible: true,
      focusInspectorVisible: true,
    })
  );
  storage.setItem(
    "white-box-panel-layout",
    JSON.stringify({
      notation: true,
      full_score: true,
      ai_workspace: false,
      mixer: false,
      global_timeline: false,
      harmony_analysis: true,
      ai_dashboard: false,
      ai_conductor: false,
    })
  );
  // Legacy workspace mode — must sanitize on hydrate, not crash.
  storage.setItem("white-box-workspace-view-legacy-check", "piano_only");
}

describe("Phase 2Z.1A persisted UI hydration compatibility", () => {
  let storage: Storage;

  beforeEach(() => {
    storage = createStorage();
    vi.stubGlobal("localStorage", storage);
    vi.stubGlobal("sessionStorage", createStorage());
    resetScoreEditorViewForTests();
    resetComposerFocusForTests();
    setPanelLayoutBulk({ ...DEFAULT_PANEL_OPEN });
    setWorkspaceView(DEFAULT_WORKSPACE_VIEW);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("ComposerFocusHint and ComposeLiveHints defer storage reads past first paint", () => {
    const hint = readFileSync(
      join(root, "components/ComposerFocusHint.tsx"),
      "utf8"
    );
    expect(hint).not.toMatch(/useState\(\s*readHintDismissed\s*\)/);
    expect(hint).toContain("useSyncExternalStore");
    expect(hint).not.toMatch(/useEffect\(\(\)\s*=>\s*\{[^}]*setDismissed/);

    const liveHints = readFileSync(
      join(root, "components/notation/ComposeLiveHints.tsx"),
      "utf8"
    );
    expect(liveHints).not.toMatch(/useState<.*>\(\(\)\s*=>\s*readDismissed\(\)\)/);
    expect(liveHints).toContain("useSyncExternalStore");
    expect(liveHints).not.toMatch(/useEffect\(\(\)\s*=>\s*\{[\s\S]*?setDismissed/);
  });

  it("pre-hydrate client snapshots match server snapshots with stale storage present", () => {
    seedStalePersistedUiState(storage);

    // Before any hydrate* call — first paint must still equal server defaults.
    expect(getWorkspaceViewSnapshot()).toBe(getWorkspaceViewServerSnapshot());
    expect(getComposerFocusSnapshot()).toBe(getComposerFocusServerSnapshot());
    expect(getScoreEditorViewSnapshot()).toEqual(
      getScoreEditorViewServerSnapshot()
    );
    expect(getPanelLayoutSnapshot()).toEqual(getPanelLayoutServerSnapshot());
  });

  it("hydrate applies persisted workspace / score / panel state without throwing", () => {
    seedStalePersistedUiState(storage);

    // Panel first: workspace hydrate calls syncCollapsiblePanels which persists.
    hydratePanelLayoutFromStorage();
    expect(getPanelLayoutSnapshot().harmony_analysis).toBe(true);

    hydrateScoreEditorViewFromStorage();
    expect(getScoreEditorViewSnapshot().layoutMode).toBe("part");
    expect(getScoreEditorViewSnapshot().scrollMode).toBe("page");

    hydrateComposerFocusFromStorage();
    expect(getComposerFocusSnapshot()).toBe(false);

    hydrateWorkspaceViewFromStorage();
    expect(getWorkspaceViewSnapshot()).toBe("orchestration");
  });

  it("legacy workspace view modes sanitize on hydrate", () => {
    storage.setItem("white-box-workspace-view", "piano_only");
    hydrateWorkspaceViewFromStorage();
    expect(getWorkspaceViewSnapshot()).toBe("compose");

    // setWorkspaceView persists — re-seed legacy value after switching away.
    setWorkspaceView("harmony");
    storage.setItem("white-box-workspace-view", "full_score");
    hydrateWorkspaceViewFromStorage();
    expect(getWorkspaceViewSnapshot()).toBe("orchestration");
  });
});
