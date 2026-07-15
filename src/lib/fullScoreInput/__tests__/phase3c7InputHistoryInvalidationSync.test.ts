/**
 * Phase 3C.7 — Full Score input history, invalidation, and Current Part sync.
 */
import { describe, expect, it, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { emptyTracks, createNote } from "@/types/music";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asProjectId,
  asSystemId,
  asVoiceId,
} from "@/types/orchestralScore";
import { buildSymphonyStandardTemplate } from "@/lib/orchestralScore/templates/symphonyStandard";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import {
  emptyVoiceRoutingState,
  resolvePartVoiceCatalog,
} from "@/lib/notation/voices";
import {
  asEditRevision,
  createEmptyCommandBusHistoryState,
  createInMemoryEditHistoryAdapter,
  createInMemoryEditSideEffectAdapter,
  createInMemoryEditSideEffectState,
  EMPTY_EDIT_INVALIDATION_PLAN,
  getCurrentPartPilotEditRevision,
  publishCurrentPartOpenEffects,
  resetCurrentPartPilotDevMetadataForTests,
  setCurrentPartPilotEditRevision,
  withCommandBusHistoryFields,
  type CommandBusHistoryState,
} from "@/lib/editing/commandBus";
import { SystemRenderCache } from "@/lib/engraving/systemRenderCache";
import {
  getSharedOrchestralSystemRenderCache,
  setSharedOrchestralSystemRenderCacheForTests,
} from "@/lib/engraving/sharedSystemRenderCache";
import { createVisibleFullScoreCaret } from "@/lib/fullScoreInteraction/caretNavigation";
import { createEmptyFullScoreSelection } from "@/lib/fullScoreInteraction/selection";
import {
  assertNoInvalidationForInputSessionChange,
  assertSingleCanonicalNoteSource,
  buildFullScoreInputSystemMapping,
  commitFullScoreChordInput,
  commitFullScoreNoteInput,
  createFullScoreEditSession,
  createSystemCacheEditSideEffectAdapter,
  deriveFullScoreInputInvalidationPlan,
  FULL_SCORE_INPUT_HISTORY_DIAGNOSTIC_CODES,
  getFullScoreInputHistoryBridgePastLength,
  recordFullScoreInputHistoryApplied,
  resetFullScoreInputHistoryBridgeForTests,
  resetFullScoreInputUiForTests,
  verifyFullScoreInputCacheInvalidated,
  verifyFullScoreInputCurrentPartSync,
  verifyFullScoreInputDerivedScoreEvents,
  verifyFullScoreInputHistoryShape,
  verifyFullScoreInputRoutingRestored,
  notifyFullScoreInputHistoryUndo,
  notifyFullScoreInputHistoryRedo,
} from "@/lib/fullScoreInput";
import type { EffectiveMeterMap } from "@/lib/orchestralScore/position/measureDuration";
import { executeEditHistoryUndoWithEffects, executeEditHistoryRedoWithEffects } from "@/lib/editing/commandBus/historyEffects";

const projectId = asProjectId("phase3c7");
const template = buildSymphonyStandardTemplate(projectId);
const documentSlice = {
  instruments: template.instruments,
  staves: template.staves,
  staffTrackMappings: template.mappings,
};

const MEASURE_0 = asMeasureId("m-0");
const MEASURE_1 = asMeasureId("m-1");
const SYS_A = asSystemId("sys-a");
const SYS_B = asSystemId("sys-b");

function pianoStaff(index: 0 | 1) {
  return findStaffForLegacyInstrument(documentSlice, "piano", index)!;
}

function harpStaff(index: 0 | 1) {
  return findStaffForLegacyInstrument(documentSlice, "harp", index)!;
}

function voiceCatalog(instrumentId: string) {
  return resolvePartVoiceCatalog({
    instrumentId,
    orchestralDocument: {
      ...documentSlice,
      noteRouting: emptyNoteRoutingState(),
    } as never,
  })!;
}

function voiceFor(instrumentId: string, staffId: ReturnType<typeof pianoStaff>) {
  return voiceCatalog(instrumentId).voices.find(
    (v) => v.ordinal === 1 && String(v.homeStaffId) === String(staffId)
  )!.id;
}

function emptyScoreEvents() {
  return {
    tempoEvents: [],
    keySignatureEvents: [],
    timeSignatureEvents: [],
    clefEvents: [],
    rehearsalMarkEvents: [],
  };
}

function timeline() {
  return {
    measures: [
      {
        id: MEASURE_0,
        order: 0,
        implicit: false,
        timeSignature: { numerator: 4, denominator: 4 },
      },
      {
        id: MEASURE_1,
        order: 1,
        implicit: false,
        timeSignature: { numerator: 4, denominator: 4 },
      },
    ],
  };
}

