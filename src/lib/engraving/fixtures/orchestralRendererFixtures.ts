import { createNote, emptyTracks, type Note, type Tracks } from "@/types/music";
import type { ScoreEventsState } from "@/types/scoreEvents";
import {
  asInstrumentId,
  asProjectId,
  asStaffId,
  type OrchestralScoreDocument,
} from "@/types/orchestralScore";
import { emptyIntegrityFlags, type IntegrityFlags } from "@/types/legacyTimelineMigration";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import {
  migrateDefaultsToScoreEvents,
  scorePosition,
} from "@/lib/scoreEvents";
import type { OrchestralRenderProject } from "@/lib/engraving/orchestralRenderModel";
import {
  buildPerformanceDenseFixture,
  buildPerformanceLongFixture,
} from "@/lib/engraving/fixtures/performanceScoreFixtures";
import { symphonyStandardSeeds } from "@/lib/orchestralScore/templates/symphonyStandard";

export type OrchestralFixtureId =
  | "empty-grand-staff"
  | "string-orchestra"
  | "classical-orchestra"
  | "grand-staff"
  | "group-topology"
  | "large-orchestra"
  | "performance-long"
  | "performance-dense";

export type OrchestralFixtureProject = OrchestralRenderProject & {
  fixtureId: OrchestralFixtureId;
  title: string;
  description: string;
  orchestralDocument: OrchestralScoreDocument;
  tracks: Tracks;
  integrityFlags: IntegrityFlags;
  expected: {
    templateKeys: string[];
    measureCountMin: number;
    measureCountMax: number;
  };
};

const MEASURE_BEATS = 4;

function noteId(prefix: string, measure: number, beat = 0): string {
  return `${prefix}-m${measure}-b${beat}`;
}

function quarter(
  instrument: string,
  pitch: string,
  measure: number,
  beat = 0,
  track: Note["track"] = "strings",
  idPrefix?: string
): Note {
  return createNote({
    id: noteId(idPrefix ?? instrument, measure, beat),
    pitch,
    duration: 1,
    velocity: 80,
    time: measure * MEASURE_BEATS + beat,
    instrument,
    track,
    writtenDuration: "q",
  });
}

function whole(
  instrument: string,
  pitch: string,
  measure: number,
  track: Note["track"] = "strings",
  idPrefix?: string
): Note {
  return createNote({
    id: noteId(idPrefix ?? instrument, measure, 0),
    pitch,
    duration: 4,
    velocity: 80,
    time: measure * MEASURE_BEATS,
    instrument,
    track,
    writtenDuration: "w",
  });
}

function setVisibleTemplateKeys(
  document: OrchestralScoreDocument,
  templateKeys: string[]
): void {
  const allowed = new Set(templateKeys);
  for (const instrument of document.instruments) {
    const visible = allowed.has(instrument.templateKey);
    instrument.visible = visible;
    for (const staff of document.staves) {
      if (staff.instrumentId === instrument.id) {
        staff.visible = visible;
      }
    }
  }
  document.layoutSettings.hideEmptyStaves = false;
  document.layoutSettings.showAllStaves = false;
  document.layoutSettings.useOrchestralScoreRenderer = false;
}

function finalizeFixture(
  fixtureId: OrchestralFixtureId,
  title: string,
  description: string,
  tracks: Tracks,
  scoreEvents: ScoreEventsState,
  templateKeys: string[],
  projectIdSuffix: string,
  measureCountMin: number,
  measureCountMax: number
): OrchestralFixtureProject {
  const migrated = migrateLegacyToPersistedProject({
    tracks,
    scoreEvents,
    timeSignature: "4/4",
    projectId: asProjectId(`fixture-${projectIdSuffix}`),
  });
  const document = migrated.project.orchestralDocument!;
  setVisibleTemplateKeys(document, templateKeys);
  document.title = title;
  document.composer = "Phase 2C.1 Fixture";

  return {
    fixtureId,
    title,
    description,
    orchestralDocument: document,
    tracks: migrated.tracks,
    integrityFlags: migrated.integrityFlags ?? emptyIntegrityFlags(),
    expected: {
      templateKeys,
      measureCountMin,
      measureCountMax,
    },
  };
}

function stringNotesAcrossMeasures(measureCount: number): Tracks {
  const tracks = emptyTracks();
  for (let m = 0; m < measureCount; m++) {
    tracks.strings.push(
      whole("violin1", "E5", m),
      whole("violin2", "A4", m),
      whole("viola", "D4", m),
      whole("cello", "G3", m),
      whole("contrabass", "C3", m)
    );
  }
  return tracks;
}

