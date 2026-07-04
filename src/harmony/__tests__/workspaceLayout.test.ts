import { describe, expect, it, beforeEach, vi } from "vitest";
import {
  clampWorkspaceLayout,
  loadWorkspaceLayout,
  saveWorkspaceLayout,
} from "@/lib/workspaceLayoutStorage";
import {
  getWorkspaceLayoutSnapshot,
  isProductionDockVisible,
  resetWorkspaceLayoutForTests,
  setProductionDockTab,
  toggleProductionDockTab,
  toggleWorkspacePanel,
} from "@/lib/workspaceLayoutStore";
import { panelVisibilitySnapshot } from "@/lib/panelVisibility";
import { DEFAULT_WORKSPACE_LAYOUT } from "@/types/workspaceLayout";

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

describe("workspaceLayoutStorage", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", createStorage());
    resetWorkspaceLayoutForTests();
  });

  it("persists panel visibility and dimensions", () => {
    const custom = {
      ...DEFAULT_WORKSPACE_LAYOUT,
      explorerWidth: 300,
      panels: {
        ...DEFAULT_WORKSPACE_LAYOUT.panels,
        mixer: {
          ...DEFAULT_WORKSPACE_LAYOUT.panels.mixer,
          visible: false,
        },
      },
    };
    saveWorkspaceLayout(custom);
    const loaded = loadWorkspaceLayout();
    expect(loaded.explorerWidth).toBe(300);
    expect(loaded.panels.mixer.visible).toBe(false);
    expect(loaded.productionDockTab).toBe("tracks");
  });

  it("clamps dimensions to limits", () => {
    const clamped = clampWorkspaceLayout({
      ...DEFAULT_WORKSPACE_LAYOUT,
      explorerWidth: 50,
      timelineHeight: 999,
    });
    expect(clamped.explorerWidth).toBeGreaterThanOrEqual(160);
    expect(clamped.timelineHeight).toBeLessThanOrEqual(360);
  });
});

describe("workspaceLayoutStore", () => {
  beforeEach(() => {
    resetWorkspaceLayoutForTests();
  });

  it("toggles panel visibility", () => {
    expect(getWorkspaceLayoutSnapshot().panels.timeline.visible).toBe(false);
    toggleWorkspacePanel("timeline");
    expect(getWorkspaceLayoutSnapshot().panels.timeline.visible).toBe(true);
  });

  it("production dock tab persists and toggles", () => {
    setProductionDockTab("mixer");
    expect(getWorkspaceLayoutSnapshot().productionDockTab).toBe("mixer");
    expect(getWorkspaceLayoutSnapshot().panels.trackManager.visible).toBe(true);

    toggleProductionDockTab("mixer");
    expect(getWorkspaceLayoutSnapshot().panels.trackManager.visible).toBe(false);

    toggleProductionDockTab("tracks");
    expect(getWorkspaceLayoutSnapshot().productionDockTab).toBe("tracks");
    expect(getWorkspaceLayoutSnapshot().panels.trackManager.visible).toBe(true);
  });

  it("panel visibility snapshot reflects toggles", () => {
    toggleWorkspacePanel("explorer");
    const snap = panelVisibilitySnapshot(getWorkspaceLayoutSnapshot());
    const explorer = snap.find((p) => p.panelId === "explorer");
    expect(explorer?.visible).toBe(false);
    expect(isProductionDockVisible()).toBe(true);
  });
});
