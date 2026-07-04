import { describe, expect, it, beforeEach, vi } from "vitest";
import {
  getComposerFocusCapturedSnapshot,
  getComposerFocusSnapshot,
  resetComposerFocusForTests,
  setComposerFocus,
  toggleFocusInspector,
} from "@/lib/composerFocusStore";
import { getPanelLayoutSnapshot, setPanelOpenState } from "@/lib/panelLayoutStore";
import { getComposeMainTabSnapshot, setComposeMainTab } from "@/lib/composeMainTabStore";
import {
  applyWorkspaceLayoutState,
  getWorkspaceLayoutSnapshot,
  resetWorkspaceLayoutForTests,
} from "@/lib/workspaceLayoutStore";
import {
  getScoreEditorViewSnapshot,
  resetScoreEditorViewForTests,
  setAiSuggestionsVisible,
  setHarmonyLaneExpanded,
  setTrackControlLaneVisible,
} from "@/lib/scoreEditorViewStore";
import { getWorkspaceViewSnapshot, setWorkspaceView } from "@/lib/workspaceViewStore";
import { COMPOSER_FOCUS_LAYOUT } from "@/types/composerFocus";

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

describe("composerFocusStore", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", createStorage());
    vi.stubGlobal("sessionStorage", createStorage());
    resetWorkspaceLayoutForTests();
    resetScoreEditorViewForTests();
    resetComposerFocusForTests();
    setComposerFocus(false);
  });

  it("enters focus mode and collapses distraction panels", () => {
    setComposerFocus(true);
    expect(getComposerFocusSnapshot()).toBe(true);
    expect(localStorage.getItem("white-box-composer-focus")).toBe("1");

    const panels = getPanelLayoutSnapshot();
    expect(panels.ai_dashboard).toBe(false);
    expect(panels.ai_workspace).toBe(false);
    expect(panels.global_timeline).toBe(false);
    expect(panels.harmony_analysis).toBe(false);
    expect(panels.notation).toBe(true);
    expect(getWorkspaceViewSnapshot()).toBe("compose");
  });

  it("restores previous layout when exiting focus mode", () => {
    setPanelOpenState("global_timeline", true);
    setWorkspaceView("harmony");
    setComposeMainTab("analyze");
    setHarmonyLaneExpanded(true);
    setAiSuggestionsVisible(true);
    setTrackControlLaneVisible(true);
    applyWorkspaceLayoutState({
      ...getWorkspaceLayoutSnapshot(),
      panels: {
        ...getWorkspaceLayoutSnapshot().panels,
        explorer: { visible: true, floating: false, rect: null },
        timeline: { visible: true, floating: false, rect: null },
      },
    });

    setComposerFocus(true);
    expect(getWorkspaceLayoutSnapshot().panels.explorer.visible).toBe(false);
    expect(getWorkspaceLayoutSnapshot().panels.timeline.visible).toBe(false);
    expect(getWorkspaceLayoutSnapshot().panels.inspectorContext.visible).toBe(true);
    expect(getComposeMainTabSnapshot()).toBe("compose");
    expect(getComposerFocusCapturedSnapshot()?.scoreEditorView?.harmonyLaneExpanded).toBe(
      true
    );

    setComposerFocus(false);

    expect(getComposerFocusSnapshot()).toBe(false);
    expect(localStorage.getItem("white-box-composer-focus")).toBe("0");
    expect(getWorkspaceViewSnapshot()).toBe("harmony");
    expect(getWorkspaceLayoutSnapshot().panels.explorer.visible).toBe(true);
    expect(getWorkspaceLayoutSnapshot().panels.timeline.visible).toBe(true);
    expect(getComposeMainTabSnapshot()).toBe("analyze");
    expect(getScoreEditorViewSnapshot().harmonyLaneExpanded).toBe(true);
  });

  it("does not persist focus layout to localStorage workspace key", () => {
    applyWorkspaceLayoutState({
      ...getWorkspaceLayoutSnapshot(),
      explorerWidth: 320,
      panels: {
        ...getWorkspaceLayoutSnapshot().panels,
        explorer: { visible: true, floating: false, rect: null },
      },
    });

    const beforeFocus = JSON.parse(
      localStorage.getItem("white-box-workspace-layout-v1") ?? "{}"
    );
    expect(beforeFocus.panels?.explorer?.visible).toBe(true);

    setComposerFocus(true);
    expect(getWorkspaceLayoutSnapshot().panels.explorer.visible).toBe(false);

    const afterFocus = JSON.parse(
      localStorage.getItem("white-box-workspace-layout-v1") ?? "{}"
    );
    expect(afterFocus.panels?.explorer?.visible).toBe(true);
  });

  it("allows toggling inspector during focus without losing exit snapshot", () => {
    applyWorkspaceLayoutState({
      ...getWorkspaceLayoutSnapshot(),
      panels: {
        ...getWorkspaceLayoutSnapshot().panels,
        inspectorContext: { visible: true, floating: false, rect: null },
      },
    });
    setComposerFocus(true);
    toggleFocusInspector();
    expect(getWorkspaceLayoutSnapshot().panels.inspectorContext.visible).toBe(false);

    setComposerFocus(false);
    expect(getWorkspaceLayoutSnapshot().panels.inspectorContext.visible).toBe(true);
  });

  it("defines score-only layout without side rails", () => {
    expect(COMPOSER_FOCUS_LAYOUT.showLeftPanel).toBe(false);
    expect(COMPOSER_FOCUS_LAYOUT.showLeftRail).toBe(false);
    expect(COMPOSER_FOCUS_LAYOUT.showRightRail).toBe(false);
    expect(COMPOSER_FOCUS_LAYOUT.showNotation).toBe(true);
    expect(COMPOSER_FOCUS_LAYOUT.showFullScore).toBe(false);
  });
});
