import { describe, expect, it, beforeEach } from "vitest";
import { createNote, type Note } from "@/types/music";
import { generateHarmonization } from "@/lib/generateHarmonization";
import {
  createHarmonyContainer,
  resetDefaultHarmonyContainer,
  HarmonySystemFactory,
  HarmonyKnowledgeBase,
  HarmonyAnalyzer,
  type HarmonySystemId,
} from "@/harmony";

function sampleMelody(): Note[] {
  return [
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
    createNote({
      pitch: "G4",
      duration: 1,
      velocity: 80,
      time: 2,
      instrument: "violin",
    }),
    createNote({
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 3,
      instrument: "violin",
    }),
  ];
}

function stripIds(result: ReturnType<typeof generateHarmonization>) {
  const strip = (notes: Note[]) =>
    notes.map(({ pitch, duration, velocity, time, instrument }) => ({
      pitch,
      duration,
      velocity,
      time,
      instrument,
    }));
  return {
    soprano: strip(result.soprano),
    alto: strip(result.alto),
    tenor: strip(result.tenor),
    bass: strip(result.bass),
    chords: result.chords,
  };
}

describe("HarmonySystemFactory", () => {
  it("registers all ten built-in systems", () => {
    const kb = new HarmonyKnowledgeBase();
    const factory = new HarmonySystemFactory(kb);
    expect(factory.list()).toHaveLength(10);
    expect(factory.has("asian_vietnamese")).toBe(true);
    expect(factory.has("asian_japanese")).toBe(true);
  });

  it("creates systems implementing IHarmonySystem", () => {
    const container = createHarmonyContainer();
    const factory = container.resolve<HarmonySystemFactory>("HarmonySystemFactory");
    for (const id of factory.list()) {
      const system = factory.create(id);
      expect(system.id).toBe(id);
      expect(system.generateScale({ key: "C" }).pitchClasses.length).toBeGreaterThanOrEqual(5);
      expect(system.generateChords({ key: "C" }).length).toBeGreaterThan(0);
      expect(system.generateCadence({ key: "C" }).chords.length).toBeGreaterThan(0);
      expect(system.generateProgression({ key: "C" }).chords.length).toBeGreaterThan(0);
      expect(system.analyze({ key: "C" }).score).toBeGreaterThanOrEqual(0);
      expect(system.score({ key: "C" })).toBeGreaterThanOrEqual(0);
    }
  });

  it("exposes all ten systems through the engine", () => {
    const container = createHarmonyContainer();
    expect(container.engine.listSystems()).toHaveLength(10);
  });
});

describe("HarmonyEngine", () => {
  beforeEach(() => {
    resetDefaultHarmonyContainer();
  });

  it("harmonizes with classical system by default", () => {
    const container = createHarmonyContainer();
    const engine = container.engine;
    const melody = sampleMelody();
    const result = engine.harmonize(melody, "C");
    expect(result.chords).toEqual(["I", "iii", "V", "I"]);
    expect(result.soprano).toHaveLength(4);
    expect(result.bass).toHaveLength(4);
  });

  it("supports jazz progression system", () => {
    const container = createHarmonyContainer();
    const progression = container.engine.generateProgression(
      { key: "C", melody: sampleMelody() },
      "jazz"
    );
    expect(progression.chords.some((c) => c.includes("7") || c.includes("maj7"))).toBe(
      true
    );
  });
});

describe("generateHarmonization (legacy API)", () => {
  beforeEach(() => {
    resetDefaultHarmonyContainer();
  });

  it("preserves SATB output shape and chord analysis for C major arpeggio", () => {
    const melody = sampleMelody();
    const result = stripIds(generateHarmonization(melody, "C"));
    expect(result.chords).toEqual(["I", "iii", "V", "I"]);
    expect(result.soprano.map((n) => n.pitch)).toEqual(["C4", "E4", "G4", "C5"]);
    expect(result.bass[0].pitch).toMatch(/^C\d$/);
    expect(result.alto).toHaveLength(4);
    expect(result.tenor).toHaveLength(4);
  });

  it("returns empty chord list for empty melody", () => {
    const result = generateHarmonization([], "C");
    expect(result.chords).toEqual([]);
    expect(result.soprano).toEqual([]);
  });
});

describe("HarmonyAnalyzer", () => {
  it("scores all systems for a given context", () => {
    const container = createHarmonyContainer();
    const comparisons = container
      .resolve<HarmonyAnalyzer>("HarmonyAnalyzer")
      .compareSystems({ key: "C", melody: sampleMelody() });
    expect(comparisons).toHaveLength(10);
    comparisons.forEach((c) => {
      expect(c.score).toBeGreaterThanOrEqual(0);
      expect(c.score).toBeLessThanOrEqual(100);
    });
  });
});
