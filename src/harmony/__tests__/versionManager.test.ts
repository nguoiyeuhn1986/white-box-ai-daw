import { describe, expect, it } from "vitest";
import { createDefaultProjectTree } from "@/types/projectExplorer";
import { emptyTracks } from "@/types/music";
import type { ThemeLibraryEntry } from "@/types/themeLibrary";
import {
  approveThemeEntry,
  buildVersionDiff,
  buildVersionLines,
  captureVersionFromTracks,
  mergeVersionTracks,
  resolveVersionLabel,
} from "@/lib/versionManager";
import { cloneTracks } from "@/lib/themeLibrary";

function entry(
  partial: Partial<ThemeLibraryEntry> & Pick<ThemeLibraryEntry, "id" | "name">
): ThemeLibraryEntry {
  return {
    tracks: emptyTracks(),
    style: "symphonic",
    sourceMotif: [],
    sourcePhrase: [],
    durationBeats: 0,
    preview: "C → E → G",
    noteCount: 3,
    measureCount: 2,
    favorite: false,
    createdAt: Date.now(),
    aiGoal: "COMPOSE",
    leitmotif: null,
    themeGroupId: partial.themeGroupId ?? partial.id,
    version: partial.version ?? 1,
    themeLineName: partial.themeLineName ?? "Theme A",
    ...partial,
  };
}

describe("versionManager", () => {
  const groupId = "group-theme-a";

  it("labels theme versions for Version Manager display", () => {
    const entries = [
      entry({
        id: "v1",
        name: "Theme A",
        themeGroupId: groupId,
        version: 1,
        versionKind: "original",
        aiGoal: "COMPOSE",
        createdAt: 1,
      }),
      entry({
        id: "v2",
        name: "Theme A AI 1",
        themeGroupId: groupId,
        version: 2,
        versionKind: "ai",
        aiGoal: "ORCHESTRATE",
        createdAt: 2,
      }),
      entry({
        id: "v3",
        name: "Theme A AI 2",
        themeGroupId: groupId,
        version: 3,
        versionKind: "ai",
        aiGoal: "MAGIC_RUN",
        createdAt: 3,
      }),
      entry({
        id: "v4",
        name: "Theme A edited",
        themeGroupId: groupId,
        version: 4,
        versionKind: "edited",
        createdAt: 4,
      }),
      entry({
        id: "v5",
        name: "Theme A approved",
        themeGroupId: groupId,
        version: 5,
        versionKind: "approved",
        approved: true,
        createdAt: 5,
      }),
    ];

    const line = buildVersionLines(entries, createDefaultProjectTree())[0]!;
    expect(line.themeLineName).toBe("Theme A");
    expect(line.projectNodeId).toBe("theme-a");
    expect(line.versions.map((v) => v.label)).toEqual([
      "Original",
      "AI Version 1",
      "AI Version 2",
      "Edited Version",
      "Approved Version",
    ]);
  });

  it("builds diff between two versions", () => {
    const leftTracks = cloneTracks(emptyTracks());
    leftTracks.strings.push({
      id: "n1",
      pitch: "C4",
      time: 0,
      duration: 1,
      velocity: 90,
      instrument: "violin1",
    });
    const rightTracks = cloneTracks(leftTracks);
    rightTracks.strings.push({
      id: "n2",
      pitch: "E4",
      time: 1,
      duration: 1,
      velocity: 88,
      instrument: "violin1",
    });

    const left = entry({ id: "l", name: "L", tracks: leftTracks, versionKind: "original" });
    const right = entry({ id: "r", name: "R", tracks: rightTracks, versionKind: "ai" });
    const diff = buildVersionDiff(left, right, [left, right]);
    expect(diff.addedNotes).toBe(1);
    expect(diff.familyDiffs[0]!.delta).toBe(1);
  });

  it("merges source gaps into base tracks", () => {
    const base = cloneTracks(emptyTracks());
    base.strings.push({
      id: "a",
      pitch: "C4",
      time: 0,
      duration: 1,
      velocity: 90,
      instrument: "violin1",
    });
    const source = cloneTracks(emptyTracks());
    source.strings.push({
      id: "b",
      pitch: "G4",
      time: 2,
      duration: 1,
      velocity: 80,
      instrument: "violin1",
    });

    const merged = mergeVersionTracks(base, source);
    expect(merged.strings.filter((n) => n.velocity > 0)).toHaveLength(2);
  });

  it("approves one version per theme line", () => {
    const entries = [
      entry({ id: "a", name: "A", themeGroupId: groupId, approved: true, versionKind: "approved" }),
      entry({ id: "b", name: "B", themeGroupId: groupId }),
    ];
    const next = approveThemeEntry(entries, "b");
    expect(next.find((e) => e.id === "b")?.approved).toBe(true);
    expect(next.find((e) => e.id === "a")?.approved).toBe(false);
  });

  it("captures a new version into an existing theme line", () => {
    const existing = entry({ id: "orig", name: "Theme A", themeGroupId: groupId });
    const { entries, entryId } = captureVersionFromTracks([existing], {
      tracks: emptyTracks(),
      themeLineName: "Theme A",
      versionKind: "ai",
      style: "symphonic",
      leitmotif: null,
      aiGoal: "ORCHESTRATE",
      timeSignature: "4/4",
      projectNodeId: "theme-a",
    });
    expect(entries).toHaveLength(2);
    expect(entries.find((e) => e.id === entryId)?.version).toBe(2);
    expect(resolveVersionLabel(entries.find((e) => e.id === entryId)!, entries)).toBe(
      "AI Version 1"
    );
  });
});
