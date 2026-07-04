import { describe, expect, it } from "vitest";
import { createNote, emptyTracks } from "@/types/music";
import { duplicateThemeEntry } from "@/lib/themeLibrary";
import {
  buildThemeVersionCompare,
  scoreThemeVersion,
} from "@/lib/themeVersionCompare";
import type { ThemeLibraryEntry } from "@/types/themeLibrary";

function makeEntry(overrides: Partial<ThemeLibraryEntry> = {}): ThemeLibraryEntry {
  const id = overrides.id ?? "theme-1";
  return {
    id,
    name: "Theme A",
    themeGroupId: id,
    version: 1,
    themeLineName: "Theme A",
    tracks: {
      ...emptyTracks(),
      strings: [
        createNote({
          pitch: "C4",
          duration: 1,
          velocity: 80,
          time: 0,
          instrument: "violin1",
        }),
        createNote({
          pitch: "E4",
          duration: 1,
          velocity: 80,
          time: 1,
          instrument: "violin1",
        }),
      ],
      woodwinds: [
        createNote({
          pitch: "G4",
          duration: 1,
          velocity: 70,
          time: 0,
          instrument: "flute",
        }),
      ],
    },
    style: "symphonic",
    sourceMotif: [
      createNote({
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "violin1",
      }),
    ],
    sourcePhrase: [
      createNote({
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "violin1",
      }),
      createNote({
        pitch: "E4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "violin1",
      }),
      createNote({
        pitch: "G4",
        duration: 1,
        velocity: 80,
        time: 2,
        instrument: "violin1",
      }),
    ],
    durationBeats: 4,
    preview: "C4 → E4 → G4",
    noteCount: 4,
    measureCount: 2,
    favorite: false,
    createdAt: 1,
    aiGoal: "COMPOSE",
    leitmotif: null,
    ...overrides,
  };
}

describe("themeVersionCompare", () => {
  it("scores harmony melody orchestration and ai score", () => {
    const scores = scoreThemeVersion(makeEntry());
    expect(scores.harmony).toBeGreaterThan(0);
    expect(scores.melody).toBeGreaterThan(0);
    expect(scores.orchestration).toBeGreaterThan(0);
    expect(scores.aiScore).toBeGreaterThan(0);
  });

  it("creates incremental versions on duplicate", () => {
    const v1 = makeEntry();
    const { entries, newId } = duplicateThemeEntry([v1], v1.id);
    const v2 = entries.find((e) => e.id === newId);
    expect(v2?.version).toBe(2);
    expect(v2?.themeGroupId).toBe(v1.id);
    expect(v2?.name).toContain("v2");
  });

  it("builds compare matrix for all versions", () => {
    const v1 = makeEntry();
    const { entries } = duplicateThemeEntry([v1], v1.id);
    const { entries: withV3 } = duplicateThemeEntry(entries, v1.id);
    const compare = buildThemeVersionCompare(withV3, v1.id);

    expect(compare?.themeLineName).toBe("Theme A");
    expect(compare?.versions).toHaveLength(3);
    expect(compare?.versions.map((v) => v.version)).toEqual([1, 2, 3]);
    expect(compare?.bestByMetric.aiScore).toBeGreaterThan(0);
  });
});
