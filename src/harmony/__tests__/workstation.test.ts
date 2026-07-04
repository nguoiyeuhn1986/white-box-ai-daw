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
