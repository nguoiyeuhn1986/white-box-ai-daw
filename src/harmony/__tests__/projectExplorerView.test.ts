import { describe, expect, it } from "vitest";
import { findProjectNode } from "@/lib/projectExplorerTree";
import { createDefaultProjectTree } from "@/types/projectExplorer";
import { buildExplorerDisplayTree } from "@/lib/projectExplorerView";
import type { ThemeLibraryEntry } from "@/types/themeLibrary";

describe("projectExplorerView", () => {
  it("gắn theme library vào nhánh AI Drafts", () => {
    const tree = createDefaultProjectTree();
    const drafts: ThemeLibraryEntry[] = [
      {
        id: "t1",
        name: "Draft A",
        themeLineName: "Theme A",
        version: 2,
        tracks: { strings: [], woodwinds: [], brass: [], percussion: [] },
        style: "romantic",
        sourceMotif: [],
        sourcePhrase: [],
        durationBeats: 8,
        preview: "C4 D4 E4",
        noteCount: 3,
        measureCount: 2,
        favorite: false,
        createdAt: 1,
        aiGoal: "COMPOSE",
        leitmotif: null,
      },
    ];

    const display = buildExplorerDisplayTree(tree, drafts);
    const aiFolder = findProjectNode(display, "folder-ai-drafts");
    expect(aiFolder?.children).toHaveLength(1);
    expect(aiFolder?.children[0]?.name).toBe("Theme A v2");
    expect(aiFolder?.children[0]?.id).toBe("draft-t1");
  });
});
