import { describe, expect, it } from "vitest";
import { createNote, emptyTracks } from "@/types/music";
import {
  buildInstrumentInspector,
  velocityToDynamic,
} from "@/lib/instrumentInspector";

describe("instrumentInspector", () => {
  it("reports violin I profile with comfortable register", () => {
    const tracks = {
      ...emptyTracks(),
      strings: [
        createNote({
          pitch: "A4",
          duration: 1,
          velocity: 75,
          time: 0,
          instrument: "violin1",
        }),
        createNote({
          pitch: "E5",
          duration: 1,
          velocity: 78,
          time: 1,
          instrument: "violin1",
        }),
      ],
    };

    const snap = buildInstrumentInspector({
      tracks,
      instrumentId: "violin1",
    });

    expect(snap?.label).toBe("Violin I");
    expect(snap?.rangeLabel).toBe("G3–E7");
    expect(snap?.currentRegister).toBe("Comfortable");
    expect(snap?.dynamics).toBe("mf");
    expect(snap?.articulation).toBe("Legato");
    expect(snap?.role).toBe("Melody");
    expect(snap?.voice).toBe("Top");
  });

  it("maps velocity to dynamic markings", () => {
    expect(velocityToDynamic(70)).toBe("mf");
    expect(velocityToDynamic(90)).toBe("f");
    expect(velocityToDynamic(30)).toBe("p");
  });

  it("defaults articulation and role when no notes", () => {
    const snap = buildInstrumentInspector({
      tracks: emptyTracks(),
      instrumentId: "cello",
    });

    expect(snap?.rangeLabel).toBe("C2–A5");
    expect(snap?.currentRegister).toBe("—");
    expect(snap?.dynamics).toBe("mf");
    expect(snap?.role).toBe("Bass");
    expect(snap?.voice).toBe("Lower");
  });
});
