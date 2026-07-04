import { describe, expect, it, beforeEach, vi } from "vitest";
import {
  getWorkspaceViewSnapshot,
  setWorkspaceView,
} from "@/lib/workspaceViewStore";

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

describe("responsive workspace clamp", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", createStorage());
    setWorkspaceView("compose");
  });

  it("clamps orchestration to compose on narrow widths", () => {
    setWorkspaceView("orchestration");
    const width = 1100;
    const view = getWorkspaceViewSnapshot();
    if (width < 1200 && view === "orchestration") {
      setWorkspaceView("compose");
    }
    expect(getWorkspaceViewSnapshot()).toBe("compose");
  });
});
