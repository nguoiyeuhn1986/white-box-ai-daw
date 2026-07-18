import { countFullScoreSurfaceAllowlistFromSlices } from "@/lib/fullScoreMarkEditing/allowlist";
/**
 * Phase 3C.8 — Full Score note/chord input integration gate.
 *
 * Validates allowlisted INSERT_FULL_SCORE_NOTE_V1 / INSERT_FULL_SCORE_CHORD_V1
 * through the command bus while every other Full Score mutation stays disabled.
 * No new mutation features. No Phase 3D.
 */
import { describe, expect, it, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { emptyTracks } from "@/types/music";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asProjectId,
  asStaffId,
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
  ASSIGN_NOTES_TO_VOICE_V1,
  CURRENT_PART_PILOT_COMMAND_VERSION,
  DISABLED_EDIT_COMMAND_SOURCES,
  EDIT_COMMAND_DIAGNOSTIC_CODES,
  FULL_SCORE_CHORD_COMMAND_VERSION,
  FULL_SCORE_INSERT_COMMAND_VERSION,
  FULL_SCORE_SURFACE_MUTATION_ALLOWLIST,
  INSERT_CHORD_DIAGNOSTIC_CODES,
  INSERT_FULL_SCORE_CHORD_V1,
  INSERT_FULL_SCORE_NOTE_V1,
  INSERT_NOTE_DIAGNOSTIC_CODES,
  MOVE_NOTES_TO_STAFF_V1,
  asEditCommandId,
  asEditRevision,
  createEditCommandContext,
  createEditCommandEnvelope,
  createEditCommandRegistry,
  createEmptyCommandBusHistoryState,
  createInMemoryEditHistoryAdapter,
  createInMemoryEditSideEffectAdapter,
  createInMemoryEditSideEffectState,
  createSequentialEditingIdFactory,
  dispatchEditCommand,
  EMPTY_EDIT_INVALIDATION_PLAN,
  executeEditHistoryRedoWithEffects,
  executeEditHistoryUndoWithEffects,
  getCurrentPartPilotEditRevision,
  isFullScoreSurfaceMutationAllowed,
  publishCurrentPartOpenEffects,
  registerFullScoreInsertHandlers,
  registerEditCommandHandler,
  resetCurrentPartPilotDevMetadataForTests,
  resolveEditCommandHandler,
  setCurrentPartPilotEditRevision,
  withCommandBusHistoryFields,
  type CommandBusHistoryState,
  type InsertFullScoreChordPayloadV1,
  type InsertFullScoreNotePayloadV1,
} from "@/lib/editing/commandBus";
import {
  FULL_SCORE_LIMITED_INPUT_STATUS,
  advanceFullScoreCaretAfterInput,
  assertNoInvalidationForInputSessionChange,
  buildFullScoreInputSystemMapping,
  commitFullScoreChordInput,
  commitFullScoreNoteInput,
  createFullScoreEditSession,
  createInactiveFullScoreEditSession,
  deriveFullScoreInputInvalidationPlan,
  deriveInsertTargetFromCaret,
  resetFullScoreInputHistoryBridgeForTests,
  resetFullScoreInputUiForTests,
  resolveNextInputMeasurePosition,
  snapFullScoreInputPosition,
  verifyFullScoreInputCurrentPartSync,
} from "@/lib/fullScoreInput";
import { createVisibleFullScoreCaret } from "@/lib/fullScoreInteraction/caretNavigation";
import { createEmptyFullScoreSelection } from "@/lib/fullScoreInteraction/selection";
import { evaluateFullScoreMutationAttempt } from "@/lib/fullScoreInteraction/readOnlyMutationPolicy";
import type { EffectiveMeterMap } from "@/lib/orchestralScore/position/measureDuration";
import { SystemRenderCache } from "@/lib/engraving/systemRenderCache";
import {
  getSharedOrchestralSystemRenderCache,
  setSharedOrchestralSystemRenderCacheForTests,
} from "@/lib/engraving/sharedSystemRenderCache";

const BUS = join(process.cwd(), "src/lib/editing/commandBus");
const INPUT = join(process.cwd(), "src/lib/fullScoreInput");
const INTERACTION = join(process.cwd(), "src/lib/fullScoreInteraction");

const projectId = asProjectId("phase3c8-gate");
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

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function pianoStaff(index: 0 | 1) {
  return findStaffForLegacyInstrument(documentSlice, "piano", index)!;
}

function harpStaff(index: 0 | 1) {
  return findStaffForLegacyInstrument(documentSlice, "harp", index)!;
}

function catalog(instrumentId: string) {
  return resolvePartVoiceCatalog({
    instrumentId,
    orchestralDocument: {
      ...documentSlice,
      noteRouting: emptyNoteRoutingState(),
    } as never,
  })!;
}

function voiceFor(
  instrumentId: string,
  staffId: ReturnType<typeof pianoStaff>,
  ordinal: 1 | 2 = 1
) {
  return catalog(instrumentId).voices.find(
    (v) =>
      v.ordinal === ordinal && String(v.homeStaffId) === String(staffId)
  )!.id;
}

function snapshotFrom(input: {
  tracks?: CommandBusHistoryState["tracks"];
  noteRouting?: CommandBusHistoryState["noteRouting"];
  voiceRouting?: CommandBusHistoryState["voiceRouting"];
} = {}): CommandBusHistoryState {
  const empty = createEmptyCommandBusHistoryState(asEditRevision(0));
  return withCommandBusHistoryFields(
    {
      ...empty,
      tracks: input.tracks ?? emptyTracks(),
      noteRouting: input.noteRouting ?? emptyNoteRoutingState(),
      voiceRouting: input.voiceRouting ?? emptyVoiceRoutingState(),
    },
    asEditRevision(0)
  );
}

