import { describe, expect, it } from "vitest";
import { emptyTracks } from "@/types/music";
import {
  buildSuggestionBeforeAfter,
  generateUnifiedAiSuggestions,
} from "@/lib/unifiedAiSuggestions";

const baseInput = {
  tracks: {
    ...emptyTracks(),
    strings: Array.from({ length: 8 }, (_, i) => ({
      id: `s${i}`,
      pitch: "C4",
      duration: 1,
      velocity: 70,
      time: i,
      instrument: "violin",
    })),
    brass: Array.from({ length: 4 }, (_, i) => ({
      id: `b${i}`,
      pitch: "G4",
      duration: 1,
      velocity: 90,
      time: i,
      instrument: "trumpet",
    })),
    percussion: [
      {
        id: "p1",
        pitch: "C3",
        duration: 0.5,
        velocity: 80,
        time: 0.25,
        instrument: "timpani",
      },
    ],
  },
  globalSettings: {
    tempo: 120,
    key: "C",
    density: 80,
    year: 2024,
    style: "symphonic",
  },
  measureChords: { 0: "C", 1: "G", 2: "Am", 3: "F" },
  timeSignature: "4/4",
  mixerLevels: { strings: 70, woodwinds: 70, brass: 75, percussion: 70 },
};

const applyState = {
  tracks: baseInput.tracks,
  measureChords: baseInput.measureChords,
  mixerLevels: baseInput.mixerLevels,
  globalSettings: baseInput.globalSettings,
  timeSignature: baseInput.timeSignature,
};

describe("unifiedAiSuggestions", () => {
  it("returns starred suggestions with preview and actions metadata", () => {
    const list = generateUnifiedAiSuggestions(baseInput);
    expect(list.length).toBeGreaterThan(0);
    const first = list[0];
    expect(first.stars).toBeGreaterThanOrEqual(1);
    expect(first.stars).toBeLessThanOrEqual(5);
    expect(first.preview.length).toBeGreaterThan(0);
    expect(first.explain.length).toBeGreaterThan(0);
    expect(first.title.length).toBeGreaterThan(0);
    expect(first.actionSummary.length).toBeGreaterThan(0);
    expect(first.measureRange.length).toBe(2);
    expect(first.confidence).toBeGreaterThan(0);
    expect(first.reasonBullets.length).toBeGreaterThan(0);
    expect(["harmony", "counterpoint", "orchestration", "form"]).toContain(first.category);
  });

  it("includes card titles from the product spec", () => {
    const titles = generateUnifiedAiSuggestions(baseInput).map((s) => s.title);
    expect(
      titles.some((t) => /harmonic|cadence|modulation|orchestration|counterpoint|borrow/i.test(t))
    ).toBe(true);
  });

  it("action summaries include measure ranges", () => {
    const summaries = generateUnifiedAiSuggestions(baseInput).map((s) => s.actionSummary);
    expect(summaries.some((s) => /^m\d/.test(s))).toBe(true);
  });

  it("attaches before/after chord preview for borrow iv", () => {
    const list = generateUnifiedAiSuggestions(baseInput);
    const borrow = list.find((s) => s.kind === "borrow_iv_chord");
    expect(borrow?.beforeAfter).toBeDefined();
    expect(borrow?.beforeAfter?.before).toMatch(/C G Am F/);
    expect(borrow?.beforeAfter?.after).toMatch(/Fm/);
    expect(borrow?.beforeAfter?.after).toMatch(/C G/);
  });

  it("buildSuggestionBeforeAfter shows chord delta", () => {
    const list = generateUnifiedAiSuggestions(baseInput);
    const borrow = list.find((s) => s.kind === "borrow_iv_chord");
    expect(borrow).toBeDefined();
    const diff = buildSuggestionBeforeAfter(borrow!, applyState);
    expect(diff?.before).toBe("C G Am F");
    expect(diff?.after).toContain("Fm");
  });
});
