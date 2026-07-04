import { describe, expect, it } from "vitest";
import { createNote, emptyTracks } from "@/types/music";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { backfillNoteIds } from "@/lib/orchestralScore/migration/backfillNoteIds";
import { legacyGridMapping } from "@/lib/orchestralScore/migration/legacyGridMapping";
import { meterAwareMapping } from "@/lib/orchestralScore/migration/meterAwareMapping";
import { buildMigrationTimeline } from "@/lib/orchestralScore/timeline/buildTimeline";
import { asProjectId, asNoteId } from "@/types/orchestralScore";
import {
  addTimeSignatureEvent,
  migrateDefaultsToScoreEvents,
} from "@/lib/scoreEvents";
import { buildEffectiveMeterMap, frozenLegacyGrid } from "@/lib/orchestralScore/migration/effectiveMeterMap";
import { loadPersistedProject } from "@/lib/orchestralScore/persistence/loadSave";
import { hashLegacyScoreEvents } from "@/lib/orchestralScore/adapters/scoreEventsMaterialize";
import { positionsDiverge } from "@/lib/orchestralScore/migration/detectTimelineConflict";

const projectId = asProjectId("migration-test");

function baseScoreEvents() {
  return migrateDefaultsToScoreEvents({
    tempo: 120,
    key: "C",
    timeSignature: "4/4",
  });
}

describe("note id migration", () => {
  it("preserves opaque non-uuid ids", () => {
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "violin-custom-id",
        pitch: "G4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "violin1",
      })
    );
    const result = backfillNoteIds(tracks, projectId);
    expect(result.tracks.strings[0]?.id).toBe("violin-custom-id");
    expect(result.audit).toHaveLength(0);
  });

  it("backfills missing ids once", () => {
    const tracks = emptyTracks();
    tracks.strings.push({
      pitch: "G4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "violin1",
    } as never);
    const result = backfillNoteIds(tracks, projectId);
    expect(result.tracks.strings[0]?.id).toBeTruthy();
    expect(result.audit[0]?.reason).toBe("MISSING_ID");
  });

  it("preserves first duplicate and replaces later duplicate", () => {
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({ id: "dup", pitch: "G4", duration: 1, velocity: 80, time: 0, instrument: "violin1" }),
      createNote({ id: "dup", pitch: "A4", duration: 1, velocity: 80, time: 1, instrument: "violin1" })
    );
    const result = backfillNoteIds(tracks, projectId);
    expect(result.tracks.strings[0]?.id).toBe("dup");
    expect(result.tracks.strings[1]?.id).not.toBe("dup");
    expect(result.audit[0]?.reason).toBe("DUPLICATE_ID");
  });
});

