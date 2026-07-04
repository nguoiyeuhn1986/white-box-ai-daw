import { describe, expect, it, beforeEach } from "vitest";
import {
  getComposeMainTabSnapshot,
  resetComposeMainTabForTests,
  setComposeMainTab,
  toggleAiSuggestionsTab,
} from "@/lib/composeMainTabStore";
import {
  getWorkspaceLayoutSnapshot,
  resetWorkspaceLayoutForTests,
  toggleTimelineDockTab,
} from "@/lib/workspaceLayoutStore";
import { getWorkstationBottomTabSnapshot, resetWorkstationPanelForTests } from "@/lib/workstationStore";

describe("composeMainTabStore", () => {
  beforeEach(() => {
    resetComposeMainTabForTests();
  });

  it("defaults to Score tab", () => {
    expect(getComposeMainTabSnapshot()).toBe("compose");
  });

  it("toggles AI Suggestions tab", () => {
    toggleAiSuggestionsTab();
    expect(getComposeMainTabSnapshot()).toBe("ai_suggestions");
    toggleAiSuggestionsTab();
    expect(getComposeMainTabSnapshot()).toBe("compose");
  });

  it("sets explicit tab", () => {
    setComposeMainTab("analyze");
    expect(getComposeMainTabSnapshot()).toBe("analyze");
  });
});

describe("toggleTimelineDockTab", () => {
  beforeEach(() => {
    resetWorkspaceLayoutForTests();
    resetWorkstationPanelForTests();
  });

  it("shows harmony timeline when hidden", () => {
    toggleTimelineDockTab("harmony");
    expect(getWorkspaceLayoutSnapshot().panels.timeline.visible).toBe(true);
    expect(getWorkstationBottomTabSnapshot()).toBe("harmony");
  });

  it("hides timeline when same tab toggled again", () => {
    toggleTimelineDockTab("harmony");
    toggleTimelineDockTab("harmony");
    expect(getWorkspaceLayoutSnapshot().panels.timeline.visible).toBe(false);
  });
});