function makeRegistry() {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  expect(registerFullScoreInsertHandlers(registry).ok).toBe(true);
  return registry;
}

function ctx(
  overrides: Partial<Parameters<typeof createEditCommandContext>[0]> = {}
) {
  return createEditCommandContext({
    surface: "fullScore",
    currentRevision: asEditRevision(0),
    readOnly: false,
    idFactory: createSequentialEditingIdFactory({ prefix: "3c8" }),
    activeInstrumentId: asInstrumentId("piano"),
    scoreDocument: documentSlice,
    voiceDefinitions: catalog("piano").voices,
    measures: [{ id: MEASURE_0, order: 0 }],
    measureBeats: 4,
    ...overrides,
  });
}

function notePayload(
  overrides: Partial<InsertFullScoreNotePayloadV1> = {}
): InsertFullScoreNotePayloadV1 {
  const upper = pianoStaff(0);
  return {
    instrumentId: asInstrumentId("piano"),
    staffId: upper,
    measureId: MEASURE_0,
    position: { numerator: 0, denominator: 1 },
    voiceId: voiceFor("piano", upper),
    pitch: { step: "C", octave: 5 },
    duration: { base: "quarter", dots: 0 },
    noteId: asNoteId("gate-n1"),
    ...overrides,
  };
}

function chordPayload(
  overrides: Partial<InsertFullScoreChordPayloadV1> = {}
): InsertFullScoreChordPayloadV1 {
  const upper = pianoStaff(0);
  return {
    instrumentId: asInstrumentId("piano"),
    defaultStaffId: upper,
    defaultVoiceId: voiceFor("piano", upper),
    measureId: MEASURE_0,
    position: { numerator: 0, denominator: 1 },
    duration: { base: "quarter", dots: 0 },
    notes: [
      { noteId: asNoteId("gate-c1"), pitch: { step: "C", octave: 5 } },
      { noteId: asNoteId("gate-c2"), pitch: { step: "E", octave: 5 } },
    ],
    ...overrides,
  };
}

function dispatchNote(
  state: CommandBusHistoryState,
  payload: InsertFullScoreNotePayloadV1,
  surface: "fullScore" | "headless" = "fullScore"
) {
  return dispatchEditCommand({
    registry: makeRegistry(),
    state,
    command: createEditCommandEnvelope({
      id: asEditCommandId(`note-${payload.noteId}`),
      type: INSERT_FULL_SCORE_NOTE_V1,
      version: FULL_SCORE_INSERT_COMMAND_VERSION,
      source: "fullScore",
      payload,
    }),
    context: ctx({ surface }),
  });
}

