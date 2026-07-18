import { countFullScoreSurfaceAllowlistFromSlices } from "@/lib/fullScoreMarkEditing/allowlist";
/**
 * Phase 3G.7 — Full Score arpeggio, glissando, and portamento editing.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { createNote, emptyTracks, type Tracks } from "@/types/music";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asProjectId,
  asSystemId,
} from "@/types/orchestralScore";
import {
  emptyPerformanceMarkState,
  type ArpeggioMark,
  type GlissandoRelation,
} from "@/types/performanceMarks";
import { emptyExpressiveMarkState } from "@/types/expressiveMarks";
import { emptyVoiceRoutingState } from "@/lib/notation/voices";
import { buildStableVoiceId } from "@/lib/notation/voices/voiceIds";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import {
  FULL_SCORE_ARPEGGIO_GLISSANDO_SURFACE_ALLOWLIST,
  FULL_SCORE_SURFACE_MUTATION_ALLOWLIST,
  createInMemoryEditHistoryAdapter,
  isFullScoreSurfaceMutationAllowed,
  asEditRevision,
  setCurrentPartPilotEditRevision,
} from "@/lib/editing/commandBus";
import {
  ADD_ARPEGGIO_V1,
  CREATE_GLISSANDO_V1,
} from "@/lib/editing/commandBus/fullScoreArpeggioGlissandoCommands";
import {
  createArpeggioGlissandoCommandTransaction,
  resetFullScoreArpeggioGlissandoRegistryForTests,
  runFullScoreArpeggioGlissandoTransaction,
} from "@/lib/editing/commandBus/fullScoreArpeggioGlissandoAdapter";
import { resetFullScoreInputHistoryBridgeForTests } from "@/lib/fullScoreInput/historyBridge";
import {
  resetFullScoreInteractionForTests,
  selectFullScoreNotationMarkAction,
  selectFullScoreRangeAction,
  setFullScoreRangeUniverse,
} from "@/lib/fullScoreInteraction";
import {
  buildFullScoreRangeFromEndpoints,
  type FullScoreRangeUniverse,
} from "@/lib/fullScoreInteraction/rangeSelection";
import {
  resolveFullScoreArpeggioCommands,
  resolveFullScoreGlissandoCommands,
  shouldRouteFullScoreArpeggioGlissandoShortcut,
  applyFullScoreAddArpeggioViaStore,
  applyFullScoreCreateGlissandoViaStore,
  setFullScoreArpeggioDirectionViaStore,
  setFullScoreGlissandoTextViaStore,
} from "@/lib/fullScoreArpeggioGlissando";
import { canCommitFullScoreInspectorPerformanceEdit } from "@/lib/fullScoreInteraction/readOnlyMutationPolicy";
import { normalizeArpeggioMarksAfterNoteDeletion } from "@/lib/notation/performance/arpeggioCommands";
import {
  prepareGlissandosFromState,
  segmentGlissandoForMountedNotes,
} from "@/lib/notation/performance/glissandoRender";
import type { FullScoreEditStoreHooks } from "@/lib/fullScoreEdit/applyFullScoreEditToStore";
import { getCurrentPartPilotEditRevision } from "@/lib/editing/commandBus/currentPartPilotDiagnostics";

const PIANO = asInstrumentId("piano");
const SYS_A = asSystemId("sys-a");
const SYS_B = asSystemId("sys-b");
const M0 = asMeasureId("m-0");
const M1 = asMeasureId("m-1");
const M2 = asMeasureId("m-2");

function upperStaff() {
  return findStaffForLegacyInstrument(documentSlice(), "piano", 0)!;
}

function lowerStaff() {
  return findStaffForLegacyInstrument(documentSlice(), "piano", 1)!;
}

function documentSlice() {
  const base = seedDocument();
  return {
    instruments: base.instruments,
    staves: base.staves,
    staffTrackMappings: base.staffTrackMappings,
  };
}

function pianoInstrumentId() {
  const inst = seedDocument().instruments.find(
    (i) =>
      i.templateKey === "piano" ||
      i.legacyTrackId === "piano" ||
      String(i.id) === "piano"
  );
  return (inst?.id ?? PIANO) as typeof PIANO;
}

function voiceForStaff(
  staffId: ReturnType<typeof upperStaff>,
  ordinal: 1 | 2 = 1
) {
  return buildStableVoiceId(pianoInstrumentId(), staffId, ordinal);
}

function seedDocument() {
  return migrateLegacyToPersistedProject({
    tracks: emptyTracks(),
    scoreEvents: EMPTY_SCORE_EVENTS,
    timeSignature: "4/4",
    projectId: asProjectId("phase3g7"),
    title: "3G.7",
  }).project.orchestralDocument!;
}

function asHarpDocument(base: ReturnType<typeof seedDocument>) {
  return {
    ...base,
    instruments: base.instruments.map((i) =>
      i.templateKey === "piano" ||
      i.legacyTrackId === "piano" ||
      String(i.id) === "piano"
        ? {
            ...i,
            // Keep id/legacyTrackId so selection + voice catalog still resolve;
            // templateKey alone is enough for paired-staff harp capability.
            templateKey: "harp" as never,
            displayName: "Harp",
          }
        : i
    ),
  };
}

function harpInstrument(document: ReturnType<typeof asHarpDocument>) {
  return document.instruments.find(
    (i) =>
      i.templateKey === "harp" ||
      i.legacyTrackId === "piano" ||
      String(i.id) === "piano"
  );
}

function buildDocumentWithRouting(
  entries: Array<{
    noteId: string;
    staffId: ReturnType<typeof upperStaff>;
    voiceId: ReturnType<typeof voiceForStaff>;
  }>,
  measures = [M0, M1, M2],
  harp = false
) {
  const base = harp ? asHarpDocument(seedDocument()) : seedDocument();
  const noteRouting = emptyNoteRoutingState();
  const voiceRouting = emptyVoiceRoutingState();
  for (const e of entries) {
    const noteId = asNoteId(String(e.noteId));
    noteRouting.assignments[noteId] = {
      noteId,
      staffId: e.staffId,
      origin: "explicit",
    };
    voiceRouting.assignments[noteId] = {
      noteId,
      voiceId: e.voiceId,
      origin: "explicit",
    };
  }
  return {
    ...base,
    timeline: {
      measures: measures.map((id, order) => ({ id, order, implicit: false })),
    },
    noteRouting,
    voiceRouting,
    expressiveMarks: emptyExpressiveMarkState(),
    performanceMarks: emptyPerformanceMarkState(),
  };
}

function makeHooks(initial: {
  tracks: Tracks;
  document: ReturnType<typeof buildDocumentWithRouting>;
}): FullScoreEditStoreHooks & {
  getState: () => {
    tracks: Tracks;
    document: ReturnType<typeof buildDocumentWithRouting>;
  };
  historyCount: () => number;
} {
  let tracks = initial.tracks;
  let document = initial.document;
  let history = 0;
  return {
    getTracks: () => tracks,
    getScoreEvents: () => EMPTY_SCORE_EVENTS,
    getDocument: () => document as never,
    pushHistory: () => {
      history += 1;
    },
    setScoreState: (patch) => {
      tracks = patch.tracks;
      document = patch.orchestralDocument as never;
    },
    runValidation: () => undefined,
    getState: () => ({ tracks, document }),
    historyCount: () => history,
  };
}

function rangeUniverse(measures = [M0, M1, M2]): FullScoreRangeUniverse {
  return {
    staffTopology: [
      {
        staffId: upperStaff(),
        instrumentId: PIANO,
        scoreOrder: 0,
        role: "upper",
      },
      {
        staffId: lowerStaff(),
        instrumentId: PIANO,
        scoreOrder: 1,
        role: "lower",
      },
    ],
    notes: [],
    measureOrderById: new Map(measures.map((id, order) => [String(id), order])),
    measures: measures.map((id, order) => ({
      measureId: id,
      systemId: order < 2 ? SYS_A : SYS_B,
      order,
    })),
    measureBeats: 4,
  };
}

function selectNoteRange(
  notes: Array<{
    noteId: string;
    staffId: ReturnType<typeof upperStaff>;
    beat: number;
    measureId?: typeof M0;
    systemId?: typeof SYS_A;
  }>
) {
  const u: FullScoreRangeUniverse = {
    ...rangeUniverse(),
    notes: notes.map((n) => ({
      noteId: asNoteId(n.noteId),
      instrumentId: PIANO,
      staffId: n.staffId,
      measureId: n.measureId ?? M0,
      systemId: n.systemId ?? SYS_A,
      position: { numerator: Math.round(n.beat * 2), denominator: 8 },
    })),
  };
  setFullScoreRangeUniverse(u);
  const first = notes[0]!;
  const last = notes[notes.length - 1]!;
  selectFullScoreRangeAction(
    buildFullScoreRangeFromEndpoints(
      {
        instrumentId: PIANO,
        staffId: first.staffId,
        measureId: first.measureId ?? M0,
        systemId: first.systemId ?? SYS_A,
        position: { numerator: Math.round(first.beat * 2), denominator: 8 },
      },
      {
        instrumentId: PIANO,
        staffId: last.staffId,
        measureId: last.measureId ?? M0,
        systemId: last.systemId ?? (last.measureId === M2 ? SYS_B : SYS_A),
        position: {
          numerator: Math.round((last.beat + 0.25) * 2),
          denominator: 8,
        },
      },
      u
    )
  );
}

function firstArpeggio(state: {
  arpeggios: Record<string, ArpeggioMark>;
}): ArpeggioMark {
  return Object.values(state.arpeggios)[0]!;
}

function firstGlissando(state: {
  glissandos: Record<string, GlissandoRelation>;
}): GlissandoRelation {
  return Object.values(state.glissandos)[0]!;
}

function revision() {
  return asEditRevision(getCurrentPartPilotEditRevision());
}

function chordTracks(ids: string[], time = 0): Tracks {
  const tracks = emptyTracks();
  const pitches = ["C4", "E4", "G4", "B4"];
  for (let i = 0; i < ids.length; i++) {
    tracks.strings.push(
      createNote({
        id: ids[i]!,
        pitch: pitches[i % pitches.length]!,
        duration: 1,
        velocity: 80,
        time,
        instrument: "piano",
        writtenDuration: "q",
      })
    );
  }
  return tracks;
}

describe("Phase 3G.7 — Full Score arpeggio, glissando, and portamento editing", () => {
  beforeEach(() => {
    resetFullScoreInteractionForTests();
    resetFullScoreInputHistoryBridgeForTests();
    resetFullScoreArpeggioGlissandoRegistryForTests();
    setCurrentPartPilotEditRevision(0);
  });

  it("1. Normal arpeggio", () => {
    const staff = upperStaff();
    const tracks = chordTracks(["a1", "a2"]);
    const document = buildDocumentWithRouting([
      { noteId: "a1", staffId: staff, voiceId: voiceForStaff(staff) },
      { noteId: "a2", staffId: staff, voiceId: voiceForStaff(staff) },
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNoteRange([
      { noteId: "a1", staffId: staff, beat: 0 },
      { noteId: "a2", staffId: staff, beat: 0 },
    ]);
    expect(applyFullScoreAddArpeggioViaStore(hooks, "normal").status).toBe(
      "applied"
    );
    expect(firstArpeggio(hooks.getState().document.performanceMarks!).style).toBe(
      "normal"
    );
  });

  it("2. Straight rolled chord", () => {
    const staff = upperStaff();
    const tracks = chordTracks(["r1", "r2"]);
    const document = buildDocumentWithRouting([
      { noteId: "r1", staffId: staff, voiceId: voiceForStaff(staff) },
      { noteId: "r2", staffId: staff, voiceId: voiceForStaff(staff) },
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNoteRange([
      { noteId: "r1", staffId: staff, beat: 0 },
      { noteId: "r2", staffId: staff, beat: 0 },
    ]);
    applyFullScoreAddArpeggioViaStore(hooks, "straight");
    expect(firstArpeggio(hooks.getState().document.performanceMarks!).style).toBe(
      "straight"
    );
  });

  it("3. Up/down/no direction", () => {
    const staff = upperStaff();
    const tracks = chordTracks(["d1", "d2"]);
    const document = buildDocumentWithRouting([
      { noteId: "d1", staffId: staff, voiceId: voiceForStaff(staff) },
      { noteId: "d2", staffId: staff, voiceId: voiceForStaff(staff) },
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNoteRange([
      { noteId: "d1", staffId: staff, beat: 0 },
      { noteId: "d2", staffId: staff, beat: 0 },
    ]);
    applyFullScoreAddArpeggioViaStore(hooks, "normal");
    const arpId = String(
      firstArpeggio(hooks.getState().document.performanceMarks!).id
    );
    selectFullScoreNotationMarkAction({
      type: "performanceMark",
      markType: "arpeggio",
      markId: arpId,
      instrumentId: PIANO,
      staffId: staff,
    });
    expect(setFullScoreArpeggioDirectionViaStore(hooks, "up").status).toBe(
      "applied"
    );
    expect(
      firstArpeggio(hooks.getState().document.performanceMarks!).direction
    ).toBe("up");
    expect(setFullScoreArpeggioDirectionViaStore(hooks, "down").status).toBe(
      "applied"
    );
    expect(setFullScoreArpeggioDirectionViaStore(hooks, "none").status).toBe(
      "applied"
    );
  });

  it("4. Piano paired-staff arpeggio", () => {
    const upper = upperStaff();
    const lower = lowerStaff();
    const voice = voiceForStaff(upper);
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "pu1",
        pitch: "C5",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "pl1",
        pitch: "C3",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      })
    );
    const document = buildDocumentWithRouting([
      { noteId: "pu1", staffId: upper, voiceId: voice },
      { noteId: "pl1", staffId: lower, voiceId: voice },
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNoteRange([
      { noteId: "pu1", staffId: upper, beat: 0 },
      { noteId: "pl1", staffId: lower, beat: 0 },
    ]);
    applyFullScoreAddArpeggioViaStore(hooks, "normal");
    expect(
      firstArpeggio(hooks.getState().document.performanceMarks!).spansStaves
    ).toBe(true);
  });

  it("5. Harp paired-staff arpeggio", () => {
    const upper = upperStaff();
    const lower = lowerStaff();
    const voice = voiceForStaff(upper);
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "hu1",
        pitch: "E5",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "hl1",
        pitch: "E3",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      })
    );
    // Paired-staff harp uses the same two-staff layout; templateKey gates span.
    const document = buildDocumentWithRouting(
      [
        { noteId: "hu1", staffId: upper, voiceId: voice },
        { noteId: "hl1", staffId: lower, voiceId: voice },
      ],
      [M0, M1, M2],
      true
    );
    expect(harpInstrument(document)?.templateKey).toBe("harp");
    const hooks = makeHooks({ tracks, document });
    selectNoteRange([
      { noteId: "hu1", staffId: upper, beat: 0 },
      { noteId: "hl1", staffId: lower, beat: 0 },
    ]);
    expect(applyFullScoreAddArpeggioViaStore(hooks, "normal").status).toBe(
      "applied"
    );
    expect(
      firstArpeggio(hooks.getState().document.performanceMarks!).spansStaves
    ).toBe(true);
  });

  it("6. Same-onset validation", () => {
    const staff = upperStaff();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "o1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "o2",
        pitch: "E4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
        writtenDuration: "q",
      })
    );
    const document = buildDocumentWithRouting([
      { noteId: "o1", staffId: staff, voiceId: voiceForStaff(staff) },
      { noteId: "o2", staffId: staff, voiceId: voiceForStaff(staff) },
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNoteRange([
      { noteId: "o1", staffId: staff, beat: 0 },
      { noteId: "o2", staffId: staff, beat: 1 },
    ]);
    expect(applyFullScoreAddArpeggioViaStore(hooks, "normal").status).toBe(
      "rejected"
    );
  });

  it("7. Duplicate rejection", () => {
    const staff = upperStaff();
    const tracks = chordTracks(["dup1", "dup2"]);
    const document = buildDocumentWithRouting([
      { noteId: "dup1", staffId: staff, voiceId: voiceForStaff(staff) },
      { noteId: "dup2", staffId: staff, voiceId: voiceForStaff(staff) },
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNoteRange([
      { noteId: "dup1", staffId: staff, beat: 0 },
      { noteId: "dup2", staffId: staff, beat: 0 },
    ]);
    applyFullScoreAddArpeggioViaStore(hooks, "normal");
    expect(applyFullScoreAddArpeggioViaStore(hooks, "straight").status).toBe(
      "rejected"
    );
  });

  it("8. Target deletion normalization", () => {
    const staff = upperStaff();
    const tracks = chordTracks(["n1", "n2", "n3"]);
    const document = buildDocumentWithRouting([
      { noteId: "n1", staffId: staff, voiceId: voiceForStaff(staff) },
      { noteId: "n2", staffId: staff, voiceId: voiceForStaff(staff) },
      { noteId: "n3", staffId: staff, voiceId: voiceForStaff(staff) },
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNoteRange([
      { noteId: "n1", staffId: staff, beat: 0 },
      { noteId: "n2", staffId: staff, beat: 0 },
      { noteId: "n3", staffId: staff, beat: 0 },
    ]);
    applyFullScoreAddArpeggioViaStore(hooks, "normal");
    const marks = hooks.getState().document.performanceMarks!;
    const afterOne = normalizeArpeggioMarksAfterNoteDeletion(marks, ["n3"]);
    expect(Object.keys(afterOne.arpeggios)).toHaveLength(1);
    expect(
      Object.values(afterOne.arpeggios)[0]!.targetNoteIds.map(String).sort()
    ).toEqual(["n1", "n2"]);
    const afterTwo = normalizeArpeggioMarksAfterNoteDeletion(afterOne, [
      "n1",
      "n2",
    ]);
    expect(Object.keys(afterTwo.arpeggios)).toHaveLength(0);
  });

  it("9. Straight glissando", () => {
    const staff = upperStaff();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "g1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "g2",
        pitch: "G4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
        writtenDuration: "q",
      })
    );
    const document = buildDocumentWithRouting([
      { noteId: "g1", staffId: staff, voiceId: voiceForStaff(staff) },
      { noteId: "g2", staffId: staff, voiceId: voiceForStaff(staff) },
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNoteRange([
      { noteId: "g1", staffId: staff, beat: 0 },
      { noteId: "g2", staffId: staff, beat: 1 },
    ]);
    applyFullScoreCreateGlissandoViaStore(hooks, "glissando", {
      lineStyle: "straight",
    });
    const mark = firstGlissando(hooks.getState().document.performanceMarks!);
    expect(mark.kind).toBe("glissando");
    expect(mark.lineStyle).toBe("straight");
  });

  it("10. Wavy glissando", () => {
    const staff = upperStaff();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "w1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "w2",
        pitch: "E4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
        writtenDuration: "q",
      })
    );
    const document = buildDocumentWithRouting([
      { noteId: "w1", staffId: staff, voiceId: voiceForStaff(staff) },
      { noteId: "w2", staffId: staff, voiceId: voiceForStaff(staff) },
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNoteRange([
      { noteId: "w1", staffId: staff, beat: 0 },
      { noteId: "w2", staffId: staff, beat: 1 },
    ]);
    applyFullScoreCreateGlissandoViaStore(hooks, "glissando", {
      lineStyle: "wavy",
    });
    expect(
      firstGlissando(hooks.getState().document.performanceMarks!).lineStyle
    ).toBe("wavy");
  });

  it("11. Portamento", () => {
    const staff = upperStaff();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "p1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "p2",
        pitch: "E4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
        writtenDuration: "q",
      })
    );
    const document = buildDocumentWithRouting([
      { noteId: "p1", staffId: staff, voiceId: voiceForStaff(staff) },
      { noteId: "p2", staffId: staff, voiceId: voiceForStaff(staff) },
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNoteRange([
      { noteId: "p1", staffId: staff, beat: 0 },
      { noteId: "p2", staffId: staff, beat: 1 },
    ]);
    applyFullScoreCreateGlissandoViaStore(hooks, "portamento");
    expect(
      firstGlissando(hooks.getState().document.performanceMarks!).kind
    ).toBe("portamento");
  });

  it("12. Text options", () => {
    const staff = upperStaff();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "t1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "t2",
        pitch: "E4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
        writtenDuration: "q",
      })
    );
    const document = buildDocumentWithRouting([
      { noteId: "t1", staffId: staff, voiceId: voiceForStaff(staff) },
      { noteId: "t2", staffId: staff, voiceId: voiceForStaff(staff) },
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNoteRange([
      { noteId: "t1", staffId: staff, beat: 0 },
      { noteId: "t2", staffId: staff, beat: 1 },
    ]);
    applyFullScoreCreateGlissandoViaStore(hooks, "glissando");
    const glissId = String(
      firstGlissando(hooks.getState().document.performanceMarks!).id
    );
    selectFullScoreNotationMarkAction({
      type: "performanceMark",
      markType: "glissando",
      markId: glissId,
      instrumentId: PIANO,
      staffId: staff,
    });
    // Default create text is already "gliss."; exercise the full option cycle.
    expect(setFullScoreGlissandoTextViaStore(hooks, "none").status).toBe(
      "applied"
    );
    expect(
      firstGlissando(hooks.getState().document.performanceMarks!).text
    ).toBe("none");
    expect(setFullScoreGlissandoTextViaStore(hooks, "gliss.").status).toBe(
      "applied"
    );
    expect(
      firstGlissando(hooks.getState().document.performanceMarks!).text
    ).toBe("gliss.");
    expect(setFullScoreGlissandoTextViaStore(hooks, "port.").status).toBe(
      "applied"
    );
  });

  it("13. Cross-measure glissando", () => {
    const staff = upperStaff();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "cm1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "cm2",
        pitch: "E4",
        duration: 1,
        velocity: 80,
        time: 4,
        instrument: "piano",
        writtenDuration: "q",
      })
    );
    const document = buildDocumentWithRouting([
      { noteId: "cm1", staffId: staff, voiceId: voiceForStaff(staff) },
      { noteId: "cm2", staffId: staff, voiceId: voiceForStaff(staff) },
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNoteRange([
      { noteId: "cm1", staffId: staff, beat: 0, measureId: M0 },
      { noteId: "cm2", staffId: staff, beat: 0, measureId: M1 },
    ]);
    applyFullScoreCreateGlissandoViaStore(hooks, "glissando");
    const mark = firstGlissando(hooks.getState().document.performanceMarks!);
    expect(String(mark.fromNoteId)).toBe("cm1");
    expect(String(mark.toNoteId)).toBe("cm2");
  });

  it("14. Cross-system glissando", () => {
    const staff = upperStaff();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "xs1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "xs2",
        pitch: "E4",
        duration: 1,
        velocity: 80,
        time: 8,
        instrument: "piano",
        writtenDuration: "q",
      })
    );
    const document = buildDocumentWithRouting([
      { noteId: "xs1", staffId: staff, voiceId: voiceForStaff(staff) },
      { noteId: "xs2", staffId: staff, voiceId: voiceForStaff(staff) },
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNoteRange([
      { noteId: "xs1", staffId: staff, beat: 0, measureId: M0, systemId: SYS_A },
      { noteId: "xs2", staffId: staff, beat: 0, measureId: M2, systemId: SYS_B },
    ]);
    applyFullScoreCreateGlissandoViaStore(hooks, "glissando");
    const marks = hooks.getState().document.performanceMarks!;
    const mark = firstGlissando(marks);
    const prepared = prepareGlissandosFromState(marks).prepared[0]!;
    const startOnly = segmentGlissandoForMountedNotes(
      prepared,
      new Set(["xs1"])
    );
    expect(startOnly.fragment?.kind).toBe("start");
    expect(startOnly.fragment?.glissandoId).toBe(String(mark.id));
    const endOnly = segmentGlissandoForMountedNotes(
      prepared,
      new Set(["xs2"])
    );
    expect(endOnly.fragment?.kind).toBe("end");
    expect(endOnly.fragment?.glissandoId).toBe(String(mark.id));
  });

  it("15. Cross-staff Piano glissando", () => {
    const upper = upperStaff();
    const lower = lowerStaff();
    const voice = voiceForStaff(upper);
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "cs1",
        pitch: "C5",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "cs2",
        pitch: "C3",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
        writtenDuration: "q",
      })
    );
    const document = buildDocumentWithRouting([
      { noteId: "cs1", staffId: upper, voiceId: voice },
      { noteId: "cs2", staffId: lower, voiceId: voice },
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNoteRange([
      { noteId: "cs1", staffId: upper, beat: 0 },
      { noteId: "cs2", staffId: lower, beat: 1 },
    ]);
    expect(applyFullScoreCreateGlissandoViaStore(hooks, "glissando").status).toBe(
      "applied"
    );
  });

  it("16. Endpoint order rejection", () => {
    const staff = upperStaff();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "eo1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "eo2",
        pitch: "E4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
        writtenDuration: "q",
      })
    );
    const document = buildDocumentWithRouting([
      { noteId: "eo1", staffId: staff, voiceId: voiceForStaff(staff) },
      { noteId: "eo2", staffId: staff, voiceId: voiceForStaff(staff) },
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNoteRange([
      { noteId: "eo1", staffId: staff, beat: 1 },
      { noteId: "eo2", staffId: staff, beat: 1 },
    ]);
    expect(applyFullScoreCreateGlissandoViaStore(hooks, "glissando").status).toBe(
      "rejected"
    );
  });

  it("17. Instrument mismatch rejection", () => {
    const staff = upperStaff();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "im1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "im2",
        pitch: "E4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "violin1",
        writtenDuration: "q",
      })
    );
    const document = buildDocumentWithRouting([
      { noteId: "im1", staffId: staff, voiceId: voiceForStaff(staff) },
      { noteId: "im2", staffId: staff, voiceId: voiceForStaff(staff) },
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNoteRange([
      { noteId: "im1", staffId: staff, beat: 0 },
      { noteId: "im2", staffId: staff, beat: 1 },
    ]);
    expect(applyFullScoreCreateGlissandoViaStore(hooks, "glissando").status).toBe(
      "rejected"
    );
  });

  it("18. Voice mismatch policy", () => {
    const staff = upperStaff();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "vm1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "vm2",
        pitch: "E4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
        writtenDuration: "q",
      })
    );
    const document = buildDocumentWithRouting([
      { noteId: "vm1", staffId: staff, voiceId: voiceForStaff(staff, 1) },
      { noteId: "vm2", staffId: staff, voiceId: voiceForStaff(staff, 2) },
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNoteRange([
      { noteId: "vm1", staffId: staff, beat: 0 },
      { noteId: "vm2", staffId: staff, beat: 1 },
    ]);
    expect(applyFullScoreCreateGlissandoViaStore(hooks, "glissando").status).toBe(
      "rejected"
    );
  });

  it("19. One transaction/history/revision", () => {
    const src = readFileSync(
      join(
        process.cwd(),
        "src/lib/fullScoreArpeggioGlissando/applyFullScoreArpeggioGlissandoToStore.ts"
      ),
      "utf8"
    );
    expect(src).toMatch(/createArpeggioGlissandoCommandTransaction/);
    expect(src).toMatch(/runFullScoreArpeggioGlissandoTransaction/);
    const staff = upperStaff();
    const tracks = chordTracks(["h1", "h2"]);
    const document = buildDocumentWithRouting([
      { noteId: "h1", staffId: staff, voiceId: voiceForStaff(staff) },
      { noteId: "h2", staffId: staff, voiceId: voiceForStaff(staff) },
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNoteRange([
      { noteId: "h1", staffId: staff, beat: 0 },
      { noteId: "h2", staffId: staff, beat: 0 },
    ]);
    applyFullScoreAddArpeggioViaStore(hooks, "normal");
    expect(hooks.historyCount()).toBe(1);
    expect(getCurrentPartPilotEditRevision()).toBeGreaterThan(0);
  });

  it("20. Undo/Redo exact IDs", () => {
    const staff = upperStaff();
    const tracks = chordTracks(["u1", "u2"]);
    const document = buildDocumentWithRouting([
      { noteId: "u1", staffId: staff, voiceId: voiceForStaff(staff) },
      { noteId: "u2", staffId: staff, voiceId: voiceForStaff(staff) },
    ]);
    const adapter = createInMemoryEditHistoryAdapter();
    const execution = runFullScoreArpeggioGlissandoTransaction({
      snapshot: {
        tracks,
        scoreEvents: EMPTY_SCORE_EVENTS,
        timeline: document.timeline,
        noteRouting: document.noteRouting,
        voiceRouting: document.voiceRouting,
        performanceMarks: emptyPerformanceMarkState(),
      } as never,
      scoreDocument: document,
      transaction: createArpeggioGlissandoCommandTransaction({
        type: ADD_ARPEGGIO_V1,
        version: 1,
        payload: {
          noteIds: ["u1", "u2"],
          style: "normal",
          instrumentId: String(PIANO),
          voiceDefinitions: [
            {
              id: voiceForStaff(staff),
              instrumentId: pianoInstrumentId(),
              homeStaffId: staff,
              ordinal: 1,
              enabled: true,
            },
          ],
          measureBeats: 4,
        },
        revision: revision(),
      }),
      historyAdapter: adapter,
    });
    expect(execution.status).toBe("applied");
    const arpId = execution.transactionResult.changeSet.engravingMarkIds?.[0];
    expect(arpId).toBeTruthy();
    const undone = adapter.undo(execution.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(
      Object.keys(undone.state.performanceMarks?.arpeggios ?? {})
    ).toHaveLength(0);
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(Object.keys(redone.state.performanceMarks?.arpeggios ?? {})[0]).toBe(
      String(arpId)
    );
  });

  it("21. Current Part sync", () => {
    const staff = upperStaff();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "sync1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "sync2",
        pitch: "E4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
        writtenDuration: "q",
      })
    );
    const document = buildDocumentWithRouting([
      { noteId: "sync1", staffId: staff, voiceId: voiceForStaff(staff) },
      { noteId: "sync2", staffId: staff, voiceId: voiceForStaff(staff) },
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNoteRange([
      { noteId: "sync1", staffId: staff, beat: 0 },
      { noteId: "sync2", staffId: staff, beat: 1 },
    ]);
    applyFullScoreCreateGlissandoViaStore(hooks, "portamento");
    expect(
      Object.keys(hooks.getState().document.performanceMarks?.glissandos ?? {})
    ).toHaveLength(1);
  });

  it("22. All affected fragments invalidate", () => {
    const staff = upperStaff();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "inv1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "inv2",
        pitch: "E4",
        duration: 1,
        velocity: 80,
        time: 4,
        instrument: "piano",
        writtenDuration: "q",
      })
    );
    const document = buildDocumentWithRouting([
      { noteId: "inv1", staffId: staff, voiceId: voiceForStaff(staff) },
      { noteId: "inv2", staffId: staff, voiceId: voiceForStaff(staff) },
    ]);
    const execution = runFullScoreArpeggioGlissandoTransaction({
      snapshot: {
        tracks,
        scoreEvents: EMPTY_SCORE_EVENTS,
        timeline: document.timeline,
        noteRouting: document.noteRouting,
        voiceRouting: document.voiceRouting,
        performanceMarks: emptyPerformanceMarkState(),
      } as never,
      scoreDocument: document,
      transaction: createArpeggioGlissandoCommandTransaction({
        type: CREATE_GLISSANDO_V1,
        version: 1,
        payload: {
          noteIds: ["inv1", "inv2"],
          kind: "glissando",
          instrumentId: String(PIANO),
          voiceDefinitions: [
            {
              id: voiceForStaff(staff),
              instrumentId: pianoInstrumentId(),
              homeStaffId: staff,
              ordinal: 1,
              enabled: true,
            },
          ],
        },
        revision: revision(),
      }),
      historyAdapter: createInMemoryEditHistoryAdapter(),
      systemMapping: {
        reliable: true,
        allSystemIds: [SYS_A, SYS_B],
        systemsByMeasureId: {},
        relationSpans: {},
      },
    });
    expect(execution.status).toBe("applied");
    expect(
      execution.transactionResult.changeSet.engravingMarkIds?.length
    ).toBeGreaterThan(0);
  });

  it("23. No pitch/onset/duration mutation", () => {
    const staff = upperStaff();
    const tracks = chordTracks(["mut1", "mut2"]);
    const before = structuredClone(tracks.strings);
    const document = buildDocumentWithRouting([
      { noteId: "mut1", staffId: staff, voiceId: voiceForStaff(staff) },
      { noteId: "mut2", staffId: staff, voiceId: voiceForStaff(staff) },
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNoteRange([
      { noteId: "mut1", staffId: staff, beat: 0 },
      { noteId: "mut2", staffId: staff, beat: 0 },
    ]);
    applyFullScoreAddArpeggioViaStore(hooks, "normal");
    expect(hooks.getState().tracks.strings.map((n) => n.pitch)).toEqual(
      before.map((n) => n.pitch)
    );
    expect(hooks.getState().tracks.strings.map((n) => n.time)).toEqual(
      before.map((n) => n.time)
    );
    expect(hooks.getState().tracks.strings.map((n) => n.duration)).toEqual(
      before.map((n) => n.duration)
    );
  });

  it("24. No playback/MIDI behavior + gate", () => {
    const staff = upperStaff();
    const tracks = chordTracks(["vel1", "vel2"]);
    const velocity = tracks.strings[0]!.velocity;
    const document = buildDocumentWithRouting([
      { noteId: "vel1", staffId: staff, voiceId: voiceForStaff(staff) },
      { noteId: "vel2", staffId: staff, voiceId: voiceForStaff(staff) },
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNoteRange([
      { noteId: "vel1", staffId: staff, beat: 0 },
      { noteId: "vel2", staffId: staff, beat: 0 },
    ]);
    applyFullScoreAddArpeggioViaStore(hooks, "normal");
    expect(hooks.getState().tracks.strings[0]!.velocity).toBe(velocity);

    const interaction = {
      selection: { mode: "none" as const, selectedEntities: [], revision: 0 },
      notationSelection: null,
      rangeUniverse: null,
      caret: null,
    };
    expect(
      resolveFullScoreArpeggioCommands({
        layoutMode: "full",
        interaction,
        scoreEditorFocused: true,
        textOrInspectorFocused: true,
      }).anyEnabled
    ).toBe(false);
    expect(
      resolveFullScoreGlissandoCommands({
        layoutMode: "full",
        interaction,
        scoreEditorFocused: true,
        textOrInspectorFocused: true,
      }).anyEnabled
    ).toBe(false);
    expect(
      shouldRouteFullScoreArpeggioGlissandoShortcut({
        layoutMode: "full",
        scoreEditorFocused: true,
        textOrInspectorFocused: true,
        arpeggioShortcutsEnabled: true,
      })
    ).toBe(false);
    expect(FULL_SCORE_ARPEGGIO_GLISSANDO_SURFACE_ALLOWLIST).toHaveLength(10);
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST.length).toBe(countFullScoreSurfaceAllowlistFromSlices());
    for (const cmd of FULL_SCORE_ARPEGGIO_GLISSANDO_SURFACE_ALLOWLIST) {
      expect(isFullScoreSurfaceMutationAllowed(cmd)).toBe(true);
    }
    expect(canCommitFullScoreInspectorPerformanceEdit("full", "arp-direction")).toBe(
      true
    );
    expect(canCommitFullScoreInspectorPerformanceEdit("full", "gliss-kind")).toBe(
      true
    );
  });
});
