import { describe, expect, it } from "vitest";
import {
  buildHarmonyTimelineModel,
  displayLabelForCell,
} from "@/lib/harmonyTimelineView";
import type { Tracks } from "@/types/music";

const emptyTracks: Tracks = {
  strings: [],
  woodwinds: [],
  brass: [],
  percussion: [],
};

describe("harmonyTimelineView", () => {
  it("builds per-measure harmony cells with roman display", () => {
    const model = buildHarmonyTimelineModel({
      tracks: emptyTracks,
      measureChords: { 0: "C", 1: "F", 2: "G", 3: "C" },
      timeSignature: "4/4",
      homeKey: "C",
      harmonySystemId: "classical_common_practice",
    });

    expect(model.cells.length).toBeGreaterThanOrEqual(4);
    expect(model.cells[0]!.roman).toBe("I");
    expect(model.cells[1]!.roman).toBe("IV");
    expect(model.cells[2]!.roman).toBe("V");
    expect(model.cells[3]!.roman).toBe("I");
    expect(model.cells[3]!.cadence).toBe("PAC");
  });

  it("detects secondary dominant from slash chord", () => {
    const model = buildHarmonyTimelineModel({
      tracks: emptyTracks,
      measureChords: { 0: "C", 1: "D7/G" },
      timeSignature: "4/4",
      homeKey: "C",
      harmonySystemId: "classical_common_practice",
    });

    expect(model.cells[1]!.secondaryDominant).toBe("V/G");
  });

  it("displayLabelForCell respects mode", () => {
    const model = buildHarmonyTimelineModel({
      tracks: emptyTracks,
      measureChords: { 0: "G" },
      timeSignature: "4/4",
      homeKey: "C",
      harmonySystemId: "classical_common_practice",
    });
    const cell = model.cells[0]!;

    expect(displayLabelForCell(cell, "roman")).toBe("V");
    expect(displayLabelForCell(cell, "functional")).toBe("D");
    expect(displayLabelForCell(cell, "jazz")).toBe("G");
  });
});
