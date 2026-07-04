import { describe, expect, it, beforeEach, vi } from "vitest";
import {
  isWorkspaceMenuPanelVisible,
  toggleWorkspaceMenuPanel,
} from "@/lib/workspacePanelStore";
import {
  getScoreEditorViewSnapshot,
  resetScoreEditorViewForTests,
  setAiSuggestionsVisible,
  setHarmonyLaneExpanded,
  setTrackControlLaneVisible,
} from "@/lib/scoreEditorViewStore";
import {
  resetWorkspaceLayoutForTests,
} from "@/lib/workspaceLayoutStore";
import { resetComposerFocusForTests, setComposerFocus } from "@/lib/composerFocusStore";
import { loadWorkspaceLayout } from "@/lib/workspaceLayoutStorage";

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

describe("workspace panel preferences", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", createStorage());
    vi.stubGlobal("sessionStorage", createStorage());
    resetWorkspaceLayoutForTests();
    resetScoreEditorViewForTests();
    resetComposerFocusForTests();
  });

  it("persists score sub-panel visibility", () => {
    setHarmonyLaneExpanded(false);
    setAiSuggestionsVisible(false);
    setTrackControlLaneVisible(false);

    expect(localStorage.getItem("white-box-score-editor-view")).toContain(
      '"harmonyLaneExpanded":false'
    );
    expect(isWorkspaceMenuPanelVisible("harmonyLane")).toBe(false);
    expect(isWorkspaceMenuPanelVisible("aiSuggestions")).toBe(false);
    expect(isWorkspaceMenuPanelVisible("trackControlLane")).toBe(false);
  });

  it("toggles grid panels through unified menu API", () => {
    expect(isWorkspaceMenuPanelVisible("explorer")).toBe(true);
    toggleWorkspaceMenuPanel("explorer");
    expect(isWorkspaceMenuPanelVisible("explorer")).toBe(false);
    toggleWorkspaceMenuPanel("explorer");
    expect(isWorkspaceMenuPanelVisible("explorer")).toBe(true);
  });

  it("hides score sub-panels from menu visibility while focus mode is active", () => {
    setHarmonyLaneExpanded(true);
    setComposerFocus(true);
    expect(isWorkspaceMenuPanelVisible("harmonyLane")).toBe(true);
    expect(getScoreEditorViewSnapshot().harmonyLaneExpanded).toBe(true);
  });
});

describe("score editor view persistence fallback", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", createStorage());
  });

  it("falls back to defaults when storage is corrupted", async () => {
    localStorage.setItem("white-box-score-editor-view", "{not-json");
    vi.resetModules();
    const mod = await import("@/lib/scoreEditorViewStore");
    expect(mod.getScoreEditorViewSnapshot().harmonyLaneExpanded).toBe(true);
    expect(mod.getScoreEditorViewSnapshot().aiSuggestionsVisible).toBe(true);
    expect(mod.getScoreEditorViewSnapshot().trackControlLaneVisible).toBe(true);
    mod.resetScoreEditorViewForTests();
  });
});

describe("workspace layout persistence fallback", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", createStorage());
    resetWorkspaceLayoutForTests();
  });

  it("falls back to defaults when workspace layout storage is corrupted", () => {
    localStorage.setItem("white-box-workspace-layout-v1", "%%%");
    const loaded = loadWorkspaceLayout();
    expect(loaded.panels.explorer.visible).toBe(true);
    expect(loaded.explorerWidth).toBeGreaterThan(0);
  });
});
