import { describe, expect, it } from "vitest";
import { createNote, emptyTracks } from "@/types/music";
import { buildTaskCenter } from "@/lib/taskCenter";

const baseInput = {
  timeSignature: "4/4",
  globalSettings: {
    tempo: 120,
    key: "C",
    density: 80,
    year: 2024,
    style: "symphonic",
  },
  mixerLevels: {
    strings: 80,
    woodwinds: 70,
    brass: 65,
    percussion: 60,
  },
  harmonySystemId: "classical_common_practice" as const,
  validationIssues: [],
};

describe("taskCenter", () => {
  it("detects missing dominant before tonic resolution", () => {
    const snapshot = buildTaskCenter({
      ...baseInput,
      tracks: {
        ...emptyTracks(),
        strings: [
          createNote({
            pitch: "C4",
            time: 0,
            duration: 1,
            velocity: 90,
            instrument: "violin1",
          }),
        ],
      },
      measureChords: { 0: "F", 1: "C" },
    });

    expect(
      snapshot.tasks.some((t) => t.kind === "missing_dominant")
    ).toBe(true);
  });

  it("detects weak cadence from conductor analysis", () => {
    const snapshot = buildTaskCenter({
      ...baseInput,
      tracks: {
        ...emptyTracks(),
        strings: Array.from({ length: 8 }, (_, i) =>
          createNote({
            pitch: "C4",
            time: i,
            duration: 1,
            velocity: 80,
            instrument: "violin1",
          })
        ),
      },
      measureChords: { 0: "Am", 1: "F", 2: "G", 3: "C" },
    });

    expect(snapshot.tasks.some((t) => t.kind === "weak_cadence")).toBe(true);
  });

  it("surfaces AI recommendations", () => {
    const snapshot = buildTaskCenter({
      ...baseInput,
      tracks: {
        ...emptyTracks(),
        strings: Array.from({ length: 10 }, (_, i) =>
          createNote({
            pitch: "E4",
            time: i * 0.5,
            duration: 0.5,
            velocity: 85,
            instrument: "violin1",
          })
        ),
        brass: Array.from({ length: 6 }, (_, i) =>
          createNote({
            pitch: "G4",
            time: i,
            duration: 1,
            velocity: 95,
            instrument: "trumpet",
          })
        ),
      },
      measureChords: { 0: "C", 1: "G", 2: "C" },
      mixerLevels: { strings: 70, woodwinds: 68, brass: 72, percussion: 65 },
    });

    expect(snapshot.tasks.some((t) => t.kind === "ai_recommendation")).toBe(true);
  });

  it("tasks include measure for score navigation", () => {
    const snapshot = buildTaskCenter({
      ...baseInput,
      tracks: {
        ...emptyTracks(),
        strings: [
          createNote({
            pitch: "C4",
            time: 0,
            duration: 1,
            velocity: 90,
            instrument: "violin1",
          }),
        ],
      },
      measureChords: { 0: "F", 1: "C" },
    });

    const task = snapshot.tasks.find((t) => t.kind === "missing_dominant");
    expect(task?.measure).toBe(0);
    expect(task?.fix?.type).toBe("jump");
  });
});
