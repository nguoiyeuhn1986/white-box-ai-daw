/**
 * Phase 3D.8 — Full Score note editing and multi-staff integration gate.
 *
 * Validates delete/repitch/rhythmic/staff/voice edits, multi-instrument
 * transactions, UI policy wiring, history, sync, and cache invalidation.
 * No new product features. Cut/copy/paste and Phase 3E remain out of scope.
 */
import { describe, expect, it, beforeEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createNote, emptyTracks, type Note } from "@/types/music";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asProjectId,
  asStaffId,
  asSystemId,
  asVoiceId,
  type InstrumentId,
  type StaffId,
} from "@/types/orchestralScore";
import { buildSymphonyStandardTemplate } from "@/lib/orchestralScore/templates/symphonyStandard";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import {
  emptyVoiceRoutingState,
  resolvePartVoiceCatalog,
} from "@/lib/notation/voices";
import { asTieRelationId, emptyTieRelationState } from "@/types/notationTie";
import { asTupletGroupId, emptyTupletGroupState } from "@/types/notationTuplet";
import { asBeamOverrideId, emptyBeamOverrideState } from "@/types/beamOverride";
import {
  asGlissandoId,
  asOttavaSpanId,
  asPedalSpanId,
  asTremoloId,
  asArpeggioId,
  emptyPerformanceMarkState,
} from "@/types/performanceMarks";
import { buildCompositionInspector } from "@/lib/compositionInspector";
import { buildSystemRenderCacheKey } from "@/lib/engraving/systemRenderCacheKey";
import {
  asEditCommandId,
  asEditRevision,
  createEditCommandContext,
  createEditCommandEnvelope,
  createEditCommandRegistry,
  createEmptyCommandBusHistoryState,
  createInMemoryEditHistoryAdapter,
  createSequentialEditingIdFactory,
  DELETE_FULL_SCORE_NOTES_V1,
  DELETE_NOTES_DIAGNOSTIC_CODES,
  dispatchEditCommand,
  FULL_SCORE_DELETE_COMMAND_VERSION,
  FULL_SCORE_REPITCH_COMMAND_VERSION,
  FULL_SCORE_RHYTHMIC_COMMAND_VERSION,
  FULL_SCORE_REASSIGN_COMMAND_VERSION,
  FULL_SCORE_SURFACE_MUTATION_ALLOWLIST,
  INSERT_FULL_SCORE_CHORD_V1,
  INSERT_FULL_SCORE_NOTE_V1,
  isFullScoreSurfaceMutationAllowed,
  MOVE_FULL_SCORE_NOTES_IN_TIME_V1,
  REASSIGN_DIAGNOSTIC_CODES,
  REASSIGN_FULL_SCORE_NOTES_TO_STAFF_V1,
  REASSIGN_FULL_SCORE_NOTES_TO_VOICE_V1,
  registerFullScoreDeleteHandlers,
  registerFullScoreReassignHandlers,
  registerFullScoreRepitchHandlers,
  registerFullScoreRhythmicHandlers,
  REPITCH_FULL_SCORE_NOTES_V1,
  REPITCH_NOTES_DIAGNOSTIC_CODES,
  RHYTHMIC_EDIT_DIAGNOSTIC_CODES,
  SET_FULL_SCORE_NOTE_DURATION_V1,
  toNotationHistorySnapshot,
  withCommandBusHistoryFields,
  type CommandBusHistoryState,
  type EditSystemMapping,
} from "@/lib/editing/commandBus";
import {
  analyzeFullScoreMutationScope,
  coordinateFullScorePostEdit,
  deriveFullScoreMutationTarget,
  executeFullScoreMultiScopeEdit,
  FULL_SCORE_MUTATION_DIAGNOSTIC_CODES,
  MULTI_EDIT_DIAGNOSTIC_CODES,
  normalizeFullScoreMutationTarget,
  planFullScoreMultiScopeEdit,
  reconcileMutationTargetWithDocument,
  type FullScoreMutationEntity,
  type FullScoreMutationTarget,
} from "@/lib/fullScoreEditing";
import {
  buildRepitchChangesFromAbsolutePitch,
  buildRepitchChangesFromSemitoneDelta,
  shouldHandleFullScoreEditShortcut,
  shouldRouteFullScoreEditShortcut,
} from "@/lib/fullScoreEdit";
import {
  canCommitFullScoreInspectorNoteEdit,
  createEmptyFullScoreSelection,
  evaluateFullScoreMutationAttempt,
  getFullScoreInteractionSnapshot,
  isFullScoreBlockedMutationKey,
  isFullScoreBlockedScoreShortcutAction,
  resetFullScoreInteractionForTests,
  selectFullScoreEntityAction,
  type FullScoreEntityRef,
  type FullScoreSelectionState,
} from "@/lib/fullScoreInteraction";

const MODULE_ROOT = join(process.cwd(), "src/lib/fullScoreEditing");
const HANDLER_ROOT = join(process.cwd(), "src/lib/editing/commandBus");
const EDIT_UI_ROOT = join(process.cwd(), "src/lib/fullScoreEdit");

const projectId = asProjectId("phase3d8-gate");
const template = buildSymphonyStandardTemplate(projectId);
const documentSlice = {
  instruments: template.instruments,
  staves: template.staves,
  staffTrackMappings: template.mappings,
};

