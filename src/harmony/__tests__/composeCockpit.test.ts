import { describe, expect, it } from "vitest";
import { createDefaultProjectTree } from "@/types/projectExplorer";
import { createNote, emptyTracks } from "@/types/music";
import {
  buildComposeCockpitSnapshot,
  COCKPIT_PIPELINE_STEPS,
} from "@/lib/composeCockpit";

const baseInput = {
  projectTree: createDefaultProjectTree(),
  tracks: {
    ...emptyTracks(),
    strings: Array.from({ length: 12 }, (_, i) =>
      createNote({
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: i,
        instrument: "violin",
      })
    ),
  },
  selectedProjectNodeId: null as string | null,
  globalSettings: {
    tempo: 120,
    key: "C",
    density: 50,
    year: 1900,
    style: "romantic",
  },
  measureChords: { 0: "C", 1: "G", 2: "Am", 3: "F" },
  timeSignature: "4/4",
  tempoWord: "Allegro" as const,
  leitmotif: null,
  themeLibrary: [],
  harmonySystemId: undefined,
  aiPrompt: "heroic symphony",
  step: "THEME" as const,
  validationIssues: [],
};

describe("composeCockpit", () => {
  it("builds single-row pipeline with five stages", () => {
    const snap = buildComposeCockpitSnapshot(baseInput);
    expect(snap.pipeline.map((p) => p.step)).toEqual(COCKPIT_PIPELINE_STEPS);
    expect(snap.pipeline).toHaveLength(5);
  });

  it("exposes overall score and four metric cards", () => {
    const snap = buildComposeCockpitSnapshot(baseInput);
    expect(snap.overallScore).toBeGreaterThan(0);
    expect(snap.metrics.map((m) => m.id)).toEqual([
      "harmony",
      "counterpoint",
      "orchestration",
    ]);
  });

  it("builds blueprint tree from motif to symphony", () => {
    const snap = buildComposeCockpitSnapshot(baseInput);
    expect(snap.blueprintNodes.map((n) => n.kind)).toEqual([
      "motif",
      "phrase",
      "theme",
      "movement",
      "symphony",
    ]);
    expect(snap.blueprintNodes[snap.blueprintNodes.length - 1].label).toBe(
      "Symphony No.1"
    );
  });

  it("includes workflow suggestion chips", () => {
    const snap = buildComposeCockpitSnapshot(baseInput);
    expect(snap.suggestions.some((s) => s.label.includes("Harmony"))).toBe(true);
    expect(snap.suggestions.some((s) => s.icon === "⚠")).toBe(true);
  });
});
