import { describe, expect, it } from "vitest";
import { createNote, emptyTracks } from "@/types/music";
import {
  analyzeConductorIssues,
  applyConductorFix,
  buildConductorCompare,
} from "@/lib/aiConductor";

const baseState = {
  tracks: emptyTracks(),
  measureChords: {},
  mixerLevels: {
    strings: 80,
    woodwinds: 70,
    brass: 85,
    percussion: 60,
  },
  globalSettings: {
    tempo: 120,
    key: "C",
    density: 80,
    year: 2024,
    style: "symphonic",
  },
  timeSignature: "4/4",
};

describe("aiConductor", () => {
  it("reports brass too loud when woodwinds are masked", () => {
    const tracks = {
      ...emptyTracks(),
      woodwinds: [
        createNote({
          pitch: "E5",
          duration: 1,
          velocity: 65,
          time: 0,
          instrument: "flute",
        }),
      ],
      brass: [
        createNote({
          pitch: "G4",
          duration: 1,
          velocity: 95,
          time: 0,
          instrument: "horn",
        }),
        createNote({
          pitch: "C5",
          duration: 1,
          velocity: 98,
          time: 1,
          instrument: "trumpet",
        }),
        createNote({
          pitch: "E5",
          duration: 1,
          velocity: 96,
          time: 2,
          instrument: "trumpet",
        }),
      ],
    };

    const issues = analyzeConductorIssues({
      ...baseState,
      tracks,
      mixerLevels: { ...baseState.mixerLevels, brass: 90, woodwinds: 55 },
    });

    const brassIssue = issues.find((i) => i.problem === "Brass too loud");
    expect(brassIssue).toBeTruthy();
    expect(brassIssue?.reason).toBe("Masks woodwinds");
    expect(brassIssue?.suggestedFixes).toContain("Reduce Horn to mf");
    expect(brassIssue?.suggestedFixes).toContain("Delay Trumpets");
  });

  it("apply fix reduces brass dynamics and delays trumpets", () => {
    const tracks = {
      ...emptyTracks(),
      brass: [
        createNote({
          pitch: "G4",
          duration: 1,
          velocity: 95,
          time: 0,
          instrument: "horn",
        }),
        createNote({
          pitch: "C5",
          duration: 1,
          velocity: 98,
          time: 1,
          instrument: "trumpet",
        }),
      ],
    };

    const issue = {
      id: "woodwinds_covered" as const,
      problem: "Brass too loud",
      reason: "Masks woodwinds",
      suggestedFixes: ["Reduce Horn to mf", "Delay Trumpets"],
      fixKind: "uncover_woodwinds" as const,
    };

    const compare = buildConductorCompare(issue, { ...baseState, tracks });
    expect(compare.mixerAfter.brass).toBeLessThan(compare.mixerBefore.brass);
    expect(compare.brassDynamicsAfter).not.toBe(compare.brassDynamicsBefore);

    const patched = applyConductorFix("uncover_woodwinds", { ...baseState, tracks });
    const horn = patched.tracks.brass.find((n) => n.instrument === "horn");
    const trumpet = patched.tracks.brass.find((n) => n.instrument === "trumpet");
    expect(horn?.velocity).toBeLessThanOrEqual(76);
    expect(trumpet?.time).toBeGreaterThan(1);
  });
});
