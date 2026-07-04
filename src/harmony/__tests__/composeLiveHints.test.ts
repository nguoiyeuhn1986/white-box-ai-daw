import { describe, expect, it } from "vitest";
import { emptyTracks } from "@/types/music";
import { buildComposeLiveHints } from "@/lib/composeLiveHints";

const baseInput = {
  tracks: emptyTracks(),
  globalSettings: { tempo: 120, key: "C" },
  measureChords: {} as Record<number, string>,
  timeSignature: "4/4",
  mixerLevels: { strings: 70, woodwinds: 70, brass: 70, percussion: 70 },
  harmonySystemId: "classical",
  validationIssues: [],
  activeMeasure: null as number | null,
};

describe("composeLiveHints", () => {
  it("returns balanced phrase when notes exist and no validation issues", () => {
    const hints = buildComposeLiveHints({
      ...baseInput,
      tracks: {
        ...emptyTracks(),
        strings: [
          {
            id: "n1",
            pitch: "C4",
            duration: 1,
            velocity: 80,
            time: 0,
            instrument: "violin",
          },
        ],
      },
    });
    expect(hints.some((h) => h.id === "phrase-balanced")).toBe(true);
    expect(hints.find((h) => h.id === "phrase-balanced")?.message).toBe(
      "Phrase cân bằng"
    );
  });

  it("warns about voice leading when validation issues exist", () => {
    const hints = buildComposeLiveHints({
      ...baseInput,
      validationIssues: [
        {
          noteId: "n1",
          track: "strings",
          message: "Parallel fifths",
          suggestion: "D4",
        },
      ],
    });
    const vl = hints.find((h) => h.id === "voice-leading");
    expect(vl?.message).toBe("Voice Leading chưa tối ưu");
    expect(vl?.actionable).toBe(true);
  });

  it("warns about missing dominant preparation before tonic cadence", () => {
    const hints = buildComposeLiveHints({
      ...baseInput,
      measureChords: { 5: "Am", 6: "C" },
      activeMeasure: 6,
      tracks: {
        ...emptyTracks(),
        strings: [
          {
            id: "n1",
            pitch: "C4",
            duration: 1,
            velocity: 80,
            time: 0,
            instrument: "violin",
          },
        ],
      },
    });
    expect(hints.some((h) => h.id === "dominant-prep")).toBe(true);
    expect(hints.find((h) => h.id === "dominant-prep")?.message).toBe(
      "Thiếu Dominant Preparation"
    );
  });

  it("caps hints at four items", () => {
    const hints = buildComposeLiveHints({
      ...baseInput,
      measureChords: { 5: "Am", 6: "C" },
      activeMeasure: 6,
      validationIssues: [
        {
          noteId: "n1",
          track: "strings",
          message: "Issue",
        },
      ],
      tracks: {
        ...emptyTracks(),
        strings: Array.from({ length: 4 }, (_, i) => ({
          id: `n${i}`,
          pitch: "C4",
          duration: 1,
          velocity: 80,
          time: i,
          instrument: "violin",
        })),
      },
    });
    expect(hints.length).toBeLessThanOrEqual(4);
  });
});