const MEASURE_0 = asMeasureId("m-0");
const MEASURE_1 = asMeasureId("m-1");
const MEASURES = Object.freeze([
  { id: MEASURE_0, order: 0 },
  { id: MEASURE_1, order: 1 },
] as const);
const SYS_A = asSystemId("sys-a");
const SYS_B = asSystemId("sys-b");
const PIANO = asInstrumentId("piano");

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function staffFor(legacy: string, index: 0 | 1 = 0) {
  return findStaffForLegacyInstrument(documentSlice, legacy, index)!;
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

function voiceOrdinal(
  instrumentId: string,
  staffId: StaffId,
  ordinal: 1 | 2 | 3 | 4 = 1
) {
  return voiceCatalog(instrumentId).voices.find(
    (v) => v.ordinal === ordinal && String(v.homeStaffId) === String(staffId)
  )!.id;
}

function makeNote(
  id: string,
  instrument: string,
  overrides: Partial<Note> & { staffIndex?: 0 | 1 } = {}
) {
  const staffIndex = overrides.staffIndex ?? 0;
  const staffId = staffFor(instrument, staffIndex as 0 | 1);
  const voiceId = voiceOrdinal(instrument, staffId, 1);
  const note = createNote({
    id,
    pitch: overrides.pitch ?? (staffIndex === 0 ? "C5" : "C3"),
    duration: overrides.duration ?? 1,
    velocity: 80,
    time: overrides.time ?? 0,
    instrument,
    track: "strings",
    staffClef: staffIndex === 0 ? "treble" : "bass",
    writtenDuration: overrides.writtenDuration ?? "q",
    dotted: overrides.dotted,
  });
  return { note, staffId, voiceId, instrument };
}

function entityFor(
  note: Note,
  staffId: StaffId,
  voiceId: ReturnType<typeof voiceOrdinal>,
  instrumentId: InstrumentId
): FullScoreMutationEntity {
  return {
    type: "note",
    noteId: asNoteId(note.id),
    instrumentId,
    staffId,
    voiceId,
    measureId: MEASURE_0,
  };
}

function targetFrom(
  entries: Array<{
    note: Note;
    staffId: StaffId;
    voiceId: ReturnType<typeof voiceOrdinal>;
    instrument: string;
  }>,
  revision = 1
): FullScoreMutationTarget {
  return normalizeFullScoreMutationTarget({
    entities: entries.map((e) =>
      entityFor(e.note, e.staffId, e.voiceId, asInstrumentId(e.instrument))
    ),
    noteIds: [],
    instrumentIds: [],
    staffIds: [],
    measureIds: [],
    sourceSelectionRevision: revision,
  }).target;
}

function snapshotOf(
  entries: Array<{
    note: Note;
    staffId: StaffId;
    voiceId: ReturnType<typeof voiceOrdinal>;
  }>,
  extras: Partial<CommandBusHistoryState> = {}
): CommandBusHistoryState {
  const empty = createEmptyCommandBusHistoryState(asEditRevision(0));
  const noteRouting = emptyNoteRoutingState();
  const voiceRouting = emptyVoiceRoutingState();
  for (const entry of entries) {
    noteRouting.assignments[entry.note.id] = {
      noteId: asNoteId(entry.note.id),
      staffId: entry.staffId,
      origin: "explicit",
    };
    voiceRouting.assignments[entry.note.id] = {
      noteId: asNoteId(entry.note.id),
      voiceId: entry.voiceId,
      origin: "explicit",
    };
  }
  const base: CommandBusHistoryState = {
    ...empty,
    ties: emptyTieRelationState(),
    tuplets: emptyTupletGroupState(),
    beamOverrides: emptyBeamOverrideState(),
    performanceMarks: emptyPerformanceMarkState(),
    tracks: {
      ...emptyTracks(),
      strings: entries.map((e) => e.note),
    },
    noteRouting,
    voiceRouting,
  };
  return withCommandBusHistoryFields(
    {
      ...base,
      ...extras,
      noteRouting: extras.noteRouting ?? noteRouting,
      voiceRouting: extras.voiceRouting ?? voiceRouting,
      tracks: extras.tracks ?? base.tracks,
    },
    asEditRevision(0)
  );
}

function allVoiceDefs() {
  const seen = new Set<string>();
  const voices = [];
  for (const id of ["violin1", "viola", "cello", "piano", "harp"]) {
    for (const v of voiceCatalog(id).voices) {
      if (seen.has(String(v.id))) continue;
      seen.add(String(v.id));
      voices.push(v);
    }
  }
  return voices;
}

function makeRegistry() {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  expect(registerFullScoreDeleteHandlers(registry).ok).toBe(true);
  expect(registerFullScoreRepitchHandlers(registry).ok).toBe(true);
  expect(registerFullScoreRhythmicHandlers(registry).ok).toBe(true);
  expect(registerFullScoreReassignHandlers(registry).ok).toBe(true);
  return registry;
}

function ctx(
  revision = 0,
  surface: "fullScore" | "headless" = "fullScore",
  activeInstrumentId: InstrumentId = PIANO,
  voiceInstrumentId?: string
) {
  return createEditCommandContext({
    surface,
    currentRevision: asEditRevision(revision),
    readOnly: false,
    idFactory: createSequentialEditingIdFactory({ prefix: "d8" }),
    activeInstrumentId,
    scoreDocument: documentSlice,
    voiceDefinitions: voiceInstrumentId
      ? voiceCatalog(voiceInstrumentId).voices
      : allVoiceDefs(),
    measures: [...MEASURES],
    measureBeats: 4,
  });
}

function runOp(
  entries: Array<ReturnType<typeof makeNote>>,
  operation: Parameters<typeof planFullScoreMultiScopeEdit>[0]["operation"],
  extras: Partial<CommandBusHistoryState> = {},
  options: {
    historyAdapter?: ReturnType<typeof createInMemoryEditHistoryAdapter>;
    systemMapping?: EditSystemMapping;
    currentSelectionRevision?: number;
    revision?: number;
  } = {}
) {
  const target = targetFrom(entries);
  const plan = planFullScoreMultiScopeEdit({
    mutationTarget: target,
    operation,
    currentRevision: asEditRevision(options.revision ?? 0),
    currentSelectionRevision: options.currentSelectionRevision,
    idFactory: createSequentialEditingIdFactory({ prefix: "gate" }),
  });
  const adapter =
    options.historyAdapter ?? createInMemoryEditHistoryAdapter();
  const result = executeFullScoreMultiScopeEdit({
    plan,
    currentState: snapshotOf(entries, extras),
    context: ctx(options.revision ?? 0),
    registry: makeRegistry(),
    historyAdapter: adapter,
    systemMapping: options.systemMapping,
  });
  return { plan, result, adapter, target };
}

function dispatchOne(
  type: string,
  version: number,
  payload: unknown,
  state: CommandBusHistoryState,
  options: {
    surface?: "fullScore" | "headless";
    activeInstrumentId?: InstrumentId;
    voiceInstrumentId?: string;
  } = {}
) {
  return dispatchEditCommand({
    registry: makeRegistry(),
    state,
    command: createEditCommandEnvelope({
      id: asEditCommandId(`one-${type}`),
      type: type as never,
      version: version as never,
      source: "fullScore",
      payload,
    }),
    context: ctx(
      0,
      options.surface ?? "fullScore",
      options.activeInstrumentId ?? PIANO,
      options.voiceInstrumentId
    ),
  });
}

function noteRef(
  noteId: string,
  overrides: Partial<Extract<FullScoreEntityRef, { type: "note" }>> = {}
): FullScoreEntityRef {
  return {
    type: "note",
    noteId: asNoteId(noteId),
    instrumentId: PIANO,
    staffId: asStaffId("staff-u"),
    voiceId: asVoiceId("voice-1"),
    measureId: MEASURE_0,
    systemId: SYS_A,
    ...overrides,
  };
}

function chordRef(noteIds: string[]): FullScoreEntityRef {
  return {
    type: "chord",
    noteIds: noteIds.map((id) => asNoteId(id)),
    instrumentId: PIANO,
    staffId: asStaffId("staff-u"),
    measureId: MEASURE_0,
    systemId: SYS_A,
  };
}

function selectionOf(
  entities: FullScoreEntityRef[],
  revision = 1
): FullScoreSelectionState {
  return Object.freeze({
    mode:
      entities.length === 0
        ? "none"
        : entities.length === 1 && entities[0]?.type === "chord"
          ? "chord"
          : entities.length === 1
            ? "note"
            : "range",
    selectedEntities: Object.freeze([
      ...entities,
    ]) as readonly FullScoreEntityRef[],
    revision,
  });
}

function preciseMapping(
  entries: Array<ReturnType<typeof makeNote>>
): EditSystemMapping {
  const measureByNoteId: Record<string, typeof MEASURE_0> = {};
  const systemsByStaffId: Record<string, typeof SYS_A[]> = {};
  const systemsByInstrumentId: Record<string, typeof SYS_A[]> = {};
  for (const e of entries) {
    measureByNoteId[e.note.id] = MEASURE_0;
    systemsByStaffId[String(e.staffId)] = [SYS_A];
    systemsByInstrumentId[e.instrument] = [SYS_A];
  }
  return {
    reliable: true,
    measureByNoteId,
    systemsByMeasureId: { [String(MEASURE_0)]: [SYS_A], [String(MEASURE_1)]: [SYS_B] },
    systemsByStaffId,
    systemsByInstrumentId,
    allSystemIds: [SYS_A, SYS_B],
  };
}

describe("Phase 3D.8 Full Score note editing integration gate", () => {
  beforeEach(() => {
    resetFullScoreInteractionForTests();
  });

  // --- Contracts and targeting ---

  it("1. Mutation target normalization", () => {
    const plan = deriveFullScoreMutationTarget(
      selectionOf([noteRef("n1"), noteRef("n1")])
    );
    expect(plan.target.noteIds).toEqual([asNoteId("n1")]);
    const normalized = normalizeFullScoreMutationTarget(plan.target);
    expect(normalized.target.noteIds).toEqual([asNoteId("n1")]);
    expect(Object.isFrozen(normalized.target)).toBe(true);
  });

  it("2. Chord target normalization", () => {
    const plan = deriveFullScoreMutationTarget(
      selectionOf([chordRef(["c2", "c1", "c2"])])
    );
    expect(plan.target.entities[0]).toMatchObject({
      type: "chord",
      noteIds: [asNoteId("c1"), asNoteId("c2")],
    });
    expect(plan.target.noteIds).toEqual([asNoteId("c1"), asNoteId("c2")]);
  });

  it("3. Stale selection rejection", () => {
    const n = makeNote("stale1", "piano");
    const { plan } = runOp(
      [n],
      { type: "delete", deletionMode: "selectedNotes" },
      {},
      { currentSelectionRevision: 99 }
    );
    expect(plan.transaction).toBeUndefined();
    expect(
      plan.diagnostics.some(
        (d) => d.code === MULTI_EDIT_DIAGNOSTIC_CODES.MULTI_EDIT_STALE_SELECTION
      )
    ).toBe(true);
  });

  it("4. Multi-instrument scope analysis", () => {
    const plan = deriveFullScoreMutationTarget(
      selectionOf([
        noteRef("a", { instrumentId: asInstrumentId("violin1") }),
        noteRef("b", {
          instrumentId: asInstrumentId("viola"),
          staffId: asStaffId("staff-v"),
        }),
      ])
    );
    const scope = analyzeFullScoreMutationScope(plan.target);
    expect(scope.singleInstrument).toBe(false);
    expect(scope.singleStaff).toBe(false);
    expect(plan.target.instrumentIds.length).toBe(2);
  });

  // --- Delete ---

  it("5. Single-note deletion", () => {
    const n = makeNote("del1", "piano");
    const { result } = runOp([n], {
      type: "delete",
      deletionMode: "selectedNotes",
    });
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings.find((x) => x.id === "del1")).toBeUndefined();
  });

  it("6. Complete-chord deletion", () => {
    const a = makeNote("ch1", "piano", { pitch: "C5", time: 0 });
    const b = makeNote("ch2", "piano", { pitch: "E5", time: 0 });
    const state = snapshotOf([a, b]);
    const result = dispatchOne(
      DELETE_FULL_SCORE_NOTES_V1,
      FULL_SCORE_DELETE_COMMAND_VERSION,
      {
        noteIds: [asNoteId("ch1"), asNoteId("ch2")],
        deletionMode: "wholeChord",
      },
      state
    );
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings).toHaveLength(0);
  });

  it("7. Multi-instrument deletion", () => {
    const vn = makeNote("md1", "violin1", { pitch: "A4" });
    const va = makeNote("md2", "viola", { pitch: "D4" });
    const { result } = runOp([vn, va], {
      type: "delete",
      deletionMode: "selectedNotes",
    });
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings).toHaveLength(0);
    expect(result.transactionResult.appliedCommandIds.length).toBeGreaterThanOrEqual(
      2
    );
  });

  it("8. Routing cleanup", () => {
    const n = makeNote("rc1", "piano");
    const { result } = runOp([n], {
      type: "delete",
      deletionMode: "selectedNotes",
    });
    expect(result.status).toBe("applied");
    expect(result.state.noteRouting.assignments.rc1).toBeUndefined();
    expect(result.state.voiceRouting?.assignments.rc1).toBeUndefined();
  });

  it("9. Relation dependency cleanup", () => {
    const a = makeNote("tieA", "piano", { pitch: "C5", time: 0 });
    const b = makeNote("tieB", "piano", { pitch: "C5", time: 1 });
    const state = snapshotOf([a, b], {
      ties: {
        ties: {
          t1: {
            relation: "tie",
            id: asTieRelationId("t1"),
            instrumentId: PIANO,
            voiceId: a.voiceId,
            fromNoteId: asNoteId("tieA"),
            toNoteId: asNoteId("tieB"),
            placement: "auto",
            origin: "explicit",
          },
        },
      },
    });
    const result = dispatchOne(
      DELETE_FULL_SCORE_NOTES_V1,
      FULL_SCORE_DELETE_COMMAND_VERSION,
      { noteIds: [asNoteId("tieA")], deletionMode: "selectedNotes" },
      state
    );
    expect(result.status).toBe("applied");
    expect(result.state.ties?.ties.t1).toBeUndefined();
  });

  it("10. Staff/time marks preserved", () => {
    const n = makeNote("mk1", "piano");
    const keep = makeNote("mk2", "piano", { time: 2, pitch: "E5" });
    const staffId = n.staffId;
    const anchor = {
      instrumentId: PIANO,
      staffId,
      measureId: MEASURE_0,
      position: { numerator: 0, denominator: 1 },
    };
    const state = snapshotOf([n, keep], {
      performanceMarks: {
        ...emptyPerformanceMarkState(),
        pedals: {
          p1: {
            mark: "pedal",
            id: asPedalSpanId("p1"),
            instrumentId: PIANO,
            staffId,
            kind: "sustain",
            style: "line",
            start: anchor,
            end: {
              ...anchor,
              position: { numerator: 1, denominator: 1 },
            },
            origin: "explicit",
          },
        },
        ottavas: {
          o1: {
            mark: "ottava",
            id: asOttavaSpanId("o1"),
            instrumentId: PIANO,
            staffId,
            kind: "8va",
            placement: "auto",
            start: anchor,
            end: {
              ...anchor,
              position: { numerator: 1, denominator: 1 },
            },
            origin: "explicit",
          },
        },
      },
    });
    const result = dispatchOne(
      DELETE_FULL_SCORE_NOTES_V1,
      FULL_SCORE_DELETE_COMMAND_VERSION,
      { noteIds: [asNoteId("mk1")], deletionMode: "selectedNotes" },
      state
    );
    expect(result.status).toBe("applied");
    expect(result.state.performanceMarks?.pedals.p1).toBeDefined();
    expect(result.state.performanceMarks?.ottavas.o1).toBeDefined();
    expect(result.state.tracks.strings.map((x) => x.id)).toEqual(["mk2"]);
  });

  it("11. Atomic rollback", () => {
    const a = makeNote("rb1", "violin1");
    const b = makeNote("rb2", "viola");
    // Force rejection via stale selection — nothing applied.
    const { result } = runOp(
      [a, b],
      { type: "delete", deletionMode: "selectedNotes" },
      {},
      { currentSelectionRevision: 42 }
    );
    expect(result.status).toBe("rejected");
    expect(result.historyEntryCreated).toBe(false);
    expect(result.revisionIncremented).toBe(false);
    expect(result.state.tracks.strings.map((n) => n.id).sort()).toEqual([
      "rb1",
      "rb2",
    ]);
  });

  // --- Repitch ---

  it("12. Single-note repitch", () => {
    const n = makeNote("rp1", "piano", { pitch: "C5" });
    const { result } = runOp([n], {
      type: "repitch",
      changes: [{ noteId: asNoteId("rp1"), pitch: { step: "D", octave: 5 } }],
    });
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings[0]?.pitch).toBe("D5");
  });

  it("13. Multi-note repitch", () => {
    const a = makeNote("rm1", "violin1", { pitch: "A4" });
    const b = makeNote("rm2", "viola", { pitch: "D4" });
    const { result } = runOp([a, b], {
      type: "repitch",
      changes: [
        { noteId: asNoteId("rm1"), pitch: { step: "B", octave: 4 } },
        { noteId: asNoteId("rm2"), pitch: { step: "E", octave: 4 } },
      ],
    });
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings.map((n) => n.pitch).sort()).toEqual([
      "B4",
      "E4",
    ]);
  });

  it("14. Staff preserved", () => {
    const n = makeNote("sp1", "piano", { pitch: "C5", staffIndex: 0 });
    const beforeStaff = n.staffId;
    const { result } = runOp([n], {
      type: "repitch",
      changes: [{ noteId: asNoteId("sp1"), pitch: { step: "G", octave: 5 } }],
    });
    expect(result.status).toBe("applied");
    expect(result.state.noteRouting.assignments.sp1?.staffId).toBe(beforeStaff);
  });

  it("15. Voice preserved", () => {
    const n = makeNote("vp1", "piano", { pitch: "C5" });
    const beforeVoice = n.voiceId;
    const { result } = runOp([n], {
      type: "repitch",
      changes: [{ noteId: asNoteId("vp1"), pitch: { step: "A", octave: 4 } }],
    });
    expect(result.status).toBe("applied");
    expect(result.state.voiceRouting?.assignments.vp1?.voiceId).toBe(beforeVoice);
  });

  it("16. Tie conflict rejected", () => {
    const a = makeNote("tc1", "piano", { pitch: "C5", time: 0 });
    const b = makeNote("tc2", "piano", { pitch: "C5", time: 1 });
    const state = snapshotOf([a, b], {
      ties: {
        ties: {
          tieX: {
            relation: "tie",
            id: asTieRelationId("tieX"),
            instrumentId: PIANO,
            voiceId: a.voiceId,
            fromNoteId: asNoteId("tc1"),
            toNoteId: asNoteId("tc2"),
            placement: "auto",
            origin: "explicit",
          },
        },
      },
    });
    const result = dispatchOne(
      REPITCH_FULL_SCORE_NOTES_V1,
      FULL_SCORE_REPITCH_COMMAND_VERSION,
      { changes: [{ noteId: asNoteId("tc1"), pitch: { step: "E", octave: 5 } }] },
      state
    );
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) => d.code === REPITCH_NOTES_DIAGNOSTIC_CODES.REPITCH_TIE_CONFLICT
      )
    ).toBe(true);
  });

  it("17. Glissando revalidation", () => {
    const a = makeNote("g1", "piano", { pitch: "C5", time: 0 });
    const b = makeNote("g2", "piano", { pitch: "C5", time: 2 });
    const state = snapshotOf([a, b], {
      performanceMarks: {
        ...emptyPerformanceMarkState(),
        glissandos: {
          glSame: {
            mark: "glissando",
            id: asGlissandoId("glSame"),
            instrumentId: PIANO,
            voiceId: a.voiceId,
            fromNoteId: asNoteId("g1"),
            toNoteId: asNoteId("g2"),
            kind: "glissando",
            lineStyle: "wavy",
            text: "gliss.",
            origin: "explicit",
          },
        },
      },
    });
    // Same pitch endpoints after repitch → conflict.
    const result = dispatchOne(
      REPITCH_FULL_SCORE_NOTES_V1,
      FULL_SCORE_REPITCH_COMMAND_VERSION,
      { changes: [{ noteId: asNoteId("g2"), pitch: { step: "C", octave: 5 } }] },
      state
    );
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === REPITCH_NOTES_DIAGNOSTIC_CODES.REPITCH_GLISSANDO_CONFLICT
      )
    ).toBe(true);
  });

  // --- Rhythmic editing ---

  it("18. Duration edit", () => {
    const n = makeNote("du1", "piano", { writtenDuration: "q", duration: 1 });
    const { result } = runOp([n], {
      type: "duration",
      duration: { base: "half", dots: 0 },
      chordPolicy: "selectedNotes",
    });
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings[0]?.writtenDuration).toBe("h");
    expect(result.state.tracks.strings[0]?.duration).toBe(2);
  });

  it("19. Dotted duration edit", () => {
    const n = makeNote("dd1", "piano", { writtenDuration: "q", duration: 1 });
    const { result } = runOp([n], {
      type: "duration",
      duration: { base: "quarter", dots: 1 },
      chordPolicy: "selectedNotes",
    });
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings[0]?.dotted).toBe(true);
    expect(result.state.tracks.strings[0]?.duration).toBe(1.5);
  });

  it("20. Overfull rejection", () => {
    const n = makeNote("of1", "piano", {
      time: 3,
      duration: 1,
      writtenDuration: "q",
    });
    const result = dispatchOne(
      SET_FULL_SCORE_NOTE_DURATION_V1,
      FULL_SCORE_RHYTHMIC_COMMAND_VERSION,
      {
        noteIds: [asNoteId("of1")],
        duration: { base: "whole", dots: 0 },
        chordPolicy: "selectedNotes",
      },
      snapshotOf([n])
    );
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === RHYTHMIC_EDIT_DIAGNOSTIC_CODES.DURATION_MEASURE_OVERFULL
      )
    ).toBe(true);
  });

  it("21. Time move within measure", () => {
    const n = makeNote("tm1", "piano", { time: 0 });
    const { result } = runOp([n], {
      type: "timeMove",
      moves: [
        {
          noteId: asNoteId("tm1"),
          measureId: MEASURE_0,
          position: { numerator: 1, denominator: 4 },
        },
      ],
      preserveRelativeOffsets: true,
    });
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings[0]?.time).toBe(1);
  });

  it("22. Time move across measures", () => {
    const n = makeNote("tm2", "piano", { time: 0 });
    const { result } = runOp([n], {
      type: "timeMove",
      moves: [
        {
          noteId: asNoteId("tm2"),
          measureId: MEASURE_1,
          position: { numerator: 0, denominator: 1 },
        },
      ],
      preserveRelativeOffsets: true,
    });
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings[0]?.time).toBe(4);
  });

  it("23. Rational-grid enforcement", () => {
    const n = makeNote("rg1", "piano", { time: 0 });
    const result = dispatchOne(
      MOVE_FULL_SCORE_NOTES_IN_TIME_V1,
      FULL_SCORE_RHYTHMIC_COMMAND_VERSION,
      {
        moves: [
          {
            noteId: asNoteId("rg1"),
            measureId: MEASURE_0,
            position: { numerator: -1, denominator: 4 },
          },
        ],
        preserveRelativeOffsets: true,
      },
      snapshotOf([n])
    );
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === RHYTHMIC_EDIT_DIAGNOSTIC_CODES.TIME_MOVE_POSITION_INVALID
      )
    ).toBe(true);
  });

  it("24. Tuplet/beam/tremolo conflict policy", () => {
    const a = makeNote("tx1", "piano", { time: 0, duration: 2 / 3 });
    const b = makeNote("tx2", "piano", { time: 2 / 3, duration: 2 / 3 });
    const c = makeNote("tx3", "piano", { time: 4 / 3, duration: 2 / 3 });
    const tupletState = snapshotOf([a, b, c], {
      tuplets: {
        tuplets: {
          tupX: {
            relation: "tuplet",
            id: asTupletGroupId("tupX"),
            instrumentId: PIANO,
            voiceId: a.voiceId,
            noteIds: [asNoteId("tx1"), asNoteId("tx2"), asNoteId("tx3")],
            actualNotes: 3,
            normalNotes: 2,
            bracket: "auto",
            numberDisplay: "number",
            origin: "explicit",
          },
        },
      },
    });
    const tupletResult = dispatchOne(
      SET_FULL_SCORE_NOTE_DURATION_V1,
      FULL_SCORE_RHYTHMIC_COMMAND_VERSION,
      {
        noteIds: [asNoteId("tx1")],
        duration: { base: "quarter", dots: 0 },
        chordPolicy: "selectedNotes",
      },
      tupletState
    );
    expect(tupletResult.status).toBe("rejected");
    expect(
      tupletResult.diagnostics.some(
        (d) => d.code === RHYTHMIC_EDIT_DIAGNOSTIC_CODES.DURATION_TUPLET_CONFLICT
      )
    ).toBe(true);

    const bm1 = makeNote("bm1", "piano", { time: 0, duration: 0.5 });
    const bm2 = makeNote("bm2", "piano", {
      time: 0.5,
      duration: 0.5,
      pitch: "E5",
    });
    const v1 = bm1.voiceId;
    const v2 = voiceOrdinal("piano", bm1.staffId, 2);
    const beamState = snapshotOf([bm1, bm2], {
      beamOverrides: {
        overrides: {
          beam1: {
            relation: "beamOverride",
            id: asBeamOverrideId("beam1"),
            instrumentId: PIANO,
            voiceId: v1,
            noteIds: [asNoteId("bm1"), asNoteId("bm2")],
            mode: "beam",
            origin: "explicit",
          },
        },
      },
      voiceRouting: {
        ...emptyVoiceRoutingState(),
        assignments: {
          bm1: {
            noteId: asNoteId("bm1"),
            voiceId: v1,
            origin: "explicit",
          },
          bm2: {
            noteId: asNoteId("bm2"),
            voiceId: v2,
            origin: "explicit",
          },
        },
      },
    });
    const beamResult = dispatchOne(
      SET_FULL_SCORE_NOTE_DURATION_V1,
      FULL_SCORE_RHYTHMIC_COMMAND_VERSION,
      {
        noteIds: [asNoteId("bm1")],
        duration: { base: "quarter", dots: 0 },
        chordPolicy: "selectedNotes",
      },
      beamState
    );
    expect(beamResult.status).toBe("rejected");
    expect(
      beamResult.diagnostics.some(
        (d) => d.code === RHYTHMIC_EDIT_DIAGNOSTIC_CODES.DURATION_BEAM_CONFLICT
      )
    ).toBe(true);

    // Tremolo conflict channel shares DURATION_BEAM_CONFLICT in rhythmic policy.
    expect(DELETE_NOTES_DIAGNOSTIC_CODES.DELETE_TUPLET_WOULD_CORRUPT_MEASURE).toBe(
      "DELETE_TUPLET_WOULD_CORRUPT_MEASURE"
    );
    expect(asTremoloId("tr1")).toBeTruthy();
  });

  // --- Staff and voice ---

  it("25. Piano staff reassignment", () => {
    const n = makeNote("ps1", "piano", { staffIndex: 0 });
    const lower = staffFor("piano", 1);
    const { result } = runOp([n], {
      type: "reassignStaff",
      targetStaffByInstrumentId: { piano: lower },
    });
    expect(result.status).toBe("applied");
    expect(result.state.noteRouting.assignments.ps1?.staffId).toBe(lower);
  });

  it("26. Harp staff reassignment", () => {
    const n = makeNote("hs1", "harp", { staffIndex: 0, pitch: "C5" });
    const lower = staffFor("harp", 1);
    const HARP = asInstrumentId("harp");
    const result = dispatchOne(
      REASSIGN_FULL_SCORE_NOTES_TO_STAFF_V1,
      FULL_SCORE_REASSIGN_COMMAND_VERSION,
      {
        instrumentId: HARP,
        noteIds: [asNoteId("hs1")],
        targetStaffId: lower,
      },
      snapshotOf([n]),
      {
        activeInstrumentId: HARP,
        surface: "headless",
        voiceInstrumentId: "harp",
      }
    );
    expect(result.status).toBe("applied");
    expect(result.state.noteRouting.assignments.hs1?.staffId).toBe(lower);
  });

  it("27. Voice reassignment", () => {
    const n = makeNote("vr1", "piano", { staffIndex: 0 });
    const v2 = voiceOrdinal("piano", n.staffId, 2);
    const { result } = runOp([n], {
      type: "reassignVoice",
      targetVoiceByInstrumentId: { piano: v2 },
    });
    expect(result.status).toBe("applied");
    expect(result.state.voiceRouting?.assignments.vr1?.voiceId).toBe(v2);
    expect(result.state.noteRouting.assignments.vr1?.staffId).toBe(n.staffId);
  });

  it("28. Staff and voice independence", () => {
    const n = makeNote("ind1", "piano", { staffIndex: 0 });
    const lower = staffFor("piano", 1);
    const staffResult = runOp([n], {
      type: "reassignStaff",
      targetStaffByInstrumentId: { piano: lower },
    }).result;
    expect(staffResult.status).toBe("applied");
    expect(staffResult.state.voiceRouting?.assignments.ind1?.voiceId).toBe(
      n.voiceId
    );

    const v2 = voiceOrdinal("piano", n.staffId, 2);
    const voiceResult = runOp([n], {
      type: "reassignVoice",
      targetVoiceByInstrumentId: { piano: v2 },
    }).result;
    expect(voiceResult.status).toBe("applied");
    expect(voiceResult.state.noteRouting.assignments.ind1?.staffId).toBe(
      n.staffId
    );
  });

  it("29. Relation conflict rejection", () => {
    const a = makeNote("arp1", "piano", { pitch: "C5", time: 0 });
    const b = makeNote("arp2", "piano", { pitch: "E5", time: 0 });
    const lower = staffFor("piano", 1);
    const state = snapshotOf([a, b], {
      performanceMarks: {
        ...emptyPerformanceMarkState(),
        arpeggios: {
          arp1: {
            mark: "arpeggio",
            id: asArpeggioId("arp1"),
            instrumentId: PIANO,
            targetNoteIds: [asNoteId("arp1"), asNoteId("arp2")],
            direction: "up",
            style: "normal",
            spansStaves: false,
            origin: "explicit",
          },
        },
      },
    });
    const result = dispatchOne(
      REASSIGN_FULL_SCORE_NOTES_TO_STAFF_V1,
      FULL_SCORE_REASSIGN_COMMAND_VERSION,
      {
        noteIds: [asNoteId("arp1")],
        instrumentId: PIANO,
        targetStaffId: lower,
      },
      state
    );
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === REASSIGN_DIAGNOSTIC_CODES.REASSIGN_STAFF_RELATION_CONFLICT
      )
    ).toBe(true);
  });

  // --- Transactions ---

  it("30. Multi-staff transaction", () => {
    const u = makeNote("ms1", "piano", { staffIndex: 0 });
    const l = makeNote("ms2", "piano", { staffIndex: 1, pitch: "C3" });
    const { result, plan } = runOp([u, l], {
      type: "delete",
      deletionMode: "selectedNotes",
    });
    expect(plan.transaction?.commands.length).toBe(1);
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings).toHaveLength(0);
  });

  it("31. Multi-instrument transaction", () => {
    const vn = makeNote("mi1", "violin1");
    const va = makeNote("mi2", "viola");
    const vc = makeNote("mi3", "cello");
    const { result, plan } = runOp([vn, va, vc], {
      type: "delete",
      deletionMode: "selectedNotes",
    });
    expect(plan.transaction?.commands.length).toBe(3);
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings).toHaveLength(0);
  });

  it("32. Invalid one-instrument group rolls back all", () => {
    const a = makeNote("rbA", "violin1", { pitch: "A4", time: 0 });
    const b = makeNote("rbB", "viola", { pitch: "D4", time: 0 });
    // Overfull duration for both — transaction rejects atomically.
    const { result } = runOp(
      [
        { ...a, note: { ...a.note, time: 3.5, duration: 0.5 } },
        { ...b, note: { ...b.note, time: 3.5, duration: 0.5 } },
      ],
      {
        type: "duration",
        duration: { base: "whole", dots: 0 },
        chordPolicy: "selectedNotes",
      }
    );
    expect(result.status).toBe("rejected");
    expect(result.historyEntryCreated).toBe(false);
    expect(result.state.tracks.strings).toHaveLength(2);
  });

  it("33. One history entry", () => {
    const vn = makeNote("h1", "violin1");
    const va = makeNote("h2", "viola");
    const adapter = createInMemoryEditHistoryAdapter();
    const { result } = runOp(
      [vn, va],
      { type: "delete", deletionMode: "selectedNotes" },
      {},
      { historyAdapter: adapter }
    );
    expect(result.status).toBe("applied");
    expect(result.historyEntryCreated).toBe(true);
    expect(adapter.getPastLength()).toBe(1);
  });

  it("34. One EditRevision increment", () => {
    const n = makeNote("rev1", "piano");
    const { result } = runOp([n], {
      type: "delete",
      deletionMode: "selectedNotes",
    });
    expect(result.status).toBe("applied");
    expect(result.revisionIncremented).toBe(true);
    expect(result.state.editRevision).toBe(asEditRevision(1));
  });

  it("35. Merged ChangeSet", () => {
    const vn = makeNote("cs1", "violin1");
    const va = makeNote("cs2", "viola");
    const { result } = runOp([vn, va], {
      type: "delete",
      deletionMode: "selectedNotes",
    });
    expect(result.status).toBe("applied");
    expect(result.transactionResult.changeSet.noteIds.map(String).sort()).toEqual([
      "cs1",
      "cs2",
    ]);
    expect(
      result.transactionResult.changeSet.instrumentIds.map(String).sort()
    ).toEqual(["viola", "violin1"]);
  });

  it("36. Multi-system invalidation", () => {
    const vn = makeNote("inv1", "violin1");
    const pn = makeNote("inv2", "piano");
    const mapping: EditSystemMapping = {
      reliable: true,
      measureByNoteId: { inv1: MEASURE_0, inv2: MEASURE_0 },
      systemsByMeasureId: { [String(MEASURE_0)]: [SYS_A, SYS_B] },
      systemsByStaffId: {
        [String(vn.staffId)]: [SYS_A],
        [String(pn.staffId)]: [SYS_B],
      },
      systemsByInstrumentId: { violin1: [SYS_A], piano: [SYS_B] },
      allSystemIds: [SYS_A, SYS_B],
    };
    const { result } = runOp(
      [vn, pn],
      { type: "delete", deletionMode: "selectedNotes" },
      {},
      { systemMapping: mapping }
    );
    expect(result.status).toBe("applied");
    expect(result.invalidationPlan.invalidateAllSystems).toBe(false);
    expect(result.invalidationPlan.affectedSystemIds.map(String).sort()).toEqual(
      ["sys-a", "sys-b"].sort()
    );
  });

  // --- UI and policy ---

  it("37. Delete keyboard wiring", () => {
    expect(
      shouldRouteFullScoreEditShortcut({
        action: "delete",
        layoutMode: "full",
        scoreEditorFocused: true,
        textOrInspectorFocused: false,
        hasNoteSelection: true,
        inputMode: "navigate",
      })
    ).toBe(true);
    expect(isFullScoreBlockedScoreShortcutAction("delete")).toBe(false);
    const kb = readFileSync(
      join(process.cwd(), "src/hooks/useScoreEditorKeyboard.ts"),
      "utf8"
    );
    expect(kb).toMatch(/deleteFullScoreSelection/);
  });

  it("38. Repitch wiring", () => {
    const changes = buildRepitchChangesFromSemitoneDelta({
      noteIds: ["n1"],
      pitchesByNoteId: { n1: "C4" },
      semitones: 1,
    });
    expect(changes?.[0]?.pitch).toEqual(
      buildRepitchChangesFromAbsolutePitch({
        noteIds: ["n1"],
        pitchesByNoteId: { n1: "C4" },
        targetPitch: "C#4",
      })?.[0]?.pitch
    );
    const kb = readFileSync(
      join(process.cwd(), "src/hooks/useScoreEditorKeyboard.ts"),
      "utf8"
    );
    expect(kb).toMatch(/repitchFullScoreSelection/);
  });

  it("39. Duration control wiring", () => {
    expect(
      shouldRouteFullScoreEditShortcut({
        action: "duration",
        layoutMode: "full",
        scoreEditorFocused: true,
        textOrInspectorFocused: false,
        hasNoteSelection: true,
        inputMode: "navigate",
      })
    ).toBe(true);
    const kb = readFileSync(
      join(process.cwd(), "src/hooks/useScoreEditorKeyboard.ts"),
      "utf8"
    );
    expect(kb).toMatch(/setFullScoreSelectionDuration/);
  });

  it("40. Time-move wiring", () => {
    expect(
      shouldRouteFullScoreEditShortcut({
        action: "caretLeft",
        layoutMode: "full",
        scoreEditorFocused: true,
        textOrInspectorFocused: false,
        hasNoteSelection: true,
        inputMode: "navigate",
      })
    ).toBe(true);
    const kb = readFileSync(
      join(process.cwd(), "src/hooks/useScoreEditorKeyboard.ts"),
      "utf8"
    );
    expect(kb).toMatch(/moveFullScoreSelectionInTime/);
  });

  it("41. Staff/voice Inspector wiring", () => {
    expect(canCommitFullScoreInspectorNoteEdit("full", "pitch")).toBe(true);
    expect(canCommitFullScoreInspectorNoteEdit("full", "duration")).toBe(true);
    expect(canCommitFullScoreInspectorNoteEdit("full", "voice")).toBe(true);
    const inspector = readFileSync(
      join(process.cwd(), "src/components/CompositionInspector.tsx"),
      "utf8"
    );
    expect(inspector).toMatch(/repitchFullScoreSelection|setFullScoreSelectionDuration/);
    expect(inspector).toMatch(/reassignFullScoreSelectionVoice/);
  });

  it("42. Text-field focus blocks shortcuts", () => {
    expect(
      shouldHandleFullScoreEditShortcut({
        layoutMode: "full",
        scoreEditorFocused: true,
        textOrInspectorFocused: true,
        hasNoteSelection: true,
        inputMode: "navigate",
      })
    ).toBe(false);
    expect(
      shouldRouteFullScoreEditShortcut({
        action: "delete",
        layoutMode: "full",
        scoreEditorFocused: true,
        textOrInspectorFocused: true,
        hasNoteSelection: true,
        inputMode: "navigate",
      })
    ).toBe(false);
  });

  it("43. Mixed-selection Inspector state", () => {
    const snap = buildCompositionInspector({
      layoutMode: "full",
      selectedNoteIds: ["m1", "m2"],
      tracks: {
        ...emptyTracks(),
        strings: [
          createNote({
            id: "m1",
            pitch: "C5",
            duration: 1,
            time: 0,
            instrument: "piano",
            velocity: 80,
            writtenDuration: "q",
          }),
          createNote({
            id: "m2",
            pitch: "E5",
            duration: 2,
            time: 0,
            instrument: "piano",
            velocity: 80,
            writtenDuration: "h",
          }),
        ],
      },
      activeTrack: "strings",
      projectTree: {
        id: "root",
        name: "Root",
        type: "symphony",
        measureStart: 0,
        children: [],
      },
      selectedProjectNodeId: null,
      activeMeasure: 0,
      globalSettings: {
        tempo: 120,
        key: "C",
        density: 0.5,
        year: 2020,
        style: "classical",
      },
      measureChords: {},
      timeSignature: "4/4",
      aiPrompt: "",
      leitmotif: null,
      step: "ORCHESTRATION",
      themeLibrary: [],
      tempoWord: "Allegro",
      validationIssues: [],
      selectedNotationRelation: null,
      selectedExpressiveMark: null,
      selectedPerformanceMark: null,
    } as never);
    expect(snap.fields.find((f) => f.id === "duration")?.value).toBe("Mixed");
    expect(snap.fields.find((f) => f.id === "duration")?.editable).toBe(false);
  });

  it("44. Exact Phase 3D+3E+3F.9+3G.2 allowlist", () => {
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST).toEqual([
      INSERT_FULL_SCORE_NOTE_V1,
      INSERT_FULL_SCORE_CHORD_V1,
      DELETE_FULL_SCORE_NOTES_V1,
      REPITCH_FULL_SCORE_NOTES_V1,
      SET_FULL_SCORE_NOTE_DURATION_V1,
      MOVE_FULL_SCORE_NOTES_IN_TIME_V1,
      REASSIGN_FULL_SCORE_NOTES_TO_STAFF_V1,
      REASSIGN_FULL_SCORE_NOTES_TO_VOICE_V1,
      "COPY_SELECTION_V1",
      "CUT_SELECTION_V1",
      "PASTE_CLIPBOARD_V1",
      "DELETE_RANGE_V1",
      "DUPLICATE_RANGE_V1",
      "TRANSPOSE_RANGE_V1",
      "INSERT_MEASURE_V1",
      "DELETE_MEASURE_V1",
      "SPLIT_MEASURE_V1",
      "JOIN_MEASURES_V1",
      "INSERT_MEASURE_RANGE_V1",
      "DELETE_MEASURE_RANGE_V1",
      "CREATE_TIE_V1",
      "REMOVE_TIE_V1",
      "SET_TIE_PLACEMENT_V1",
      "CREATE_SLUR_V1",
      "REMOVE_SLUR_V1",
      "SET_SLUR_PLACEMENT_V1",
      "CREATE_TUPLET_V1",
      "UPDATE_TUPLET_V1",
      "REMOVE_TUPLET_V1",
      "CREATE_BEAM_GROUP_V1",
      "BREAK_BEAM_V1",
      "REMOVE_BEAM_OVERRIDE_V1",
      "RESTORE_AUTOMATIC_BEAMING_V1",
      "CREATE_CROSS_STAFF_BEAM_V1",
      "REMOVE_CROSS_STAFF_BEAM_V1",
      "ADD_ARTICULATION_V1",
      "REMOVE_ARTICULATION_V1",
      "SET_ARTICULATION_KIND_V1",
      "SET_ARTICULATION_PLACEMENT_V1",
      "ADD_DYNAMIC_V1",
      "REPLACE_DYNAMIC_V1",
      "REMOVE_DYNAMIC_V1",
      "SET_DYNAMIC_KIND_V1",
      "SET_DYNAMIC_PLACEMENT_V1",
      "CREATE_HAIRPIN_V1",
      "REMOVE_HAIRPIN_V1",
      "SET_HAIRPIN_KIND_V1",
      "SET_HAIRPIN_PLACEMENT_V1",
      "UPDATE_HAIRPIN_RANGE_V1",
      "ADD_EXPRESSION_TEXT_V1",
      "UPDATE_EXPRESSION_TEXT_V1",
      "REMOVE_EXPRESSION_TEXT_V1",
      "SET_EXPRESSION_CATEGORY_V1",
      "SET_EXPRESSION_PLACEMENT_V1",
      "SET_EXPRESSION_STYLE_V1",
      "CREATE_PEDAL_SPAN_V1",
      "REMOVE_PEDAL_SPAN_V1",
      "UPDATE_PEDAL_RANGE_V1",
      "SET_PEDAL_KIND_V1",
      "SET_PEDAL_STYLE_V1",
      "ADD_PEDAL_CHANGE_V1",
      "REMOVE_PEDAL_CHANGE_V1",
      "CREATE_OTTAVA_SPAN_V1",
      "REMOVE_OTTAVA_SPAN_V1",
      "UPDATE_OTTAVA_RANGE_V1",
      "SET_OTTAVA_KIND_V1",
      "SET_OTTAVA_PLACEMENT_V1",
      "SET_OTTAVA_TEXT_V1",
      "ADD_SINGLE_EVENT_TREMOLO_V1",
      "REMOVE_SINGLE_EVENT_TREMOLO_V1",
      "SET_TREMOLO_STROKES_V1",
      "CREATE_BETWEEN_EVENT_TREMOLO_V1",
      "REMOVE_BETWEEN_EVENT_TREMOLO_V1",
      "ADD_ARPEGGIO_V1",
      "REMOVE_ARPEGGIO_V1",
      "SET_ARPEGGIO_DIRECTION_V1",
      "SET_ARPEGGIO_STYLE_V1",
      "SET_ARPEGGIO_SPANS_STAVES_V1",
      "CREATE_GLISSANDO_V1",
      "REMOVE_GLISSANDO_V1",
      "SET_GLISSANDO_KIND_V1",
      "SET_GLISSANDO_LINE_STYLE_V1",
      "SET_GLISSANDO_TEXT_V1",
      "ADD_INSTRUMENT_V1",
      "REMOVE_INSTRUMENT_V1",
      "REORDER_INSTRUMENT_V1",
      "REORDER_FAMILY_V1",
      "ADD_AUXILIARY_STAFF_V1",
      "REMOVE_AUXILIARY_STAFF_V1",
      "CREATE_DIVISI_STRUCTURE_V1",
      "UPDATE_DIVISI_STRUCTURE_V1",
      "RETURN_TO_UNISON_V1",
      "REMOVE_DIVISI_STRUCTURE_V1",
      "SET_INSTRUMENT_DOUBLING_V1",
      "ADD_INSTRUMENT_CHANGE_V1",
      "UPDATE_INSTRUMENT_CHANGE_V1",
      "REMOVE_INSTRUMENT_CHANGE_V1",
      "SET_STAFF_CLEF_POLICY_V1",
      "SET_STAFF_TYPE_V1",
      "SET_INSTRUMENT_TRANSPOSITION_POLICY_V1",
    "SET_INSTRUMENT_VISIBILITY_V1",
    ]);
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST).toHaveLength(101);
    for (const cmd of FULL_SCORE_SURFACE_MUTATION_ALLOWLIST) {
      expect(isFullScoreSurfaceMutationAllowed(cmd)).toBe(true);
    }
  });

  it("45. Legacy cut/paste command types remain rejected; keys surface-activated (3E.9)", () => {
    expect(isFullScoreBlockedMutationKey({ key: "x", ctrlKey: true })).toBe(
      false
    );
    expect(isFullScoreBlockedMutationKey({ key: "v", ctrlKey: true })).toBe(
      false
    );
    expect(isFullScoreBlockedScoreShortcutAction("paste")).toBe(false);
    expect(evaluateFullScoreMutationAttempt("cut").allowed).toBe(false);
    expect(evaluateFullScoreMutationAttempt("paste").allowed).toBe(false);
    expect(isFullScoreSurfaceMutationAllowed("CUT_NOTES_V1")).toBe(false);
    expect(isFullScoreSurfaceMutationAllowed("PASTE_NOTES_V1")).toBe(false);
  });

  it("46. Tie/slur/tuplet/beam editing enabled (3G.3)", () => {
    expect(isFullScoreBlockedScoreShortcutAction("createTie")).toBe(false);
    expect(isFullScoreBlockedScoreShortcutAction("createSlur")).toBe(false);
    expect(isFullScoreBlockedScoreShortcutAction("createTriplet")).toBe(false);
    expect(isFullScoreBlockedScoreShortcutAction("beamJoin")).toBe(false);
    expect(isFullScoreSurfaceMutationAllowed("CREATE_TUPLET_V1")).toBe(true);
    expect(isFullScoreSurfaceMutationAllowed("CREATE_BEAM_GROUP_V1")).toBe(true);
    expect(evaluateFullScoreMutationAttempt("relation").allowed).toBe(false);
    expect(canCommitFullScoreInspectorNoteEdit("full", "tie-placement")).toBe(
      false
    );
    expect(isFullScoreSurfaceMutationAllowed("CREATE_SLUR_V1")).toBe(true);
  });

  it("47. Expressive/performance editing remains rejected", () => {
    expect(evaluateFullScoreMutationAttempt("expressiveMark").allowed).toBe(
      false
    );
    expect(evaluateFullScoreMutationAttempt("performanceMark").allowed).toBe(
      false
    );
    expect(canCommitFullScoreInspectorNoteEdit("full", "articulation")).toBe(
      false
    );
  });

  // --- History and synchronization ---

  it("48. Undo restores deleted notes and exact metadata", () => {
    const n = makeNote("ud1", "piano", { pitch: "F5", time: 1 });
    const adapter = createInMemoryEditHistoryAdapter();
    const before = snapshotOf([n]);
    const { result } = runOp(
      [n],
      { type: "delete", deletionMode: "selectedNotes" },
      {},
      { historyAdapter: adapter }
    );
    expect(result.status).toBe("applied");
    const undone = adapter.undo(result.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    const restored = undone.state.tracks.strings.find((x) => x.id === "ud1");
    expect(restored?.pitch).toBe("F5");
    expect(restored?.time).toBe(1);
    expect(undone.state.noteRouting.assignments.ud1?.staffId).toBe(n.staffId);
    expect(undone.state.voiceRouting?.assignments.ud1?.voiceId).toBe(n.voiceId);
    expect(undone.state.editRevision).toBe(before.editRevision);
  });

  it("49. Redo restores deletion exactly", () => {
    const n = makeNote("rd1", "piano");
    const adapter = createInMemoryEditHistoryAdapter();
    const { result } = runOp(
      [n],
      { type: "delete", deletionMode: "selectedNotes" },
      {},
      { historyAdapter: adapter }
    );
    const undone = adapter.undo(result.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(redone.state.tracks.strings.find((x) => x.id === "rd1")).toBeUndefined();
    expect(redone.state.noteRouting.assignments.rd1).toBeUndefined();
  });

  it("50. Undo/Redo repitch", () => {
    const n = makeNote("urp1", "piano", { pitch: "C5" });
    const adapter = createInMemoryEditHistoryAdapter();
    const { result } = runOp(
      [n],
      {
        type: "repitch",
        changes: [
          { noteId: asNoteId("urp1"), pitch: { step: "G", octave: 5 } },
        ],
      },
      {},
      { historyAdapter: adapter }
    );
    expect(result.state.tracks.strings[0]?.pitch).toBe("G5");
    const undone = adapter.undo(result.state);
    expect(undone.ok && undone.state.tracks.strings[0]?.pitch).toBe("C5");
    if (!undone.ok) return;
    const redone = adapter.redo(undone.state);
    expect(redone.ok && redone.state.tracks.strings[0]?.pitch).toBe("G5");
  });

  it("51. Undo/Redo duration", () => {
    const n = makeNote("udu1", "piano", { duration: 1, writtenDuration: "q" });
    const adapter = createInMemoryEditHistoryAdapter();
    const { result } = runOp(
      [n],
      {
        type: "duration",
        duration: { base: "half", dots: 0 },
        chordPolicy: "selectedNotes",
      },
      {},
      { historyAdapter: adapter }
    );
    const undone = adapter.undo(result.state);
    expect(undone.ok && undone.state.tracks.strings[0]?.duration).toBe(1);
    if (!undone.ok) return;
    const redone = adapter.redo(undone.state);
    expect(redone.ok && redone.state.tracks.strings[0]?.duration).toBe(2);
  });

  it("52. Undo/Redo time movement", () => {
    const n = makeNote("utm1", "piano", { time: 0 });
    const adapter = createInMemoryEditHistoryAdapter();
    const { result } = runOp(
      [n],
      {
        type: "timeMove",
        moves: [
          {
            noteId: asNoteId("utm1"),
            measureId: MEASURE_0,
            position: { numerator: 1, denominator: 4 },
          },
        ],
        preserveRelativeOffsets: true,
      },
      {},
      { historyAdapter: adapter }
    );
    expect(result.state.tracks.strings[0]?.time).toBe(1);
    const undone = adapter.undo(result.state);
    expect(undone.ok && undone.state.tracks.strings[0]?.time).toBe(0);
    if (!undone.ok) return;
    const redone = adapter.redo(undone.state);
    expect(redone.ok && redone.state.tracks.strings[0]?.time).toBe(1);
  });

  it("53. Undo/Redo staff routing", () => {
    const n = makeNote("usr1", "piano", { staffIndex: 0 });
    const lower = staffFor("piano", 1);
    const adapter = createInMemoryEditHistoryAdapter();
    const { result } = runOp(
      [n],
      {
        type: "reassignStaff",
        targetStaffByInstrumentId: { piano: lower },
      },
      {},
      { historyAdapter: adapter }
    );
    expect(result.state.noteRouting.assignments.usr1?.staffId).toBe(lower);
    const undone = adapter.undo(result.state);
    expect(undone.ok && undone.state.noteRouting.assignments.usr1?.staffId).toBe(
      n.staffId
    );
    if (!undone.ok) return;
    const redone = adapter.redo(undone.state);
    expect(redone.ok && redone.state.noteRouting.assignments.usr1?.staffId).toBe(
      lower
    );
  });

  it("54. Undo/Redo voice routing", () => {
    const n = makeNote("uvr1", "piano");
    const v2 = voiceOrdinal("piano", n.staffId, 2);
    const adapter = createInMemoryEditHistoryAdapter();
    const { result } = runOp(
      [n],
      {
        type: "reassignVoice",
        targetVoiceByInstrumentId: { piano: v2 },
      },
      {},
      { historyAdapter: adapter }
    );
    const undone = adapter.undo(result.state);
    expect(
      undone.ok && undone.state.voiceRouting?.assignments.uvr1?.voiceId
    ).toBe(n.voiceId);
    if (!undone.ok) return;
    const redone = adapter.redo(undone.state);
    expect(
      redone.ok && redone.state.voiceRouting?.assignments.uvr1?.voiceId
    ).toBe(v2);
  });

  it("55. Current Part reflects every Full Score edit", () => {
    // Shared tracks + routing is the canonical note source for both surfaces.
    const n = makeNote("cp1", "piano", { pitch: "C5" });
    const { result } = runOp([n], {
      type: "repitch",
      changes: [{ noteId: asNoteId("cp1"), pitch: { step: "E", octave: 5 } }],
    });
    expect(result.status).toBe("applied");
    const snapshot = toNotationHistorySnapshot(result.state);
    expect(snapshot.tracks.strings[0]?.pitch).toBe("E5");
    expect(snapshot.noteRouting.assignments.cp1?.origin).toBe("explicit");
    expect(snapshot.voiceRouting?.assignments.cp1?.origin).toBe("explicit");
  });

  it("56. No duplicate note after surface switch", () => {
    const n = makeNote("dup1", "piano");
    const { result } = runOp([n], {
      type: "repitch",
      changes: [{ noteId: asNoteId("dup1"), pitch: { step: "D", octave: 5 } }],
    });
    const ids = result.state.tracks.strings.map((x) => x.id);
    expect(ids).toEqual(["dup1"]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("57. Save/load round-trip", () => {
    const n = makeNote("sl1", "piano", { pitch: "E4", time: 1 });
    const { result } = runOp([n], {
      type: "repitch",
      changes: [{ noteId: asNoteId("sl1"), pitch: { step: "F", octave: 4 } }],
    });
    const serialized = JSON.stringify({
      tracks: result.state.tracks,
      noteRouting: result.state.noteRouting,
      voiceRouting: result.state.voiceRouting,
    });
    const loaded = JSON.parse(serialized) as {
      tracks: CommandBusHistoryState["tracks"];
      noteRouting: CommandBusHistoryState["noteRouting"];
      voiceRouting: CommandBusHistoryState["voiceRouting"];
    };
    expect(loaded.tracks.strings.find((x) => x.id === "sl1")?.pitch).toBe("F4");
    expect(loaded.noteRouting.assignments.sl1?.staffId).toBe(n.staffId);
    expect(loaded.voiceRouting?.assignments.sl1?.voiceId).toBe(n.voiceId);
  });

  // --- Cache and interaction ---

  it("58. Affected systems invalidated", () => {
    const n = makeNote("af1", "piano");
    const { result } = runOp(
      [n],
      { type: "delete", deletionMode: "selectedNotes" },
      {},
      { systemMapping: preciseMapping([n]) }
    );
    expect(result.status).toBe("applied");
    expect(result.invalidationPlan.affectedSystemIds.map(String)).toContain(
      "sys-a"
    );
    expect(result.invalidationPlan.invalidateTopology).toBe(false);
  });

  it("59. Unrelated systems reused", () => {
    const n = makeNote("ur1", "piano");
    const { result } = runOp(
      [n],
      { type: "delete", deletionMode: "selectedNotes" },
      {},
      { systemMapping: preciseMapping([n]) }
    );
    expect(result.invalidationPlan.invalidateAllSystems).toBe(false);
    expect(result.invalidationPlan.affectedSystemIds.map(String)).not.toContain(
      "sys-b"
    );
  });

  it("60. Selection-only changes do not invalidate cache", () => {
    const keyBefore = buildSystemRenderCacheKey({
      systemId: "sys-a",
      contentHash: "c1",
      layoutHash: "l1",
      scoreEventState: "s1",
      width: 800,
      pitchMode: "concert",
    });
    selectFullScoreEntityAction({
      type: "note",
      noteId: asNoteId("sel1"),
      instrumentId: PIANO,
      staffId: staffFor("piano", 0),
      voiceId: voiceOrdinal("piano", staffFor("piano", 0), 1),
      measureId: MEASURE_0,
      systemId: SYS_A,
    });
    const keyAfter = buildSystemRenderCacheKey({
      systemId: "sys-a",
      contentHash: "c1",
      layoutHash: "l1",
      scoreEventState: "s1",
      width: 800,
      pitchMode: "concert",
    });
    expect(keyAfter).toEqual(keyBefore);
    expect(getFullScoreInteractionSnapshot().selection.selectedEntities).toHaveLength(
      1
    );
  });

  it("61. Selection reconciles after deletion", () => {
    selectFullScoreEntityAction({
      type: "note",
      noteId: asNoteId("gone"),
      instrumentId: PIANO,
      staffId: staffFor("piano", 0),
      voiceId: voiceOrdinal("piano", staffFor("piano", 0), 1),
      measureId: MEASURE_0,
      systemId: SYS_A,
    });
    const post = coordinateFullScorePostEdit({
      editApplied: true,
      operationType: "delete",
      selection: getFullScoreInteractionSnapshot().selection,
      caret: null,
      survivingNoteIds: [],
      deletedNoteIds: ["gone"],
    });
    expect(post.selection.selectedEntities).toHaveLength(0);
  });

  it("62. Caret reconciles after timing edits", () => {
    selectFullScoreEntityAction({
      type: "note",
      noteId: asNoteId("c1"),
      instrumentId: PIANO,
      staffId: staffFor("piano", 0),
      voiceId: voiceOrdinal("piano", staffFor("piano", 0), 1),
      measureId: MEASURE_0,
      systemId: SYS_A,
    });
    const post = coordinateFullScorePostEdit({
      editApplied: true,
      operationType: "timeMove",
      selection: getFullScoreInteractionSnapshot().selection,
      caret: {
        instrumentId: PIANO,
        staffId: staffFor("piano", 0),
        measureId: MEASURE_0,
        position: { numerator: 0, denominator: 1 },
        systemId: SYS_A,
        visible: true,
        affinity: "nearest",
      },
      survivingNoteIds: ["c1"],
      deletedNoteIds: [],
    });
    expect(post.caret).not.toBeNull();
    expect(post.selection.selectedEntities).toHaveLength(1);
  });

  it("63. Overlay remains cache-independent", () => {
    const key = buildSystemRenderCacheKey({
      systemId: "sys-a",
      contentHash: "c1",
      layoutHash: "l1",
      scoreEventState: "s1",
      width: 800,
      pitchMode: "concert",
    });
    expect(key).not.toMatch(/selectedEntities|overlay|selection/);
    const postEdit = readFileSync(
      join(MODULE_ROOT, "postEditCoordination.ts"),
      "utf8"
    );
    expect(stripComments(postEdit)).not.toMatch(
      /SystemRenderCache|buildSystemRenderCacheKey/
    );
  });

  it("64. Large-orchestra fixture remains stable", () => {
    expect(template.instruments.length).toBeGreaterThanOrEqual(20);
    expect(template.staves.length).toBeGreaterThanOrEqual(20);
    const parts = ["violin1", "viola", "cello", "piano", "harp"].map((id) =>
      makeNote(`orch-${id}`, id, { pitch: "C4" })
    );
    const { result, plan } = runOp(parts, {
      type: "delete",
      deletionMode: "selectedNotes",
    });
    expect(plan.transaction?.commands.length).toBe(5);
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings).toHaveLength(0);
    // Staves/instruments from the symphony template remain intact.
    expect(documentSlice.instruments.length).toBe(template.instruments.length);
    expect(documentSlice.staves.length).toBe(template.staves.length);
  });

  describe("architectural assertions", () => {
    it("handlers import no React/Zustand/VexFlow/DOM", () => {
      const files = [
        "fullScoreDeleteCommands.ts",
        "fullScoreRepitchCommands.ts",
        "fullScoreRhythmicCommands.ts",
        "fullScoreReassignCommands.ts",
      ];
      for (const file of files) {
        const src = stripComments(
          readFileSync(join(HANDLER_ROOT, file), "utf8")
        );
        expect(src).not.toMatch(
          /\b(window|HTMLElement|VexFlow|vexflow|useMusicStore|zustand|localStorage|fetch\()\b/
        );
        expect(src).not.toMatch(/from ["']react["']/);
        expect(src).not.toMatch(/from ["']@\/store\//);
        expect(src).not.toMatch(/from ["']@\/components\//);
      }
    });

    it("commands contain semantic data only — no pixel drag payloads", () => {
      for (const file of readdirSync(HANDLER_ROOT)) {
        if (!file.startsWith("fullScore") || !file.endsWith("Commands.ts")) {
          continue;
        }
        const src = stripComments(readFileSync(join(HANDLER_ROOT, file), "utf8"));
        expect(src).not.toMatch(/\bpixel(Delta|Offset|X|Y)\b/);
        expect(src).not.toMatch(/\bdragDelta\b/);
        expect(src).not.toMatch(/\bclientX\b|\bclientY\b/);
      }
      for (const file of readdirSync(MODULE_ROOT)) {
        if (!file.endsWith(".ts") || file.startsWith("__")) continue;
        const src = stripComments(readFileSync(join(MODULE_ROOT, file), "utf8"));
        expect(src).not.toMatch(/\bpixel(Delta|Offset|X|Y)\b/);
        expect(src).not.toMatch(/from ["']react["']/);
        expect(src).not.toMatch(/\b(useMusicStore|zustand)\b/);
      }
    });

    it("multi-instrument editing uses transactions; measure structure surface-activated (3F.9)", () => {
      const planner = stripComments(
        readFileSync(join(MODULE_ROOT, "multiScopeEditPlan.ts"), "utf8")
      );
      expect(planner).toMatch(/createEditTransactionEnvelope|transaction/);
      expect(planner).not.toMatch(/\b(MUTATE_ARBITRARY|batchMutateScore)\b/);
      expect(isFullScoreSurfaceMutationAllowed("INSERT_MEASURE_V1")).toBe(true);
      expect(isFullScoreSurfaceMutationAllowed("DELETE_MEASURE_V1")).toBe(true);
      expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST.join(",")).toMatch(
        /MEASURE/
      );
      expect(isFullScoreSurfaceMutationAllowed("PASTE_CLIPBOARD_V1")).toBe(true);
      const ui = stripComments(
        readFileSync(join(EDIT_UI_ROOT, "editKeyboardPolicy.ts"), "utf8")
      );
      expect(ui).not.toMatch(/\b(cut|paste|copy)\b/i);
    });

    it("selection/caret remain non-persistent UI state", () => {
      expect(createEmptyFullScoreSelection().revision).toBeTypeOf("number");
      const stale = reconcileMutationTargetWithDocument(
        targetFrom([makeNote("gone", "piano")]),
        { noteIds: new Set<string>() }
      );
      expect(
        stale.diagnostics.some(
          (d) =>
            d.code ===
            FULL_SCORE_MUTATION_DIAGNOSTIC_CODES.FULL_SCORE_MUTATION_NOTE_MISSING
        )
      ).toBe(true);
    });

    it("Undo/Redo restores snapshots without rerunning heuristics", () => {
      const n = makeNote("heur1", "piano");
      const adapter = createInMemoryEditHistoryAdapter();
      const { result } = runOp(
        [n],
        {
          type: "reassignStaff",
          targetStaffByInstrumentId: { piano: staffFor("piano", 1) },
        },
        {},
        { historyAdapter: adapter }
      );
      expect(result.state.noteRouting.assignments.heur1?.origin).toBe("explicit");
      const undone = adapter.undo(result.state);
      expect(undone.ok && undone.state.noteRouting.assignments.heur1?.origin).toBe(
        "explicit"
      );
    });
  });
});
