import { describe, expect, it } from "vitest";
import { createDefaultProjectTree } from "@/types/projectExplorer";
import {
  abbreviateSectionLabel,
  activeMovementRow,
  buildMiniTimelineRows,
  buildSectionMarkers,
  filterVisibleTimelineRows,
  regionWidthPercent,
} from "@/lib/miniTimeline";

describe("miniTimeline", () => {
  it("builds rows per movement with section regions", () => {
    const tree = createDefaultProjectTree();
    const rows = buildMiniTimelineRows(tree, 80);
    expect(rows.length).toBe(4);
    expect(rows[0].movementLabel).toBe("Movement I");
    expect(rows[0].regions.length).toBeGreaterThan(0);
    expect(rows[0].regions[0].label).toBe("Introduction");
    expect(rows[0].regions[0].shortLabel).toBe("Intro");
  });

  it("abbreviates common section names", () => {
    expect(abbreviateSectionLabel("Introduction")).toBe("Intro");
    expect(abbreviateSectionLabel("Recapitulation")).toBe("Recap");
  });

  it("builds clickable section markers", () => {
    const tree = createDefaultProjectTree();
    const rows = buildMiniTimelineRows(tree, 80);
    const markers = buildSectionMarkers(rows[0].regions);
    expect(markers[0].measure).toBe(0);
    expect(markers[0].label).toBe("Intro");
  });

  it("computes region width as share of total measures", () => {
    expect(regionWidthPercent(0, 3, 8)).toBe(50);
  });

  it("hides movements beyond current score length", () => {
    const tree = createDefaultProjectTree();
    const rows = buildMiniTimelineRows(tree, 80);
    expect(filterVisibleTimelineRows(rows, 8).length).toBe(1);
    expect(filterVisibleTimelineRows(rows, 80).length).toBe(4);
  });

  it("picks active movement from measure index", () => {
    const tree = createDefaultProjectTree();
    const rows = buildMiniTimelineRows(tree, 80);
    const row = activeMovementRow(rows, 34, 80);
    expect(row?.movementLabel).toBe("Movement II");
  });
});