describe("legacy timeline migration", () => {
  it("migrates 4/4 project without conflicts", () => {
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({ pitch: "C4", duration: 1, velocity: 80, time: 0, instrument: "violin1" }),
      createNote({ pitch: "D4", duration: 1, velocity: 80, time: 1, instrument: "violin1" })
    );
    const migrated = migrateLegacyToPersistedProject({
      tracks,
      scoreEvents: baseScoreEvents(),
      timeSignature: "4/4",
      projectId,
    });
    expect(migrated.integrityFlags.timelineConflictNoteIds).toHaveLength(0);
    expect(migrated.project.orchestralDocument).toBeTruthy();
    expect(migrated.tracks.strings[0]?.time).toBe(0);
  });

  it("does not silently move notes when meter map diverges", () => {
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({ pitch: "E4", duration: 1, velocity: 80, time: 11, instrument: "violin1" })
    );
    let scoreEvents = baseScoreEvents();
    scoreEvents = addTimeSignatureEvent(scoreEvents, 2, 3, 4);

    const migrated = migrateLegacyToPersistedProject({
      tracks,
      scoreEvents,
      timeSignature: "4/4",
      projectId,
    });

    expect(migrated.tracks.strings[0]?.time).toBe(11);
    const noteId = asNoteId(migrated.tracks.strings[0]!.id);
    const audit = migrated.project.timelineMigrationAudit!.noteEntries.find(
      (e) => e.noteId === noteId
    );
    expect(audit?.derived.source).toBe("legacyGrid");
    expect(migrated.integrityFlags.meterGridDivergenceDetected).toBe(true);
  });

  it("detects meter-aware divergence without changing legacy beat placement", () => {
    const grid = frozenLegacyGrid("4/4");
    const timeline = buildMigrationTimeline(projectId, 8);
    const meterMap = buildEffectiveMeterMap(
      timeline,
      addTimeSignatureEvent(baseScoreEvents(), 2, 3, 4),
      "4/4"
    );
    const legacyBeat = 11;
    const gridPos = legacyGridMapping(legacyBeat, grid, timeline).position;
    const meterPos = meterAwareMapping(legacyBeat, timeline, meterMap).position;
    expect(positionsDiverge(gridPos, meterPos, timeline)).toBe(true);
  });

  it("is idempotent on reload", () => {
    const tracks = emptyTracks();
    tracks.woodwinds.push(
      createNote({ pitch: "A4", duration: 1, velocity: 80, time: 0, instrument: "flute" })
    );
    const first = migrateLegacyToPersistedProject({
      tracks,
      scoreEvents: baseScoreEvents(),
      timeSignature: "4/4",
      projectId,
    });
    const second = migrateLegacyToPersistedProject(
      {
        tracks: first.tracks,
        scoreEvents: baseScoreEvents(),
        timeSignature: "4/4",
        projectId,
      },
      first.project
    );
    expect(second.project.orchestralDocument?.timeline.measures[0]?.id).toBe(
      first.project.orchestralDocument?.timeline.measures[0]?.id
    );
    expect(second.project.timelineMigrationAudit?.noteIdEntries).toEqual(
      first.project.timelineMigrationAudit?.noteIdEntries ?? []
    );
  });

  it("migrates score events independently from note timing", () => {
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({ pitch: "C4", duration: 1, velocity: 80, time: 0, instrument: "violin1" })
    );
    let scoreEvents = baseScoreEvents();
    scoreEvents = addTimeSignatureEvent(scoreEvents, 4, 3, 4);
    const migrated = migrateLegacyToPersistedProject({
      tracks,
      scoreEvents,
      timeSignature: "4/4",
      projectId,
    });
    const meterEvents = migrated.project.orchestralDocument!.scoreEvents.filter(
      (e) => e.type === "timeSignature"
    );
    expect(meterEvents.length).toBeGreaterThan(1);
    expect(migrated.project.timelineMigrationAudit!.eventEntries.length).toBeGreaterThan(0);
  });
});

describe("persistence fallback", () => {
  it("recovers from malformed localStorage payload", () => {
    const loaded = loadPersistedProject("{ this is not json");
    expect(loaded.tracks).toBeTruthy();
    expect(loaded.orchestralDocument).toBeTruthy();
  });

  it("preserves revision alignment after recovery fallback", () => {
    const loaded = loadPersistedProject("{ this is not json");
    expect(loaded.orchestralDocument?.scoreEventsRevision).toBe(
      hashLegacyScoreEvents(loaded.scoreEvents)
    );
  });

  it("round-trips tracks without note loss", () => {
    const tracks = emptyTracks();
    tracks.brass.push(
      createNote({ pitch: "C5", duration: 1, velocity: 90, time: 2, instrument: "trumpet" })
    );
    const migrated = migrateLegacyToPersistedProject({
      tracks,
      scoreEvents: baseScoreEvents(),
      timeSignature: "4/4",
      projectId,
    });
    const noteCount =
      migrated.tracks.brass.length +
      migrated.tracks.strings.length +
      migrated.tracks.woodwinds.length +
      migrated.tracks.percussion.length;
    expect(noteCount).toBe(1);
    expect(migrated.tracks.brass[0]?.pitch).toBe("C5");
  });
});