/** A. String Orchestra — 5 single staves, alto/bass clefs, 8 measures. */
export function buildStringOrchestraFixture(): OrchestralFixtureProject {
  const measureCount = 8;
  return finalizeFixture(
    "string-orchestra",
    "String Orchestra Fixture",
    "Violin I/II, Viola (alto), Cello/Bass (bass), 8 measures",
    stringNotesAcrossMeasures(measureCount),
    migrateDefaultsToScoreEvents({
      tempo: 96,
      key: "C",
      timeSignature: "4/4",
      tempoText: "Andante",
    }),
    ["violin1", "violin2", "viola", "cello", "contrabass"],
    "string-orchestra",
    8,
    10
  );
}

/** B. Classical Orchestra — WW/Brass/Perc/Strings + tempo/rehearsal/key/time. */
export function buildClassicalOrchestraFixture(): OrchestralFixtureProject {
  const measureCount = 12;
  const tracks = emptyTracks();
  for (let m = 0; m < measureCount; m++) {
    tracks.woodwinds.push(
      quarter("flute", "A5", m, 0, "woodwinds"),
      quarter("oboe", "E5", m, 1, "woodwinds"),
      quarter("clarinet", "G4", m, 2, "woodwinds"),
      quarter("bassoon", "C3", m, 3, "woodwinds")
    );
    tracks.brass.push(
      quarter("horn", "C4", m, 0, "brass"),
      quarter("trumpet", "E4", m, 2, "brass")
    );
    tracks.percussion.push(whole("timpani", "C3", m, "percussion"));
    tracks.strings.push(
      whole("violin1", "E5", m),
      whole("violin2", "A4", m),
      whole("viola", "D4", m),
      whole("cello", "G3", m),
      whole("contrabass", "C3", m)
    );
  }

  const scoreEvents = migrateDefaultsToScoreEvents({
    tempo: 112,
    key: "G",
    timeSignature: "4/4",
    tempoText: "Allegretto",
  });
  scoreEvents.rehearsalMarkEvents = [
    {
      id: "rehearsal-fixture-a",
      position: scorePosition(4, 0),
      label: "A",
    },
  ];

  return finalizeFixture(
    "classical-orchestra",
    "Classical Orchestra Fixture",
    "Flute/Oboe/Clarinet/Bassoon, Horn/Trumpet, Timpani, Strings; tempo + rehearsal",
    tracks,
    scoreEvents,
    [
      "flute",
      "oboe",
      "clarinet",
      "bassoon",
      "horn",
      "trumpet",
      "timpani",
      "violin1",
      "violin2",
      "viola",
      "cello",
      "contrabass",
    ],
    "classical-orchestra",
    8,
    16
  );
}

/** C. Grand Staff — Piano + Harp braces with strings. */
export function buildEmptyGrandStaffFixture(): OrchestralFixtureProject {
  // Materialize the known nine-staff grand-staff topology before clearing the
  // canonical tracks. Migrating directly from empty legacy tracks selects the
  // default 35-staff template instead of the fixture's Piano/Harp topology.
  const grandStaff = buildGrandStaffFixture();
  return {
    ...grandStaff,
    fixtureId: "empty-grand-staff",
    title: "Empty Grand Staff Fixture",
    description: "Empty Piano and Harp grand staves with strings; notation must engrave rests only",
    tracks: emptyTracks(),
    orchestralDocument: {
      ...grandStaff.orchestralDocument,
      id: asProjectId("fixture-empty-grand-staff"),
      title: "Empty Grand Staff Fixture",
    },
  };
}

export function buildGrandStaffFixture(): OrchestralFixtureProject {
  const measureCount = 8;
  const tracks = emptyTracks();
  for (let m = 0; m < measureCount; m++) {
    tracks.strings.push(
      createNote({
        id: noteId("piano-upper", m),
        pitch: "C5",
        duration: 2,
        velocity: 80,
        time: m * MEASURE_BEATS,
        instrument: "piano",
        track: "strings",
        writtenDuration: "h",
        staffClef: "treble",
      }),
      createNote({
        id: noteId("piano-lower", m),
        pitch: "C3",
        duration: 2,
        velocity: 80,
        time: m * MEASURE_BEATS + 2,
        instrument: "piano",
        track: "strings",
        writtenDuration: "h",
        staffClef: "bass",
      }),
      createNote({
        id: noteId("harp-upper", m),
        pitch: "E5",
        duration: 2,
        velocity: 80,
        time: m * MEASURE_BEATS,
        instrument: "harp",
        track: "strings",
        writtenDuration: "h",
        staffClef: "treble",
      }),
      createNote({
        id: noteId("harp-lower", m),
        pitch: "A2",
        duration: 2,
        velocity: 80,
        time: m * MEASURE_BEATS + 2,
        instrument: "harp",
        track: "strings",
        writtenDuration: "h",
        staffClef: "bass",
      }),
      whole("violin1", "G4", m),
      whole("violin2", "D4", m),
      whole("viola", "A3", m),
      whole("cello", "D3", m),
      whole("contrabass", "G2", m)
    );
  }

  return finalizeFixture(
    "grand-staff",
    "Grand Staff Fixture",
    "Piano and Harp as two physical staves with braces, plus strings",
    tracks,
    migrateDefaultsToScoreEvents({
      tempo: 88,
      key: "C",
      timeSignature: "4/4",
      tempoText: "Moderato",
    }),
    ["piano", "harp", "violin1", "violin2", "viola", "cello", "contrabass"],
    "grand-staff",
    8,
    10
  );
}

