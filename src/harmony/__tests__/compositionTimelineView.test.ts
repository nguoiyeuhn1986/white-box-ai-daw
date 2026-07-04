import { describe, expect, it } from "vitest";
import { createDefaultProjectTree } from "@/types/projectExplorer";
import { emptyTracks } from "@/types/music";
import { buildCompositionTimelineModel } from "@/lib/compositionTimelineView";

const baseInput = {
  projectTree: createDefaultProjectTree(),
  totalMeasures: 80,
  measureChords: { 12: "C", 13: "F", 14: "G", 15: "C" } as Record<number, string>,
  globalKey: "C",
  tempo: 120,
  tempoWord: "Allegro" as const,
  selectedProjectNodeId: "theme-b" as string | null,
  activeMeasure: null as number | null,
  playheadMeasure: 0,
  step: "HARMONY" as const,
  tracks: emptyTracks(),
  aiPrompt: "symphony",
  leitmotif: null,
  timeSignature: "4/4",
  overview: false,
};

describe("compositionTimelineView", () => {
  it("builds full hierarchy lanes", () => {
    const model = buildCompositionTimelineModel(baseInput);
    const laneIds = model.lanes.map((l) => l.id);
    expect(laneIds).toContain("movement");
    expect(laneIds).toContain("section");
    expect(laneIds).toContain("theme");
    expect(laneIds).toContain("phrase");
    expect(laneIds).toContain("motif");
    expect(laneIds).toContain("harmony");
    expect(laneIds).toContain("tempo");
    expect(laneIds).toContain("key");
    expect(laneIds).toContain("cadence");
    expect(laneIds).toContain("markers");
    expect(laneIds).toContain("progress");
  });

  it("collapses to overview lanes", () => {
    const model = buildCompositionTimelineModel({ ...baseInput, overview: true });
    expect(model.lanes.map((l) => l.id)).toEqual([
      "movement",
      "section",
      "harmony",
      "progress",
    ]);
  });

  it("includes harmony blocks from measure chords", () => {
    const model = buildCompositionTimelineModel(baseInput);
    const harmony = model.lanes.find((l) => l.id === "harmony");
    expect(harmony?.blocks.some((b) => b.label === "G")).toBe(true);
  });

  it("highlights selected explorer node regions", () => {
    const model = buildCompositionTimelineModel(baseInput);
    expect(model.highlightedBlockIds.has("theme-b")).toBe(true);
  });
});
