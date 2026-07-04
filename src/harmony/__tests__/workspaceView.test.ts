import { describe, expect, it, beforeEach, vi } from "vitest";
import {
  getWorkspaceViewSnapshot,
  setWorkspaceView,
} from "@/lib/workspaceViewStore";
import { getPanelLayoutSnapshot } from "@/lib/panelLayoutStore";
import {
  WORKSPACE_VIEW_LAYOUTS,
  normalizeWorkspaceViewMode,
} from "@/types/workspaceView";

function createStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key) => store.get(key) ?? null,
    key: (index) => [...store.keys()][index] ?? null,
    removeItem: (key) => store.delete(key),
    setItem: (key, value) => store.set(key, value),
  };
}

describe("workspaceViewStore", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", createStorage());
    setWorkspaceView("compose");
  });

  it("persists view mode", () => {
    setWorkspaceView("orchestration");
    expect(getWorkspaceViewSnapshot()).toBe("orchestration");
    expect(localStorage.getItem("white-box-workspace-view")).toBe(
      "orchestration"
    );
  });

  it("migrates legacy piano_only to compose", () => {
    localStorage.setItem("white-box-workspace-view", "piano_only");
    expect(normalizeWorkspaceViewMode("piano_only")).toBe("compose");
    expect(normalizeWorkspaceViewMode("split_view")).toBe("compose");
    expect(normalizeWorkspaceViewMode("full_score")).toBe("orchestration");
  });

  it("syncs compose layout to piano score with side rails", () => {
    setWorkspaceView("compose");
    const panels = getPanelLayoutSnapshot();
    expect(panels.notation).toBe(true);
    expect(panels.full_score).toBe(false);
    expect(panels.ai_workspace).toBe(false);
    expect(WORKSPACE_VIEW_LAYOUTS.compose.showLeftRail).toBe(false);
    expect(WORKSPACE_VIEW_LAYOUTS.compose.showRightRail).toBe(true);
    expect(WORKSPACE_VIEW_LAYOUTS.compose.centerFlex).toBe(1);
  });

  it("syncs orchestration layout to full score only", () => {
    setWorkspaceView("orchestration");
    const panels = getPanelLayoutSnapshot();
    expect(panels.full_score).toBe(true);
    expect(panels.notation).toBe(false);
    expect(WORKSPACE_VIEW_LAYOUTS.orchestration.showLeftRail).toBe(false);
    expect(WORKSPACE_VIEW_LAYOUTS.orchestration.showRightRail).toBe(false);
  });

  it("enables analysis workspace layout", () => {
    setWorkspaceView("analysis");
    expect(WORKSPACE_VIEW_LAYOUTS.analysis.showAnalysisWorkspace).toBe(true);
    expect(WORKSPACE_VIEW_LAYOUTS.analysis.showNotation).toBe(false);
  });

  it("exposes dedicated harmony and counterpoint layouts", () => {
    setWorkspaceView("harmony");
    expect(WORKSPACE_VIEW_LAYOUTS.harmony.showNotation).toBe(false);
    expect(WORKSPACE_VIEW_LAYOUTS.harmony.showLeftRail).toBe(false);

    setWorkspaceView("counterpoint");
    expect(WORKSPACE_VIEW_LAYOUTS.counterpoint.showNotation).toBe(false);

    setWorkspaceView("settings");
    expect(WORKSPACE_VIEW_LAYOUTS.settings.showNotation).toBe(false);
  });
});