/** D. Group Topology — WW/Brass/Perc/Strings brackets + Piano/Harp braces. */
export function buildGroupTopologyFixture(): OrchestralFixtureProject {
  const measureCount = 8;
  const tracks = emptyTracks();
  for (let m = 0; m < measureCount; m++) {
    tracks.woodwinds.push(
      quarter("flute", "G5", m, 0, "woodwinds"),
      quarter("oboe", "D5", m, 1, "woodwinds"),
      quarter("clarinet", "A4", m, 2, "woodwinds"),
      quarter("bassoon", "D3", m, 3, "woodwinds")
    );
    tracks.brass.push(
      quarter("horn", "G3", m, 0, "brass"),
      quarter("trumpet", "C5", m, 2, "brass")
    );
    tracks.percussion.push(whole("timpani", "G2", m, "percussion"));
    tracks.strings.push(
      createNote({
        id: noteId("piano-upper", m),
        pitch: "E4",
        duration: 4,
        velocity: 80,
        time: m * MEASURE_BEATS,
        instrument: "piano",
        track: "strings",
        writtenDuration: "w",
      }),
      createNote({
        id: noteId("piano-lower", m),
        pitch: "C3",
        duration: 4,
        velocity: 72,
        time: m * MEASURE_BEATS,
        instrument: "piano",
        track: "strings",
        writtenDuration: "w",
      }),
      createNote({
        id: noteId("harp-upper", m),
        pitch: "B4",
        duration: 4,
        velocity: 70,
        time: m * MEASURE_BEATS,
        instrument: "harp",
        track: "strings",
        writtenDuration: "w",
      }),
      createNote({
        id: noteId("harp-lower", m),
        pitch: "E2",
        duration: 4,
        velocity: 70,
        time: m * MEASURE_BEATS,
        instrument: "harp",
        track: "strings",
        writtenDuration: "w",
      }),
      whole("violin1", "B4", m),
      whole("violin2", "F#4", m),
      whole("viola", "B3", m),
      whole("cello", "F#3", m),
      whole("contrabass", "B2", m)
    );
  }

  return finalizeFixture(
    "group-topology",
    "Group Topology Fixture",
    "Woodwinds/Brass/Percussion/Strings brackets and Piano/Harp braces",
    tracks,
    migrateDefaultsToScoreEvents({
      tempo: 100,
      key: "D",
      timeSignature: "4/4",
      tempoText: "Maestoso",
    }),
    [
      "flute",
      "oboe",
      "clarinet",
      "bassoon",
      "horn",
      "trumpet",
      "timpani",
      "piano",
      "harp",
      "violin1",
      "violin2",
      "viola",
      "cello",
      "contrabass",
    ],
    "group-topology",
    8,
    10
  );
}

/**
 * Phase 2Z.1B — Large-orchestra browser QA fixture.
 *
 * Enables every symphony-standard instrument that ships visible by default
 * (≥35 staves including Piano/Harp grand staffs) with enough measures for
 * multi-system / multi-page Full Score navigation.
 */
