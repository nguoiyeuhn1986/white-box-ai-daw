import { describe, expect, it } from "vitest";
import {
  buildHarmonyTimelineFrameworkSnapshot,
  buildSuggestedModulations,
  detectCadenceLabel,
  voiceLeadingStatusFromScore,
} from "@/lib/harmonyTimelineFramework";
import type { Tracks } from "@/types/music";

const emptyTracks: Tracks = {
  strings: [],
  woodwinds: [],
  brass: [],
  percussion: [],
};

describe("harmonyTimelineFramework", () => {
  it("defaults timeline to I–IV–V–I in C major when no measure chords", () => {
    const snap = buildHarmonyTimelineFrameworkSnapshot({
      key: "C",
      harmonySystemId: "classical_common_practice",
      measureChords: {},
      tracks: emptyTracks,
      timeSignature: "4/4",
    });

    expect(snap.keyLabel).toContain("C Major");
    expect(snap.modeLabel).toBe("Ionian");
    expect(snap.timelineRomans).toEqual(["I", "IV", "V", "I"]);
    expect(snap.timelineDisplay).toBe("I → IV → V → I");
    expect(snap.cadenceLabel).toBe("PAC");
    expect(snap.currentModulation).toBe("None");
    expect(snap.harmonySystemLabel).toBe("Classical");
  });

  it("derives romans from measure chords", () => {
    const snap = buildHarmonyTimelineFrameworkSnapshot({
      key: "C",
      harmonySystemId: "classical_common_practice",
      measureChords: { 0: "C", 1: "F", 2: "G", 3: "C" },
      tracks: emptyTracks,
      timeSignature: "4/4",
    });

    expect(snap.timelineRomans).toEqual(["I", "IV", "V", "I"]);
    expect(snap.romanNumeralsDisplay).toBe("I IV V I");
  });

  it("suggests G, Am, Em from C major", () => {
    const suggestions = buildSuggestedModulations("C");
    const keys = suggestions.map((s) => s.key);
    expect(keys).toContain("G");
    expect(keys).toContain("Am");
    expect(keys).toContain("Em");
  });

  it("detectCadenceLabel recognizes PAC and deceptive", () => {
    expect(detectCadenceLabel(["I", "IV", "V", "I"])).toBe("PAC");
    expect(detectCadenceLabel(["I", "V", "vi"])).toBe("Deceptive");
    expect(detectCadenceLabel(["I", "IV", "I"])).toBe("Plagal");
  });

  it("voiceLeadingStatusFromScore thresholds", () => {
    expect(voiceLeadingStatusFromScore(90)).toBe("good");
    expect(voiceLeadingStatusFromScore(70)).toBe("fair");
    expect(voiceLeadingStatusFromScore(40)).toBe("poor");
    expect(voiceLeadingStatusFromScore(null)).toBe("unknown");
  });

  it("includes AI harmony suggestions", () => {
    const snap = buildHarmonyTimelineFrameworkSnapshot({
      key: "C",
      harmonySystemId: "classical_common_practice",
      measureChords: {},
      tracks: emptyTracks,
      timeSignature: "4/4",
    });

    expect(snap.suggestions.length).toBeGreaterThanOrEqual(3);
    expect(snap.suggestions.some((s) => s.action === "secondary_dominant")).toBe(
      true
    );
    expect(snap.nextSuggestionChips).toContain("Secondary Dominant");
    expect(snap.nextSuggestionChips).toContain("Modal Interchange");
  });

  it("derives chord symbol display from measure chords", () => {
    const snap = buildHarmonyTimelineFrameworkSnapshot({
      key: "D",
      harmonySystemId: "classical_common_practice",
      measureChords: { 0: "D", 1: "Bm", 2: "E7", 3: "A" },
      tracks: emptyTracks,
      timeSignature: "4/4",
    });

    expect(snap.keyLabel).toContain("D Major");
    expect(snap.modeLabel).toBe("Ionian");
    expect(snap.chordTimelineDisplay).toBe("D · Bm · E7 · A");
    expect(snap.cadenceLabel).toBe("Half");
  });

  it("builds 12 circle slots with active home key", () => {
    const snap = buildHarmonyTimelineFrameworkSnapshot({
      key: "C",
      harmonySystemId: "classical_common_practice",
      measureChords: {},
      tracks: emptyTracks,
      timeSignature: "4/4",
    });

    expect(snap.circleSlots).toHaveLength(12);
    expect(snap.circleSlots.some((s) => s.isActive)).toBe(true);
  });
});
