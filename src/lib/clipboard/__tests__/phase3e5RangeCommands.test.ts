/**
 * Phase 3E.5 — Range delete, duplicate, and transpose command tests.
 */
import { describe, expect, it } from "vitest";
import { createNote, emptyTracks, type Note } from "@/types/music";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asProjectId,
  asSystemId,
  type StaffId,
} from "@/types/orchestralScore";
import { buildSymphonyStandardTemplate } from "@/lib/orchestralScore/templates/symphonyStandard";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import {
  emptyVoiceRoutingState,
  resolvePartVoiceCatalog,
} from "@/lib/notation/voices";
import { asTieRelationId, emptyTieRelationState } from "@/types/notationTie";
import {
  asGlissandoId,
  emptyPerformanceMarkState,
} from "@/types/performanceMarks";
import { zeroOffset } from "@/lib/orchestralScore/position/rational";
import {
  asEditRevision,
  createEmptyCommandBusHistoryState,
  createInMemoryEditHistoryAdapter,
  createSequentialEditingIdFactory,
  withCommandBusHistoryFields,
  type CommandBusHistoryState,
  type EditSystemMapping,
} from "@/lib/editing/commandBus";
import { deriveFullScoreMultiEditInvalidation } from "@/lib/fullScoreEditing/multiEditInvalidation";
import {
  DELETE_RANGE_V1,
  DUPLICATE_RANGE_V1,
  executeDeleteRangeV1,
  executeDuplicateRangeV1,
  executeTransposeRangeV1,
  type ClipboardPasteContext,
  type ClipboardPasteDestination,
  type NormalizedMutationSelection,
} from "@/lib/clipboard";

const projectId = asProjectId("phase3e5-range");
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

function allVoiceDefs(...instrumentIds: string[]) {
  return instrumentIds.flatMap((id) => voiceCatalog(id).voices);
}

function emptyState(revision = 0): CommandBusHistoryState {
  return withCommandBusHistoryFields(
    {
      ...createEmptyCommandBusHistoryState(asEditRevision(revision)),
      tracks: emptyTracks(),
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
      ties: emptyTieRelationState(),
      performanceMarks: emptyPerformanceMarkState(),
    },
    asEditRevision(revision)
  );
}

function makeLiveNote(
  id: string,
  instrument: string,
  overrides: Partial<Note> & { staffIndex?: 0 | 1; measureId?: typeof MEASURE_0 } = {}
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
  return {
    note,
    staffId,
    voiceId,
    instrument,
    measureId: overrides.measureId ?? MEASURE_0,
  };
}

function stateWithNotes(
  entries: Array<ReturnType<typeof makeLiveNote>>,
  revision = 0,
  extras: Partial<CommandBusHistoryState> = {}
): CommandBusHistoryState {
  const empty = emptyState(revision);
  const noteRouting = emptyNoteRoutingState();
  const voiceRouting = emptyVoiceRoutingState();
  for (const e of entries) {
    noteRouting.assignments[e.note.id] = {
      noteId: asNoteId(e.note.id),
      staffId: e.staffId,
      origin: "explicit",
    };
    voiceRouting.assignments[e.note.id] = {
      noteId: asNoteId(e.note.id),
      voiceId: e.voiceId,
      origin: "explicit",
    };
  }
  return withCommandBusHistoryFields(
    {
      ...empty,
      tracks: { ...emptyTracks(), strings: entries.map((e) => e.note) },
      noteRouting,
      voiceRouting,
      ...extras,
    },
    asEditRevision(revision)
  );
}

function selectionFrom(
  entries: Array<ReturnType<typeof makeLiveNote>>,
  range?: NormalizedMutationSelection["range"]
): NormalizedMutationSelection {
  const entities = entries.map((e) => ({
    noteId: asNoteId(e.note.id),
    instrumentId: asInstrumentId(e.instrument),
    staffId: e.staffId,
    voiceId: e.voiceId,
    measureId: e.measureId,
  }));
  const noteIds = entities.map((e) => e.noteId);
  const instrumentIds = [
    ...new Set(entities.map((e) => String(e.instrumentId))),
  ].map((id) => asInstrumentId(id));
  const staffIds = [
    ...new Set(entities.map((e) => String(e.staffId))),
  ].map((id) => id as StaffId);
  const measureIds = [
    ...new Set(entities.map((e) => String(e.measureId))),
  ].map((id) => asMeasureId(id));
  return {
    entities,
    noteIds,
    instrumentIds,
    staffIds,
    measureIds,
    range,
  };
}

