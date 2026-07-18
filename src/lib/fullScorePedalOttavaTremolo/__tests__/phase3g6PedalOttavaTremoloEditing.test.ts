import { countFullScoreSurfaceAllowlistFromSlices } from "@/lib/fullScoreMarkEditing/allowlist";
/**
 * Phase 3G.6 — Full Score pedal, ottava, and tremolo editing.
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
  type OttavaSpan,
  type PedalSpan,
} from "@/types/performanceMarks";
import { emptyExpressiveMarkState } from "@/types/expressiveMarks";
import { emptyVoiceRoutingState } from "@/lib/notation/voices";
import { buildStableVoiceId } from "@/lib/notation/voices/voiceIds";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import {
  FULL_SCORE_PEDAL_OTTAVA_TREMOLO_SURFACE_ALLOWLIST,
  FULL_SCORE_SURFACE_MUTATION_ALLOWLIST,
  createInMemoryEditHistoryAdapter,
  isFullScoreSurfaceMutationAllowed,
  asEditRevision,
  setCurrentPartPilotEditRevision,
} from "@/lib/editing/commandBus";
import {
  CREATE_PEDAL_SPAN_V1,
  CREATE_OTTAVA_SPAN_V1,
  SET_OTTAVA_TEXT_V1,
  ADD_PEDAL_CHANGE_V1,
} from "@/lib/editing/commandBus/fullScorePedalOttavaTremoloCommands";
import {
  createPedalOttavaTremoloCommandTransaction,
  resetFullScorePedalOttavaTremoloRegistryForTests,
  runFullScorePedalOttavaTremoloTransaction,
} from "@/lib/editing/commandBus/fullScorePedalOttavaTremoloAdapter";
import { resetFullScoreInputHistoryBridgeForTests } from "@/lib/fullScoreInput/historyBridge";
import {
  createVisibleFullScoreCaret,
  resetFullScoreInteractionForTests,
  selectFullScoreEntityAction,
  selectFullScoreNotationMarkAction,
  selectFullScoreRangeAction,
  setFullScoreCaretAction,
  setFullScoreRangeUniverse,
  getFullScoreInteractionSnapshot,
} from "@/lib/fullScoreInteraction";
import {
  buildFullScoreRangeFromEndpoints,
  type FullScoreRangeUniverse,
} from "@/lib/fullScoreInteraction/rangeSelection";
import {
  resolveFullScorePedalCommands,
  resolveFullScoreOttavaCommands,
  resolveFullScoreTremoloCommands,
  shouldRouteFullScorePedalOttavaTremoloShortcut,
  applyFullScoreCreatePedalViaStore,
  applyFullScoreCreateOttavaViaStore,
  applyFullScoreAddSingleTremoloViaStore,
  applyFullScoreCreateBetweenTremoloViaStore,
  setFullScorePedalStyleViaStore,
  setFullScoreOttavaPlacementViaStore,
  setFullScoreTremoloStrokesViaStore,
} from "@/lib/fullScorePedalOttavaTremolo";
import { canCommitFullScoreInspectorPerformanceEdit } from "@/lib/fullScoreInteraction/readOnlyMutationPolicy";
import {
  fragmentPedalForMeasure,
  preparePedalsFromState,
} from "@/lib/notation/performance/pedalRender";
import {
  fragmentOttavaForMeasure,
  prepareOttavasFromState,
} from "@/lib/notation/performance/ottavaRender";
import {
  prepareTremolosFromState,
  singleTremolosForTickableNoteIds,
} from "@/lib/notation/performance/tremoloRender";
import { rationalToBeatInMeasure } from "@/lib/notation/expressive/dynamicRender";
import type { FullScoreEditStoreHooks } from "@/lib/fullScoreEdit/applyFullScoreEditToStore";
import { getCurrentPartPilotEditRevision } from "@/lib/editing/commandBus/currentPartPilotDiagnostics";
import type { FullScoreEntityRef } from "@/lib/fullScoreInteraction/types";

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
    projectId: asProjectId("phase3g6"),
    title: "3G.6",
  }).project.orchestralDocument!;
}

function buildDocumentWithRouting(
  entries: Array<{
    noteId: string;
    staffId: ReturnType<typeof upperStaff>;
    voiceId: ReturnType<typeof voiceForStaff>;
  }>,
  measures = [M0, M1, M2],
  instrumentPatch?: (
    doc: ReturnType<typeof seedDocument>
  ) => ReturnType<typeof seedDocument>["instruments"]
) {
  const base = seedDocument();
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
    instruments: instrumentPatch ? instrumentPatch(base) : base.instruments,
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
  const staff = upperStaff();
  return {
    staffTopology: [
      {
        staffId: staff,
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

function selectSpanRange(
  staffId: ReturnType<typeof upperStaff>,
  startBeat: number,
  endBeat: number,
  startMeasure: typeof M0 = M0,
  endMeasure: typeof M0 = M0
) {
  const u = rangeUniverse();
  setFullScoreRangeUniverse(u);
  selectFullScoreRangeAction(
    buildFullScoreRangeFromEndpoints(
      {
        instrumentId: PIANO,
        staffId,
        measureId: startMeasure,
        systemId: SYS_A,
        position: { numerator: Math.round(startBeat * 2), denominator: 8 },
      },
      {
        instrumentId: PIANO,
        staffId,
        measureId: endMeasure,
        systemId: endMeasure === M2 ? SYS_B : SYS_A,
        position: { numerator: Math.round(endBeat * 2), denominator: 8 },
      },
      u
    )
  );
}

function setCaret(
  staffId: ReturnType<typeof upperStaff>,
  beat: number,
  measureId: typeof M0 = M0,
  systemId: typeof SYS_A = SYS_A
) {
  setFullScoreCaretAction(
    createVisibleFullScoreCaret({
      instrumentId: PIANO,
      staffId,
      measureId,
      systemId,
      position: { numerator: Math.round(beat * 2), denominator: 8 },
    })
  );
}

function firstPedal(state: { pedals: Record<string, PedalSpan> }): PedalSpan {
  return Object.values(state.pedals)[0]!;
}

function firstOttava(state: { ottavas: Record<string, OttavaSpan> }): OttavaSpan {
  return Object.values(state.ottavas)[0]!;
}

function revision() {
  return asEditRevision(getCurrentPartPilotEditRevision());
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
        systemId: last.systemId ?? SYS_A,
        position: {
          numerator: Math.round((last.beat + 0.5) * 2),
          denominator: 8,
        },
      },
      u
    )
  );
}

function noteEntity(noteId: string, staff = upperStaff()): FullScoreEntityRef {
  return {
    type: "note",
    noteId: asNoteId(noteId),
    instrumentId: PIANO,
    staffId: staff,
    measureId: M0,
    systemId: SYS_A,
  };
}

describe("Phase 3G.6 — Full Score pedal, ottava, and tremolo editing", () => {
  beforeEach(() => {
    resetFullScoreInteractionForTests();
    resetFullScoreInputHistoryBridgeForTests();
    resetFullScorePedalOttavaTremoloRegistryForTests();
    setCurrentPartPilotEditRevision(0);
  });

  it("1. Sustain pedal", () => {
    const staff = upperStaff();
    const hooks = makeHooks({
      tracks: emptyTracks(),
      document: buildDocumentWithRouting([]),
    });
    selectSpanRange(staff, 0, 2);
    const result = applyFullScoreCreatePedalViaStore(hooks, "sustain");
    expect(result.status).toBe("applied");
    expect(firstPedal(hooks.getState().document.performanceMarks!).kind).toBe(
      "sustain"
    );
  });

  it("2. Sostenuto pedal", () => {
    const staff = upperStaff();
    const hooks = makeHooks({
      tracks: emptyTracks(),
      document: buildDocumentWithRouting([]),
    });
    selectSpanRange(staff, 0, 1);
    expect(applyFullScoreCreatePedalViaStore(hooks, "sostenuto").status).toBe(
      "applied"
    );
  });

  it("3. Una corda", () => {
    const staff = upperStaff();
    const hooks = makeHooks({
      tracks: emptyTracks(),
      document: buildDocumentWithRouting([]),
    });
    selectSpanRange(staff, 1, 3);
    expect(applyFullScoreCreatePedalViaStore(hooks, "unaCorda").status).toBe(
      "applied"
    );
  });

  it("4. Pedal style update", () => {
    const staff = upperStaff();
    const hooks = makeHooks({
      tracks: emptyTracks(),
      document: buildDocumentWithRouting([]),
    });
    selectSpanRange(staff, 0, 2);
    applyFullScoreCreatePedalViaStore(hooks, "sustain");
    const pedalId = String(firstPedal(hooks.getState().document.performanceMarks!).id);
    selectFullScoreNotationMarkAction({
      type: "performanceMark",
      markType: "pedal",
      markId: pedalId,
      instrumentId: PIANO,
      staffId: staff,
    });
    expect(setFullScorePedalStyleViaStore(hooks, "text").status).toBe("applied");
    expect(firstPedal(hooks.getState().document.performanceMarks!).style).toBe(
      "text"
    );
  });

  it("5. Pedal changes", () => {
    const staff = upperStaff();
    const hooks = makeHooks({
      tracks: emptyTracks(),
      document: buildDocumentWithRouting([]),
    });
    selectSpanRange(staff, 0, 3);
    applyFullScoreCreatePedalViaStore(hooks, "sustain");
    const pedalId = String(firstPedal(hooks.getState().document.performanceMarks!).id);
    selectFullScoreNotationMarkAction({
      type: "performanceMark",
      markType: "pedal",
      markId: pedalId,
      instrumentId: PIANO,
      staffId: staff,
    });
    setCaret(staff, 1);
    const tx = runFullScorePedalOttavaTremoloTransaction({
      snapshot: {
        tracks: emptyTracks(),
        scoreEvents: EMPTY_SCORE_EVENTS,
        timeline: hooks.getState().document.timeline,
        noteRouting: hooks.getState().document.noteRouting,
        voiceRouting: hooks.getState().document.voiceRouting,
        performanceMarks: hooks.getState().document.performanceMarks,
      } as never,
      scoreDocument: hooks.getState().document,
      transaction: createPedalOttavaTremoloCommandTransaction({
        type: ADD_PEDAL_CHANGE_V1,
        version: 1,
        payload: {
          pedalId,
          change: {
            instrumentId: String(PIANO),
            staffId: String(staff),
            measureId: String(M0),
            position: { numerator: 2, denominator: 8 },
          },
        },
        revision: revision(),
      }),
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(tx.status).toBe("applied");
    expect(
      Object.values(tx.state.performanceMarks!.pedals)[0]!.changeAnchors?.length
    ).toBeGreaterThan(0);
  });

  it("6. Pedal capability rejection", () => {
    const staff = upperStaff();
    const document = buildDocumentWithRouting([], [M0, M1, M2], () =>
      seedDocument().instruments.map((i) =>
        String(i.id) === String(PIANO) ||
        i.templateKey === "piano" ||
        i.legacyTrackId === "piano"
          ? { ...i, supportsPedalNotation: false, templateKey: "violin" as never }
          : i
      )
    );
    selectSpanRange(staff, 0, 2);
    const availability = resolveFullScorePedalCommands({
      layoutMode: "full",
      interaction: getFullScoreInteractionSnapshot(),
      tracks: emptyTracks(),
      orchestralDocument: document,
      scoreEditorFocused: true,
    });
    expect(availability.instrumentSupported).toBe(false);
    expect(availability.add.sustain?.enabled).toBe(false);
  });

  it("7. Cross-system pedal", () => {
    const staff = upperStaff();
    const hooks = makeHooks({
      tracks: emptyTracks(),
      document: buildDocumentWithRouting([]),
    });
    selectSpanRange(staff, 1, 2, M0, M2);
    applyFullScoreCreatePedalViaStore(hooks, "sustain");
    const marks = hooks.getState().document.performanceMarks!;
    const { prepared } = preparePedalsFromState(marks, {
      measureOrderById: new Map([
        [String(M0), 0],
        [String(M1), 1],
        [String(M2), 2],
      ]),
    });
    const pedal = prepared[0]!;
    expect(fragmentPedalForMeasure(pedal, 0, 4)?.fragment).toBe("start");
    expect(fragmentPedalForMeasure(pedal, 2, 4)?.fragment).toBe("end");
  });

  it("8. 8va", () => {
    const staff = upperStaff();
    const hooks = makeHooks({
      tracks: emptyTracks(),
      document: buildDocumentWithRouting([]),
    });
    selectSpanRange(staff, 0, 2);
    applyFullScoreCreateOttavaViaStore(hooks, "8va");
    expect(firstOttava(hooks.getState().document.performanceMarks!).kind).toBe(
      "8va"
    );
  });

  it("9. 8vb", () => {
    const staff = upperStaff();
    const hooks = makeHooks({
      tracks: emptyTracks(),
      document: buildDocumentWithRouting([]),
    });
    selectSpanRange(staff, 0, 2);
    applyFullScoreCreateOttavaViaStore(hooks, "8vb");
    expect(firstOttava(hooks.getState().document.performanceMarks!).kind).toBe(
      "8vb"
    );
  });

  it("10. 15ma/15mb", () => {
    const staff = upperStaff();
    const hooks = makeHooks({
      tracks: emptyTracks(),
      document: buildDocumentWithRouting([]),
    });
    selectSpanRange(staff, 0, 1);
    applyFullScoreCreateOttavaViaStore(hooks, "15ma");
    expect(firstOttava(hooks.getState().document.performanceMarks!).kind).toBe(
      "15ma"
    );
    selectSpanRange(staff, 1, 2);
    applyFullScoreCreateOttavaViaStore(hooks, "15mb");
    expect(
      Object.values(hooks.getState().document.performanceMarks!.ottavas).some(
        (o) => o.kind === "15mb"
      )
    ).toBe(true);
  });

  it("11. Ottava placement/text", () => {
    const staff = upperStaff();
    const hooks = makeHooks({
      tracks: emptyTracks(),
      document: buildDocumentWithRouting([]),
    });
    selectSpanRange(staff, 0, 2);
    applyFullScoreCreateOttavaViaStore(hooks, "8va");
    const ottavaId = String(
      firstOttava(hooks.getState().document.performanceMarks!).id
    );
    selectFullScoreNotationMarkAction({
      type: "performanceMark",
      markType: "ottava",
      markId: ottavaId,
      instrumentId: PIANO,
      staffId: staff,
    });
    expect(setFullScoreOttavaPlacementViaStore(hooks, "above").status).toBe(
      "applied"
    );
    expect(
      firstOttava(hooks.getState().document.performanceMarks!).placement
    ).toBe("above");
    const textTx = runFullScorePedalOttavaTremoloTransaction({
      snapshot: {
        tracks: emptyTracks(),
        scoreEvents: EMPTY_SCORE_EVENTS,
        timeline: hooks.getState().document.timeline,
        noteRouting: hooks.getState().document.noteRouting,
        voiceRouting: hooks.getState().document.voiceRouting,
        performanceMarks: hooks.getState().document.performanceMarks,
      } as never,
      scoreDocument: hooks.getState().document,
      transaction: createPedalOttavaTremoloCommandTransaction({
        type: SET_OTTAVA_TEXT_V1,
        version: 1,
        payload: { ottavaId, text: "custom" },
        revision: revision(),
      }),
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(textTx.status).toBe("applied");
    expect(
      Object.values(textTx.state.performanceMarks!.ottavas)[0]!.text
    ).toBe("custom");
  });

  it("12. Stored pitch unchanged", () => {
    const staff = upperStaff();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "p1",
        pitch: "G4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
      })
    );
    const document = buildDocumentWithRouting([
      {
        noteId: "p1",
        staffId: staff,
        voiceId: voiceForStaff(staff),
      },
    ]);
    const hooks = makeHooks({ tracks, document });
    const pitchBefore = hooks.getState().tracks.strings[0]!.pitch;
    selectSpanRange(staff, 0, 2);
    applyFullScoreCreateOttavaViaStore(hooks, "8va");
    expect(hooks.getState().tracks.strings[0]!.pitch).toBe(pitchBefore);
  });

  it("13. Single-note tremolo", () => {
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
      })
    );
    const document = buildDocumentWithRouting([
      { noteId: "t1", staffId: staff, voiceId: voiceForStaff(staff) },
    ]);
    const hooks = makeHooks({ tracks, document });
    selectFullScoreEntityAction(noteEntity("t1", staff));
    expect(applyFullScoreAddSingleTremoloViaStore(hooks, 3).status).toBe(
      "applied"
    );
  });

  it("14. Chord tremolo renders once", () => {
    const staff = upperStaff();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "c1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "c2",
        pitch: "E4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      })
    );
    const document = buildDocumentWithRouting([
      { noteId: "c1", staffId: staff, voiceId: voiceForStaff(staff) },
      { noteId: "c2", staffId: staff, voiceId: voiceForStaff(staff) },
    ]);
    const hooks = makeHooks({ tracks, document });
    selectFullScoreEntityAction(noteEntity("c1", staff));
    selectFullScoreEntityAction(noteEntity("c2", staff));
    applyFullScoreAddSingleTremoloViaStore(hooks, 2);
    expect(
      Object.keys(hooks.getState().document.performanceMarks!.tremolos)
    ).toHaveLength(1);
    const { prepared } = prepareTremolosFromState(
      hooks.getState().document.performanceMarks!,
      new Set(["c1", "c2"])
    );
    const singles = singleTremolosForTickableNoteIds(prepared, ["c1", "c2"]);
    expect(singles.length).toBe(1);
  });

  it("15. Between-event tremolo", () => {
    const staff = upperStaff();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "b1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "b2",
        pitch: "D4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
        writtenDuration: "q",
      })
    );
    const document = buildDocumentWithRouting([
      { noteId: "b1", staffId: staff, voiceId: voiceForStaff(staff) },
      { noteId: "b2", staffId: staff, voiceId: voiceForStaff(staff) },
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNoteRange([
      { noteId: "b1", staffId: staff, beat: 0 },
      { noteId: "b2", staffId: staff, beat: 1 },
    ]);
    expect(applyFullScoreCreateBetweenTremoloViaStore(hooks, 2).status).toBe(
      "applied"
    );
  });

  it("16. Cross-staff same-voice tremolo", () => {
    const upper = upperStaff();
    const lower = lowerStaff();
    const voice = voiceForStaff(upper);
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "cs1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "cs2",
        pitch: "E4",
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
    expect(applyFullScoreCreateBetweenTremoloViaStore(hooks, 3).status).toBe(
      "applied"
    );
  });

  it("17. Voice mismatch rejection", () => {
    const staff = upperStaff();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "v1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "v2",
        pitch: "E4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
        writtenDuration: "q",
      })
    );
    const document = buildDocumentWithRouting([
      { noteId: "v1", staffId: staff, voiceId: voiceForStaff(staff, 1) },
      { noteId: "v2", staffId: staff, voiceId: voiceForStaff(staff, 2) },
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNoteRange([
      { noteId: "v1", staffId: staff, beat: 0 },
      { noteId: "v2", staffId: staff, beat: 1 },
    ]);
    expect(applyFullScoreCreateBetweenTremoloViaStore(hooks, 2).status).toBe(
      "rejected"
    );
  });

  it("18. Stroke-count update", () => {
    const staff = upperStaff();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "s1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      })
    );
    const document = buildDocumentWithRouting([
      { noteId: "s1", staffId: staff, voiceId: voiceForStaff(staff) },
    ]);
    const hooks = makeHooks({ tracks, document });
    selectFullScoreEntityAction(noteEntity("s1", staff));
    applyFullScoreAddSingleTremoloViaStore(hooks, 2);
    const tremoloId = String(
      Object.keys(hooks.getState().document.performanceMarks!.tremolos)[0]
    );
    selectFullScoreNotationMarkAction({
      type: "performanceMark",
      markType: "tremolo",
      markId: tremoloId,
      instrumentId: PIANO,
      staffId: staff,
    });
    expect(setFullScoreTremoloStrokesViaStore(hooks, 4).status).toBe("applied");
    expect(
      Object.values(hooks.getState().document.performanceMarks!.tremolos)[0]!
        .strokes
    ).toBe(4);
  });

  it("19. One transaction/history/revision", () => {
    const src = readFileSync(
      join(
        process.cwd(),
        "src/lib/fullScorePedalOttavaTremolo/applyFullScorePedalOttavaTremoloToStore.ts"
      ),
      "utf8"
    );
    expect(src).toMatch(/createPedalOttavaTremoloCommandTransaction/);
    expect(src).toMatch(/runFullScorePedalOttavaTremoloTransaction/);
    const staff = upperStaff();
    const hooks = makeHooks({
      tracks: emptyTracks(),
      document: buildDocumentWithRouting([]),
    });
    selectSpanRange(staff, 0, 2);
    applyFullScoreCreatePedalViaStore(hooks, "sustain");
    expect(hooks.historyCount()).toBe(1);
    expect(getCurrentPartPilotEditRevision()).toBeGreaterThan(0);
  });

  it("20. Undo/Redo exact IDs", () => {
    const staff = upperStaff();
    const document = buildDocumentWithRouting([]);
    const adapter = createInMemoryEditHistoryAdapter();
    const execution = runFullScorePedalOttavaTremoloTransaction({
      snapshot: {
        tracks: emptyTracks(),
        scoreEvents: EMPTY_SCORE_EVENTS,
        timeline: document.timeline,
        noteRouting: document.noteRouting,
        voiceRouting: document.voiceRouting,
        performanceMarks: emptyPerformanceMarkState(),
      } as never,
      scoreDocument: document,
      transaction: createPedalOttavaTremoloCommandTransaction({
        type: CREATE_PEDAL_SPAN_V1,
        version: 1,
        payload: {
          kind: "sustain",
          start: {
            instrumentId: String(PIANO),
            staffId: String(staff),
            measureId: String(M0),
            position: { numerator: 0, denominator: 1 },
          },
          end: {
            instrumentId: String(PIANO),
            staffId: String(staff),
            measureId: String(M0),
            position: { numerator: 4, denominator: 8 },
          },
        },
        revision: revision(),
      }),
      historyAdapter: adapter,
    });
    expect(execution.status).toBe("applied");
    const pedalId = execution.transactionResult.changeSet.engravingMarkIds?.[0];
    expect(pedalId).toBeTruthy();
    const undone = adapter.undo(execution.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(
      Object.keys(undone.state.performanceMarks?.pedals ?? {})
    ).toHaveLength(0);
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(Object.keys(redone.state.performanceMarks?.pedals ?? {})[0]).toBe(
      String(pedalId)
    );
  });

  it("21. Current Part sync", () => {
    const staff = upperStaff();
    const hooks = makeHooks({
      tracks: emptyTracks(),
      document: buildDocumentWithRouting([]),
    });
    selectSpanRange(staff, 0, 2);
    applyFullScoreCreateOttavaViaStore(hooks, "8va");
    expect(
      Object.keys(hooks.getState().document.performanceMarks?.ottavas ?? {})
    ).toHaveLength(1);
  });

  it("22. Multi-system invalidation", () => {
    const staff = upperStaff();
    const document = buildDocumentWithRouting([]);
    const execution = runFullScorePedalOttavaTremoloTransaction({
      snapshot: {
        tracks: emptyTracks(),
        scoreEvents: EMPTY_SCORE_EVENTS,
        timeline: document.timeline,
        noteRouting: document.noteRouting,
        voiceRouting: document.voiceRouting,
        performanceMarks: emptyPerformanceMarkState(),
      } as never,
      scoreDocument: document,
      transaction: createPedalOttavaTremoloCommandTransaction({
        type: CREATE_OTTAVA_SPAN_V1,
        version: 1,
        payload: {
          kind: "8va",
          start: {
            instrumentId: String(PIANO),
            staffId: String(staff),
            measureId: String(M0),
            position: { numerator: 0, denominator: 1 },
          },
          end: {
            instrumentId: String(PIANO),
            staffId: String(staff),
            measureId: String(M1),
            position: { numerator: 4, denominator: 8 },
          },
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
      execution.transactionResult.changeSet.measureIds?.length
    ).toBeGreaterThan(0);
  });

  it("23. No playback/MIDI behavior + gate", () => {
    const staff = upperStaff();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "vel1",
        pitch: "C4",
        duration: 1,
        velocity: 90,
        time: 0,
        instrument: "piano",
      })
    );
    const document = buildDocumentWithRouting([
      { noteId: "vel1", staffId: staff, voiceId: voiceForStaff(staff) },
    ]);
    const hooks = makeHooks({ tracks, document });
    const velocity = tracks.strings[0]!.velocity;
    selectSpanRange(staff, 0, 2);
    applyFullScoreCreatePedalViaStore(hooks, "sustain");
    expect(hooks.getState().tracks.strings[0]!.velocity).toBe(velocity);

    const interaction = {
      selection: { mode: "none" as const, selectedEntities: [], revision: 0 },
      notationSelection: null,
      rangeUniverse: null,
      caret: null,
    };
    expect(
      resolveFullScorePedalCommands({
        layoutMode: "full",
        interaction,
        scoreEditorFocused: true,
        textOrInspectorFocused: true,
      }).anyEnabled
    ).toBe(false);
    expect(
      resolveFullScoreOttavaCommands({
        layoutMode: "full",
        interaction,
        scoreEditorFocused: true,
        textOrInspectorFocused: true,
      }).anyEnabled
    ).toBe(false);
    expect(
      resolveFullScoreTremoloCommands({
        layoutMode: "full",
        interaction,
        scoreEditorFocused: true,
        textOrInspectorFocused: true,
      }).anyEnabled
    ).toBe(false);
    expect(
      shouldRouteFullScorePedalOttavaTremoloShortcut({
        layoutMode: "full",
        scoreEditorFocused: true,
        textOrInspectorFocused: true,
        pedalShortcutsEnabled: true,
      })
    ).toBe(false);
    expect(FULL_SCORE_PEDAL_OTTAVA_TREMOLO_SURFACE_ALLOWLIST).toHaveLength(18);
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST.length).toBe(countFullScoreSurfaceAllowlistFromSlices());
    for (const cmd of FULL_SCORE_PEDAL_OTTAVA_TREMOLO_SURFACE_ALLOWLIST) {
      expect(isFullScoreSurfaceMutationAllowed(cmd)).toBe(true);
    }
    expect(canCommitFullScoreInspectorPerformanceEdit("full", "pedal-kind")).toBe(
      true
    );
    expect(canCommitFullScoreInspectorPerformanceEdit("full", "tremolo-strokes")).toBe(
      true
    );
  });

  it("24. No pitch mutation", () => {
    const staff = upperStaff();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "n1",
        pitch: "F4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
      })
    );
    const document = buildDocumentWithRouting([
      { noteId: "n1", staffId: staff, voiceId: voiceForStaff(staff) },
    ]);
    const hooks = makeHooks({ tracks, document });
    selectFullScoreEntityAction(noteEntity("n1", staff));
    applyFullScoreAddSingleTremoloViaStore(hooks, 2);
    selectSpanRange(staff, 0, 2);
    applyFullScoreCreateOttavaViaStore(hooks, "15ma");
    expect(hooks.getState().tracks.strings[0]!.pitch).toBe("F4");
    const ottava = firstOttava(hooks.getState().document.performanceMarks!);
    expect(rationalToBeatInMeasure(ottava.start.position)).toBe(0);
    const { prepared } = prepareOttavasFromState(
      hooks.getState().document.performanceMarks!,
      {
        measureOrderById: new Map([
          [String(M0), 0],
          [String(M1), 1],
        ]),
      }
    );
    expect(fragmentOttavaForMeasure(prepared[0]!, 0, 4)?.ottavaId).toBe(
      String(ottava.id)
    );
  });
});
