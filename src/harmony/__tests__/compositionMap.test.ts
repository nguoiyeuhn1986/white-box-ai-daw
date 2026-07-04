import { describe, expect, it } from "vitest";
import { createDefaultProjectTree } from "@/types/projectExplorer";
import { createNote, emptyTracks } from "@/types/music";
import {
  buildCompositionMap,
  getCompositionMapNavigation,
} from "@/lib/compositionMap";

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
  activeMeasure: null as number | null,
  step: "THEME" as const,
  timeSignature: "4/4",
  aiPrompt: "symphony",
  leitmotif: null,
  measureChords: { 0: "C", 1: "G", 2: "Am", 3: "F" },
};

describe("compositionMap", () => {
  it("builds vertical form graph from motif to finale", () => {
    const snap = buildCompositionMap(baseInput);
    expect(snap.nodes.map((n) => n.label)).toEqual([
      "Motif",
      "Phrase",
      "Theme A",
      "Theme B",
      "Development",
      "Movement I",
      "Movement II",
      "Finale",
    ]);
    expect(snap.nodes.length).toBe(8);
  });

  it("links themes and movements to project explorer ids", () => {
    const snap = buildCompositionMap(baseInput);
    const themeA = snap.nodes.find((n) => n.label === "Theme A");
    const finale = snap.nodes.find((n) => n.label === "Finale");
    expect(themeA?.projectNodeId).toBe("theme-a");
    expect(themeA?.measureStart).toBe(4);
    expect(finale?.projectNodeId).toBe("sec-finale");
    expect(finale?.measureStart).toBe(64);
  });

  it("returns navigation target for a map node", () => {
    const snap = buildCompositionMap(baseInput);
    const themeB = snap.nodes.find((n) => n.label === "Theme B")!;
    const nav = getCompositionMapNavigation(snap, themeB.id);
    expect(nav?.projectNodeId).toBe("theme-b");
    expect(nav?.measureStart).toBe(12);
  });

  it("highlights active node from selected project node", () => {
    const snap = buildCompositionMap({
      ...baseInput,
      selectedProjectNodeId: "sec-development",
    });
    const active = snap.nodes.find((n) => n.isActive);
    expect(active?.label).toBe("Development");
  });
});
