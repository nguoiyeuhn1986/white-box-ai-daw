import { describe, expect, it, beforeEach, vi } from "vitest";
import {
  loadPanelLayout,
  savePanelLayout,
  setPanelOpen,
} from "@/lib/panelLayoutStorage";
import { DEFAULT_PANEL_OPEN } from "@/types/panelLayout";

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

describe("panelLayoutStorage", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", createStorage());
  });

  it("returns defaults when storage is empty", () => {
    expect(loadPanelLayout()).toEqual(DEFAULT_PANEL_OPEN);
  });

  it("persists panel open state", () => {
    const next = setPanelOpen("notation", false);
    expect(next.notation).toBe(false);
    expect(loadPanelLayout().notation).toBe(false);
  });

  it("merges unknown keys safely", () => {
    savePanelLayout({ ...DEFAULT_PANEL_OPEN, ai_dashboard: true });
    const loaded = loadPanelLayout();
    expect(loaded.ai_dashboard).toBe(true);
    expect(loaded.notation).toBe(DEFAULT_PANEL_OPEN.notation);
  });
});
