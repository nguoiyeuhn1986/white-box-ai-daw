import { describe, expect, it } from "vitest";
import { createDefaultProjectTree } from "@/types/projectExplorer";
import { createNote, emptyTracks } from "@/types/music";
import {
  buildCompositionTimeline,
  getCompositionLevelNavigation,
} from "@/lib/compositionTimeline";

describe("compositionTimeline", () => {
  const baseInput = {
    tracks: {
      ...emptyTracks(),
      strings: Array.from({ length: 10 }, (_, i) =>
        createNote({
          pitch: "C4",
          duration: 1,
          velocity: 80,
          time: i,
          instrument: "violin",
        })
      ),
    },
    projectTree: createDefaultProjectTree(),
    selectedProjectNodeId: "theme-a",
    activeMeasure: 4,
    step: "THEME" as const,
    timeSignature: "4/4",
    aiPrompt: "theme",
    leitmotif: null,
    measureChords: { 0: "C", 1: "F" },
  };

  it("builds six form levels from motif to symphony", () => {
    const snap = buildCompositionTimeline(baseInput);
    expect(snap.levels.map((l) => l.id)).toEqual([
      "motif",
      "phrase",
      "theme",
      "section",
      "movement",
      "symphony",
    ]);
    expect(snap.levels.length).toBe(6);
  });

  it("returns navigation target for section level", () => {
    const snap = buildCompositionTimeline(baseInput);
    const nav = getCompositionLevelNavigation("section", snap);
    expect(nav.startMeasure).toBeGreaterThanOrEqual(0);
    expect(nav.workflowStep).toBe("ORCHESTRATION");
    expect(nav.projectNodeId).toBeTruthy();
  });

  it("marks active level from workflow step", () => {
    const snap = buildCompositionTimeline({ ...baseInput, step: "MOTIF" });
    expect(snap.activeLevelId).toBe("motif");
    expect(snap.levels.find((l) => l.id === "motif")?.isActive).toBe(true);
  });
});
