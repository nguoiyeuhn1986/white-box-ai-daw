import { describe, expect, it } from "vitest";
import { createNote } from "@/types/music";
import { HarmonicSimilarityEngine } from "@/harmony";

function note(pitch: string, time: number, duration = 1) {
  return createNote({
    pitch,
    duration,
    velocity: 80,
    time,
    instrument: "violin",
    track: "strings",
  });
}

describe("HarmonicSimilarityEngine", () => {
  const engine = new HarmonicSimilarityEngine();

  it("identical progressions score very high", () => {
    const chords = { 0: "C", 1: "F", 2: "G", 3: "C" };
    const result = engine.compareProgressions(
      { key: "C", measureChords: chords },
      { key: "C", measureChords: chords }
    );

    expect(result.score).toBeGreaterThanOrEqual(95);
    expect(result.repetitionRisk).toBe("high");
    expect(result.breakdown.harmonic).toBeGreaterThanOrEqual(95);
  });

  it("related progressions score moderate", () => {
    const a = { 0: "C", 1: "F", 2: "G", 3: "C" };
    const b = { 0: "C", 1: "Am", 2: "Dm", 3: "G" };
    const result = engine.compareProgressions(
      { key: "C", measureChords: a },
      { key: "C", measureChords: b }
    );

    expect(result.score).toBeGreaterThan(20);
    expect(result.score).toBeLessThan(90);
  });

  it("different functional patterns score lower than identical", () => {
    const a = { 0: "C", 1: "F", 2: "G", 3: "C" };
    const b = { 0: "C", 1: "Am", 2: "Dm", 3: "G" };
    const identical = engine.compareProgressions(
      { key: "C", measureChords: a },
      { key: "C", measureChords: a }
    );
    const result = engine.compareProgressions(
      { key: "C", measureChords: a },
      { key: "C", measureChords: b }
    );

    expect(result.score).toBeLessThan(identical.score);
    expect(result.score).toBeLessThan(90);
  });

  it("same roman pattern in different keys scores high (functional match)", () => {
    const a = { 0: "C", 1: "F", 2: "G", 3: "C" };
    const b = { 0: "Eb", 1: "Ab", 2: "Bb", 3: "Eb" };
    const result = engine.compareProgressions(
      { key: "C", measureChords: a },
      { key: "Eb", measureChords: b }
    );
    expect(result.score).toBeGreaterThanOrEqual(90);
  });

  it("identical themes score high", () => {
    const motif = [note("C4", 0), note("E4", 1), note("G4", 2), note("C5", 3)];
    const result = engine.compareThemes({ notes: motif }, { notes: [...motif] });
    expect(result.score).toBeGreaterThanOrEqual(90);
    expect(result.breakdown.melodic).toBeGreaterThanOrEqual(85);
  });

  it("transposed contour keeps moderate-high similarity", () => {
    const a = [note("C4", 0), note("D4", 1), note("E4", 2)];
    const b = [note("G4", 0), note("A4", 1), note("B4", 2)];
    const result = engine.compareThemes({ notes: a }, { notes: b });
    expect(result.breakdown.melodic).toBeGreaterThan(40);
  });

  it("contrasting themes score low", () => {
    const a = [note("C4", 0), note("C4", 1), note("C4", 2)];
    const b = [note("F#4", 0), note("B4", 1), note("E5", 2)];
    const result = engine.compareThemes({ notes: a }, { notes: b });
    expect(result.score).toBeLessThan(70);
  });

  it("compareSegments blends melody and harmony", () => {
    const chords = { 0: "C", 1: "F", 2: "G", 3: "C" };
    const motif = [note("C4", 0), note("E4", 1), note("G4", 2)];

    const result = engine.compareSegments(
      { key: "C", notes: motif, measureChords: chords },
      { key: "C", notes: [...motif], measureChords: chords }
    );

    expect(result.kind).toBe("segment");
    expect(result.breakdown.harmonic).not.toBeNull();
    expect(result.breakdown.melodic).not.toBeNull();
    expect(result.score).toBeGreaterThanOrEqual(90);
  });

  it("compareThemeToLibrary returns best match", () => {
    const motif = [note("C4", 0), note("E4", 1), note("G4", 2)];
    const other = [note("D4", 0), note("F4", 1), note("A4", 2)];

    const { best, matches } = engine.compareThemeToLibrary(
      { notes: motif },
      [
        { id: "a", name: "Same", notes: motif },
        { id: "b", name: "Other", notes: other },
      ]
    );

    expect(best?.id).toBe("a");
    expect(best!.result.score).toBeGreaterThan(matches[1]!.result.score);
  });

  it("variation equals 100 minus score", () => {
    const result = engine.compareProgressions(
      { key: "C", romans: ["I", "IV", "V", "I"] },
      { key: "G", romans: ["I", "ii", "V", "I"] }
    );
    expect(result.variation).toBe(100 - result.score);
  });
});
