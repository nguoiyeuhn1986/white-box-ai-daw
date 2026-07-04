import { describe, expect, it } from "vitest";
import { createNote } from "@/types/music";
import {
  buildMeasureStaveNotes,
  getDisplayNotationNotes,
  layoutScoreVoicesForRender,
  measureStaveWidthForTickables,
  measureStaveWidthsForScore,
  repairTracksNotation,
  trackNeedsNotationRepair,
} from "@/lib/notationUtils";

describe("notation layout — tránh chồng nốt", () => {
  it("phát hiện 180 nốt cùng phách cần sửa", () => {
    const notes = Array.from({ length: 180 }, () =>
      createNote({
        pitch: "E4",
        duration: 0.5,
        velocity: 80,
        time: 0,
        instrument: "violin1",
        writtenDuration: "8",
      })
    );
    expect(trackNeedsNotationRepair(notes, 4)).toBe(true);
  });

  it("xếp tuần tự tối đa 8 móc đơn/ô khuông", () => {
    const notes = Array.from({ length: 180 }, () =>
      createNote({
        pitch: "E4",
        duration: 0.5,
        velocity: 80,
        time: 0,
        instrument: "violin1",
        writtenDuration: "8",
      })
    );
    const display = getDisplayNotationNotes(notes, 4);
    const layout = layoutScoreVoicesForRender(display, 4, 8);

    for (let m = 0; m < layout.measureCount; m++) {
      const trebleSpecs = buildMeasureStaveNotes(
        layout.treble[m] ?? [],
        m * 4,
        4
      );
      const bassSpecs = buildMeasureStaveNotes(layout.bass[m] ?? [], m * 4, 4);
      expect(trebleSpecs.length).toBeLessThanOrEqual(8);
      expect(bassSpecs.length).toBeLessThanOrEqual(8);
    }
  });

  it("mở rộng chiều rộng ô khi có nhiều đầu nốt", () => {
    expect(measureStaveWidthForTickables(32)).toBeGreaterThan(
      measureStaveWidthForTickables(4)
    );
  });

  it("repairTracksNotation sửa track strings sau orchestration giả lập", () => {
    const chordNotes = Array.from({ length: 45 }, (_, i) =>
      createNote({
        pitch: "E5",
        duration: 0.5,
        velocity: 80,
        time: i * 0.5,
        instrument: "violin1",
        writtenDuration: "8",
      })
    );
    const tracks = repairTracksNotation(
      {
        strings: chordNotes.flatMap((n) => [
          createNote({
            pitch: "E5",
            duration: n.duration,
            velocity: n.velocity,
            time: n.time,
            instrument: "violin1",
        writtenDuration: "8",
          }),
          createNote({
            pitch: "G4",
            duration: n.duration,
            velocity: n.velocity,
            time: n.time,
            instrument: "violin1",
        writtenDuration: "8",
          }),
          createNote({
            pitch: "C4",
            duration: n.duration,
            velocity: n.velocity,
            time: n.time,
            instrument: "violin1",
        writtenDuration: "8",
          }),
          createNote({
            pitch: "G3",
            duration: n.duration,
            velocity: n.velocity,
            time: n.time,
            instrument: "violin1",
        writtenDuration: "8",
          }),
        ]),
        woodwinds: [],
        brass: [],
        percussion: [],
      },
      4
    );
    expect(tracks.strings.length).toBe(180);
    expect(trackNeedsNotationRepair(tracks.strings, 4)).toBe(false);

    const layout = layoutScoreVoicesForRender(tracks.strings, 4);
    const widths = measureStaveWidthsForScore(
      layout.treble,
      layout.bass,
      4
    );
    expect(widths.every((w) => w >= 170)).toBe(true);
  });
});
