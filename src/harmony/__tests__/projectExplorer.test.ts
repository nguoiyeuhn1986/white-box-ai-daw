import { describe, expect, it } from "vitest";
import {
  countProjectNodesByType,
  createDefaultProjectTree,
  defaultExpandedIds,
  getSymphonyRoot,
} from "@/types/projectExplorer";
import {
  findProjectNode,
  insertProjectNode,
  patchProjectNodeMeta,
  patchProjectNodeTiming,
  saveProjectNodeVersion,
  PROJECT_NODE_ICONS,
} from "@/lib/projectExplorerTree";
import { filterExplorerTree } from "@/lib/projectExplorerFilter";
import { computeExplorerExpandedIds } from "@/lib/projectExplorerMeasure";
import { highlightedTimelineRegionIds } from "@/lib/projectExplorerTimeline";
import { buildMiniTimelineRows } from "@/lib/miniTimeline";

describe("projectExplorer tree", () => {
  const tree = createDefaultProjectTree();
  const symphony = getSymphonyRoot(tree);

  it("có hierarchy project → symphony → movement → theme → phrase → motif", () => {
    expect(tree.type).toBe("project");
    expect(symphony.name).toBe("Symphony No.1");

    const mov1 = findProjectNode(tree, "mov-1")!;
    expect(mov1.children.map((s) => s.name)).toEqual([
      "Introduction",
      "Theme A",
      "Bridge",
      "Theme B",
      "Development",
      "Recapitulation",
      "Coda",
    ]);

    const themeA = findProjectNode(tree, "theme-a")!;
    expect(themeA.type).toBe("theme");
    expect(themeA.children.map((p) => p.name)).toEqual([
      "Phrase 1",
      "Phrase 2",
      "Motifs",
    ]);

    const motifs = findProjectNode(tree, "motifs-a")!;
    expect(motifs.type).toBe("folder");
    expect(motifs.children.every((m) => m.type === "motif")).toBe(true);
  });

  it("mặc định thu gọn movements không active — chỉ mở project + symphony", () => {
    const expanded = defaultExpandedIds(tree);
    expect(expanded).toContain("project-root");
    expect(expanded).toContain("symphony-1");
    expect(expanded).not.toContain("mov-1");
  });

  it("computeExplorerExpandedIds mở movement active và sections/themes bên trong", () => {
    const expanded = computeExplorerExpandedIds(tree, "theme-a");
    expect(expanded).toContain("mov-1");
    expect(expanded).toContain("theme-a");
    expect(expanded).not.toContain("mov-2");
    expect(expanded).not.toContain("phrase-a1");
  });

  it("đếm nodes theo type", () => {
    expect(countProjectNodesByType(tree, "movement")).toBe(4);
    expect(countProjectNodesByType(tree, "theme")).toBe(4);
    expect(countProjectNodesByType(tree, "motif")).toBeGreaterThanOrEqual(4);
  });

  it("cho phép kéo phrase vào trong section", () => {
    const moved = insertProjectNode(tree, "phrase-a1", "sec-bridge", "inside");
    const bridge = findProjectNode(moved, "sec-bridge")!;
    expect(bridge.children.some((c) => c.id === "phrase-a1")).toBe(true);
  });

  it("lưu meta: color, bookmark, pin, version history", () => {
    let next = patchProjectNodeMeta(tree, "theme-a", {
      colorTag: "#7c3aed",
      bookmarked: true,
      favorite: true,
      pinned: true,
    });
    const themeA = findProjectNode(next, "theme-a")!;
    expect(themeA.meta?.colorTag).toBe("#7c3aed");
    expect(themeA.meta?.bookmarked).toBe(true);
    expect(themeA.meta?.pinned).toBe(true);

    next = saveProjectNodeVersion(next, "theme-a");
    const saved = findProjectNode(next, "theme-a")!;
    expect(saved.meta?.version).toBe(2);
    expect(saved.meta?.versionHistory).toHaveLength(1);
  });

  it("filter bookmarks và structure", () => {
    const tagged = patchProjectNodeMeta(tree, "theme-a", {
      bookmarked: true,
    });
    const bookmarkOnly = filterExplorerTree(tagged, "", "bookmarks");
    expect(
      bookmarkOnly?.children[0]?.children[0]?.children.some((c) => c.id === "theme-a")
    ).toBe(true);

    const structure = filterExplorerTree(tree, "", "structure");
    expect(findProjectNode(structure!, "folder-ai-drafts")).toBeNull();
  });

  it("search motif by name", () => {
    const search = filterExplorerTree(tree, "motif α", "structure");
    expect(findProjectNode(search!, "motif-a1")).toBeTruthy();
  });

  it("đồng bộ timeline highlight khi chọn motif", () => {
    const rows = buildMiniTimelineRows(tree, 80);
    const regions = rows.flatMap((r) => r.regions);
    const hits = highlightedTimelineRegionIds(tree, "motif-a1", regions, 80);
    expect(hits.has("theme-a")).toBe(true);
  });

  it("có icon cho mọi node type", () => {
    expect(PROJECT_NODE_ICONS.theme).toBeTruthy();
    expect(PROJECT_NODE_ICONS.motif).toBeTruthy();
    expect(PROJECT_NODE_ICONS.folder).toBeTruthy();
  });

  it("cập nhật measureStart và measureEnd từ timeline", () => {
    const next = patchProjectNodeTiming(tree, "theme-a", {
      measureStart: 6,
      measureEnd: 14,
    });
    const theme = findProjectNode(next, "theme-a");
    expect(theme?.measureStart).toBe(6);
    expect(theme?.measureEnd).toBe(14);
  });
});
