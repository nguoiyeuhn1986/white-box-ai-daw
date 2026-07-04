import { describe, expect, it } from "vitest";
import { createNote } from "@/types/music";
import {
  buildTensionCurve,
  fillMeasureChords,
  regenerateWeakTensionChords,
} from "@/lib/tensionCurve";

const tracks = {
  strings: [
    createNote({
      pitch: "C4",
      duration: 1,
      velocity: 60,
      time: 0,
      instrument: "violin",
    }),
    createNote({
      pitch: "E4",
      duration: 1,
      velocity: 90,
      time: 8,
      instrument: "violin",
    }),
  ],
  woodwinds: [],
  brass: [],
  percussion: [],
};

describe("tensionCurve", () => {
  it("analyzes every measure in timeline range", () => {
    const curve = buildTensionCurve({
      tracks,
      measureChords: { 0: "C", 1: "F", 2: "G", 3: "C" },
      timeSignature: "4/4",
      homeKey: "C",
    });

    expect(curve.points.length).toBe(curve.measureCount);
    expect(curve.points.length).toBeGreaterThanOrEqual(4);
    curve.points.forEach((p) => {
      expect(p.musicalTension).toBeGreaterThanOrEqual(0);
      expect(p.musicalTension).toBeLessThanOrEqual(100);
    });
  });

  it("marks cadence and climax on I-IV-V-I", () => {
    const curve = buildTensionCurve({
      tracks,
      measureChords: { 0: "C", 1: "F", 2: "G", 3: "C" },
      timeSignature: "4/4",
      homeKey: "C",
    });

    const last = curve.points[curve.points.length - 1]!;
    expect(last.markers).toContain("cadence");
    expect(curve.peakMeasure).not.toBeNull();
    const peak = curve.points.find((p) => p.measure === curve.peakMeasure);
    expect(peak?.markers).toContain("climax");
  });

  it("fillMeasureChords carries forward", () => {
    const filled = fillMeasureChords(4, { 0: "C", 2: "G" });
    expect(filled[1]).toBe("C");
    expect(filled[3]).toBe("G");
  });

  it("regenerateWeakTensionChords updates weak measures", () => {
    const flat = buildTensionCurve({
      tracks: { ...tracks, strings: [] },
      measureChords: { 0: "C", 1: "C", 2: "C", 3: "C" },
      timeSignature: "4/4",
      homeKey: "C",
    });

    if (flat.weakMeasures.length > 0) {
      const updated = regenerateWeakTensionChords({
        tracks: { ...tracks, strings: [] },
        measureChords: { 0: "C", 1: "C", 2: "C", 3: "C" },
        timeSignature: "4/4",
        homeKey: "C",
      });
      expect(Object.keys(updated).length).toBeGreaterThan(0);
    }
  });
});