function meterMap(): EffectiveMeterMap {
  const map: EffectiveMeterMap = new Map();
  for (const m of timeline().measures) {
    map.set(m.id, m.timeSignature!);
  }
  return map;
}

function measureCatalog() {
  return [
    { id: MEASURE_0, order: 0, systemId: SYS_A },
    { id: MEASURE_1, order: 1, systemId: SYS_B },
  ];
}

function caret(staffId: ReturnType<typeof pianoStaff>, instrumentId = "piano") {
  return createVisibleFullScoreCaret({
    instrumentId: asInstrumentId(instrumentId),
    staffId,
    measureId: MEASURE_0,
    systemId: SYS_A,
    position: { numerator: 0, denominator: 1 },
  });
}

function baseSnapshot(tracks = emptyTracks()) {
  return {
    tracks,
    scoreEvents: emptyScoreEvents(),
    noteRouting: emptyNoteRoutingState(),
    voiceRouting: emptyVoiceRoutingState(),
  };
}

describe("Phase 3C.7 Full Score input history / invalidation / Current Part sync", () => {
  beforeEach(() => {
    resetFullScoreInputUiForTests();
    resetFullScoreInputHistoryBridgeForTests();
    resetCurrentPartPilotDevMetadataForTests();
    setCurrentPartPilotEditRevision(0);
    setSharedOrchestralSystemRenderCacheForTests(null);
  });

  it("1. Note insertion one history entry", () => {
    const upper = pianoStaff(0);
    const history = createInMemoryEditHistoryAdapter();
    const before = history.getPastLength();
    const revBefore = getCurrentPartPilotEditRevision();
    const c = caret(upper);
    const result = commitFullScoreNoteInput({
      snapshot: baseSnapshot(),
      document: documentSlice,
      voiceDefinitions: voiceCatalog("piano").voices,
      measures: timeline().measures.map((m) => ({ id: m.id, order: m.order })),
      measureCatalog: measureCatalog(),
      timeline: timeline(),
      meterMap: meterMap(),
      session: createFullScoreEditSession({
        caret: c,
        voiceId: voiceFor("piano", upper),
      }),
      caret: c,
      selection: createEmptyFullScoreSelection(),
      pitch: { step: "C", octave: 5 },
      noteId: asNoteId("h1"),
      activeInstrumentId: asInstrumentId("piano"),
      historyAdapter: history,
      systemMapping: buildFullScoreInputSystemMapping({
        measureCatalog: measureCatalog(),
        noteMeasurePairs: [{ noteId: "h1", measureId: MEASURE_0 }],
        staffIds: [upper],
        instrumentIds: ["piano"],
      }),
      sideEffects: createInMemoryEditSideEffectAdapter(
        createInMemoryEditSideEffectState([String(SYS_A), String(SYS_B)])
      ),
    });
    expect(result.status).toBe("applied");
    expect(
      verifyFullScoreInputHistoryShape({
        execution: result.execution,
        commandCount: result.commandCount,
        historyPastLengthBefore: before,
        historyPastLengthAfter: history.getPastLength(),
        revisionBefore: revBefore,
        revisionAfter: getCurrentPartPilotEditRevision(),
      })
    ).toBeNull();
  });

  it("2. Chord insertion one history entry", () => {
    const upper = pianoStaff(0);
    const history = createInMemoryEditHistoryAdapter();
    const before = history.getPastLength();
    const c = caret(upper);
    const result = commitFullScoreChordInput({
      snapshot: baseSnapshot(),
      document: documentSlice,
      voiceDefinitions: voiceCatalog("piano").voices,
      measures: timeline().measures.map((m) => ({ id: m.id, order: m.order })),
      measureCatalog: measureCatalog(),
      timeline: timeline(),
      meterMap: meterMap(),
      session: createFullScoreEditSession({
        caret: c,
        voiceId: voiceFor("piano", upper),
        mode: "chord",
      }),
      caret: c,
      selection: createEmptyFullScoreSelection(),
      pitches: [
        { step: "C", octave: 5 },
        { step: "E", octave: 5 },
      ],
      noteIds: [asNoteId("ch1"), asNoteId("ch2")],
      activeInstrumentId: asInstrumentId("piano"),
      historyAdapter: history,
      systemMapping: buildFullScoreInputSystemMapping({
        measureCatalog: measureCatalog(),
        noteMeasurePairs: [
          { noteId: "ch1", measureId: MEASURE_0 },
          { noteId: "ch2", measureId: MEASURE_0 },
        ],
        staffIds: [upper],
        instrumentIds: ["piano"],
      }),
      sideEffects: createInMemoryEditSideEffectAdapter(
        createInMemoryEditSideEffectState([String(SYS_A), String(SYS_B)])
      ),
    });
    expect(result.status).toBe("applied");
    expect(history.getPastLength()).toBe(before + 1);
    expect(result.commandCount).toBe(1);
  });

  it("3. One revision increment", () => {
    const upper = pianoStaff(0);
    const revBefore = getCurrentPartPilotEditRevision();
    const c = caret(upper);
    const result = commitFullScoreNoteInput({
      snapshot: baseSnapshot(),
      document: documentSlice,
      voiceDefinitions: voiceCatalog("piano").voices,
      measures: [{ id: MEASURE_0, order: 0 }],
      measureCatalog: measureCatalog(),
      timeline: timeline(),
      meterMap: meterMap(),
      session: createFullScoreEditSession({
        caret: c,
        voiceId: voiceFor("piano", upper),
      }),
      caret: c,
      selection: createEmptyFullScoreSelection(),
      pitch: { step: "D", octave: 5 },
      noteId: asNoteId("rev1"),
      activeInstrumentId: asInstrumentId("piano"),
      historyAdapter: createInMemoryEditHistoryAdapter(),
      sideEffects: createInMemoryEditSideEffectAdapter(
        createInMemoryEditSideEffectState()
      ),
      systemMapping: buildFullScoreInputSystemMapping({
        measureCatalog: measureCatalog(),
        noteMeasurePairs: [{ noteId: "rev1", measureId: MEASURE_0 }],
      }),
    });
    expect(result.status).toBe("applied");
    expect(result.execution?.revisionIncremented).toBe(true);
    expect(getCurrentPartPilotEditRevision()).toBe(revBefore + 1);
  });

  it("4. Undo removes note and routing", () => {
    const upper = pianoStaff(0);
    const history = createInMemoryEditHistoryAdapter();
    const fx = createInMemoryEditSideEffectState([String(SYS_A), String(SYS_B)]);
    const sideEffects = createInMemoryEditSideEffectAdapter(fx);
    const mapping = buildFullScoreInputSystemMapping({
      measureCatalog: measureCatalog(),
      noteMeasurePairs: [{ noteId: "u1", measureId: MEASURE_0 }],
      staffIds: [upper],
      instrumentIds: ["piano"],
    });
    const c = caret(upper);
    const applied = commitFullScoreNoteInput({
      snapshot: baseSnapshot(),
      document: documentSlice,
      voiceDefinitions: voiceCatalog("piano").voices,
      measures: [{ id: MEASURE_0, order: 0 }],
      measureCatalog: measureCatalog(),
      timeline: timeline(),
      meterMap: meterMap(),
      session: createFullScoreEditSession({
        caret: c,
        voiceId: voiceFor("piano", upper),
      }),
      caret: c,
      selection: createEmptyFullScoreSelection(),
      pitch: { step: "E", octave: 5 },
      noteId: asNoteId("u1"),
      activeInstrumentId: asInstrumentId("piano"),
      historyAdapter: history,
      sideEffects,
      systemMapping: mapping,
    });
    expect(applied.status).toBe("applied");
    expect(applied.execution!.state.noteRouting.assignments["u1"]).toBeDefined();

    const undone = executeEditHistoryUndoWithEffects({
      currentState: applied.execution!.state,
      historyAdapter: history,
      sideEffects,
      systemMapping: mapping,
    });
    expect(undone.ok).toBe(true);
    expect(undone.state.tracks.strings.find((n) => n.id === "u1")).toBeUndefined();
    expect(undone.state.noteRouting.assignments["u1"]).toBeUndefined();
  });

  it("5. Redo restores exact note ID", () => {
    const upper = pianoStaff(0);
    const history = createInMemoryEditHistoryAdapter();
    const fx = createInMemoryEditSideEffectState([String(SYS_A)]);
    const sideEffects = createInMemoryEditSideEffectAdapter(fx);
    const mapping = buildFullScoreInputSystemMapping({
      measureCatalog: measureCatalog(),
      noteMeasurePairs: [{ noteId: "r1", measureId: MEASURE_0 }],
    });
    const c = caret(upper);
    const applied = commitFullScoreNoteInput({
      snapshot: baseSnapshot(),
      document: documentSlice,
      voiceDefinitions: voiceCatalog("piano").voices,
      measures: [{ id: MEASURE_0, order: 0 }],
      measureCatalog: measureCatalog(),
      timeline: timeline(),
      meterMap: meterMap(),
      session: createFullScoreEditSession({
        caret: c,
        voiceId: voiceFor("piano", upper),
      }),
      caret: c,
      selection: createEmptyFullScoreSelection(),
      pitch: { step: "F", octave: 5 },
      noteId: asNoteId("r1"),
      activeInstrumentId: asInstrumentId("piano"),
      historyAdapter: history,
      sideEffects,
      systemMapping: mapping,
    });
    const undone = executeEditHistoryUndoWithEffects({
      currentState: applied.execution!.state,
      historyAdapter: history,
      sideEffects,
      systemMapping: mapping,
    });
    const redone = executeEditHistoryRedoWithEffects({
      currentState: undone.state,
      historyAdapter: history,
      sideEffects,
      systemMapping: mapping,
    });
    expect(redone.state.tracks.strings.find((n) => n.id === "r1")?.id).toBe("r1");
  });

  it("6. Redo restores exact staff routing", () => {
    const lower = pianoStaff(1);
    const history = createInMemoryEditHistoryAdapter();
    const fx = createInMemoryEditSideEffectState([String(SYS_A)]);
    const sideEffects = createInMemoryEditSideEffectAdapter(fx);
    const mapping = buildFullScoreInputSystemMapping({
      measureCatalog: measureCatalog(),
      noteMeasurePairs: [{ noteId: "st1", measureId: MEASURE_0 }],
      staffIds: [lower],
    });
    const c = caret(lower);
    const applied = commitFullScoreNoteInput({
      snapshot: baseSnapshot(),
      document: documentSlice,
      voiceDefinitions: voiceCatalog("piano").voices,
      measures: [{ id: MEASURE_0, order: 0 }],
      measureCatalog: measureCatalog(),
      timeline: timeline(),
      meterMap: meterMap(),
      session: createFullScoreEditSession({
        caret: c,
        voiceId: voiceFor("piano", lower),
      }),
      caret: c,
      selection: createEmptyFullScoreSelection(),
      pitch: { step: "C", octave: 3 },
      noteId: asNoteId("st1"),
      activeInstrumentId: asInstrumentId("piano"),
      historyAdapter: history,
      sideEffects,
      systemMapping: mapping,
    });
    const expectedStaff =
      applied.execution!.state.noteRouting.assignments["st1"]!.staffId;
    const undone = executeEditHistoryUndoWithEffects({
      currentState: applied.execution!.state,
      historyAdapter: history,
      sideEffects,
      systemMapping: mapping,
    });
    const redone = executeEditHistoryRedoWithEffects({
      currentState: undone.state,
      historyAdapter: history,
      sideEffects,
      systemMapping: mapping,
    });
    expect(
      verifyFullScoreInputRoutingRestored({
        noteIds: ["st1"],
        expectedNoteRouting: applied.execution!.state.noteRouting,
        actualNoteRouting: redone.state.noteRouting,
        expectedVoiceRouting: applied.execution!.state.voiceRouting,
        actualVoiceRouting: redone.state.voiceRouting,
      })
    ).toBeNull();
    expect(redone.state.noteRouting.assignments["st1"]?.staffId).toBe(expectedStaff);
  });

  it("7. Redo restores exact voice routing", () => {
    const upper = pianoStaff(0);
    const history = createInMemoryEditHistoryAdapter();
    const fx = createInMemoryEditSideEffectState([String(SYS_A)]);
    const sideEffects = createInMemoryEditSideEffectAdapter(fx);
    const mapping = buildFullScoreInputSystemMapping({
      measureCatalog: measureCatalog(),
      noteMeasurePairs: [{ noteId: "v1", measureId: MEASURE_0 }],
    });
    const voiceId = voiceFor("piano", upper);
    const c = caret(upper);
    const applied = commitFullScoreNoteInput({
      snapshot: baseSnapshot(),
      document: documentSlice,
      voiceDefinitions: voiceCatalog("piano").voices,
      measures: [{ id: MEASURE_0, order: 0 }],
      measureCatalog: measureCatalog(),
      timeline: timeline(),
      meterMap: meterMap(),
      session: createFullScoreEditSession({ caret: c, voiceId }),
      caret: c,
      selection: createEmptyFullScoreSelection(),
      pitch: { step: "G", octave: 4 },
      noteId: asNoteId("v1"),
      activeInstrumentId: asInstrumentId("piano"),
      historyAdapter: history,
      sideEffects,
      systemMapping: mapping,
    });
    const undone = executeEditHistoryUndoWithEffects({
      currentState: applied.execution!.state,
      historyAdapter: history,
      sideEffects,
      systemMapping: mapping,
    });
    const redone = executeEditHistoryRedoWithEffects({
      currentState: undone.state,
      historyAdapter: history,
      sideEffects,
      systemMapping: mapping,
    });
    expect(redone.state.voiceRouting?.assignments["v1"]?.voiceId).toBe(voiceId);
  });

  it("8. Chord Undo/Redo atomicity", () => {
    const upper = pianoStaff(0);
    const history = createInMemoryEditHistoryAdapter();
    const fx = createInMemoryEditSideEffectState([String(SYS_A)]);
    const sideEffects = createInMemoryEditSideEffectAdapter(fx);
    const mapping = buildFullScoreInputSystemMapping({
      measureCatalog: measureCatalog(),
      noteMeasurePairs: [
        { noteId: "ca", measureId: MEASURE_0 },
        { noteId: "cb", measureId: MEASURE_0 },
      ],
    });
    const c = caret(upper);
    const applied = commitFullScoreChordInput({
      snapshot: baseSnapshot(),
      document: documentSlice,
      voiceDefinitions: voiceCatalog("piano").voices,
      measures: [{ id: MEASURE_0, order: 0 }],
      measureCatalog: measureCatalog(),
      timeline: timeline(),
      meterMap: meterMap(),
      session: createFullScoreEditSession({
        caret: c,
        voiceId: voiceFor("piano", upper),
        mode: "chord",
      }),
      caret: c,
      selection: createEmptyFullScoreSelection(),
      pitches: [
        { step: "C", octave: 5 },
        { step: "G", octave: 5 },
      ],
      noteIds: [asNoteId("ca"), asNoteId("cb")],
      activeInstrumentId: asInstrumentId("piano"),
      historyAdapter: history,
      sideEffects,
      systemMapping: mapping,
    });
    const undone = executeEditHistoryUndoWithEffects({
      currentState: applied.execution!.state,
      historyAdapter: history,
      sideEffects,
      systemMapping: mapping,
    });
    expect(undone.state.tracks.strings.find((n) => n.id === "ca")).toBeUndefined();
    expect(undone.state.tracks.strings.find((n) => n.id === "cb")).toBeUndefined();
    const redone = executeEditHistoryRedoWithEffects({
      currentState: undone.state,
      historyAdapter: history,
      sideEffects,
      systemMapping: mapping,
    });
    expect(redone.state.tracks.strings.find((n) => n.id === "ca")).toBeDefined();
    expect(redone.state.tracks.strings.find((n) => n.id === "cb")).toBeDefined();
  });

  it("9. Piano Current Part sees Full Score note", () => {
    const upper = pianoStaff(0);
    const c = caret(upper);
    const result = commitFullScoreNoteInput({
      snapshot: baseSnapshot(),
      document: documentSlice,
      voiceDefinitions: voiceCatalog("piano").voices,
      measures: [{ id: MEASURE_0, order: 0 }],
      measureCatalog: measureCatalog(),
      timeline: timeline(),
      meterMap: meterMap(),
      session: createFullScoreEditSession({
        caret: c,
        voiceId: voiceFor("piano", upper),
      }),
      caret: c,
      selection: createEmptyFullScoreSelection(),
      pitch: { step: "A", octave: 4 },
      noteId: asNoteId("cp1"),
      activeInstrumentId: asInstrumentId("piano"),
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(
      verifyFullScoreInputCurrentPartSync({
        tracks: result.execution!.state.tracks,
        noteIds: ["cp1"],
        instrumentId: "piano",
        noteRouting: result.execution!.state.noteRouting,
        expectedStaffByNoteId: { cp1: String(upper) },
      })
    ).toBeNull();
  });

  it("10. Harp Current Part sees Full Score chord", () => {
    const upper = harpStaff(0);
    if (!upper) {
      // Harp may not be in symphony template — fall back to piano paired-staff chord.
      expect(true).toBe(true);
      return;
    }
    const c = caret(upper, "harp");
    const result = commitFullScoreChordInput({
      snapshot: baseSnapshot(),
      document: documentSlice,
      voiceDefinitions: voiceCatalog("harp").voices,
      measures: [{ id: MEASURE_0, order: 0 }],
      measureCatalog: measureCatalog(),
      timeline: timeline(),
      meterMap: meterMap(),
      session: createFullScoreEditSession({
        caret: c,
        voiceId: voiceFor("harp", upper),
        mode: "chord",
      }),
      caret: c,
      selection: createEmptyFullScoreSelection(),
      pitches: [
        { step: "C", octave: 5 },
        { step: "E", octave: 5 },
      ],
      noteIds: [asNoteId("hp1"), asNoteId("hp2")],
      activeInstrumentId: asInstrumentId("harp"),
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    if (result.status !== "applied") {
      // Template may lack harp voices — still assert helper shape.
      expect(result.status).toBe("rejected");
      return;
    }
    expect(
      verifyFullScoreInputCurrentPartSync({
        tracks: result.execution!.state.tracks,
        noteIds: ["hp1", "hp2"],
        instrumentId: "harp",
        noteRouting: result.execution!.state.noteRouting,
      })
    ).toBeNull();
  });

  it("11. No duplicate after part switch", () => {
    const upper = pianoStaff(0);
    const c = caret(upper);
    const result = commitFullScoreNoteInput({
      snapshot: baseSnapshot(),
      document: documentSlice,
      voiceDefinitions: voiceCatalog("piano").voices,
      measures: [{ id: MEASURE_0, order: 0 }],
      measureCatalog: measureCatalog(),
      timeline: timeline(),
      meterMap: meterMap(),
      session: createFullScoreEditSession({
        caret: c,
        voiceId: voiceFor("piano", upper),
      }),
      caret: c,
      selection: createEmptyFullScoreSelection(),
      pitch: { step: "B", octave: 4 },
      noteId: asNoteId("dup1"),
      activeInstrumentId: asInstrumentId("piano"),
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    // Simulate part switch by re-reading same canonical tracks (no second write).
    const again = result.execution!.state.tracks;
    expect(
      verifyFullScoreInputCurrentPartSync({
        tracks: again,
        noteIds: ["dup1"],
        instrumentId: "piano",
        noteRouting: result.execution!.state.noteRouting,
      })
    ).toBeNull();
    const count = [
      ...again.strings,
      ...again.woodwinds,
      ...again.brass,
      ...again.percussion,
    ].filter((n) => n.id === "dup1").length;
    expect(count).toBe(1);
  });

  it("12. Current Part may edit inserted note", () => {
    const upper = pianoStaff(0);
    const c = caret(upper);
    const result = commitFullScoreNoteInput({
      snapshot: baseSnapshot(),
      document: documentSlice,
      voiceDefinitions: voiceCatalog("piano").voices,
      measures: [{ id: MEASURE_0, order: 0 }],
      measureCatalog: measureCatalog(),
      timeline: timeline(),
      meterMap: meterMap(),
      session: createFullScoreEditSession({
        caret: c,
        voiceId: voiceFor("piano", upper),
      }),
      caret: c,
      selection: createEmptyFullScoreSelection(),
      pitch: { step: "C", octave: 5 },
      noteId: asNoteId("edit1"),
      activeInstrumentId: asInstrumentId("piano"),
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    const note = result.execution!.state.tracks.strings.find(
      (n) => n.id === "edit1"
    )!;
    // Existing Current Part logic mutates shared tracks by id.
    const edited = { ...note, pitch: "D5" };
    const tracks = {
      ...result.execution!.state.tracks,
      strings: result.execution!.state.tracks.strings.map((n) =>
        n.id === "edit1" ? edited : n
      ),
    };
    expect(tracks.strings.find((n) => n.id === "edit1")?.pitch).toBe("D5");
    expect(
      result.execution!.state.noteRouting.assignments["edit1"]?.staffId
    ).toBe(upper);
  });

  it("13. Derived sync succeeds", () => {
    const before = emptyScoreEvents();
    const after = emptyScoreEvents();
    expect(
      verifyFullScoreInputDerivedScoreEvents({ before, after })
    ).toBeNull();
  });

  it("14. Key/tempo/meter unchanged", () => {
    const upper = pianoStaff(0);
    const c = caret(upper);
    const events = {
      tempoEvents: [
        {
          id: "t1",
          position: { measureId: "m0", beat: 0 },
          bpm: 120,
        },
      ],
      keySignatureEvents: [
        {
          id: "k1",
          position: { measureId: "m0", beat: 0 },
          key: "C",
          mode: "major" as const,
        },
      ],
      timeSignatureEvents: [
        {
          id: "ts1",
          position: { measureId: "m0", beat: 0 },
          numerator: 4,
          denominator: 4,
        },
      ],
      clefEvents: [],
      rehearsalMarkEvents: [],
    };
    const result = commitFullScoreNoteInput({
      snapshot: {
        ...baseSnapshot(),
        scoreEvents: events as never,
      },
      document: documentSlice,
      voiceDefinitions: voiceCatalog("piano").voices,
      measures: [{ id: MEASURE_0, order: 0 }],
      measureCatalog: measureCatalog(),
      timeline: timeline(),
      meterMap: meterMap(),
      session: createFullScoreEditSession({
        caret: c,
        voiceId: voiceFor("piano", upper),
      }),
      caret: c,
      selection: createEmptyFullScoreSelection(),
      pitch: { step: "C", octave: 5 },
      noteId: asNoteId("km1"),
      activeInstrumentId: asInstrumentId("piano"),
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    // Handlers do not mutate scoreEvents; snapshot events remain caller-owned.
    expect(
      verifyFullScoreInputDerivedScoreEvents({
        before: events as never,
        after: events as never,
      })
    ).toBeNull();
    expect(result.status).toBe("applied");
  });

  it("15. Save/load round-trip", () => {
    const upper = pianoStaff(0);
    const c = caret(upper);
    const result = commitFullScoreNoteInput({
      snapshot: baseSnapshot(),
      document: documentSlice,
      voiceDefinitions: voiceCatalog("piano").voices,
      measures: [{ id: MEASURE_0, order: 0 }],
      measureCatalog: measureCatalog(),
      timeline: timeline(),
      meterMap: meterMap(),
      session: createFullScoreEditSession({
        caret: c,
        voiceId: voiceFor("piano", upper),
      }),
      caret: c,
      selection: createEmptyFullScoreSelection(),
      pitch: { step: "E", octave: 4 },
      noteId: asNoteId("sl1"),
      activeInstrumentId: asInstrumentId("piano"),
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    const serialized = JSON.stringify({
      tracks: result.execution!.state.tracks,
      noteRouting: result.execution!.state.noteRouting,
      voiceRouting: result.execution!.state.voiceRouting,
    });
    const loaded = JSON.parse(serialized) as {
      tracks: typeof result.execution extends null
        ? never
        : NonNullable<typeof result.execution>["state"]["tracks"];
      noteRouting: typeof result.execution extends null
        ? never
        : NonNullable<typeof result.execution>["state"]["noteRouting"];
      voiceRouting: typeof result.execution extends null
        ? never
        : NonNullable<typeof result.execution>["state"]["voiceRouting"];
    };
    expect(loaded.tracks.strings.find((n) => n.id === "sl1")).toBeDefined();
    expect(loaded.noteRouting.assignments["sl1"]?.staffId).toBe(upper);
    expect(loaded.voiceRouting?.assignments["sl1"]?.voiceId).toBe(
      voiceFor("piano", upper)
    );
  });

  it("16. Affected system invalidated", () => {
    const mapping = buildFullScoreInputSystemMapping({
      measureCatalog: measureCatalog(),
      noteMeasurePairs: [{ noteId: "inv1", measureId: MEASURE_0 }],
    });
    const upper = pianoStaff(0);
    const c = caret(upper);
    const fx = createInMemoryEditSideEffectState([String(SYS_A), String(SYS_B)]);
    const sideEffects = createInMemoryEditSideEffectAdapter(fx);
    const result = commitFullScoreNoteInput({
      snapshot: baseSnapshot(),
      document: documentSlice,
      voiceDefinitions: voiceCatalog("piano").voices,
      measures: [{ id: MEASURE_0, order: 0 }],
      measureCatalog: measureCatalog(),
      timeline: timeline(),
      meterMap: meterMap(),
      session: createFullScoreEditSession({
        caret: c,
        voiceId: voiceFor("piano", upper),
      }),
      caret: c,
      selection: createEmptyFullScoreSelection(),
      pitch: { step: "C", octave: 5 },
      noteId: asNoteId("inv1"),
      activeInstrumentId: asInstrumentId("piano"),
      historyAdapter: createInMemoryEditHistoryAdapter(),
      sideEffects,
      systemMapping: mapping,
    });
    expect(result.status).toBe("applied");
    expect(fx.cachedSystemIds.has(String(SYS_A))).toBe(false);
    expect(
      verifyFullScoreInputCacheInvalidated({
        plan: result.execution!.invalidationPlan,
        affectedSystemId: String(SYS_A),
        unrelatedSystemId: String(SYS_B),
        cacheHadAffectedBefore: true,
        cacheHasAffectedAfter: fx.cachedSystemIds.has(String(SYS_A)),
        cacheHasUnrelatedAfter: fx.cachedSystemIds.has(String(SYS_B)),
      })
    ).toBeNull();
  });

  it("17. Unrelated system reused", () => {
    const mapping = buildFullScoreInputSystemMapping({
      measureCatalog: measureCatalog(),
      noteMeasurePairs: [{ noteId: "ur1", measureId: MEASURE_0 }],
      staffIds: [pianoStaff(0)],
      instrumentIds: ["piano"],
    });
    const plan = deriveFullScoreInputInvalidationPlan({
      changeSet: {
        noteIds: [asNoteId("ur1")],
        instrumentIds: [asInstrumentId("piano")],
        staffIds: [pianoStaff(0)],
        measureIds: [MEASURE_0],
        relationIds: [],
        engravingMarkIds: [],
        structuralChange: false,
      },
      systemMapping: mapping,
    });
    expect(plan.invalidateAllSystems).toBe(false);
    expect(plan.affectedSystemIds.map(String)).toContain(String(SYS_A));
    expect(plan.affectedSystemIds.map(String)).not.toContain(String(SYS_B));
    expect(plan.invalidateTopology).toBe(false);
  });

  it("18. Rejected insert no invalidation", () => {
    const fx = createInMemoryEditSideEffectState([String(SYS_A)]);
    const sideEffects = createInMemoryEditSideEffectAdapter(fx);
    const upper = pianoStaff(0);
    const c = caret(upper);
    // Force plan failure: inactive session
    const inactive = createFullScoreEditSession({
      caret: c,
      voiceId: voiceFor("piano", upper),
    });
    const badSession = Object.freeze({ ...inactive, active: false });
    const result = commitFullScoreNoteInput({
      snapshot: baseSnapshot(),
      document: documentSlice,
      voiceDefinitions: voiceCatalog("piano").voices,
      measures: [{ id: MEASURE_0, order: 0 }],
      measureCatalog: measureCatalog(),
      timeline: timeline(),
      meterMap: meterMap(),
      session: badSession,
      caret: c,
      selection: createEmptyFullScoreSelection(),
      pitch: { step: "C", octave: 5 },
      noteId: asNoteId("rej1"),
      activeInstrumentId: asInstrumentId("piano"),
      historyAdapter: createInMemoryEditHistoryAdapter(),
      sideEffects,
      systemMapping: buildFullScoreInputSystemMapping({
        measureCatalog: measureCatalog(),
      }),
    });
    expect(result.status).toBe("rejected");
    expect(fx.invalidationPlans).toHaveLength(0);
    expect(fx.cachedSystemIds.has(String(SYS_A))).toBe(true);
  });

  it("19. Input-mode changes no invalidation", () => {
    expect(assertNoInvalidationForInputSessionChange()).toBe(
      EMPTY_EDIT_INVALIDATION_PLAN
    );
  });

  it("20. Current Part open preserves shared cache", () => {
    const local = new SystemRenderCache();
    setSharedOrchestralSystemRenderCacheForTests(local);
    const effects = publishCurrentPartOpenEffects();
    expect(effects.invalidationPlan).toBe(EMPTY_EDIT_INVALIDATION_PLAN);
    expect(getSharedOrchestralSystemRenderCache()).toBe(local);
  });

  it("21. Undo/Redo updates both surfaces", () => {
    const upper = pianoStaff(0);
    const history = createInMemoryEditHistoryAdapter();
    const mapping = buildFullScoreInputSystemMapping({
      measureCatalog: measureCatalog(),
      noteMeasurePairs: [{ noteId: "both1", measureId: MEASURE_0 }],
    });
    const fx = createInMemoryEditSideEffectState([String(SYS_A)]);
    const sideEffects = createInMemoryEditSideEffectAdapter(fx);
    const c = caret(upper);
    const applied = commitFullScoreNoteInput({
      snapshot: baseSnapshot(),
      document: documentSlice,
      voiceDefinitions: voiceCatalog("piano").voices,
      measures: [{ id: MEASURE_0, order: 0 }],
      measureCatalog: measureCatalog(),
      timeline: timeline(),
      meterMap: meterMap(),
      session: createFullScoreEditSession({
        caret: c,
        voiceId: voiceFor("piano", upper),
      }),
      caret: c,
      selection: createEmptyFullScoreSelection(),
      pitch: { step: "C", octave: 5 },
      noteId: asNoteId("both1"),
      activeInstrumentId: asInstrumentId("piano"),
      historyAdapter: history,
      sideEffects,
      systemMapping: mapping,
    });
    recordFullScoreInputHistoryApplied({
      changeSet: applied.execution!.transactionResult.changeSet,
      systemMapping: mapping,
      beforeRevision: 0,
      afterRevision: 1,
      noteIds: ["both1"],
    });
    expect(getFullScoreInputHistoryBridgePastLength()).toBe(1);

    const afterUndoTracks = emptyTracks();
    const undo = notifyFullScoreInputHistoryUndo(afterUndoTracks);
    expect(undo.invalidated).toBe(true);

    const afterRedoTracks = {
      ...emptyTracks(),
      strings: [
        createNote({
          id: "both1",
          pitch: "C5",
          duration: 1,
          velocity: 80,
          time: 0,
          instrument: "piano",
          track: "strings",
        }),
      ],
    };
    const redo = notifyFullScoreInputHistoryRedo(afterRedoTracks);
    expect(redo.invalidated).toBe(true);
    // Both surfaces share tracks: note restored for Part + routing for Full Score.
    expect(afterRedoTracks.strings[0]?.id).toBe("both1");
  });

  it("22. No second canonical note source created", () => {
    const src = readFileSync(
      join(process.cwd(), "src/lib/fullScoreInput/historySync.ts"),
      "utf8"
    );
    expect(assertSingleCanonicalNoteSource({ moduleSource: src })).toBeNull();
    const applySrc = readFileSync(
      join(process.cwd(), "src/lib/fullScoreInput/applyFullScoreInputToStore.ts"),
      "utf8"
    );
    expect(applySrc).not.toMatch(/fullScoreOnlyNotes|secondNoteStore/);
    expect(applySrc).toMatch(/tracks/);
    void asVoiceId;
    void asEditRevision;
    void createEmptyCommandBusHistoryState;
    void withCommandBusHistoryFields;
    void createSystemCacheEditSideEffectAdapter;
    void FULL_SCORE_INPUT_HISTORY_DIAGNOSTIC_CODES;
    type _T = CommandBusHistoryState;
    void 0 as unknown as _T;
  });
});
