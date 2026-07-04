import { describe, expect, it } from "vitest";
import { createNote, emptyTracks } from "@/types/music";
import {
  buildHarmonicTensionStrip,
  buildMusicalHeatmaps,
  percentToBlocks,
  tensionValueToChar,
} from "@/lib/musicalHeatmaps";

describe("musicalHeatmaps", () => {
  it("renders tension strip with block characters", () => {
    const strip = buildHarmonicTensionStrip([90, 80, 70, 60, 50, 40, 30, 20]);
    expect(strip.length).toBe(10);
    expect(strip).toMatch(/[▁▂▃▄▅▆▇█]+/);
    expect(tensionValueToChar(100)).toBe("█");
    expect(tensionValueToChar(0)).toBe("▁");
  });

  it("builds instrument density rows", () => {
    const snap = buildMusicalHeatmaps({
      tracks: {
        ...emptyTracks(),
        strings: Array.from({ length: 7 }, (_, i) =>
          createNote({
            pitch: "G4",
            duration: 1,
            velocity: 80,
            time: i,
            instrument: "violin1",
          })
        ),
        brass: Array.from({ length: 3 }, (_, i) =>
          createNote({
            pitch: "G4",
            duration: 1,
            velocity: 90,
            time: i,
            instrument: "horn",
          })
        ),
        woodwinds: Array.from({ length: 4 }, (_, i) =>
          createNote({
            pitch: "E5",
            duration: 1,
            velocity: 70,
            time: i,
            instrument: "flute",
          })
        ),
        percussion: [
          createNote({
            pitch: "C3",
            duration: 1,
            velocity: 100,
            time: 0,
            instrument: "timpani",
          }),
        ],
      },
      measureChords: { 0: "C", 1: "F", 2: "G", 3: "C" },
      timeSignature: "4/4",
      homeKey: "C",
    });

    expect(snap.hasData).toBe(true);
    expect(snap.instrumentDensity.find((r) => r.label === "Strings")?.blocks).toBe(
      "████████"
    );
    expect(snap.instrumentDensity.find((r) => r.label === "Brass")?.blocks.length).toBe(
      3
    );
    expect(snap.dynamicCurve.length).toBeGreaterThanOrEqual(3);
    expect(snap.registerHeatmap).toHaveLength(3);
    expect(percentToBlocks(100)).toBe("████████");
  });
});
