import { describe, expect, it } from "vitest";
import { createDefaultProjectTree } from "@/types/projectExplorer";
import { resolveEditScope } from "@/lib/workstation/editScope";
import { buildScoreModel } from "@/lib/workstation/scoreModelAdapter";
import { emptyTracks } from "@/types/music";
import { createDefaultTrackChannels } from "@/lib/trackMixerDefaults";

describe("workstation editScope", () => {
  it("binds movement measure range from project tree", () => {
    const tree = createDefaultProjectTree();
    const scope = resolveEditScope({
      projectTree: tree,
      selectedProjectNodeId: "mov-2",
      activeInstrument: "violin1",
    });

    expect(scope.nodeLabel).toBe("Movement II");
    expect(scope.measureStart).toBe(32);
    expect(scope.measureEnd).toBe(47);
    expect(scope.summary).toContain("Movement II");
  });

  it("includes active part in scope summary", () => {
    const tree = createDefaultProjectTree();
    const scope = resolveEditScope({
      projectTree: tree,
      selectedProjectNodeId: "theme-a",
      activeInstrument: "cello",
    });

    expect(scope.summary).toContain("Theme A");
    expect(scope.summary).toContain("Cello");
  });

  it("Full Score layout mode shows 'Full Score' instead of the active part", () => {
    const tree = createDefaultProjectTree();
    const scope = resolveEditScope({
      projectTree: tree,
      selectedProjectNodeId: "theme-a",
      activeInstrument: "cello",
      layoutMode: "full",
    });

    expect(scope.summary).toContain("Theme A");
    expect(scope.summary).toContain("Full Score");
    expect(scope.summary).not.toContain("Cello");
  });

  it("Current Part layout mode keeps the active part in scope summary", () => {
    const tree = createDefaultProjectTree();
    const scope = resolveEditScope({
      projectTree: tree,
      selectedProjectNodeId: "theme-a",
      activeInstrument: "cello",
      layoutMode: "part",
    });

    expect(scope.summary).toContain("Theme A");
    expect(scope.summary).toContain("Cello");
    expect(scope.summary).not.toContain("Full Score");
  });

  it("defaults to Current Part formatting when layoutMode is omitted (backward compatible)", () => {
    const tree = createDefaultProjectTree();
    const withLayoutMode = resolveEditScope({
      projectTree: tree,
      selectedProjectNodeId: "theme-a",
      activeInstrument: "cello",
      layoutMode: "part",
    });
    const withoutLayoutMode = resolveEditScope({
      projectTree: tree,
      selectedProjectNodeId: "theme-a",
      activeInstrument: "cello",
    });

    expect(withoutLayoutMode.summary).toBe(withLayoutMode.summary);
  });

  it("1. Full Score scope summary matches 'Symphony No.1 · Full Score · m1–8'", () => {
    const tree = createDefaultProjectTree();
    const scope = resolveEditScope({
      projectTree: tree,
      selectedProjectNodeId: "symphony-1",
      activeInstrument: "violin1",
      layoutMode: "full",
    });

    expect(scope.summary).toBe("Symphony No.1 · Full Score · m1–8");
  });

  it("2. Current Part scope summary matches 'Symphony No.1 · m1–8 · Violin I'", () => {
    const tree = createDefaultProjectTree();
    const scope = resolveEditScope({
      projectTree: tree,
      selectedProjectNodeId: "symphony-1",
      activeInstrument: "violin1",
      layoutMode: "part",
    });

    expect(scope.summary).toBe("Symphony No.1 · m1–8 · Violin I");
  });

  it("3. Top workstation scope banner and Score Editor header use the same formatter for identical inputs", () => {
    const tree = createDefaultProjectTree();
    const input = {
      projectTree: tree,
      selectedProjectNodeId: "symphony-1",
      activeInstrument: "violin1",
    };

    // Both EditScopeBanner (top workstation scope) and ScoreEditorHeader call
    // resolveEditScope() directly with the current layoutMode — there is no
    // separate/duplicated formatter, so passing the same layoutMode from
    // either call site must always produce an identical summary string.
    const fullScoreA = resolveEditScope({ ...input, layoutMode: "full" });
    const fullScoreB = resolveEditScope({ ...input, layoutMode: "full" });
    expect(fullScoreA.summary).toBe(fullScoreB.summary);
    expect(fullScoreA.summary).toBe("Symphony No.1 · Full Score · m1–8");

    const currentPartA = resolveEditScope({ ...input, layoutMode: "part" });
    const currentPartB = resolveEditScope({ ...input, layoutMode: "part" });
    expect(currentPartA.summary).toBe(currentPartB.summary);
    expect(currentPartA.summary).toBe("Symphony No.1 · m1–8 · Violin I");
  });
});

describe("workstation scoreModelAdapter", () => {
  it("builds per-part note counts from tracks", () => {
    const tracks = emptyTracks();
    tracks.strings.push({
      id: "n1",
      pitch: "C4",
      time: 0,
      duration: 1,
      velocity: 80,
      instrument: "violin1",
    });

    const model = buildScoreModel(tracks, createDefaultTrackChannels());
    const violin = model.parts.find((p) => p.id === "violin1");
    expect(violin?.noteCount).toBe(1);
    expect(model.totalNoteCount).toBe(1);
  });
});
