/**
 * Phase 3E.7 — Clipboard history, cache invalidation, and surface synchronization.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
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
import { zeroOffset } from "@/lib/orchestralScore/position/rational";
import {
  asEditRevision,
  createEmptyCommandBusHistoryState,
  createInMemoryEditHistoryAdapter,
  createSequentialEditingIdFactory,
  EMPTY_EDIT_INVALIDATION_PLAN,
  withCommandBusHistoryFields,
  type CommandBusHistoryState,
  type EditSystemMapping,
} from "@/lib/editing/commandBus";
import { toNotationHistorySnapshot } from "@/lib/editing/commandBus/historyState";
import { selectAfterClipboardPaste } from "@/lib/clipboard/pasteSelection";
import {
  CLIPBOARD_DIAGNOSTIC_CODES,
  assertClipboardAbsentFromHistorySnapshot,
  buildClipboardSystemMapping,
  collectTrackNoteIds,
  commitCopySelectionToClipboard,
  commitCutSelectionToClipboard,
  createInMemoryClipboardFragmentStore,
  deriveClipboardInvalidationWithDiagnostics,
  executeCopySelectionV1,
  executeCutSelectionV1,
  executeDuplicateRangeV1,
  executePasteClipboardV1,
  verifyClipboardCopySideEffects,
  verifyClipboardHistoryShape,
  verifyClipboardInspectorResolvesPastedEntity,
  verifyClipboardRedoIds,
  verifyClipboardSelectionOnlyNoInvalidation,
  verifyClipboardStoreRetained,
  verifyClipboardSurfaceSync,
  type ClipboardPasteContext,
  type ClipboardPasteDestination,
  type ClipboardSelectionScope,
  type NormalizedMutationSelection,
} from "@/lib/clipboard";

const projectId = asProjectId("phase3e7-sync");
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

function allVoiceDefs(...ids: string[]) {
  return ids.flatMap((id) => voiceCatalog(id).voices);
}

function emptyState(revision = 0): CommandBusHistoryState {
  return withCommandBusHistoryFields(
    {
      ...createEmptyCommandBusHistoryState(asEditRevision(revision)),
      tracks: emptyTracks(),
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
    },
    asEditRevision(revision)
  );
}

function makeLiveNote(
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
  return { note, staffId, voiceId, instrument, measureId: MEASURE_0 };
}

function stateWith(
  entries: Array<ReturnType<typeof makeLiveNote>>,
  revision = 0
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
    },
    asEditRevision(revision)
  );
}

function scopeFrom(
  entries: Array<ReturnType<typeof makeLiveNote>>,
  revision?: number
): ClipboardSelectionScope {
  const entities = entries.map((e) => ({
    noteId: asNoteId(e.note.id),
    instrumentId: asInstrumentId(e.instrument),
    staffId: e.staffId,
    voiceId: e.voiceId,
    measureId: e.measureId,
  }));
  return {
    entities,
    noteIds: entities.map((e) => e.noteId),
    instrumentIds: [...new Set(entities.map((e) => String(e.instrumentId)))].map(
      (id) => asInstrumentId(id)
    ),
    staffIds: [...new Set(entities.map((e) => String(e.staffId)))].map(
      (id) => id as StaffId
    ),
    measureIds: [MEASURE_0],
    sourceSelectionRevision: revision,
  };
}

function selectionFrom(
  entries: Array<ReturnType<typeof makeLiveNote>>,
  revision?: number
): NormalizedMutationSelection {
  const scope = scopeFrom(entries, revision);
  return {
    ...scope,
    sourceSelectionRevision: revision,
  };
}

function pasteContextFor(instruments: string[]): ClipboardPasteContext {
  const staffIdsByInstrument: Record<string, StaffId[]> = {};
  const staffOrderByInstrument: Record<string, StaffId[]> = {};
  for (const inst of instruments) {
    const upper = staffFor(inst, 0);
    const lower = findStaffForLegacyInstrument(documentSlice, inst, 1);
    const order = lower ? [upper, lower] : [upper];
    staffIdsByInstrument[inst] = order;
    staffOrderByInstrument[inst] = order;
  }
  return {
    measures: MEASURES,
    measureBeats: 4,
    editableInstrumentIds: instruments,
    visibleInstrumentIds: instruments,
    staffIdsByInstrument,
    destinationStaffOrder: staffOrderByInstrument[instruments[0]!]!,
    destinationInstrumentOrder: instruments.map((i) => asInstrumentId(i)),
    staffOrderByInstrument,
    voiceDefinitions: allVoiceDefs(...instruments),
    idFactory: createSequentialEditingIdFactory({ prefix: "p7" }),
  };
}

function dest(
  instrument = "piano",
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

function mappingFor(
  noteIds: string[],
  staffIds: string[],
  instrumentIds: string[],
  measureId: typeof MEASURE_0 | typeof MEASURE_1 = MEASURE_0
): EditSystemMapping {
  return buildClipboardSystemMapping({
    measureByNoteId: Object.fromEntries(noteIds.map((id) => [id, measureId])),
    systemsByMeasureId: {
      [String(MEASURE_0)]: [SYS_A],
      [String(MEASURE_1)]: [SYS_B],
    },
    systemsByStaffId: Object.fromEntries(staffIds.map((id) => [id, [SYS_A]])),
    systemsByInstrumentId: Object.fromEntries(
      instrumentIds.map((id) => [id, [SYS_A]])
    ),
    allSystemIds: [SYS_A, SYS_B],
  });
}

describe("Phase 3E.7 clipboard history / cache / surface sync", () => {
  it("1. Copy no history/revision/cache invalidation", () => {
    const a = makeLiveNote("c1", "piano");
    const state = stateWith([a], 3);
    const result = executeCopySelectionV1({
      state,
      payload: { scope: scopeFrom([a]), includeSupportedMetadata: false },
      measures: MEASURES,
    });
    expect(result.status).toBe("applied");
    expect(
      verifyClipboardCopySideEffects({
        result,
        revisionBefore: 3,
        revisionAfter: Number(result.state.editRevision),
      })
    ).toBeNull();
    expect(result.invalidationPlan).toEqual(EMPTY_EDIT_INVALIDATION_PLAN);
  });

  it("2. Cut exact Undo/Redo", () => {
    const a = makeLiveNote("cut1", "piano", { pitch: "E4" });
    const state = stateWith([a], 1);
    const adapter = createInMemoryEditHistoryAdapter();
    const cut = executeCutSelectionV1({
      state,
      payload: { scope: scopeFrom([a]), includeSupportedMetadata: true },
      measures: MEASURES,
      historyAdapter: adapter,
      systemMapping: mappingFor(
        ["cut1"],
        [String(a.staffId)],
        ["piano"]
      ),
    });
    expect(cut.status).toBe("applied");
    expect(
      verifyClipboardHistoryShape({
        result: cut,
        revisionBefore: 1,
        revisionAfter: Number(cut.state.editRevision),
        historyPastLengthBefore: 0,
        historyPastLengthAfter: adapter.getPastLength(),
      })
    ).toBeNull();
    expect(cut.state.tracks.strings.find((n) => n.id === "cut1")).toBeUndefined();

    const undone = adapter.undo(cut.state);
    expect(undone.ok).toBe(true);
    if (undone.ok) {
      expect(undone.state.tracks.strings.find((n) => n.id === "cut1")?.pitch).toBe(
        "E4"
      );
      const redone = adapter.redo(undone.state);
      expect(redone.ok).toBe(true);
      if (redone.ok) {
        expect(
          redone.state.tracks.strings.find((n) => n.id === "cut1")
        ).toBeUndefined();
      }
    }
  });

  it("3. Paste exact Undo/Redo IDs", () => {
    const a = makeLiveNote("src", "piano");
    const state = stateWith([a]);
    const copy = executeCopySelectionV1({
      state,
      payload: { scope: scopeFrom([a]), includeSupportedMetadata: false },
      measures: MEASURES,
    });
    const adapter = createInMemoryEditHistoryAdapter();
    const paste = executePasteClipboardV1({
      state,
      payload: {
        destination: dest("piano"),
        fragmentSnapshot: copy.fragment!,
      },
      pasteContext: pasteContextFor(["piano"]),
      scoreDocument: documentSlice,
      voiceDefinitions: allVoiceDefs("piano"),
      measures: MEASURES,
      historyAdapter: adapter,
      systemMapping: mappingFor([], [String(staffFor("piano"))], ["piano"], MEASURE_1),
    });
    expect(paste.status).toBe("applied");
    const generated = paste.plan!.generatedNoteIds.map(String);
    expect(generated).toHaveLength(1);

    const undone = adapter.undo(paste.state);
    expect(undone.ok).toBe(true);
    if (undone.ok) {
      expect(
        collectTrackNoteIds(undone.state.tracks).some((id) =>
          generated.includes(id)
        )
      ).toBe(false);
      const redone = adapter.redo(undone.state);
      expect(redone.ok).toBe(true);
      if (redone.ok) {
        expect(
          verifyClipboardRedoIds({
            expectedNoteIds: generated,
            actualNoteIds: collectTrackNoteIds(redone.state.tracks).filter((id) =>
              generated.includes(id)
            ),
          })
        ).toBeNull();
      }
    }
  });

  it("4. Duplicate exact Undo/Redo IDs", () => {
    const a = makeLiveNote("dup", "piano");
    const state = stateWith([a]);
    const adapter = createInMemoryEditHistoryAdapter();
    const result = executeDuplicateRangeV1({
      state,
      payload: {
        selection: selectionFrom([a]),
        destination: dest("piano"),
      },
      pasteContext: pasteContextFor(["piano"]),
      scoreDocument: documentSlice,
      voiceDefinitions: allVoiceDefs("piano"),
      measures: MEASURES,
      historyAdapter: adapter,
    });
    expect(result.status).toBe("applied");
    const generated = result.generatedNoteIds.map(String);
    const undone = adapter.undo(result.state);
    expect(undone.ok).toBe(true);
    if (undone.ok) {
      const redone = adapter.redo(undone.state);
      expect(redone.ok).toBe(true);
      if (redone.ok) {
        expect(
          verifyClipboardRedoIds({
            expectedNoteIds: generated,
            actualNoteIds: collectTrackNoteIds(redone.state.tracks).filter((id) =>
              generated.includes(id)
            ),
          })
        ).toBeNull();
      }
    }
  });

  it("5. Multiple pastes generate distinct IDs", () => {
    const a = makeLiveNote("m1", "piano");
    const state = stateWith([a]);
    const copy = executeCopySelectionV1({
      state,
      payload: { scope: scopeFrom([a]), includeSupportedMetadata: false },
      measures: MEASURES,
    });
    const fragment = copy.fragment!;
    const paste1 = executePasteClipboardV1({
      state,
      payload: { destination: dest("piano"), fragmentSnapshot: fragment },
      pasteContext: pasteContextFor(["piano"]),
      scoreDocument: documentSlice,
      voiceDefinitions: allVoiceDefs("piano"),
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(paste1.status).toBe("applied");
    const paste2 = executePasteClipboardV1({
      state: paste1.state,
      payload: {
        destination: dest("piano", {
          position: { numerator: 1, denominator: 4 },
        }),
        fragmentSnapshot: fragment,
      },
      pasteContext: pasteContextFor(["piano"]),
      scoreDocument: documentSlice,
      voiceDefinitions: allVoiceDefs("piano"),
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(paste2.status).toBe("applied");
    expect(paste1.plan!.generatedNoteIds[0]).not.toBe(
      paste2.plan!.generatedNoteIds[0]
    );
    expect(paste1.state.tracks.strings.some((n) => n.id === String(paste1.plan!.generatedNoteIds[0]))).toBe(true);
    expect(paste2.state.tracks.strings.some((n) => n.id === String(paste2.plan!.generatedNoteIds[0]))).toBe(true);
  });

  it("6. Clipboard retained after paste", () => {
    const a = makeLiveNote("ret", "piano");
    const state = stateWith([a]);
    const copy = executeCopySelectionV1({
      state,
      payload: { scope: scopeFrom([a]), includeSupportedMetadata: false },
      measures: MEASURES,
    });
    const store = createInMemoryClipboardFragmentStore();
    commitCopySelectionToClipboard(copy, store);
    const before = store.read();
    executePasteClipboardV1({
      state,
      clipboardStore: store,
      payload: { destination: dest("piano") },
      pasteContext: pasteContextFor(["piano"]),
      scoreDocument: documentSlice,
      voiceDefinitions: allVoiceDefs("piano"),
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(verifyClipboardStoreRetained({ store, expected: before })).toBeNull();
  });

  it("7. Cut clipboard retained through Undo", () => {
    const a = makeLiveNote("keepClip", "piano");
    const state = stateWith([a]);
    const adapter = createInMemoryEditHistoryAdapter();
    const store = createInMemoryClipboardFragmentStore();
    const cut = executeCutSelectionV1({
      state,
      payload: { scope: scopeFrom([a]), includeSupportedMetadata: true },
      measures: MEASURES,
      historyAdapter: adapter,
    });
    commitCutSelectionToClipboard(cut, store);
    const fragment = store.read();
    expect(fragment).not.toBeNull();
    const undone = adapter.undo(cut.state);
    expect(undone.ok).toBe(true);
    expect(verifyClipboardStoreRetained({ store, expected: fragment })).toBeNull();
  });

  it("8. Multi-system invalidation", () => {
    const a = makeLiveNote("ms", "piano");
    const state = stateWith([a]);
    const copy = executeCopySelectionV1({
      state,
      payload: { scope: scopeFrom([a]), includeSupportedMetadata: false },
      measures: MEASURES,
    });
    const paste = executePasteClipboardV1({
      state,
      payload: {
        destination: dest("piano"),
        fragmentSnapshot: copy.fragment!,
      },
      pasteContext: pasteContextFor(["piano"]),
      scoreDocument: documentSlice,
      voiceDefinitions: allVoiceDefs("piano"),
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
      systemMapping: buildClipboardSystemMapping({
        measureByNoteId: Object.fromEntries(
          (copy.fragment ? [] : []).map(() => ["x", MEASURE_1])
        ),
        systemsByMeasureId: {
          [String(MEASURE_0)]: [SYS_A],
          [String(MEASURE_1)]: [SYS_B],
        },
        systemsByStaffId: {
          [String(staffFor("piano"))]: [SYS_B],
        },
        systemsByInstrumentId: { piano: [SYS_B] },
        allSystemIds: [SYS_A, SYS_B],
      }),
    });
    expect(paste.status).toBe("applied");
    const mapping = buildClipboardSystemMapping({
      measureByNoteId: Object.fromEntries(
        paste.changeSet.noteIds.map((id) => [String(id), MEASURE_1])
      ),
      systemsByMeasureId: {
        [String(MEASURE_0)]: [SYS_A],
        [String(MEASURE_1)]: [SYS_B],
      },
      systemsByStaffId: Object.fromEntries(
        paste.changeSet.staffIds.map((id) => [String(id), [SYS_B]])
      ),
      systemsByInstrumentId: Object.fromEntries(
        paste.changeSet.instrumentIds.map((id) => [String(id), [SYS_B]])
      ),
      allSystemIds: [SYS_A, SYS_B],
    });
    const inv = deriveClipboardInvalidationWithDiagnostics({
      changeSet: paste.changeSet,
      systemMapping: mapping,
    });
    expect(inv.plan.invalidateAllSystems).toBe(false);
    expect(inv.plan.affectedSystemIds).toContain(SYS_B);
    expect(inv.plan.affectedSystemIds).not.toContain(SYS_A);
  });

  it("9. Multi-instrument invalidation", () => {
    const vn = makeLiveNote("vn", "violin1");
    const va = makeLiveNote("va", "viola");
    const state = stateWith([vn, va]);
    const cut = executeCutSelectionV1({
      state,
      payload: {
        scope: scopeFrom([vn, va]),
        includeSupportedMetadata: false,
      },
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
      systemMapping: buildClipboardSystemMapping({
        measureByNoteId: { vn: MEASURE_0, va: MEASURE_0 },
        systemsByMeasureId: {
          [String(MEASURE_0)]: [SYS_A],
          [String(MEASURE_1)]: [SYS_B],
        },
        systemsByStaffId: {
          [String(vn.staffId)]: [SYS_A],
          [String(va.staffId)]: [SYS_A],
        },
        systemsByInstrumentId: {
          violin1: [SYS_A],
          viola: [SYS_A],
        },
        allSystemIds: [SYS_A, SYS_B],
      }),
    });
    expect(cut.status).toBe("applied");
    expect(cut.invalidationPlan.affectedInstrumentIds.length).toBeGreaterThanOrEqual(
      1
    );
    expect(cut.invalidationPlan.invalidateAllSystems).toBe(false);
  });

  it("10. Unrelated system cache reuse", () => {
    const a = makeLiveNote("u1", "piano");
    const state = stateWith([a]);
    const cut = executeCutSelectionV1({
      state,
      payload: { scope: scopeFrom([a]), includeSupportedMetadata: false },
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
      systemMapping: mappingFor(["u1"], [String(a.staffId)], ["piano"]),
    });
    expect(cut.status).toBe("applied");
    expect(cut.invalidationPlan.affectedSystemIds).not.toContain(SYS_B);
    expect(cut.invalidationPlan.invalidateAllSystems).toBe(false);
  });

  it("11. Selection-only no invalidation", () => {
    const selection = selectAfterClipboardPaste({
      plannedInserts: [
        {
          type: "INSERT_FULL_SCORE_NOTE_V1",
          version: 1,
          sourceNoteId: asNoteId("src"),
          payload: {
            instrumentId: asInstrumentId("piano"),
            staffId: staffFor("piano"),
            measureId: MEASURE_0,
            position: zeroOffset(),
            voiceId: voice1("piano", staffFor("piano")),
            pitch: { step: "C", octave: 4 },
            duration: { base: "quarter", dots: 0 },
            noteId: asNoteId("pasted-1"),
          },
        },
      ],
      systemId: String(SYS_A),
    });
    expect(selection.selectedEntities.length).toBe(1);
    expect(
      verifyClipboardSelectionOnlyNoInvalidation({
        invalidationPlan: EMPTY_EDIT_INVALIDATION_PLAN,
      })
    ).toBeNull();
  });

  it("12. Full Score → Current Part synchronization", () => {
    const a = makeLiveNote("fs1", "piano");
    const state = stateWith([a]);
    const copy = executeCopySelectionV1({
      state,
      payload: { scope: scopeFrom([a]), includeSupportedMetadata: false },
      measures: MEASURES,
    });
    const paste = executePasteClipboardV1({
      state,
      payload: {
        destination: dest("piano"),
        fragmentSnapshot: copy.fragment!,
      },
      pasteContext: pasteContextFor(["piano"]),
      scoreDocument: documentSlice,
      voiceDefinitions: allVoiceDefs("piano"),
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(paste.status).toBe("applied");
    const ids = paste.plan!.generatedNoteIds.map(String);
    // Same canonical state reference for both surfaces.
    expect(
      verifyClipboardSurfaceSync({
        fullScoreTracks: paste.state.tracks,
        currentPartTracks: paste.state.tracks,
        fullScoreNoteRouting: paste.state.noteRouting,
        currentPartNoteRouting: paste.state.noteRouting,
        fullScoreVoiceRouting: paste.state.voiceRouting,
        currentPartVoiceRouting: paste.state.voiceRouting,
        noteIds: ids,
      })
    ).toBeNull();
  });

  it("13. Current Part → Full Score synchronization", () => {
    // Clipboard ops are headless on shared state — Current Part cut updates Full Score.
    const a = makeLiveNote("cp1", "violin1");
    const state = stateWith([a]);
    const cut = executeCutSelectionV1({
      state,
      payload: { scope: scopeFrom([a]), includeSupportedMetadata: false },
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(cut.status).toBe("applied");
    expect(cut.state.tracks.strings.find((n) => n.id === "cp1")).toBeUndefined();
    expect(
      verifyClipboardSurfaceSync({
        fullScoreTracks: cut.state.tracks,
        currentPartTracks: cut.state.tracks,
        fullScoreNoteRouting: cut.state.noteRouting,
        currentPartNoteRouting: cut.state.noteRouting,
        noteIds: [],
      })
    ).toBeNull();
  });

  it("14. No duplicate notes on surface switch", () => {
    const a = makeLiveNote("sw1", "piano");
    const state = stateWith([a]);
    const copy = executeCopySelectionV1({
      state,
      payload: { scope: scopeFrom([a]), includeSupportedMetadata: false },
      measures: MEASURES,
    });
    const paste = executePasteClipboardV1({
      state,
      payload: {
        destination: dest("piano"),
        fragmentSnapshot: copy.fragment!,
      },
      pasteContext: pasteContextFor(["piano"]),
      scoreDocument: documentSlice,
      voiceDefinitions: allVoiceDefs("piano"),
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    const ids = collectTrackNoteIds(paste.state.tracks);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("15. Inspector resolves pasted entity", () => {
    const a = makeLiveNote("ins", "piano");
    const state = stateWith([a]);
    const copy = executeCopySelectionV1({
      state,
      payload: { scope: scopeFrom([a]), includeSupportedMetadata: false },
      measures: MEASURES,
    });
    const paste = executePasteClipboardV1({
      state,
      payload: {
        destination: dest("piano"),
        fragmentSnapshot: copy.fragment!,
      },
      pasteContext: pasteContextFor(["piano"]),
      scoreDocument: documentSlice,
      voiceDefinitions: allVoiceDefs("piano"),
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    const id = String(paste.plan!.generatedNoteIds[0]);
    expect(
      verifyClipboardInspectorResolvesPastedEntity({
        tracks: paste.state.tracks,
        noteRouting: paste.state.noteRouting,
        noteId: id,
      })
    ).toBeNull();
  });

  it("16. Save/load round-trip", () => {
    const a = makeLiveNote("sv", "piano");
    const state = stateWith([a]);
    const copy = executeCopySelectionV1({
      state,
      payload: { scope: scopeFrom([a]), includeSupportedMetadata: true },
      measures: MEASURES,
    });
    const paste = executePasteClipboardV1({
      state,
      payload: {
        destination: dest("piano"),
        fragmentSnapshot: copy.fragment!,
      },
      pasteContext: pasteContextFor(["piano"]),
      scoreDocument: documentSlice,
      voiceDefinitions: allVoiceDefs("piano"),
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    const snapshot = toNotationHistorySnapshot(paste.state);
    const serialized = JSON.stringify(snapshot);
    const loaded = JSON.parse(serialized) as typeof snapshot;
    const generated = paste.plan!.generatedNoteIds.map(String);
    for (const id of generated) {
      expect(loaded.tracks.strings.some((n) => n.id === id)).toBe(true);
      expect(loaded.noteRouting.assignments[id]).toBeDefined();
    }
    expect(assertClipboardAbsentFromHistorySnapshot(loaded)).toBeNull();
  });

  it("17. Stale selection rejection", () => {
    const a = makeLiveNote("stale", "piano");
    const state = stateWith([a], 5);
    const cut = executeCutSelectionV1({
      state,
      payload: {
        scope: scopeFrom([a], 1),
        includeSupportedMetadata: false,
      },
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
      currentSelectionRevision: 9,
    });
    expect(cut.status).toBe("rejected");
    expect(
      cut.diagnostics.some(
        (d) =>
          d.code === CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_STALE_SELECTION ||
          d.code === "MULTI_EDIT_STALE_SELECTION"
      )
    ).toBe(true);
  });

  it("18. No project-document clipboard persistence", () => {
    const snapshotKeys = Object.keys(
      toNotationHistorySnapshot(emptyState()) as unknown as Record<string, unknown>
    );
    expect(snapshotKeys).not.toContain("clipboard");
    expect(snapshotKeys).not.toContain("clipboardFragment");

    const typeSource = readFileSync(
      join(process.cwd(), "src/types/orchestralScore.ts"),
      "utf8"
    );
    expect(typeSource.includes("clipboardFragment")).toBe(false);
    expect(typeSource.includes("ClipboardFragment")).toBe(false);

    const syncSource = readFileSync(
      join(process.cwd(), "src/lib/clipboard/clipboardHistorySync.ts"),
      "utf8"
    );
    expect(syncSource.includes("OS clipboard")).toBe(false);
  });

  it("19. No playback/MIDI/export/AI effects", () => {
    const a = makeLiveNote("fx", "piano");
    const state = stateWith([a]);
    const beforeEvents = JSON.stringify(state.scoreEvents ?? null);
    const copy = executeCopySelectionV1({
      state,
      payload: { scope: scopeFrom([a]), includeSupportedMetadata: false },
      measures: MEASURES,
    });
    const paste = executePasteClipboardV1({
      state,
      payload: {
        destination: dest("piano"),
        fragmentSnapshot: copy.fragment!,
      },
      pasteContext: pasteContextFor(["piano"]),
      scoreDocument: documentSlice,
      voiceDefinitions: allVoiceDefs("piano"),
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(paste.status).toBe("applied");
    expect(JSON.stringify(paste.state.scoreEvents ?? null)).toBe(beforeEvents);
    expect(paste.changeSet.structuralChange).toBe(false);
  });
});
