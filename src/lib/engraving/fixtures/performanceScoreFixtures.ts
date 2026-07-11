import { createNote, emptyTracks, type Note, type Tracks } from "@/types/music";
import { asProjectId } from "@/types/orchestralScore";
import { emptyIntegrityFlags } from "@/types/legacyTimelineMigration";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { migrateDefaultsToScoreEvents } from "@/lib/scoreEvents";
import type { OrchestralFixtureProject } from "@/lib/engraving/fixtures/orchestralRendererFixtures";
import { HIGH_DENSITY_NOTE_THRESHOLD } from "@/lib/engraving/engravedSystemPlan";

const MEASURE_BEATS = 4;

export const PERFORMANCE_LONG_MEASURE_COUNT = 64;
export const PERFORMANCE_DENSE_MEASURE_COUNT = 24;

function whole(
  instrument: string,
  pitch: string,
  measure: number,
  track: Note["track"] = "strings"
): Note {
  return createNote({
    id: `${instrument}-m${measure}`,
    pitch,
    duration: 4,
    velocity: 80,
    time: measure * MEASURE_BEATS,
    instrument,
    track,
    writtenDuration: "w",
  });
}

function sixteenthGrid(
  instrument: string,
  pitch: string,
  measure: number,
  track: Note["track"] = "strings"
): Note[] {
  // 8 notes / measure → crosses HIGH_DENSITY_NOTE_THRESHOLD for 1-measure systems.
  const notes: Note[] = [];
  const count = Math.max(HIGH_DENSITY_NOTE_THRESHOLD, 8);
  for (let i = 0; i < count; i++) {
    notes.push(
      createNote({
        id: `${instrument}-m${measure}-n${i}`,
        pitch,
        duration: 0.5,
        velocity: 70,
        time: measure * MEASURE_BEATS + i * 0.5,
        instrument,
        track,
        writtenDuration: "8",
      })
    );
  }
  return notes;
}

function enableRenderer(document: OrchestralFixtureProject["orchestralDocument"]): void {
  document.layoutSettings.hideEmptyStaves = false;
  document.layoutSettings.showAllStaves = false;
  document.layoutSettings.useOrchestralScoreRenderer = true;
}

function finalizePerformanceFixture(
  fixtureId: "performance-long" | "performance-dense",
  title: string,
  description: string,
  tracks: Tracks,
  measureCount: number
): OrchestralFixtureProject {
  const migrated = migrateLegacyToPersistedProject({
    tracks,
    scoreEvents: migrateDefaultsToScoreEvents({
      tempo: 100,
      key: "C",
      timeSignature: "4/4",
      tempoText: "Perf",
    }),
    timeSignature: "4/4",
    projectId: asProjectId(`fixture-${fixtureId}`),
  });
  const document = migrated.project.orchestralDocument!;
  const allowed = new Set([
    "violin1",
    "violin2",
    "viola",
    "cello",
    "contrabass",
  ]);
  for (const instrument of document.instruments) {
    const visible = allowed.has(instrument.templateKey);
    instrument.visible = visible;
    for (const staff of document.staves) {
      if (staff.instrumentId === instrument.id) staff.visible = visible;
    }
  }
  enableRenderer(document);
  document.title = title;
  document.composer = "Phase 2E.7 Perf QA";

  return {
    fixtureId,
    title,
    description,
    orchestralDocument: document,
    tracks: migrated.tracks,
    integrityFlags: migrated.integrityFlags ?? emptyIntegrityFlags(),
    expected: {
      templateKeys: [...allowed],
      measureCountMin: measureCount,
      measureCountMax: measureCount + 2,
    },
  };
}

/** Sparse long score — many measures, one whole note per staff/measure. */
export function buildPerformanceLongFixture(): OrchestralFixtureProject {
  const tracks = emptyTracks();
  for (let m = 0; m < PERFORMANCE_LONG_MEASURE_COUNT; m++) {
    tracks.strings.push(
      whole("violin1", "E5", m),
      whole("violin2", "A4", m),
      whole("viola", "D4", m),
      whole("cello", "G3", m),
      whole("contrabass", "C3", m)
    );
  }
  return finalizePerformanceFixture(
    "performance-long",
    "Performance Long Fixture",
    `${PERFORMANCE_LONG_MEASURE_COUNT} measures · sparse strings · virtualization QA`,
    tracks,
    PERFORMANCE_LONG_MEASURE_COUNT
  );
}

/** Dense score — enough notes per measure to force 1 measure/system. */
export function buildPerformanceDenseFixture(): OrchestralFixtureProject {
  const tracks = emptyTracks();
  for (let m = 0; m < PERFORMANCE_DENSE_MEASURE_COUNT; m++) {
    tracks.strings.push(
      ...sixteenthGrid("violin1", "E5", m),
      ...sixteenthGrid("violin2", "A4", m),
      whole("viola", "D4", m),
      whole("cello", "G3", m),
      whole("contrabass", "C3", m)
    );
  }
  return finalizePerformanceFixture(
    "performance-dense",
    "Performance Dense Fixture",
    `${PERFORMANCE_DENSE_MEASURE_COUNT} measures · dense violin lines · cache QA`,
    tracks,
    PERFORMANCE_DENSE_MEASURE_COUNT
  );
}
