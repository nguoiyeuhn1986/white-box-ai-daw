import { describe, expect, it } from "vitest";
import { createDefaultProjectTree } from "@/types/projectExplorer";
import { createNote, emptyTracks } from "@/types/music";
import { buildSymphonyDashboard } from "@/lib/symphonyDashboard";

const baseInput = {
  projectTree: createDefaultProjectTree(),
  selectedProjectNodeId: "symphony-1",
  tracks: emptyTracks(),
  globalSettings: {
    tempo: 120,
    key: "C",
    density: 80,
    year: 2024,
    style: "symphonic",
  },
  measureChords: {},
  timeSignature: "4/4",
  tempoWord: "Moderato" as const,
  leitmotif: null,
  themeLibrary: [],
  aiPrompt: "",
  step: "INSPIRATION" as const,
  validationIssues: [],
};

describe("symphonyDashboard", () => {
  it("reports default project with four movements and tree phrase count", () => {
    const dash = buildSymphonyDashboard(baseInput);
    expect(dash.projectName).toBe("Symphony No.1");
    expect(dash.movementCount).toBe(4);
    expect(dash.themeCount).toBe(4);
    expect(dash.phraseCount).toBe(10);
    expect(dash.motifCount).toBe(5);
    expect(dash.overallProgress).toBe(0);
    expect(dash.harmonyStatus).toBe("pending");
  });

  it("counts motifs, phrases, and instruments from score", () => {
    const tracks = {
      ...emptyTracks(),
      strings: [
        createNote({ pitch: "C4", duration: 1, velocity: 80, time: 0, instrument: "violin" }),
        createNote({ pitch: "E4", duration: 1, velocity: 80, time: 1, instrument: "violin" }),
        createNote({ pitch: "G4", duration: 1, velocity: 80, time: 2, instrument: "violin" }),
        createNote({ pitch: "A4", duration: 1, velocity: 80, time: 3, instrument: "violin" }),
      ],
      woodwinds: [
        createNote({ pitch: "E4", duration: 1, velocity: 70, time: 0, instrument: "flute" }),
        createNote({ pitch: "G4", duration: 1, velocity: 70, time: 1, instrument: "oboe" }),
      ],
    };

    const dash = buildSymphonyDashboard({ ...baseInput, tracks });
    expect(dash.motifCount).toBeGreaterThanOrEqual(6);
    expect(dash.phraseCount).toBeGreaterThanOrEqual(11);
    expect(dash.instrumentCount).toBe(3);
    expect(dash.durationBeats).toBeGreaterThan(0);
    expect(dash.currentKey).toBe("C");
    expect(dash.currentTempo).toBe(120);
  });

  it("updates harmony status when chords are present", () => {
    const dash = buildSymphonyDashboard({
      ...baseInput,
      measureChords: { 0: "C", 1: "F", 2: "G", 3: "C" },
      tracks: {
        ...emptyTracks(),
        strings: Array.from({ length: 6 }, (_, i) =>
          createNote({
            pitch: "C4",
            duration: 1,
            velocity: 80,
            time: i,
            instrument: "violin",
          })
        ),
        woodwinds: Array.from({ length: 3 }, (_, i) =>
          createNote({
            pitch: "E4",
            duration: 1,
            velocity: 70,
            time: i,
            instrument: "flute",
          })
        ),
      },
    });

    expect(dash.harmonyProgress).toBeGreaterThan(0);
    expect(dash.qualityMetrics.metrics).toHaveLength(8);
    expect(dash.qualityMetrics.overallScore).toBeGreaterThan(0);
    expect(dash.aiQualityScore).toBe(dash.qualityMetrics.overallScore);
    expect(dash.overallProgress).toBeGreaterThan(0);
  });

  it("exposes eight named quality metrics", () => {
    const dash = buildSymphonyDashboard(baseInput);
    const labels = dash.qualityMetrics.metrics.map((m) => m.label);
    expect(labels).toEqual([
      "Composition",
      "Harmony",
      "Counterpoint",
      "Orchestration",
      "Voice Leading",
      "Originality",
      "Balance",
      "Form",
    ]);
    expect(dash.qualityMetrics.overallScore).toBeLessThan(30);
  });

  it("uses selected project node name", () => {
    const dash = buildSymphonyDashboard({
      ...baseInput,
      selectedProjectNodeId: "mov-2",
    });
    expect(dash.projectName).toBe("Movement II");
  });
});
