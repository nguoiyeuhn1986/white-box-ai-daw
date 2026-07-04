import { describe, expect, it, beforeEach, vi } from "vitest";
import {
  appendAiChatMessage,
  clearAiChat,
  getAiChatSnapshot,
} from "@/lib/aiComposerChatStore";
import { runAiQuickAction } from "@/lib/aiComposerActions";
import { getWorkspaceViewSnapshot, setWorkspaceView } from "@/lib/workspaceViewStore";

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

describe("aiComposerChatStore", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", createStorage());
    clearAiChat();
  });

  it("appends and persists chat messages", () => {
    appendAiChatMessage({ role: "user", content: "Mahler style development" });
    expect(getAiChatSnapshot()).toHaveLength(1);
    expect(getAiChatSnapshot()[0]?.content).toBe("Mahler style development");
  });
});

describe("runAiQuickAction", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", createStorage());
    clearAiChat();
    setWorkspaceView("compose");
  });

  it("switches to analysis mode", async () => {
    await runAiQuickAction("analyze");
    expect(getWorkspaceViewSnapshot()).toBe("analysis");
    expect(getAiChatSnapshot().some((m) => m.role === "assistant")).toBe(true);
  });
});