function pasteContextFor(
  instruments: string[],
  idFactory = createSequentialEditingIdFactory({ prefix: "p5" })
): ClipboardPasteContext {
  const staffIdsByInstrument: Record<string, StaffId[]> = {};
  const staffOrderByInstrument: Record<string, StaffId[]> = {};
  for (const inst of instruments) {
    const upper = staffFor(inst, 0);
    const lower = findStaffForLegacyInstrument(documentSlice, inst, 1);
    const order = lower ? [upper, lower] : [upper];
    staffIdsByInstrument[inst] = order;
    staffOrderByInstrument[inst] = order;
  }
  const primary = instruments[0]!;
  return {
    measures: MEASURES,
    measureBeats: 4,
    editableInstrumentIds: instruments,
    visibleInstrumentIds: instruments,
    staffIdsByInstrument,
    destinationStaffOrder: staffOrderByInstrument[primary]!,
    destinationInstrumentOrder: instruments.map((i) => asInstrumentId(i)),
    staffOrderByInstrument,
    voiceDefinitions: allVoiceDefs(...instruments),
    idFactory,
  };
}

function dest(
  instrument: string,
  overrides: Partial<ClipboardPasteDestination> = {}
): ClipboardPasteDestination {
  const staffId = staffFor(instrument, 0);
  return {
    instrumentId: asInstrumentId(instrument),
    staffId,
    measureId: MEASURE_1,
    position: zeroOffset(),
    voiceId: voice1(instrument, staffId),
    ...overrides,
  };
}

function mappingFromChangeSet(changeSet: {
  noteIds: readonly { toString(): string }[];
  staffIds: readonly { toString(): string }[];
  instrumentIds: readonly { toString(): string }[];
}): EditSystemMapping {
  return {
    reliable: true,
    allSystemIds: [SYS_A, SYS_B],
    measureByNoteId: Object.fromEntries(
      changeSet.noteIds.map((id) => [String(id), MEASURE_0])
    ),
    systemsByMeasureId: {
      [String(MEASURE_0)]: [SYS_A],
      [String(MEASURE_1)]: [SYS_B],
    },
    systemsByStaffId: Object.fromEntries(
      changeSet.staffIds.map((id) => [String(id), [SYS_A]])
    ),
    systemsByInstrumentId: Object.fromEntries(
      changeSet.instrumentIds.map((id) => [String(id), [SYS_A]])
    ),
  };
}

function findNote(state: CommandBusHistoryState, id: string): Note | undefined {
  return state.tracks.strings.find((n) => n.id === id);
}

