import { describe, expect, it, beforeEach } from "vitest";
import { emptyTracks } from "@/types/music";
import { applyUnifiedSuggestion } from "@/lib/unifiedAiSuggestions";
import {
  buildHarmonyPreviewOverlay,
  canApplyHarmonySuggestion,
  confidenceLabel,
} from "@/lib/harmonySuggestionActions";
import {
  clearHarmonyPreviewOverlay,
  getHarmonyPreviewOverlay,
  resetHarmonyPreviewOverlayForTests,
  setHarmonyPreviewOverlay,
} from "@/lib/harmonyLanePreviewStore";
import { displayLabelForCell } from "@/lib/harmonyTimelineView";
import {
  getScoreEditorViewSnapshot,
  resetScoreEditorViewForTests,
  setHarmonyDisplayMode,
  setHarmonyLaneExpanded,
} from "@/lib/scoreEditorViewStore";
import type { AiSuggestion } from "@/types/aiSuggestions";
import type { HarmonyTimelineMeasureCell } from "@/types/harmonyTimeline";

const baseApplyState = {
  tracks: emptyTracks(),
  measureChords: { 7: "G", 8: "C" } as Record<number, string>,
  mixerLevels: { strings: 80, woodwinds: 70, brass: 60, percussion: 50 },
  globalSettings: { tempo: 120, key: "C", density: 0.5, year: 2026, style: "symphony" },
  timeSignature: "4/4",
  activeMeasure: 7,
};

function sampleSuggestion(overrides: Partial<AiSuggestion> = {}): AiSuggestion {
  return {
    id: "test-suggestion",
    kind: "improve_cadence",
    category: "harmony",
    title: "Strong Cadence",
    actionSummary: "m7 → m8: Add V or V7 before tonic resolution.",
    measureRange: [7, 8],
    confidence: 85,
    stars: 5,
    preview: "Dominant before tonic",
    explain: "Prepares authentic cadence.",
    reason: "Cadence strength",
    reasonBullets: [
      "Strengthens PAC cadence",
      "Improves tonal direction",
      "Current phrase lacks dominant preparation",
    ],
    expectedImprovement: "Clearer cadence",
    beforeAfter: {
      label: "Harmony",
      before: "m8: C",
      after: "m7: G · m8: C",
    },
    ...overrides,
  };
}

describe("harmony lane settings", () => {
  beforeEach(() => {
    resetScoreEditorViewForTests();
  });

  it("persists display mode and collapse state in snapshot", () => {
    setHarmonyDisplayMode("functional");
    setHarmonyLaneExpanded(false);
    const snap = getScoreEditorViewSnapshot();
    expect(snap.harmonyDisplayMode).toBe("functional");
    expect(snap.harmonyLaneExpanded).toBe(false);
  });

  it("switches display labels by mode without fabricating values", () => {
    const cell: HarmonyTimelineMeasureCell = {
      measure: 0,
      chord: "G",
      roman: "V",
      functional: "D",
      jazz: "G",
      secondaryDominant: null,
      modalMixture: null,
      borrowed: null,
      modulation: null,
      cadence: null,
      tension: 50,
      voiceLeadingScore: 70,
      parallelMotion: null,
      warnings: [],
    };
    expect(displayLabelForCell(cell, "roman")).toBe("V");
    expect(displayLabelForCell(cell, "functional")).toBe("D");
    expect(displayLabelForCell(cell, "jazz")).toBe("G");
  });
});

describe("harmony preview overlay", () => {
  beforeEach(() => {
    resetHarmonyPreviewOverlayForTests();
  });

  it("preview overlay does not mutate score state", () => {
    const suggestion = sampleSuggestion();
    const overlay = buildHarmonyPreviewOverlay(suggestion, baseApplyState);
    expect(overlay).not.toBeNull();
    setHarmonyPreviewOverlay(overlay!);
    expect(getHarmonyPreviewOverlay()?.measureRange).toEqual([7, 8]);
    expect(baseApplyState.measureChords[7]).toBe("G");
    clearHarmonyPreviewOverlay();
    expect(getHarmonyPreviewOverlay()).toBeNull();
  });
});

describe("harmony suggestion actions", () => {
  it("labels confidence tiers", () => {
    expect(confidenceLabel(90)).toBe("High");
    expect(confidenceLabel(65)).toBe("Medium");
    expect(confidenceLabel(40)).toBe("Low");
  });

  it("blocks apply when suggestion data is incomplete", () => {
    const gate = canApplyHarmonySuggestion(
      sampleSuggestion({ beforeAfter: undefined, harmonicRec: undefined }),
      baseApplyState
    );
    expect(gate.enabled).toBe(false);
    expect(gate.reason).toContain("incomplete");
  });

  it("allows apply when suggestion has before/after data", () => {
    const gate = canApplyHarmonySuggestion(sampleSuggestion(), baseApplyState);
    expect(gate.enabled).toBe(true);
  });

  it("apply changes cloned state while preview input stays unchanged", () => {
    const before = { ...baseApplyState.measureChords };
    const patched = applyUnifiedSuggestion(sampleSuggestion(), baseApplyState);
    expect(baseApplyState.measureChords).toEqual(before);
    expect(patched.measureChords).toBeDefined();
  });
});

describe("compact lane visibility", () => {
  beforeEach(() => {
    resetScoreEditorViewForTests();
  });

  it("defaults to expanded compact lane in normal score mode", () => {
    const snap = getScoreEditorViewSnapshot();
    expect(snap.harmonyLaneExpanded).toBe(true);
    expect(snap.harmonyAnalysisMode).toBe(false);
  });
});
