import { describe, expect, it, beforeEach, vi } from "vitest";
import { getComposerFocusSnapshot, setComposerFocus } from "@/lib/composerFocusStore";
import { notifyGenerateComplete } from "@/lib/notifyGenerateComplete";
import {
  getWorkstationBottomOpenSnapshot,
  getWorkstationBottomTabSnapshot,
  resetWorkstationPanelForTests,
} from "@/lib/workstationStore";
import { setWorkspaceView } from "@/lib/workspaceViewStore";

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

describe("notifyGenerateComplete", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", createStorage());
    vi.stubGlobal("sessionStorage", createStorage());
    setWorkspaceView("compose");
    setComposerFocus(false);
    resetWorkstationPanelForTests();
  });

  it("opens AI console in compose mode", () => {
    notifyGenerateComplete();
    expect(getWorkstationBottomOpenSnapshot()).toBe(true);
    expect(getWorkstationBottomTabSnapshot()).toBe("ai");
  });

  it("opens AI console in composer focus mode", () => {
    setWorkspaceView("orchestration");
    setComposerFocus(true);
    notifyGenerateComplete();
    expect(getWorkstationBottomOpenSnapshot()).toBe(true);
    expect(getWorkstationBottomTabSnapshot()).toBe("ai");
    expect(getComposerFocusSnapshot()).toBe(true);
  });

  it("opens AI console in analysis mode", () => {
    setWorkspaceView("analysis");
    notifyGenerateComplete();
    expect(getWorkstationBottomOpenSnapshot()).toBe(true);
    expect(getWorkstationBottomTabSnapshot()).toBe("ai");
  });

  it("does not open AI console in harmony mode", () => {
    setWorkspaceView("harmony");
    notifyGenerateComplete();
    expect(getWorkstationBottomTabSnapshot()).toBe("timeline");
  });
});