export function buildLargeOrchestraFixture(): OrchestralFixtureProject {
  const measureCount = 24;
  const tracks = emptyTracks();
  const visibleKeys = symphonyStandardSeeds()
    .filter((seed) => seed.visible)
    .map((seed) => seed.templateKey);

  for (let m = 0; m < measureCount; m++) {
    tracks.woodwinds.push(
      quarter("flute", "G5", m, 0, "woodwinds"),
      quarter("oboe", "D5", m, 1, "woodwinds"),
      quarter("clarinet", "A4", m, 2, "woodwinds"),
      quarter("bassoon", "D3", m, 3, "woodwinds")
    );
    tracks.brass.push(
      quarter("horn", "G3", m, 0, "brass"),
      quarter("trumpet", "C5", m, 2, "brass")
    );
    tracks.percussion.push(whole("timpani", "G2", m, "percussion"));
    tracks.strings.push(
      createNote({
        id: noteId("piano-upper", m),
        pitch: "E4",
        duration: 4,
        velocity: 80,
        time: m * MEASURE_BEATS,
        instrument: "piano",
        track: "strings",
        writtenDuration: "w",
        staffClef: "treble",
      }),
      createNote({
        id: noteId("piano-lower", m),
        pitch: "C3",
        duration: 4,
        velocity: 72,
        time: m * MEASURE_BEATS,
        instrument: "piano",
        track: "strings",
        writtenDuration: "w",
        staffClef: "bass",
      }),
      createNote({
        id: noteId("harp-upper", m),
        pitch: "B4",
        duration: 4,
        velocity: 70,
        time: m * MEASURE_BEATS,
        instrument: "harp",
        track: "strings",
        writtenDuration: "w",
        staffClef: "treble",
      }),
      createNote({
        id: noteId("harp-lower", m),
        pitch: "E2",
        duration: 4,
        velocity: 70,
        time: m * MEASURE_BEATS,
        instrument: "harp",
        track: "strings",
        writtenDuration: "w",
        staffClef: "bass",
      }),
      whole("violin1", "B4", m),
      whole("violin2", "F#4", m),
      whole("viola", "B3", m),
      whole("cello", "F#3", m),
      whole("contrabass", "B2", m)
    );
  }

  const fixture = finalizeFixture(
    "large-orchestra",
    "Large Orchestra Browser QA Fixture",
    "≥35 visible Full Score staves · Piano/Harp braces · 24 measures for multi-page QA",
    tracks,
    migrateDefaultsToScoreEvents({
      tempo: 96,
      key: "D",
      timeSignature: "4/4",
      tempoText: "Maestoso",
    }),
    visibleKeys,
    "large-orchestra",
    measureCount,
    measureCount + 2
  );

  fixture.orchestralDocument.layoutSettings.useOrchestralScoreRenderer = true;
  fixture.orchestralDocument.layoutSettings.showAllStaves = true;
  fixture.orchestralDocument.composer = "Phase 2Z.1B Browser QA";
  const seedInstrument = fixture.orchestralDocument.instruments.find(
    (instrument) => instrument.templateKey === "violin1"
  );
  if (seedInstrument) {
    const seedStaff = fixture.orchestralDocument.staves.find(
      (staff) => staff.instrumentId === seedInstrument.id
    );
    const scoreOrderBase = Math.max(
      ...fixture.orchestralDocument.instruments.map((instrument) => instrument.scoreOrder)
    ) + 1;
    for (let index = 0; index < 20 && seedStaff; index += 1) {
      const instrumentId = asInstrumentId(`fixture-extra-${index}`);
      const staffId = asStaffId(`fixture-extra-${index}-staff`);
      fixture.orchestralDocument.instruments.push({
        ...seedInstrument,
        id: instrumentId,
        displayName: `Fixture Extra ${index + 1}`,
        shortName: `Fx. ${index + 1}`,
        scoreOrder: scoreOrderBase + index,
        legacyTrackId: undefined,
      });
      fixture.orchestralDocument.staves.push({
        ...seedStaff,
        id: staffId,
        instrumentId,
        visible: true,
        showEmptyStaff: true,
      });
      fixture.orchestralDocument.staffTrackMappings.push({
        staffId,
        instrumentId,
        legacyInstrumentId: `fixture-extra-${index}`,
      });
    }
  }
  return fixture;
}

export function buildAllOrchestralFixtures(): OrchestralFixtureProject[] {
  return [
    buildEmptyGrandStaffFixture(),
    buildStringOrchestraFixture(),
    buildClassicalOrchestraFixture(),
    buildGrandStaffFixture(),
    buildGroupTopologyFixture(),
    buildLargeOrchestraFixture(),
    buildPerformanceLongFixture(),
    buildPerformanceDenseFixture(),
  ];
}

export function getOrchestralFixture(id: OrchestralFixtureId): OrchestralFixtureProject {
  switch (id) {
    case "empty-grand-staff":
      return buildEmptyGrandStaffFixture();
    case "string-orchestra":
      return buildStringOrchestraFixture();
    case "classical-orchestra":
      return buildClassicalOrchestraFixture();
    case "grand-staff":
      return buildGrandStaffFixture();
    case "group-topology":
      return buildGroupTopologyFixture();
    case "large-orchestra":
      return buildLargeOrchestraFixture();
    case "performance-long":
      return buildPerformanceLongFixture();
    case "performance-dense":
      return buildPerformanceDenseFixture();
  }
}