describe("Phase 3E.5 range delete / duplicate / transpose", () => {
  it("1. Delete single-staff range", () => {
    const a = makeLiveNote("d1", "violin1", { pitch: "A4" });
    const keep = makeLiveNote("keep1", "violin1", { pitch: "B4", time: 2 });
    const state = stateWithNotes([a, keep]);
    const result = executeDeleteRangeV1({
      state,
      payload: { selection: selectionFrom([a]) },
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(result.status).toBe("applied");
    expect(result.command.type).toBe(DELETE_RANGE_V1);
    expect(findNote(result.state, "d1")).toBeUndefined();
    expect(findNote(result.state, "keep1")).toBeDefined();
  });

  it("2. Delete multi-staff range", () => {
    const upper = makeLiveNote("pu", "piano", { pitch: "C5", staffIndex: 0 });
    const lower = makeLiveNote("pl", "piano", {
      pitch: "C3",
      staffIndex: 1,
      time: 0,
    });
    const state = stateWithNotes([upper, lower]);
    const result = executeDeleteRangeV1({
      state,
      payload: { selection: selectionFrom([upper, lower]) },
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings).toHaveLength(0);
  });

  it("3. Delete multi-instrument range", () => {
    const vn = makeLiveNote("vn", "violin1", { pitch: "A4" });
    const vc = makeLiveNote("vc", "cello", { pitch: "C3" });
    const state = stateWithNotes([vn, vc]);
    const result = executeDeleteRangeV1({
      state,
      payload: { selection: selectionFrom([vn, vc]) },
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings).toHaveLength(0);
  });

  it("4. Range delete does not collapse time", () => {
    const early = makeLiveNote("early", "violin1", { pitch: "A4", time: 0 });
    const late = makeLiveNote("late", "violin1", { pitch: "B4", time: 3 });
    const state = stateWithNotes([early, late]);
    const result = executeDeleteRangeV1({
      state,
      payload: { selection: selectionFrom([early]) },
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(result.status).toBe("applied");
    expect(findNote(result.state, "late")?.time).toBe(3);
  });

  it("5. Duplicate one measure range", () => {
    const a = makeLiveNote("src", "violin1", { pitch: "G4" });
    const state = stateWithNotes([a]);
    const result = executeDuplicateRangeV1({
      state,
      payload: {
        selection: selectionFrom([a]),
        destination: dest("violin1"),
      },
      pasteContext: pasteContextFor(["violin1"]),
      scoreDocument: documentSlice,
      voiceDefinitions: allVoiceDefs("violin1"),
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(result.status).toBe("applied");
    expect(result.command.type).toBe(DUPLICATE_RANGE_V1);
    expect(findNote(result.state, "src")).toBeDefined();
    expect(result.generatedNoteIds).toHaveLength(1);
    expect(result.generatedNoteIds[0]).not.toBe(asNoteId("src"));
    expect(result.state.tracks.strings).toHaveLength(2);
  });

  it("6. Duplicate Piano paired-staff range", () => {
    const upper = makeLiveNote("pu", "piano", { pitch: "E5", staffIndex: 0 });
    const lower = makeLiveNote("pl", "piano", { pitch: "E3", staffIndex: 1 });
    const state = stateWithNotes([upper, lower]);
    const result = executeDuplicateRangeV1({
      state,
      payload: {
        selection: selectionFrom([upper, lower]),
        destination: dest("piano"),
        options: { staffMapping: "relative" },
      },
      pasteContext: pasteContextFor(["piano"]),
      scoreDocument: documentSlice,
      voiceDefinitions: allVoiceDefs("piano"),
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(result.status).toBe("applied");
    expect(result.generatedNoteIds).toHaveLength(2);
    expect(result.state.tracks.strings).toHaveLength(4);
    expect(findNote(result.state, "pu")).toBeDefined();
    expect(findNote(result.state, "pl")).toBeDefined();
  });

  it("7. Duplicate multi-instrument range", () => {
    const vn = makeLiveNote("vn", "violin1", { pitch: "A4" });
    const va = makeLiveNote("va", "viola", { pitch: "D4" });
    const state = stateWithNotes([vn, va]);
    const result = executeDuplicateRangeV1({
      state,
      payload: {
        selection: selectionFrom([vn, va]),
        destination: dest("violin1"),
        options: {
          instrumentMapping: "relativeOrder",
          staffMapping: "relative",
        },
      },
      pasteContext: pasteContextFor(["violin1", "viola"]),
      scoreDocument: documentSlice,
      voiceDefinitions: allVoiceDefs("violin1", "viola"),
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(result.status).toBe("applied");
    expect(result.generatedNoteIds).toHaveLength(2);
    expect(result.state.tracks.strings).toHaveLength(4);
  });

  it("8. Duplicate overflow rejection", () => {
    const a = makeLiveNote("ov", "violin1", { pitch: "A4", duration: 4 });
    const state = stateWithNotes([a]);
    // Destination at end of last measure leaves no room for a whole-note duration.
    const result = executeDuplicateRangeV1({
      state,
      payload: {
        selection: selectionFrom([a]),
        destination: dest("violin1", {
          measureId: MEASURE_1,
          position: { numerator: 3, denominator: 4 },
        }),
      },
      pasteContext: pasteContextFor(["violin1"]),
      scoreDocument: documentSlice,
      voiceDefinitions: allVoiceDefs("violin1"),
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(result.status).toBe("rejected");
    expect(result.historyEntryCreated).toBe(false);
    expect(result.state.tracks.strings).toHaveLength(1);
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === "RANGE_DUPLICATE_OVERFLOW" ||
          String(d.code).includes("OVERFLOW")
      )
    ).toBe(true);
  });

  it("9. Chromatic transpose up/down", () => {
    const a = makeLiveNote("c1", "violin1", { pitch: "C4" });
    const state = stateWithNotes([a]);
    const up = executeTransposeRangeV1({
      state,
      payload: {
        selection: selectionFrom([a]),
        interval: { type: "chromatic", semitones: 2 },
        preserveSpellingPolicy: "chromatic",
      },
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
      scoreDocument: documentSlice,
      voiceDefinitions: allVoiceDefs("violin1"),
    });
    expect(up.status).toBe("applied");
    expect(findNote(up.state, "c1")?.pitch).toBe("D4");

    const down = executeTransposeRangeV1({
      state: up.state,
      payload: {
        selection: selectionFrom([a]),
        interval: { type: "chromatic", semitones: -2 },
        preserveSpellingPolicy: "chromatic",
      },
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
      scoreDocument: documentSlice,
      voiceDefinitions: allVoiceDefs("violin1"),
    });
    expect(down.status).toBe("applied");
    expect(findNote(down.state, "c1")?.pitch).toBe("C4");
  });

  it("10. Diatonic transpose up/down", () => {
    const a = makeLiveNote("dia", "violin1", { pitch: "C4" });
    const state = stateWithNotes([a]);
    const up = executeTransposeRangeV1({
      state,
      payload: {
        selection: selectionFrom([a]),
        interval: { type: "diatonic", steps: 1, direction: "up" },
        preserveSpellingPolicy: "bestEffort",
      },
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
      scoreDocument: documentSlice,
      voiceDefinitions: allVoiceDefs("violin1"),
    });
    expect(up.status).toBe("applied");
    expect(findNote(up.state, "dia")?.pitch).toBe("D4");

    const down = executeTransposeRangeV1({
      state: up.state,
      payload: {
        selection: selectionFrom([a]),
        interval: { type: "diatonic", steps: 1, direction: "down" },
        preserveSpellingPolicy: "bestEffort",
      },
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
      scoreDocument: documentSlice,
      voiceDefinitions: allVoiceDefs("violin1"),
    });
    expect(down.status).toBe("applied");
    expect(findNote(down.state, "dia")?.pitch).toBe("C4");
  });

  it("11. Staff/voice/onset/duration unchanged", () => {
    const a = makeLiveNote("meta", "piano", {
      pitch: "E4",
      time: 1,
      duration: 2,
      staffIndex: 0,
    });
    const state = stateWithNotes([a]);
    const beforeStaff = state.noteRouting.assignments.meta?.staffId;
    const beforeVoice = state.voiceRouting!.assignments.meta?.voiceId;
    const result = executeTransposeRangeV1({
      state,
      payload: {
        selection: selectionFrom([a]),
        interval: { type: "chromatic", semitones: 1 },
        preserveSpellingPolicy: "chromatic",
      },
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
      scoreDocument: documentSlice,
      voiceDefinitions: allVoiceDefs("piano"),
    });
    expect(result.status).toBe("applied");
    const note = findNote(result.state, "meta")!;
    expect(note.time).toBe(1);
    expect(note.duration).toBe(2);
    expect(note.instrument).toBe("piano");
    expect(result.state.noteRouting.assignments.meta?.staffId).toBe(beforeStaff);
    expect(result.state.voiceRouting!.assignments.meta?.voiceId).toBe(beforeVoice);
  });

  it("12. Tie conflict rejection", () => {
    const a = makeLiveNote("t1", "violin1", { pitch: "C4", time: 0 });
    const b = makeLiveNote("t2", "violin1", { pitch: "C4", time: 1 });
    const state = stateWithNotes([a, b], 0, {
      ties: {
        ties: {
          [String(asTieRelationId("tie-1"))]: {
            relation: "tie",
            id: asTieRelationId("tie-1"),
            instrumentId: asInstrumentId("violin1"),
            voiceId: a.voiceId,
            fromNoteId: asNoteId("t1"),
            toNoteId: asNoteId("t2"),
            placement: "auto",
            origin: "explicit",
          },
        },
      },
    });
    const result = executeTransposeRangeV1({
      state,
      payload: {
        selection: selectionFrom([a]),
        interval: { type: "chromatic", semitones: 2 },
        preserveSpellingPolicy: "chromatic",
      },
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
      scoreDocument: documentSlice,
      voiceDefinitions: allVoiceDefs("violin1"),
    });
    expect(result.status).toBe("rejected");
    expect(findNote(result.state, "t1")?.pitch).toBe("C4");
    expect(result.historyEntryCreated).toBe(false);
  });

  it("13. Glissando revalidation", () => {
    const a = makeLiveNote("g1", "violin1", { pitch: "C4", time: 0 });
    const b = makeLiveNote("g2", "violin1", { pitch: "E4", time: 2 });
    const state = stateWithNotes([a, b], 0, {
      performanceMarks: {
        ...emptyPerformanceMarkState(),
        glissandos: {
          [String(asGlissandoId("gl-1"))]: {
            mark: "glissando",
            id: asGlissandoId("gl-1"),
            instrumentId: asInstrumentId("violin1"),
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
    // Transposing both endpoints keeps pitch difference → apply.
    const ok = executeTransposeRangeV1({
      state,
      payload: {
        selection: selectionFrom([a, b]),
        interval: { type: "chromatic", semitones: 2 },
        preserveSpellingPolicy: "chromatic",
      },
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
      scoreDocument: documentSlice,
      voiceDefinitions: allVoiceDefs("violin1"),
    });
    expect(ok.status).toBe("applied");
    expect(findNote(ok.state, "g1")?.pitch).toBe("D4");
    expect(findNote(ok.state, "g2")?.pitch).toBe("F#4");

    // Transposing only the start into the end pitch → same-pitch glissando reject.
    const conflict = executeTransposeRangeV1({
      state,
      payload: {
        selection: selectionFrom([a]),
        interval: { type: "chromatic", semitones: 4 },
        preserveSpellingPolicy: "chromatic",
      },
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
      scoreDocument: documentSlice,
      voiceDefinitions: allVoiceDefs("violin1"),
    });
    expect(conflict.status).toBe("rejected");
    expect(findNote(conflict.state, "g1")?.pitch).toBe("C4");
  });

  it("14. Unpitched transpose rejection", () => {
    const piano = makeLiveNote("p1", "piano", { pitch: "C4" });
    const sel = selectionFrom([piano]);
    sel.entities = [
      {
        ...sel.entities[0]!,
        instrumentId: asInstrumentId("snareDrum"),
      },
    ];
    sel.instrumentIds = [asInstrumentId("snareDrum")];
    const result = executeTransposeRangeV1({
      state: stateWithNotes([piano]),
      payload: {
        selection: sel,
        interval: { type: "chromatic", semitones: 1 },
        preserveSpellingPolicy: "chromatic",
      },
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
      scoreDocument: documentSlice,
      voiceDefinitions: allVoiceDefs("piano"),
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) => d.code === "RANGE_UNPITCHED_TRANSPOSE_REJECTED"
      )
    ).toBe(true);
  });

  it("15. Multi-instrument atomic rollback", () => {
    const vn = makeLiveNote("mvn", "violin1", { pitch: "A4" });
    const va = makeLiveNote("mva", "viola", { pitch: "D4" });
    const state = stateWithNotes([vn, va]);
    // Corrupt viola note id in selection so one group is invalid.
    const sel = selectionFrom([vn, va]);
    sel.entities = sel.entities.map((e) =>
      String(e.noteId) === "mva"
        ? { ...e, noteId: asNoteId("missing-viola") }
        : e
    );
    sel.noteIds = sel.entities.map((e) => e.noteId);

    const result = executeTransposeRangeV1({
      state,
      payload: {
        selection: sel,
        interval: { type: "chromatic", semitones: 1 },
        preserveSpellingPolicy: "chromatic",
      },
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
      scoreDocument: documentSlice,
      voiceDefinitions: allVoiceDefs("violin1", "viola"),
    });
    expect(result.status).toBe("rejected");
    expect(findNote(result.state, "mvn")?.pitch).toBe("A4");
    expect(findNote(result.state, "mva")?.pitch).toBe("D4");
    expect(result.historyEntryCreated).toBe(false);
    expect(result.revisionIncremented).toBe(false);
  });

  it("16. One history entry", () => {
    const a = makeLiveNote("h1", "violin1", { pitch: "C4" });
    const adapter = createInMemoryEditHistoryAdapter();
    const result = executeDeleteRangeV1({
      state: stateWithNotes([a]),
      payload: { selection: selectionFrom([a]) },
      measures: MEASURES,
      historyAdapter: adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.historyEntryCreated).toBe(true);
    const undone = adapter.undo(result.state);
    expect(undone.ok).toBe(true);
    if (undone.ok) {
      expect(findNote(undone.state, "h1")).toBeDefined();
      // Second undo has nothing left — proves a single history entry.
      const second = adapter.undo(undone.state);
      expect(second.ok).toBe(false);
    }
  });

  it("17. One revision", () => {
    const a = makeLiveNote("r1", "violin1", { pitch: "C4" });
    const result = executeTransposeRangeV1({
      state: stateWithNotes([a], 4),
      payload: {
        selection: selectionFrom([a]),
        interval: { type: "chromatic", semitones: 1 },
        preserveSpellingPolicy: "chromatic",
      },
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
      scoreDocument: documentSlice,
      voiceDefinitions: allVoiceDefs("violin1"),
    });
    expect(result.status).toBe("applied");
    expect(result.revisionIncremented).toBe(true);
    expect(Number(result.state.editRevision)).toBe(5);
  });

  it("18. Correct invalidation", () => {
    const a = makeLiveNote("inv", "violin1", { pitch: "C4" });
    const result = executeDeleteRangeV1({
      state: stateWithNotes([a]),
      payload: { selection: selectionFrom([a]) },
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
      systemMapping: mappingFromChangeSet({
        noteIds: [asNoteId("inv")],
        staffIds: [staffFor("violin1")],
        instrumentIds: [asInstrumentId("violin1")],
      }),
    });
    expect(result.status).toBe("applied");
    const inv = deriveFullScoreMultiEditInvalidation({
      changeSet: result.changeSet,
      systemMapping: mappingFromChangeSet(result.changeSet),
    });
    expect(inv.plan.invalidateAllSystems).toBe(false);
    expect(inv.plan.affectedSystemIds).toContain(SYS_A);
    expect(inv.plan.affectedSystemIds).not.toContain(SYS_B);
  });

  it("19. Undo/Redo exact restoration", () => {
    const a = makeLiveNote("ur", "violin1", { pitch: "C4" });
    const adapter = createInMemoryEditHistoryAdapter();
    const applied = executeTransposeRangeV1({
      state: stateWithNotes([a]),
      payload: {
        selection: selectionFrom([a]),
        interval: { type: "chromatic", semitones: 2 },
        preserveSpellingPolicy: "chromatic",
      },
      measures: MEASURES,
      historyAdapter: adapter,
      scoreDocument: documentSlice,
      voiceDefinitions: allVoiceDefs("violin1"),
    });
    expect(applied.status).toBe("applied");
    expect(findNote(applied.state, "ur")?.pitch).toBe("D4");

    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (undone.ok) {
      expect(findNote(undone.state, "ur")?.pitch).toBe("C4");
      const redone = adapter.redo(undone.state);
      expect(redone.ok).toBe(true);
      if (redone.ok) {
        expect(findNote(redone.state, "ur")?.pitch).toBe("D4");
        expect(findNote(redone.state, "ur")?.id).toBe("ur");
      }
    }
  });

  it("20. Source IDs preserved for transpose and replaced for duplicate", () => {
    const a = makeLiveNote("id1", "violin1", { pitch: "C4" });
    const state = stateWithNotes([a]);

    const transposed = executeTransposeRangeV1({
      state,
      payload: {
        selection: selectionFrom([a]),
        interval: { type: "chromatic", semitones: 1 },
        preserveSpellingPolicy: "chromatic",
      },
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
      scoreDocument: documentSlice,
      voiceDefinitions: allVoiceDefs("violin1"),
    });
    expect(transposed.status).toBe("applied");
    expect(transposed.transposedNoteIds).toEqual([asNoteId("id1")]);
    expect(findNote(transposed.state, "id1")).toBeDefined();

    const duplicated = executeDuplicateRangeV1({
      state,
      payload: {
        selection: selectionFrom([a]),
        destination: dest("violin1"),
      },
      pasteContext: pasteContextFor(["violin1"]),
      scoreDocument: documentSlice,
      voiceDefinitions: allVoiceDefs("violin1"),
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(duplicated.status).toBe("applied");
    expect(duplicated.sourceNoteIds).toEqual([asNoteId("id1")]);
    expect(duplicated.generatedNoteIds).toHaveLength(1);
    expect(duplicated.generatedNoteIds[0]).not.toBe(asNoteId("id1"));
    expect(findNote(duplicated.state, "id1")).toBeDefined();
  });
});
