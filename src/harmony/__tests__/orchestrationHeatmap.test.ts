import { describe, expect, it } from "vitest";
import { createNote } from "@/types/music";
import { buildOrchestrationHeatmap } from "@/lib/orchestrationHeatmap";

describe("orchestrationHeatmap", () => {
  it("computes metrics per instrument", () => {
    const tracks = {
      strings: [
        createNote({
          pitch: "G4",
          duration: 1,
          velocity: 90,
          time: 0,
          instrument: "violin1",
        }),
        createNote({
          pitch: "E4",
          duration: 1,
          velocity: 85,
          time: 1,
          instrument: "violin1",
        }),
        createNote({
          pitch: "C4",
          duration: 1,
          velocity: 70,
          time: 0,
          instrument: "cello",
        }),
      ],
      woodwinds: [
        createNote({
          pitch: "A5",
          duration: 1,
          velocity: 60,
          time: 0,
          instrument: "flute",
        }),
      ],
      brass: [],
      percussion: [],
    };

    const analysis = buildOrchestrationHeatmap({
      tracks,
      timeSignature: "4/4",
      section: "all",
    });

    const v1 = analysis.instruments.find((i) => i.instrumentId === "violin1");
    const flute = analysis.instruments.find((i) => i.instrumentId === "flute");

    expect(v1!.noteCount).toBe(2);
    expect(v1!.activity).toBeGreaterThan(0);
    expect(v1!.dynamics).toBeGreaterThan(60);
    expect(flute!.register).toBe("high");
  });

  it("flags overused instrument", () => {
    const many = Array.from({ length: 12 }, (_, i) =>
      createNote({
        pitch: "A4",
        duration: 0.5,
        velocity: 100,
        time: i * 0.5,
        instrument: "trumpet",
      })
    );

    const analysis = buildOrchestrationHeatmap({
      tracks: {
        strings: [],
        woodwinds: [],
        brass: many,
        percussion: [],
      },
      timeSignature: "4/4",
    });

    const trumpet = analysis.instruments.find(
      (i) => i.instrumentId === "trumpet"
    );
    expect(trumpet!.isOverused).toBe(true);
    expect(analysis.overused.length).toBeGreaterThan(0);
  });

  it("filters by strings section", () => {
    const analysis = buildOrchestrationHeatmap({
      tracks: {
        strings: [
          createNote({
            pitch: "G3",
            duration: 1,
            velocity: 80,
            time: 0,
            instrument: "viola",
          }),
        ],
        woodwinds: [],
        brass: [],
        percussion: [],
      },
      timeSignature: "4/4",
      section: "strings",
    });

    expect(analysis.instruments.every((i) => i.family === "strings")).toBe(
      true
    );
    expect(analysis.instruments.some((i) => i.instrumentId === "viola")).toBe(
      true
    );
  });
});