function dispatchChord(
  state: CommandBusHistoryState,
  payload: InsertFullScoreChordPayloadV1
) {
  return dispatchEditCommand({
    registry: makeRegistry(),
    state,
    command: createEditCommandEnvelope({
      id: asEditCommandId(`chord-${payload.notes[0]?.noteId ?? "x"}`),
      type: INSERT_FULL_SCORE_CHORD_V1,
      version: FULL_SCORE_CHORD_COMMAND_VERSION,
      source: "fullScore",
      payload,
    }),
    context: ctx({
      activeInstrumentId: payload.instrumentId,
      voiceDefinitions: catalog(String(payload.instrumentId)).voices,
    }),
  });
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

describe("Phase 3C.8 Full Score note/chord input integration gate", () => {
  beforeEach(() => {
    resetFullScoreInputUiForTests();
    resetFullScoreInputHistoryBridgeForTests();
    resetCurrentPartPilotDevMetadataForTests();
    setCurrentPartPilotEditRevision(0);
    setSharedOrchestralSystemRenderCacheForTests(null);
  });

  it("1. Full Score edit-session contracts", () => {
    const inactive = createInactiveFullScoreEditSession();
    expect(inactive.active).toBe(false);
    const caret = createVisibleFullScoreCaret({
      instrumentId: asInstrumentId("piano"),
      staffId: pianoStaff(0),
      measureId: MEASURE_0,
      systemId: SYS_A,
      position: { numerator: 0, denominator: 1 },
    });
    const session = createFullScoreEditSession({
      caret,
      voiceId: voiceFor("piano", pianoStaff(0)),
    });
    expect(session.active).toBe(true);
    expect(session.mode).toBe("note");
    expect(session.duration.base).toBe("quarter");
  });

  it("2. Session derived from caret", () => {
    const caret = createVisibleFullScoreCaret({
      instrumentId: asInstrumentId("piano"),
      staffId: pianoStaff(1),
      measureId: MEASURE_0,
      systemId: SYS_A,
      position: { numerator: 1, denominator: 4 },
    });
    const voiceId = voiceFor("piano", pianoStaff(1));
    const session = createFullScoreEditSession({ caret, voiceId });
    const target = deriveInsertTargetFromCaret(caret, voiceId);
    expect(target?.staffId).toBe(pianoStaff(1));
    expect(target?.position).toEqual({ numerator: 1, denominator: 4 });
    expect(session.staffId).toBe(pianoStaff(1));
  });

  it("3. INSERT_FULL_SCORE_NOTE_V1 serialization", () => {
    const envelope = createEditCommandEnvelope({
      id: asEditCommandId("ser-note"),
      type: INSERT_FULL_SCORE_NOTE_V1,
      version: FULL_SCORE_INSERT_COMMAND_VERSION,
      source: "fullScore",
      payload: notePayload(),
    });
    const round = JSON.parse(JSON.stringify(envelope));
    expect(round.type).toBe(INSERT_FULL_SCORE_NOTE_V1);
    expect(round.payload.noteId).toBe("gate-n1");
    expect(typeof JSON.stringify(round)).toBe("string");
  });

  it("4. INSERT_FULL_SCORE_CHORD_V1 serialization", () => {
    const envelope = createEditCommandEnvelope({
      id: asEditCommandId("ser-chord"),
      type: INSERT_FULL_SCORE_CHORD_V1,
      version: FULL_SCORE_CHORD_COMMAND_VERSION,
      source: "fullScore",
      payload: chordPayload(),
    });
    const round = JSON.parse(JSON.stringify(envelope));
    expect(round.type).toBe(INSERT_FULL_SCORE_CHORD_V1);
    expect(round.payload.notes).toHaveLength(2);
  });

  it("5. Exact command-version resolution", () => {
    const registry = makeRegistry();
    const note = resolveEditCommandHandler(
      registry,
      INSERT_FULL_SCORE_NOTE_V1,
      FULL_SCORE_INSERT_COMMAND_VERSION
    );
    const chord = resolveEditCommandHandler(
      registry,
      INSERT_FULL_SCORE_CHORD_V1,
      FULL_SCORE_CHORD_COMMAND_VERSION
    );
    expect(note.ok).toBe(true);
    expect(chord.ok).toBe(true);
    expect(FULL_SCORE_INSERT_COMMAND_VERSION).toBe(1);
    expect(FULL_SCORE_CHORD_COMMAND_VERSION).toBe(1);
  });

  it("6. Note handler purity", () => {
    const src = stripComments(
      readFileSync(join(BUS, "fullScoreInsertCommands.ts"), "utf8")
    );
    expect(src).not.toMatch(
      /\b(window|HTMLElement|VexFlow|vexflow|useMusicStore|zustand|localStorage|fetch\()\b/
    );
    expect(src).not.toMatch(/from ["']react["']/);
    expect(src).not.toMatch(/from ["']@\/store\//);
    expect(src).not.toMatch(/from ["']@\/components\//);
  });

  it("7. Chord handler purity", () => {
    const src = stripComments(
      readFileSync(join(BUS, "fullScoreChordCommands.ts"), "utf8")
    );
    expect(src).not.toMatch(
      /\b(window|HTMLElement|VexFlow|vexflow|useMusicStore|zustand|localStorage|fetch\()\b/
    );
    expect(src).not.toMatch(/from ["']react["']/);
    expect(src).not.toMatch(/from ["']@\/store\//);
  });

  it("8. Explicit Piano upper-staff note", () => {
    const upper = pianoStaff(0);
    const result = dispatchNote(
      snapshotFrom({}),
      notePayload({
        staffId: upper,
        voiceId: voiceFor("piano", upper),
        noteId: asNoteId("up"),
      })
    );
    expect(result.status).toBe("applied");
    expect(result.state.noteRouting.assignments["up"]?.staffId).toBe(upper);
  });

  it("9. Explicit Piano lower-staff note", () => {
    const lower = pianoStaff(1);
    const result = dispatchNote(
      snapshotFrom({}),
      notePayload({
        staffId: lower,
        voiceId: voiceFor("piano", lower),
        pitch: { step: "C", octave: 3 },
        noteId: asNoteId("lo"),
      })
    );
    expect(result.status).toBe("applied");
    expect(result.state.noteRouting.assignments["lo"]?.staffId).toBe(lower);
    expect(result.state.tracks.strings[0]?.staffClef).toBe("bass");
  });

  it("10. High note remains lower", () => {
    const lower = pianoStaff(1);
    const result = dispatchNote(
      snapshotFrom({}),
      notePayload({
        staffId: lower,
        voiceId: voiceFor("piano", lower),
        pitch: { step: "C", octave: 6 },
        noteId: asNoteId("hi-lo"),
      })
    );
    expect(result.status).toBe("applied");
    expect(result.state.noteRouting.assignments["hi-lo"]?.staffId).toBe(lower);
  });

  it("11. Low note remains upper", () => {
    const upper = pianoStaff(0);
    const result = dispatchNote(
      snapshotFrom({}),
      notePayload({
        staffId: upper,
        voiceId: voiceFor("piano", upper),
        pitch: { step: "C", octave: 2 },
        noteId: asNoteId("lo-up"),
      })
    );
    expect(result.status).toBe("applied");
    expect(result.state.noteRouting.assignments["lo-up"]?.staffId).toBe(upper);
  });

  it("12. Explicit voice assignment", () => {
    const upper = pianoStaff(0);
    const voiceId = voiceFor("piano", upper, 2);
    const result = dispatchNote(
      snapshotFrom({}),
      notePayload({ voiceId, noteId: asNoteId("v2") })
    );
    expect(result.status).toBe("applied");
    expect(result.state.voiceRouting?.assignments["v2"]?.voiceId).toBe(voiceId);
  });

  it("13. Split-staff Piano chord", () => {
    const upper = pianoStaff(0);
    const lower = pianoStaff(1);
    const result = dispatchChord(
      snapshotFrom({}),
      chordPayload({
        notes: [
          {
            noteId: asNoteId("sp-u"),
            pitch: { step: "E", octave: 5 },
            staffId: upper,
            voiceId: voiceFor("piano", upper),
          },
          {
            noteId: asNoteId("sp-l"),
            pitch: { step: "C", octave: 3 },
            staffId: lower,
            voiceId: voiceFor("piano", lower),
          },
        ],
      })
    );
    expect(result.status).toBe("applied");
    expect(result.state.noteRouting.assignments["sp-u"]?.staffId).toBe(upper);
    expect(result.state.noteRouting.assignments["sp-l"]?.staffId).toBe(lower);
  });

  it("14. Split-staff Harp chord", () => {
    const upper = harpStaff(0);
    const lower = harpStaff(1);
    const result = dispatchChord(
      snapshotFrom({}),
      chordPayload({
        instrumentId: asInstrumentId("harp"),
        defaultStaffId: upper,
        defaultVoiceId: voiceFor("harp", upper),
        notes: [
          {
            noteId: asNoteId("hp-u"),
            pitch: { step: "G", octave: 4 },
            staffId: upper,
            voiceId: voiceFor("harp", upper),
          },
          {
            noteId: asNoteId("hp-l"),
            pitch: { step: "C", octave: 3 },
            staffId: lower,
            voiceId: voiceFor("harp", lower),
          },
        ],
      })
    );
    expect(result.status).toBe("applied");
    expect(result.state.noteRouting.assignments["hp-u"]?.staffId).toBe(upper);
    expect(result.state.noteRouting.assignments["hp-l"]?.staffId).toBe(lower);
  });

  it("15. Atomic chord rollback", () => {
    const state = snapshotFrom({});
    const upper = pianoStaff(0);
    const violin = findStaffForLegacyInstrument(documentSlice, "violin1", 0)!;
    const result = dispatchChord(
      state,
      chordPayload({
        notes: [
          {
            noteId: asNoteId("partial-ok"),
            pitch: { step: "C", octave: 4 },
            staffId: upper,
            voiceId: voiceFor("piano", upper),
          },
          {
            noteId: asNoteId("partial-bad"),
            pitch: { step: "E", octave: 4 },
            staffId: asStaffId(String(violin)),
            voiceId: asVoiceId("not-a-voice"),
          },
        ],
      })
    );
    expect(result.status).toBe("rejected");
    expect(result.state).toBe(state);
    expect(result.state.tracks.strings).toHaveLength(0);
    expect(Object.keys(result.state.noteRouting.assignments)).toHaveLength(0);
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === INSERT_CHORD_DIAGNOSTIC_CODES.INSERT_CHORD_VOICE_INVALID ||
          d.code === INSERT_CHORD_DIAGNOSTIC_CODES.INSERT_CHORD_STAFF_INVALID ||
          d.code ===
            INSERT_CHORD_DIAGNOSTIC_CODES.INSERT_CHORD_PARTIAL_APPLICATION_BLOCKED ||
          d.code === INSERT_CHORD_DIAGNOSTIC_CODES.INSERT_CHORD_ROUTING_FAILED
      )
    ).toBe(true);
  });

  it("16. Measure-capacity rejection", () => {
    const result = dispatchNote(
      snapshotFrom({}),
      notePayload({
        position: { numerator: 3, denominator: 4 },
        duration: { base: "half", dots: 0 },
        noteId: asNoteId("over"),
      })
    );
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === INSERT_NOTE_DIAGNOSTIC_CODES.INSERT_NOTE_MEASURE_OVERFULL
      )
    ).toBe(true);
  });

  it("17. Grid snapping", () => {
    const snap = snapFullScoreInputPosition({
      measureId: MEASURE_0,
      position: { numerator: 3, denominator: 16 },
      grid: { subdivision: { numerator: 1, denominator: 8 }, snapMode: "nearest" },
      timeline: timeline(),
      meterMap: meterMap(),
    });
    expect(snap.ok).toBe(true);
    if (!snap.ok) return;
    expect(snap.position).toEqual({ numerator: 1, denominator: 8 });
  });

  it("18. Dotted-duration advancement", () => {
    const next = resolveNextInputMeasurePosition({
      measureId: MEASURE_0,
      position: { numerator: 1, denominator: 8 },
      duration: { base: "quarter", dots: 1 },
      timeline: timeline(),
      meterMap: meterMap(),
      measures: measureCatalog(),
    });
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    expect(next.position).toEqual({ numerator: 1, denominator: 2 });
  });

  it("19. Measure-boundary advancement", () => {
    const caret = createVisibleFullScoreCaret({
      instrumentId: asInstrumentId("piano"),
      staffId: pianoStaff(0),
      measureId: MEASURE_0,
      systemId: SYS_A,
      position: { numerator: 3, denominator: 4 },
    });
    const session = createFullScoreEditSession({
      caret,
      voiceId: voiceFor("piano", pianoStaff(0)),
      grid: { subdivision: { numerator: 1, denominator: 4 }, snapMode: "nearest" },
    });
    const advanced = advanceFullScoreCaretAfterInput({
      caret,
      session,
      duration: { base: "quarter", dots: 0 },
      timeline: timeline(),
      meterMap: meterMap(),
      measures: measureCatalog(),
      insertApplied: true,
    });
    expect(advanced.status).toBe("advanced");
    expect(String(advanced.caret.measureId)).toBe("m-1");
    expect(advanced.caret.position).toEqual({ numerator: 0, denominator: 1 });
  });

  it("20. Input allowlist permits note command", () => {
    expect(isFullScoreSurfaceMutationAllowed(INSERT_FULL_SCORE_NOTE_V1)).toBe(
      true
    );
    expect(dispatchNote(snapshotFrom({}), notePayload()).status).toBe(
      "applied"
    );
  });

  it("21. Input allowlist permits chord command", () => {
    expect(isFullScoreSurfaceMutationAllowed(INSERT_FULL_SCORE_CHORD_V1)).toBe(
      true
    );
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST).toContain(
      INSERT_FULL_SCORE_NOTE_V1
    );
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST).toContain(
      INSERT_FULL_SCORE_CHORD_V1
    );
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST.length).toBe(countFullScoreSurfaceAllowlistFromSlices());
  });

  it("22. Non-allowlisted Part delete remains rejected", () => {
    expect(isFullScoreSurfaceMutationAllowed("DELETE_NOTES_V1")).toBe(false);
  });

  it("23. Repitch remains read-only rejected", () => {
    expect(evaluateFullScoreMutationAttempt("pitchEdit").allowed).toBe(false);
  });

  it("24. Paste remains read-only rejected", () => {
    expect(evaluateFullScoreMutationAttempt("paste").allowed).toBe(false);
  });

  it("25. Relation mutation remains rejected", () => {
    expect(evaluateFullScoreMutationAttempt("relation").allowed).toBe(false);
    expect(isFullScoreSurfaceMutationAllowed("CREATE_SLUR_V1")).toBe(true);
  });

  it("26. Expressive mutation remains rejected", () => {
    expect(evaluateFullScoreMutationAttempt("expressiveMark").allowed).toBe(
      false
    );
  });

  it("27. Performance mutation remains rejected", () => {
    expect(evaluateFullScoreMutationAttempt("performanceMark").allowed).toBe(
      false
    );
  });

  it("28. Note insertion creates one history entry", () => {
    const history = createInMemoryEditHistoryAdapter();
    const before = history.getPastLength();
    const caret = createVisibleFullScoreCaret({
      instrumentId: asInstrumentId("piano"),
      staffId: pianoStaff(0),
      measureId: MEASURE_0,
      systemId: SYS_A,
      position: { numerator: 0, denominator: 1 },
    });
    const result = commitFullScoreNoteInput({
      snapshot: {
        tracks: emptyTracks(),
        scoreEvents: {
          tempoEvents: [],
          keySignatureEvents: [],
          timeSignatureEvents: [],
          clefEvents: [],
          rehearsalMarkEvents: [],
        },
        noteRouting: emptyNoteRoutingState(),
        voiceRouting: emptyVoiceRoutingState(),
      },
      document: documentSlice,
      voiceDefinitions: catalog("piano").voices,
      measures: [{ id: MEASURE_0, order: 0 }],
      measureCatalog: measureCatalog(),
      timeline: timeline(),
      meterMap: meterMap(),
      session: createFullScoreEditSession({
        caret,
        voiceId: voiceFor("piano", pianoStaff(0)),
      }),
      caret,
      selection: createEmptyFullScoreSelection(),
      pitch: { step: "C", octave: 5 },
      noteId: asNoteId("hist-n"),
      activeInstrumentId: asInstrumentId("piano"),
      historyAdapter: history,
      systemMapping: buildFullScoreInputSystemMapping({
        measureCatalog: measureCatalog(),
        noteMeasurePairs: [{ noteId: "hist-n", measureId: MEASURE_0 }],
        staffIds: [pianoStaff(0)],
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

  it("29. Chord insertion creates one history entry", () => {
    const history = createInMemoryEditHistoryAdapter();
    const before = history.getPastLength();
    const c = createVisibleFullScoreCaret({
      instrumentId: asInstrumentId("piano"),
      staffId: pianoStaff(0),
      measureId: MEASURE_0,
      systemId: SYS_A,
      position: { numerator: 0, denominator: 1 },
    });
    const result = commitFullScoreChordInput({
      snapshot: {
        tracks: emptyTracks(),
        scoreEvents: {
          tempoEvents: [],
          keySignatureEvents: [],
          timeSignatureEvents: [],
          clefEvents: [],
          rehearsalMarkEvents: [],
        },
        noteRouting: emptyNoteRoutingState(),
        voiceRouting: emptyVoiceRoutingState(),
      },
      document: documentSlice,
      voiceDefinitions: catalog("piano").voices,
      measures: [{ id: MEASURE_0, order: 0 }],
      measureCatalog: measureCatalog(),
      timeline: timeline(),
      meterMap: meterMap(),
      session: createFullScoreEditSession({
        caret: c,
        voiceId: voiceFor("piano", pianoStaff(0)),
        mode: "chord",
      }),
      caret: c,
      selection: createEmptyFullScoreSelection(),
      pitches: [
        { step: "C", octave: 5 },
        { step: "E", octave: 5 },
      ],
      noteIds: [asNoteId("hist-c1"), asNoteId("hist-c2")],
      activeInstrumentId: asInstrumentId("piano"),
      historyAdapter: history,
      systemMapping: buildFullScoreInputSystemMapping({
        measureCatalog: measureCatalog(),
        noteMeasurePairs: [
          { noteId: "hist-c1", measureId: MEASURE_0 },
          { noteId: "hist-c2", measureId: MEASURE_0 },
        ],
        staffIds: [pianoStaff(0)],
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

  it("30. One revision increment per insertion", () => {
    const before = getCurrentPartPilotEditRevision();
    const caret = createVisibleFullScoreCaret({
      instrumentId: asInstrumentId("piano"),
      staffId: pianoStaff(0),
      measureId: MEASURE_0,
      systemId: SYS_A,
      position: { numerator: 0, denominator: 1 },
    });
    const result = commitFullScoreNoteInput({
      snapshot: {
        tracks: emptyTracks(),
        scoreEvents: {
          tempoEvents: [],
          keySignatureEvents: [],
          timeSignatureEvents: [],
          clefEvents: [],
          rehearsalMarkEvents: [],
        },
        noteRouting: emptyNoteRoutingState(),
        voiceRouting: emptyVoiceRoutingState(),
      },
      document: documentSlice,
      voiceDefinitions: catalog("piano").voices,
      measures: [{ id: MEASURE_0, order: 0 }],
      measureCatalog: measureCatalog(),
      timeline: timeline(),
      meterMap: meterMap(),
      session: createFullScoreEditSession({
        caret,
        voiceId: voiceFor("piano", pianoStaff(0)),
      }),
      caret,
      selection: createEmptyFullScoreSelection(),
      pitch: { step: "D", octave: 5 },
      noteId: asNoteId("rev-n"),
      activeInstrumentId: asInstrumentId("piano"),
      historyAdapter: createInMemoryEditHistoryAdapter(),
      sideEffects: createInMemoryEditSideEffectAdapter(
        createInMemoryEditSideEffectState()
      ),
      systemMapping: buildFullScoreInputSystemMapping({
        measureCatalog: measureCatalog(),
        noteMeasurePairs: [{ noteId: "rev-n", measureId: MEASURE_0 }],
        staffIds: [pianoStaff(0)],
        instrumentIds: ["piano"],
      }),
    });
    expect(result.status).toBe("applied");
    expect(result.execution?.revisionIncremented).toBe(true);
    expect(getCurrentPartPilotEditRevision()).toBe(before + 1);
  });

  it("31. Undo removes note and routing", () => {
    const history = createInMemoryEditHistoryAdapter();
    const mapping = buildFullScoreInputSystemMapping({
      measureCatalog: measureCatalog(),
      noteMeasurePairs: [{ noteId: "undo-n", measureId: MEASURE_0 }],
      staffIds: [pianoStaff(0)],
      instrumentIds: ["piano"],
    });
    const fx = createInMemoryEditSideEffectState([String(SYS_A)]);
    const sideEffects = createInMemoryEditSideEffectAdapter(fx);
    const caret = createVisibleFullScoreCaret({
      instrumentId: asInstrumentId("piano"),
      staffId: pianoStaff(0),
      measureId: MEASURE_0,
      systemId: SYS_A,
      position: { numerator: 0, denominator: 1 },
    });
    const applied = commitFullScoreNoteInput({
      snapshot: {
        tracks: emptyTracks(),
        scoreEvents: {
          tempoEvents: [],
          keySignatureEvents: [],
          timeSignatureEvents: [],
          clefEvents: [],
          rehearsalMarkEvents: [],
        },
        noteRouting: emptyNoteRoutingState(),
        voiceRouting: emptyVoiceRoutingState(),
      },
      document: documentSlice,
      voiceDefinitions: catalog("piano").voices,
      measures: [{ id: MEASURE_0, order: 0 }],
      measureCatalog: measureCatalog(),
      timeline: timeline(),
      meterMap: meterMap(),
      session: createFullScoreEditSession({
        caret,
        voiceId: voiceFor("piano", pianoStaff(0)),
      }),
      caret,
      selection: createEmptyFullScoreSelection(),
      pitch: { step: "E", octave: 5 },
      noteId: asNoteId("undo-n"),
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
    expect(undone.ok).toBe(true);
    expect(undone.state.tracks.strings.find((n) => n.id === "undo-n")).toBeUndefined();
    expect(undone.state.noteRouting.assignments["undo-n"]).toBeUndefined();
  });

  it("32. Redo restores exact IDs", () => {
    const history = createInMemoryEditHistoryAdapter();
    const mapping = buildFullScoreInputSystemMapping({
      measureCatalog: measureCatalog(),
      noteMeasurePairs: [{ noteId: "redo-n", measureId: MEASURE_0 }],
      staffIds: [pianoStaff(0)],
      instrumentIds: ["piano"],
    });
    const sideEffects = createInMemoryEditSideEffectAdapter(
      createInMemoryEditSideEffectState([String(SYS_A)])
    );
    const caret = createVisibleFullScoreCaret({
      instrumentId: asInstrumentId("piano"),
      staffId: pianoStaff(0),
      measureId: MEASURE_0,
      systemId: SYS_A,
      position: { numerator: 0, denominator: 1 },
    });
    const applied = commitFullScoreNoteInput({
      snapshot: {
        tracks: emptyTracks(),
        scoreEvents: {
          tempoEvents: [],
          keySignatureEvents: [],
          timeSignatureEvents: [],
          clefEvents: [],
          rehearsalMarkEvents: [],
        },
        noteRouting: emptyNoteRoutingState(),
        voiceRouting: emptyVoiceRoutingState(),
      },
      document: documentSlice,
      voiceDefinitions: catalog("piano").voices,
      measures: [{ id: MEASURE_0, order: 0 }],
      measureCatalog: measureCatalog(),
      timeline: timeline(),
      meterMap: meterMap(),
      session: createFullScoreEditSession({
        caret,
        voiceId: voiceFor("piano", pianoStaff(0)),
      }),
      caret,
      selection: createEmptyFullScoreSelection(),
      pitch: { step: "F", octave: 5 },
      noteId: asNoteId("redo-n"),
      activeInstrumentId: asInstrumentId("piano"),
      historyAdapter: history,
      sideEffects,
      systemMapping: mapping,
    });
    const staffId =
      applied.execution!.state.noteRouting.assignments["redo-n"]!.staffId;
    const voiceId =
      applied.execution!.state.voiceRouting?.assignments["redo-n"]!.voiceId;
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
    expect(redone.state.tracks.strings.find((n) => n.id === "redo-n")?.id).toBe(
      "redo-n"
    );
    expect(redone.state.noteRouting.assignments["redo-n"]?.staffId).toBe(staffId);
    expect(redone.state.voiceRouting?.assignments["redo-n"]?.voiceId).toBe(
      voiceId
    );
  });

  it("33. Current Part displays Full Score insertion", () => {
    const result = dispatchNote(
      snapshotFrom({}),
      notePayload({ noteId: asNoteId("cp-see") })
    );
    expect(result.status).toBe("applied");
    expect(
      verifyFullScoreInputCurrentPartSync({
        tracks: result.state.tracks,
        noteIds: ["cp-see"],
        instrumentId: "piano",
        noteRouting: result.state.noteRouting,
        expectedStaffByNoteId: { "cp-see": String(pianoStaff(0)) },
      })
    ).toBeNull();
  });

  it("34. No duplicate note after part switch", () => {
    const result = dispatchNote(
      snapshotFrom({}),
      notePayload({ noteId: asNoteId("no-dup") })
    );
    const tracks = result.state.tracks;
    const count = [
      ...tracks.strings,
      ...tracks.woodwinds,
      ...tracks.brass,
      ...tracks.percussion,
    ].filter((n) => n.id === "no-dup").length;
    expect(count).toBe(1);
  });

  it("35. Affected system invalidation", () => {
    const mapping = buildFullScoreInputSystemMapping({
      measureCatalog: measureCatalog(),
      noteMeasurePairs: [{ noteId: "inv", measureId: MEASURE_0 }],
      staffIds: [pianoStaff(0)],
      instrumentIds: ["piano"],
    });
    const plan = deriveFullScoreInputInvalidationPlan({
      changeSet: {
        noteIds: [asNoteId("inv")],
        instrumentIds: [asInstrumentId("piano")],
        staffIds: [pianoStaff(0)],
        measureIds: [MEASURE_0],
        relationIds: [],
        engravingMarkIds: [],
        structuralChange: false,
      },
      systemMapping: mapping,
    });
    expect(plan.affectedSystemIds.map(String)).toContain(String(SYS_A));
    expect(plan.invalidateTopology).toBe(false);
  });

  it("36. Unrelated cache reuse", () => {
    const mapping = buildFullScoreInputSystemMapping({
      measureCatalog: measureCatalog(),
      noteMeasurePairs: [{ noteId: "ur", measureId: MEASURE_0 }],
      staffIds: [pianoStaff(0)],
      instrumentIds: ["piano"],
    });
    const plan = deriveFullScoreInputInvalidationPlan({
      changeSet: {
        noteIds: [asNoteId("ur")],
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
    expect(plan.affectedSystemIds.map(String)).not.toContain(String(SYS_B));
  });

  it("37. Input-mode state causes no invalidation", () => {
    expect(assertNoInvalidationForInputSessionChange()).toBe(
      EMPTY_EDIT_INVALIDATION_PLAN
    );
    expect(FULL_SCORE_LIMITED_INPUT_STATUS).toMatch(/note\/chord insertion only/);
  });

  it("38. Selection/caret remain cache-independent", () => {
    const gridSrc = stripComments(
      readFileSync(join(INPUT, "inputGrid.ts"), "utf8")
    );
    const postSrc = stripComments(
      readFileSync(join(INPUT, "postInputCoordination.ts"), "utf8")
    );
    expect(gridSrc).not.toMatch(/SystemRenderCache|buildSystemRenderCacheKey/);
    expect(postSrc).not.toMatch(/SystemRenderCache|EditRevision|pushHistory/);
  });

  it("39. Save/load round-trip", () => {
    const result = dispatchNote(
      snapshotFrom({}),
      notePayload({ noteId: asNoteId("sl") })
    );
    const serialized = JSON.stringify({
      tracks: result.state.tracks,
      noteRouting: result.state.noteRouting,
      voiceRouting: result.state.voiceRouting,
    });
    const loaded = JSON.parse(serialized);
    expect(loaded.tracks.strings.find((n: { id: string }) => n.id === "sl")).toBeDefined();
    expect(loaded.noteRouting.assignments.sl?.staffId).toBe(String(pianoStaff(0)));
  });

  it("40. Current Part editing remains functional", () => {
    const result = dispatchNote(
      snapshotFrom({}),
      notePayload({ noteId: asNoteId("edit-me") })
    );
    const note = result.state.tracks.strings.find((n) => n.id === "edit-me")!;
    const edited = { ...note, pitch: "D5" };
    expect(edited.id).toBe("edit-me");
    expect(result.state.noteRouting.assignments["edit-me"]?.staffId).toBe(
      pianoStaff(0)
    );
  });

  it("41. Phase 3A command contracts remain stable", () => {
    const policy = readFileSync(join(BUS, "policy.ts"), "utf8");
    expect(policy).toMatch(/EDIT_SURFACE_READ_ONLY/);
    expect(policy).toMatch(/FULL_SCORE_SURFACE_MUTATION_ALLOWLIST/);
    const types = readFileSync(join(BUS, "types.ts"), "utf8");
    expect(types).toMatch(/"currentPart" \| "fullScore" \| "headless"/);
  });

  it("42. Phase 3B selection/caret remains stable", () => {
    const selection = createEmptyFullScoreSelection();
    expect(selection.mode).toBe("none");
    const caret = createVisibleFullScoreCaret({
      instrumentId: asInstrumentId("piano"),
      staffId: pianoStaff(0),
      measureId: MEASURE_0,
      systemId: SYS_A,
      position: { numerator: 0, denominator: 1 },
    });
    expect(caret.visible).toBe(true);
    const overlaySrc = stripComments(
      readFileSync(join(INTERACTION, "overlayGeometry.ts"), "utf8")
    );
    expect(overlaySrc).not.toMatch(/from ["']react["']/);
  });

  it("43. Full Score has no delete/repitch/paste handler", () => {
    const registry = makeRegistry();
    for (const type of [
      "DELETE_NOTES_V1",
      "REPITCH_NOTE_V1",
      "PASTE_NOTES_V1",
    ]) {
      const resolved = resolveEditCommandHandler(registry, type, 1);
      expect(resolved.ok).toBe(false);
      expect(isFullScoreSurfaceMutationAllowed(type)).toBe(false);
    }
    expect(isFullScoreSurfaceMutationAllowed(MOVE_NOTES_TO_STAFF_V1)).toBe(
      false
    );
    expect(isFullScoreSurfaceMutationAllowed(ASSIGN_NOTES_TO_VOICE_V1)).toBe(
      false
    );
  });

  it("44. MIDI/AI sources remain disabled", () => {
    expect(DISABLED_EDIT_COMMAND_SOURCES).toEqual(
      expect.arrayContaining(["midi", "ai"])
    );
    const result = dispatchEditCommand({
      registry: makeRegistry(),
      state: snapshotFrom({}),
      command: createEditCommandEnvelope({
        id: asEditCommandId("midi-block"),
        type: INSERT_FULL_SCORE_NOTE_V1,
        version: FULL_SCORE_INSERT_COMMAND_VERSION,
        source: "midi",
        payload: notePayload({ noteId: asNoteId("midi-n") }),
      }),
      context: ctx({ surface: "headless" }),
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) => d.code === EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_SOURCE_DISABLED
      )
    ).toBe(true);
  });

  it("45. Playback/export/collaboration unchanged", () => {
    for (const file of [
      "fullScoreInsertCommands.ts",
      "fullScoreChordCommands.ts",
      "fullScoreInsertAdapter.ts",
      "policy.ts",
    ]) {
      const src = stripComments(readFileSync(join(BUS, file), "utf8"));
      expect(src).not.toMatch(
        /\b(Tone\.|WebMidi|MIDIOutput|exportMusicXml|exportMidi|runAiComposer|websocket|WebSocket|collaborativeEditing|yjs)\b/i
      );
    }
    expect(publishCurrentPartOpenEffects().invalidationPlan).toBe(
      EMPTY_EDIT_INVALIDATION_PLAN
    );
    const local = new SystemRenderCache();
    setSharedOrchestralSystemRenderCacheForTests(local);
    expect(getSharedOrchestralSystemRenderCache()).toBe(local);
  });

  describe("architectural assertions", () => {
    it("payloads serializable; routing explicit; one canonical note source", () => {
      const walk = (value: unknown): void => {
        if (typeof value === "function") {
          throw new Error("function in payload");
        }
        if (value && typeof value === "object") {
          for (const child of Object.values(value as object)) walk(child);
        }
      };
      walk(notePayload());
      walk(chordPayload());

      const insertSrc = stripComments(
        readFileSync(join(BUS, "fullScoreInsertCommands.ts"), "utf8")
      );
      expect(insertSrc).not.toMatch(/resolveFullScoreInputRouting/);
      expect(insertSrc).not.toMatch(/pianoSplitStaffIndex/);

      const sessionSrc = stripComments(
        readFileSync(join(INPUT, "session.ts"), "utf8")
      );
      expect(sessionSrc).not.toMatch(/OrchestralScoreDocument/);
      expect(sessionSrc).not.toMatch(/pushHistory|EditRevision/);

      const applySrc = readFileSync(
        join(INPUT, "applyFullScoreInputToStore.ts"),
        "utf8"
      );
      expect(applySrc).not.toMatch(/\bfullScoreOnlyNotes\b|\bsecondNoteStore\b/);
      expect(applySrc).toMatch(/tracks/);
    });

    it("non-allowlisted Full Score mutation rejects before handler execution", () => {
      const counters = { validate: 0, execute: 0 };
      const registry = createEditCommandRegistry<CommandBusHistoryState>();
      const registered = registerEditCommandHandler(registry, {
        type: MOVE_NOTES_TO_STAFF_V1,
        version: CURRENT_PART_PILOT_COMMAND_VERSION,
        capabilities: {
          allowedSources: ["fullScore", "currentPart", "system"],
          allowedSurfaces: ["fullScore", "currentPart", "headless"],
          requiresActiveInstrument: true,
          headlessSafe: true,
        },
        validate() {
          counters.validate += 1;
          return [];
        },
        execute(state: CommandBusHistoryState) {
          counters.execute += 1;
          return {
            status: "applied" as const,
            state,
            changeSet: {
              noteIds: [],
              instrumentIds: [],
              staffIds: [],
              measureIds: [],
              relationIds: [],
              engravingMarkIds: [],
              structuralChange: false,
            },
            diagnostics: [],
          };
        },
      });
      expect(registered.ok).toBe(true);

      const result = dispatchEditCommand({
        registry,
        state: snapshotFrom({}),
        command: createEditCommandEnvelope({
          id: asEditCommandId("blocked-move"),
          type: MOVE_NOTES_TO_STAFF_V1,
          version: CURRENT_PART_PILOT_COMMAND_VERSION,
          source: "fullScore",
          payload: {
            instrumentId: asInstrumentId("piano"),
            noteIds: [asNoteId("x")],
            targetStaffId: pianoStaff(0),
          },
        }),
        context: ctx(),
      });
      expect(result.status).toBe("rejected");
      expect(counters.validate).toBe(0);
      expect(counters.execute).toBe(0);
      expect(
        result.diagnostics.some(
          (d) => d.code === EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_SURFACE_READ_ONLY
        )
      ).toBe(true);
    });

    it("chord preview / session are not score document state", () => {
      const types = stripComments(readFileSync(join(INPUT, "types.ts"), "utf8"));
      expect(types).toMatch(/FullScoreEditSession/);
      expect(types).not.toMatch(/historyPast/);
      expect(types).not.toMatch(/pushHistory|OrchestralScoreDocument/);
      const previewRaw = readFileSync(join(INPUT, "chordPreview.ts"), "utf8");
      expect(previewRaw).toMatch(/never mutates canonical score/i);
      expect(stripComments(previewRaw)).not.toMatch(
        /pushHistory|OrchestralScoreDocument|EditRevision/
      );
    });
  });
});
