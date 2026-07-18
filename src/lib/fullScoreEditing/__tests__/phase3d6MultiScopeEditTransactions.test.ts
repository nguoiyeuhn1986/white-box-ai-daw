/**
 * Phase 3D.6 — Multi-staff / multi-instrument Full Score edit transaction tests.
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createNote, emptyTracks, type Note } from "@/types/music";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asProjectId,
  asSystemId,
  type InstrumentId,
  type StaffId,
} from "@/types/orchestralScore";
import { buildSymphonyStandardTemplate } from "@/lib/orchestralScore/templates/symphonyStandard";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import {
  emptyVoiceRoutingState,
  resolvePartVoiceCatalog,
} from "@/lib/notation/voices";
import {
  asEditRevision,
  createEditCommandContext,
  createEditCommandRegistry,
  createEmptyCommandBusHistoryState,
  createInMemoryEditHistoryAdapter,
  createSequentialEditingIdFactory,
  FULL_SCORE_SURFACE_MUTATION_ALLOWLIST,
  registerFullScoreDeleteHandlers,
  registerFullScoreRepitchHandlers,
  registerFullScoreRhythmicHandlers,
  registerFullScoreReassignHandlers,
  toNotationHistorySnapshot,
  withCommandBusHistoryFields,
  type CommandBusHistoryState,
  type EditSystemMapping,
} from "@/lib/editing/commandBus";
import {
  executeFullScoreMultiScopeEdit,
  groupFullScoreMutationTargetByInstrument,
  listSupportedFullScoreMultiEditCommandTypes,
  MULTI_EDIT_DIAGNOSTIC_CODES,
  normalizeFullScoreMutationTarget,
  planFullScoreMultiScopeEdit,
  type FullScoreMutationEntity,
  type FullScoreMutationTarget,
} from "@/lib/fullScoreEditing";

const MODULE_ROOT = join(process.cwd(), "src/lib/fullScoreEditing");

const projectId = asProjectId("phase3d6-multi");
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

function voice1(instrumentId: string, staffId: StaffId) {
  return voiceCatalog(instrumentId).voices.find(
    (v) => v.ordinal === 1 && String(v.homeStaffId) === String(staffId)
  )!.id;
}

function voice2(instrumentId: string, staffId: StaffId) {
  return voiceCatalog(instrumentId).voices.find(
    (v) => v.ordinal === 2 && String(v.homeStaffId) === String(staffId)
  )!.id;
}

function makeNote(
  id: string,
  instrument: string,
  overrides: Partial<Note> & { staffIndex?: 0 | 1 } = {}
) {
  const staffIndex = overrides.staffIndex ?? 0;
  const staffId = staffFor(instrument, staffIndex as 0 | 1);
  const voiceId = voice1(instrument, staffId);
  const note = createNote({
    id,
    pitch: overrides.pitch ?? "C4",
    duration: overrides.duration ?? 1,
    velocity: 80,
    time: overrides.time ?? 0,
    instrument,
    track: "strings",
    staffClef: staffIndex === 0 ? "treble" : "bass",
    writtenDuration: overrides.writtenDuration ?? "q",
  });
  return { note, staffId, voiceId, instrument };
}

function entityFor(
  note: Note,
  staffId: StaffId,
  voiceId: ReturnType<typeof voice1>,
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
    voiceId: ReturnType<typeof voice1>;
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
    voiceId: ReturnType<typeof voice1>;
  }>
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
  return withCommandBusHistoryFields(
    {
      ...empty,
      tracks: { ...emptyTracks(), strings: entries.map((e) => e.note) },
      noteRouting,
      voiceRouting,
    },
    asEditRevision(0)
  );
}

function makeRegistry() {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  expect(registerFullScoreDeleteHandlers(registry).ok).toBe(true);
  expect(registerFullScoreRepitchHandlers(registry).ok).toBe(true);
  expect(registerFullScoreRhythmicHandlers(registry).ok).toBe(true);
  expect(registerFullScoreReassignHandlers(registry).ok).toBe(true);
  return registry;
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

function ctx(revision = 0) {
  return createEditCommandContext({
    surface: "headless",
    currentRevision: asEditRevision(revision),
    readOnly: false,
    idFactory: createSequentialEditingIdFactory({ prefix: "m6" }),
    scoreDocument: documentSlice,
    voiceDefinitions: allVoiceDefs(),
    measures: [...MEASURES],
    measureBeats: 4,
  });
}

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

describe("Phase 3D.6 multi-instrument edit transactions", () => {
  it("1. Multi-instrument delete transaction", () => {
    const vn = makeNote("vn1", "violin1", { pitch: "A4" });
    const va = makeNote("va1", "viola", { pitch: "D4" });
    const vc = makeNote("vc1", "cello", { pitch: "C3" });
    const entries = [vn, va, vc];
    const target = targetFrom(entries);
    const state = snapshotOf(entries);
    const plan = planFullScoreMultiScopeEdit({
      mutationTarget: target,
      operation: { type: "delete", deletionMode: "selectedNotes" },
      currentRevision: asEditRevision(0),
      idFactory: createSequentialEditingIdFactory({ prefix: "d1" }),
    });
    expect(plan.diagnostics).toEqual([]);
    expect(plan.transaction?.commands).toHaveLength(3);
    const result = executeFullScoreMultiScopeEdit({
      plan,
      currentState: state,
      context: ctx(),
      registry: makeRegistry(),
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings).toHaveLength(0);
  });

  it("2. Multi-instrument repitch transaction", () => {
    const vn = makeNote("rp1", "violin1", { pitch: "A4" });
    const va = makeNote("rp2", "viola", { pitch: "D4" });
    const entries = [vn, va];
    const target = targetFrom(entries);
    const state = snapshotOf(entries);
    const plan = planFullScoreMultiScopeEdit({
      mutationTarget: target,
      operation: {
        type: "repitch",
        changes: [
          { noteId: asNoteId("rp1"), pitch: { step: "B", octave: 4 } },
          { noteId: asNoteId("rp2"), pitch: { step: "E", octave: 4 } },
        ],
      },
      currentRevision: asEditRevision(0),
      idFactory: createSequentialEditingIdFactory({ prefix: "r2" }),
    });
    const result = executeFullScoreMultiScopeEdit({
      plan,
      currentState: state,
      context: ctx(),
      registry: makeRegistry(),
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(result.status).toBe("applied");
    const pitches = result.state.tracks.strings.map((n) => n.pitch).sort();
    expect(pitches).toEqual(["B4", "E4"]);
  });

  it("3. Multi-instrument duration transaction", () => {
    const vn = makeNote("du1", "violin1");
    const va = makeNote("du2", "viola");
    const entries = [vn, va];
    const target = targetFrom(entries);
    const state = snapshotOf(entries);
    const plan = planFullScoreMultiScopeEdit({
      mutationTarget: target,
      operation: {
        type: "duration",
        duration: { base: "half", dots: 0 },
        chordPolicy: "selectedNotes",
      },
      currentRevision: asEditRevision(0),
      idFactory: createSequentialEditingIdFactory({ prefix: "du" }),
    });
    const result = executeFullScoreMultiScopeEdit({
      plan,
      currentState: state,
      context: ctx(),
      registry: makeRegistry(),
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings.every((n) => n.duration === 2)).toBe(true);
  });

  it("4. Multi-instrument time move", () => {
    const vn = makeNote("tm1", "violin1", { time: 0 });
    const va = makeNote("tm2", "viola", { time: 0 });
    const entries = [vn, va];
    const target = targetFrom(entries);
    const state = snapshotOf(entries);
    const plan = planFullScoreMultiScopeEdit({
      mutationTarget: target,
      operation: {
        type: "timeMove",
        moves: [
          {
            noteId: asNoteId("tm1"),
            measureId: MEASURE_0,
            position: { numerator: 1, denominator: 4 },
          },
          {
            noteId: asNoteId("tm2"),
            measureId: MEASURE_0,
            position: { numerator: 1, denominator: 4 },
          },
        ],
        preserveRelativeOffsets: true,
      },
      currentRevision: asEditRevision(0),
      idFactory: createSequentialEditingIdFactory({ prefix: "tm" }),
    });
    const result = executeFullScoreMultiScopeEdit({
      plan,
      currentState: state,
      context: ctx(),
      registry: makeRegistry(),
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings.every((n) => n.time === 1)).toBe(true);
  });

  it("5. Piano + strings combined selection", () => {
    const vn = makeNote("ps1", "violin1");
    const pn = makeNote("ps2", "piano", { pitch: "C5" });
    const entries = [vn, pn];
    const target = targetFrom(entries);
    expect(target.instrumentIds.map(String).sort()).toEqual(["piano", "violin1"]);
    const plan = planFullScoreMultiScopeEdit({
      mutationTarget: target,
      operation: { type: "delete", deletionMode: "selectedNotes" },
      currentRevision: asEditRevision(0),
      idFactory: createSequentialEditingIdFactory({ prefix: "ps" }),
    });
    expect(plan.groupedTargets).toHaveLength(2);
    expect(plan.transaction?.commands).toHaveLength(2);
  });

  it("6. Deterministic instrument grouping", () => {
    const cello = makeNote("g1", "cello");
    const piano = makeNote("g2", "piano");
    const viola = makeNote("g3", "viola");
    const violin = makeNote("g4", "violin1");
    const target = targetFrom([cello, piano, viola, violin]);
    const groups = groupFullScoreMutationTargetByInstrument(target);
    expect(groups.map((g) => String(g.instrumentId))).toEqual([
      "cello",
      "piano",
      "viola",
      "violin1",
    ]);
  });

  it("7. Duplicate note rejection", () => {
    const vn = makeNote("dup", "violin1");
    const entity = entityFor(
      vn.note,
      vn.staffId,
      vn.voiceId,
      asInstrumentId("violin1")
    );
    const target: FullScoreMutationTarget = {
      entities: [entity, { ...entity, instrumentId: asInstrumentId("viola") }],
      noteIds: [asNoteId("dup"), asNoteId("dup")],
      instrumentIds: [asInstrumentId("viola"), asInstrumentId("violin1")],
      staffIds: [vn.staffId],
      measureIds: [MEASURE_0],
      sourceSelectionRevision: 1,
    };
    const plan = planFullScoreMultiScopeEdit({
      mutationTarget: target,
      operation: { type: "delete", deletionMode: "selectedNotes" },
      currentRevision: asEditRevision(0),
      idFactory: createSequentialEditingIdFactory({ prefix: "dup" }),
    });
    expect(plan.transaction).toBeUndefined();
    expect(
      plan.diagnostics.some(
        (d) => d.code === MULTI_EDIT_DIAGNOSTIC_CODES.MULTI_EDIT_DUPLICATE_NOTE
      )
    ).toBe(true);
  });

  it("8. One invalid group rolls back all", () => {
    const vn = makeNote("rb1", "violin1");
    const va = makeNote("rb2", "viola");
    const entries = [vn, va];
    const target = targetFrom(entries);
    const state = snapshotOf(entries);
    const before = JSON.stringify(toNotationHistorySnapshot(state));
    const plan = planFullScoreMultiScopeEdit({
      mutationTarget: target,
      operation: {
        type: "repitch",
        changes: [
          { noteId: asNoteId("rb1"), pitch: { step: "B", octave: 4 } },
          { noteId: asNoteId("rb2"), pitch: { step: "Z" as "C", octave: 4 } },
        ],
      },
      currentRevision: asEditRevision(0),
      idFactory: createSequentialEditingIdFactory({ prefix: "rb" }),
    });
    const adapter = createInMemoryEditHistoryAdapter();
    const result = executeFullScoreMultiScopeEdit({
      plan,
      currentState: state,
      context: ctx(),
      registry: makeRegistry(),
      historyAdapter: adapter,
    });
    expect(result.status).toBe("rejected");
    expect(JSON.stringify(toNotationHistorySnapshot(result.state))).toBe(before);
    expect(adapter.getPastLength()).toBe(0);
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === MULTI_EDIT_DIAGNOSTIC_CODES.MULTI_EDIT_TRANSACTION_ROLLBACK
      )
    ).toBe(true);
  });

  it("9. One history entry", () => {
    const vn = makeNote("h1", "violin1");
    const va = makeNote("h2", "viola");
    const entries = [vn, va];
    const adapter = createInMemoryEditHistoryAdapter();
    const plan = planFullScoreMultiScopeEdit({
      mutationTarget: targetFrom(entries),
      operation: { type: "delete", deletionMode: "selectedNotes" },
      currentRevision: asEditRevision(0),
      idFactory: createSequentialEditingIdFactory({ prefix: "h" }),
    });
    const result = executeFullScoreMultiScopeEdit({
      plan,
      currentState: snapshotOf(entries),
      context: ctx(),
      registry: makeRegistry(),
      historyAdapter: adapter,
    });
    expect(result.historyEntryCreated).toBe(true);
    expect(adapter.getPastLength()).toBe(1);
    expect(adapter.getEntries()).toHaveLength(1);
  });

  it("10. One revision increment", () => {
    const vn = makeNote("rev1", "violin1");
    const va = makeNote("rev2", "viola");
    const entries = [vn, va];
    const plan = planFullScoreMultiScopeEdit({
      mutationTarget: targetFrom(entries),
      operation: { type: "delete", deletionMode: "selectedNotes" },
      currentRevision: asEditRevision(0),
      idFactory: createSequentialEditingIdFactory({ prefix: "rev" }),
    });
    const result = executeFullScoreMultiScopeEdit({
      plan,
      currentState: snapshotOf(entries),
      context: ctx(),
      registry: makeRegistry(),
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(result.revisionIncremented).toBe(true);
    expect(result.state.editRevision).toBe(asEditRevision(1));
  });

  it("11. One merged ChangeSet", () => {
    const vn = makeNote("cs1", "violin1");
    const va = makeNote("cs2", "viola");
    const entries = [vn, va];
    const plan = planFullScoreMultiScopeEdit({
      mutationTarget: targetFrom(entries),
      operation: { type: "delete", deletionMode: "selectedNotes" },
      currentRevision: asEditRevision(0),
      idFactory: createSequentialEditingIdFactory({ prefix: "cs" }),
    });
    const result = executeFullScoreMultiScopeEdit({
      plan,
      currentState: snapshotOf(entries),
      context: ctx(),
      registry: makeRegistry(),
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(result.transactionResult.changeSet.noteIds.map(String).sort()).toEqual(
      ["cs1", "cs2"]
    );
    expect(
      result.transactionResult.changeSet.instrumentIds.map(String).sort()
    ).toEqual(["viola", "violin1"]);
  });

  it("12. Precise multi-system invalidation", () => {
    const vn = makeNote("inv1", "violin1");
    const pn = makeNote("inv2", "piano");
    const entries = [vn, pn];
    const plan = planFullScoreMultiScopeEdit({
      mutationTarget: targetFrom(entries),
      operation: { type: "delete", deletionMode: "selectedNotes" },
      currentRevision: asEditRevision(0),
      idFactory: createSequentialEditingIdFactory({ prefix: "inv" }),
    });
    const mapping: EditSystemMapping = {
      reliable: true,
      measureByNoteId: {
        inv1: MEASURE_0,
        inv2: MEASURE_0,
      },
      systemsByMeasureId: {
        [String(MEASURE_0)]: [SYS_A, SYS_B],
      },
      systemsByStaffId: {
        [String(vn.staffId)]: [SYS_A],
        [String(pn.staffId)]: [SYS_B],
      },
      systemsByInstrumentId: {
        violin1: [SYS_A],
        piano: [SYS_B],
      },
      allSystemIds: [SYS_A, SYS_B],
    };
    const result = executeFullScoreMultiScopeEdit({
      plan,
      currentState: snapshotOf(entries),
      context: ctx(),
      registry: makeRegistry(),
      historyAdapter: createInMemoryEditHistoryAdapter(),
      systemMapping: mapping,
    });
    expect(result.status).toBe("applied");
    expect(result.invalidationPlan.invalidateAllSystems).toBe(false);
    expect(result.invalidationPlan.invalidateTopology).toBe(false);
    expect(result.usedConservativeInvalidationFallback).toBe(false);
    expect(result.invalidationPlan.affectedSystemIds.map(String).sort()).toEqual(
      ["sys-a", "sys-b"].sort()
    );
  });

  it("13. Conservative fallback", () => {
    const vn = makeNote("fb1", "violin1");
    const entries = [vn];
    const plan = planFullScoreMultiScopeEdit({
      mutationTarget: targetFrom(entries),
      operation: { type: "delete", deletionMode: "selectedNotes" },
      currentRevision: asEditRevision(0),
      idFactory: createSequentialEditingIdFactory({ prefix: "fb" }),
    });
    const result = executeFullScoreMultiScopeEdit({
      plan,
      currentState: snapshotOf(entries),
      context: ctx(),
      registry: makeRegistry(),
      historyAdapter: createInMemoryEditHistoryAdapter(),
      systemMapping: {
        reliable: false,
        allSystemIds: [SYS_A, SYS_B],
      },
    });
    expect(result.status).toBe("applied");
    expect(result.invalidationPlan.invalidateAllSystems).toBe(true);
    expect(result.usedConservativeInvalidationFallback).toBe(true);
    expect(
      result.multiEditDiagnostics.some(
        (d) =>
          d.code === MULTI_EDIT_DIAGNOSTIC_CODES.MULTI_EDIT_INVALIDATION_FALLBACK
      )
    ).toBe(true);
  });

  it("14. Staff reassignment grouped by instrument", () => {
    const pn = makeNote("st1", "piano", { staffIndex: 0 });
    const entries = [pn];
    const target = targetFrom(entries);
    const lower = staffFor("piano", 1);
    const plan = planFullScoreMultiScopeEdit({
      mutationTarget: target,
      operation: {
        type: "reassignStaff",
        targetStaffByInstrumentId: { piano: lower },
      },
      currentRevision: asEditRevision(0),
      idFactory: createSequentialEditingIdFactory({ prefix: "st" }),
    });
    expect(plan.transaction?.commands).toHaveLength(1);
    expect(plan.transaction?.commands[0]?.type).toBe(
      "REASSIGN_FULL_SCORE_NOTES_TO_STAFF_V1"
    );
    const result = executeFullScoreMultiScopeEdit({
      plan,
      currentState: snapshotOf(entries),
      context: ctx(),
      registry: makeRegistry(),
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(result.status).toBe("applied");
    expect(result.state.noteRouting.assignments.st1?.staffId).toBe(lower);
  });

  it("15. Voice reassignment with instrument-specific voice IDs", () => {
    const pn = makeNote("vo1", "piano");
    const vn = makeNote("vo2", "violin1");
    const entries = [pn, vn];
    const pianoV2 = voice2("piano", pn.staffId);
    const violinV2 = voice2("violin1", vn.staffId);
    expect(String(pianoV2)).not.toBe(String(violinV2));
    const plan = planFullScoreMultiScopeEdit({
      mutationTarget: targetFrom(entries),
      operation: {
        type: "reassignVoice",
        targetVoiceByInstrumentId: {
          piano: pianoV2,
          violin1: violinV2,
        },
      },
      currentRevision: asEditRevision(0),
      idFactory: createSequentialEditingIdFactory({ prefix: "vo" }),
    });
    expect(plan.transaction?.commands).toHaveLength(2);
    const result = executeFullScoreMultiScopeEdit({
      plan,
      currentState: snapshotOf(entries),
      context: ctx(),
      registry: makeRegistry(),
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(result.status).toBe("applied");
    expect(result.state.voiceRouting?.assignments.vo1?.voiceId).toBe(pianoV2);
    expect(result.state.voiceRouting?.assignments.vo2?.voiceId).toBe(violinV2);
  });

  it("16. Ambiguous mapping rejection", () => {
    const pn = makeNote("am1", "piano");
    const hp = makeNote("am2", "harp");
    const shared = staffFor("piano", 1);
    const plan = planFullScoreMultiScopeEdit({
      mutationTarget: targetFrom([pn, hp]),
      operation: {
        type: "reassignStaff",
        targetStaffByInstrumentId: {
          piano: shared,
          harp: shared,
        },
      },
      currentRevision: asEditRevision(0),
      idFactory: createSequentialEditingIdFactory({ prefix: "am" }),
    });
    expect(plan.transaction).toBeUndefined();
    expect(
      plan.diagnostics.some(
        (d) =>
          d.code ===
          MULTI_EDIT_DIAGNOSTIC_CODES.MULTI_EDIT_TARGET_MAPPING_AMBIGUOUS
      )
    ).toBe(true);
  });

  it("17. Stale selection rejection", () => {
    const vn = makeNote("ss1", "violin1");
    const plan = planFullScoreMultiScopeEdit({
      mutationTarget: targetFrom([vn], 1),
      operation: { type: "delete", deletionMode: "selectedNotes" },
      currentRevision: asEditRevision(0),
      currentSelectionRevision: 9,
      idFactory: createSequentialEditingIdFactory({ prefix: "ss" }),
    });
    expect(plan.transaction).toBeUndefined();
    expect(
      plan.diagnostics.some(
        (d) => d.code === MULTI_EDIT_DIAGNOSTIC_CODES.MULTI_EDIT_STALE_SELECTION
      )
    ).toBe(true);
  });

  it("18. Undo restores all instruments atomically", () => {
    const vn = makeNote("un1", "violin1", { pitch: "A4" });
    const va = makeNote("un2", "viola", { pitch: "D4" });
    const entries = [vn, va];
    const before = snapshotOf(entries);
    const adapter = createInMemoryEditHistoryAdapter();
    const plan = planFullScoreMultiScopeEdit({
      mutationTarget: targetFrom(entries),
      operation: { type: "delete", deletionMode: "selectedNotes" },
      currentRevision: asEditRevision(0),
      idFactory: createSequentialEditingIdFactory({ prefix: "un" }),
    });
    const applied = executeFullScoreMultiScopeEdit({
      plan,
      currentState: before,
      context: ctx(),
      registry: makeRegistry(),
      historyAdapter: adapter,
    });
    expect(applied.status).toBe("applied");
    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(undone.state.tracks.strings.map((n) => n.id).sort()).toEqual([
      "un1",
      "un2",
    ]);
  });

  it("19. Redo restores all instruments atomically", () => {
    const vn = makeNote("rd1", "violin1");
    const va = makeNote("rd2", "viola");
    const entries = [vn, va];
    const adapter = createInMemoryEditHistoryAdapter();
    const plan = planFullScoreMultiScopeEdit({
      mutationTarget: targetFrom(entries),
      operation: { type: "delete", deletionMode: "selectedNotes" },
      currentRevision: asEditRevision(0),
      idFactory: createSequentialEditingIdFactory({ prefix: "rd" }),
    });
    const applied = executeFullScoreMultiScopeEdit({
      plan,
      currentState: snapshotOf(entries),
      context: ctx(),
      registry: makeRegistry(),
      historyAdapter: adapter,
    });
    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(redone.state.tracks.strings).toHaveLength(0);
  });

  it("20. No generic arbitrary-state mutation handler", () => {
    expect(listSupportedFullScoreMultiEditCommandTypes()).toEqual([
      "DELETE_FULL_SCORE_NOTES_V1",
      "REPITCH_FULL_SCORE_NOTES_V1",
      "SET_FULL_SCORE_NOTE_DURATION_V1",
      "MOVE_FULL_SCORE_NOTES_IN_TIME_V1",
      "REASSIGN_FULL_SCORE_NOTES_TO_STAFF_V1",
      "REASSIGN_FULL_SCORE_NOTES_TO_VOICE_V1",
    ]);
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST).toEqual([
      "INSERT_FULL_SCORE_NOTE_V1",
      "INSERT_FULL_SCORE_CHORD_V1",
      "DELETE_FULL_SCORE_NOTES_V1",
      "REPITCH_FULL_SCORE_NOTES_V1",
      "SET_FULL_SCORE_NOTE_DURATION_V1",
      "MOVE_FULL_SCORE_NOTES_IN_TIME_V1",
      "REASSIGN_FULL_SCORE_NOTES_TO_STAFF_V1",
      "REASSIGN_FULL_SCORE_NOTES_TO_VOICE_V1",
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
    for (const file of readdirSync(MODULE_ROOT)) {
      if (!file.endsWith(".ts") || file.startsWith("__")) continue;
      const src = stripComments(
        readFileSync(join(MODULE_ROOT, file), "utf8")
      );
      expect(src).not.toMatch(
        /\b(MUTATE_ARBITRARY|ARBITRARY_SCORE_MUTATION|batchMutateScore)\b/
      );
      expect(src).not.toMatch(/from ["']react["']/);
      expect(src).not.toMatch(/\b(useMusicStore|zustand)\b/);
    }
  });
});
