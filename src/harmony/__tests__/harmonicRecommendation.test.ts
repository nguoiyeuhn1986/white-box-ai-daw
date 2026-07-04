import { describe, expect, it } from "vitest";
import { createNote } from "@/types/music";
import { HarmonicRecommendationEngine } from "@/harmony";

describe("HarmonicRecommendationEngine", () => {
  const engine = new HarmonicRecommendationEngine();

  const baseInput = {
    key: "C",
    harmonySystemId: "classical_common_practice" as const,
    measureChords: { 0: "C", 1: "F", 2: "G", 3: "C" },
    tracks: {
      strings: [
        createNote({
          pitch: "C4",
          duration: 1,
          velocity: 80,
          time: 0,
          instrument: "violin",
        }),
        createNote({
          pitch: "E4",
          duration: 1,
          velocity: 80,
          time: 1,
          instrument: "violin",
        }),
      ],
      woodwinds: [],
      brass: [],
      percussion: [],
    },
    activeMeasure: 2,
  };

  it("returns recommendations across all copilot categories", () => {
    const snap = engine.recommend(baseInput);
    expect(snap.recommendations.length).toBeGreaterThan(5);
    expect(snap.byCategory.next_chord.length).toBeGreaterThan(0);
    expect(snap.byCategory.cadence.length).toBeGreaterThan(0);
    expect(snap.byCategory.modulation.length).toBeGreaterThan(0);
    expect(snap.byCategory.reharmonization.length).toBeGreaterThan(0);
    expect(snap.byCategory.voice_leading.length).toBeGreaterThan(0);
  });

  it("next chord suggestions include roman and reason", () => {
    const snap = engine.recommend(baseInput);
    const next = snap.byCategory.next_chord[0]!;
    expect(next.roman).toBeTruthy();
    expect(next.chord).toBeTruthy();
    expect(next.reasonEn.length).toBeGreaterThan(10);
    expect(next.reasonVi.length).toBeGreaterThan(10);
    expect(next.patch?.action).toBe("set_chord");
  });

  it("cadence PAC suggestion patches tail chords", () => {
    const snap = engine.recommend({
      ...baseInput,
      measureChords: { 0: "C", 1: "F", 2: "Am", 3: "Dm" },
    });
    const pac = snap.byCategory.cadence.find((c) => c.id === "cadence_pac");
    expect(pac).toBeDefined();
    expect(pac!.patch?.measureChords).toBeDefined();
  });

  it("modulation suggestions include target key and modulate patch", () => {
    const snap = engine.recommend(baseInput);
    const mod = snap.byCategory.modulation[0]!;
    expect(mod.targetKey).toBeTruthy();
    expect(mod.patch?.action).toBe("modulate");
  });

  it("reharm includes secondary dominant when V present", () => {
    const snap = engine.recommend(baseInput);
    const sec = snap.byCategory.reharmonization.find(
      (r) => r.id === "reharm_secondary_dominant"
    );
    expect(sec).toBeDefined();
    expect(sec!.chord).toMatch(/D/i);
  });

  it("voice leading recommendations explain SATB", () => {
    const snap = engine.recommend(baseInput);
    const vl = snap.byCategory.voice_leading[0]!;
    expect(vl.reasonVi).toBeTruthy();
  });
});
