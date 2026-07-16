/**
 * Phase 3E.4 — Atomic multi-staff / multi-instrument paste execution tests.
 * No range duplicate / transpose. No UI wiring.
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
import {
  asEditRevision,
  createEmptyCommandBusHistoryState,
  createInMemoryEditHistoryAdapter,
  createSequentialEditingIdFactory,
  withCommandBusHistoryFields,
  type CommandBusHistoryState,
  type EditSystemMapping,
} from "@/lib/editing/commandBus";
import { createEmptyFullScoreSelection } from "@/lib/fullScoreInteraction/selection";
import { deriveFullScoreMultiEditInvalidation } from "@/lib/fullScoreEditing/multiEditInvalidation";
import { zeroOffset } from "@/lib/orchestralScore/position/rational";
import {
  CLIPBOARD_FRAGMENT_VERSION,
  computeClipboardFragmentDuration,
  createInMemoryClipboardFragmentStore,
  executePasteClipboardV1,
  normalizeClipboardFragment,
  PASTE_CLIPBOARD_V1,
  type ClipboardFragment,
  type ClipboardNoteEntry,
  type ClipboardPasteContext,
  type ClipboardPasteDestination,
} from "@/lib/clipboard";

const projectId = asProjectId("phase3e4-paste-exec");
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

function makeEntry(
  overrides: Partial<ClipboardNoteEntry> &
    Pick<ClipboardNoteEntry, "sourceNoteId" | "sourceInstrumentId">
): ClipboardNoteEntry {
  const instrument = String(overrides.sourceInstrumentId);
  const staffIndex =
    overrides.sourceStaffId &&
    String(overrides.sourceStaffId) === String(staffFor(instrument, 1))
      ? 1
      : 0;
  const staffId =
    overrides.sourceStaffId ?? staffFor(instrument, staffIndex as 0 | 1);
  const { note: noteOverrides, ...rest } = overrides;
  return {
    sourceStaffId: staffId,
    sourceVoiceId: voice1(instrument, staffId),
    relativeMeasureOffset: 0,
    relativePosition: zeroOffset(),
    ...rest,
    note: {
      pitch: "C4",
      duration: 1,
      velocity: 80,
      instrument,
      track: "strings",
      writtenDuration: "q",
      ...noteOverrides,
    },
  };
}

function fragmentFrom(notes: ClipboardNoteEntry[]): ClipboardFragment {
  const lanes = new Map<
    string,
    {
      sourceInstrumentId: ClipboardNoteEntry["sourceInstrumentId"];
      sourceStaffId: ClipboardNoteEntry["sourceStaffId"];
      sourceStaffIndex: number;
    }
  >();
  for (const n of notes) {
    const key = `${n.sourceInstrumentId}::${n.sourceStaffId}`;
    if (!lanes.has(key)) {
      lanes.set(key, {
        sourceInstrumentId: n.sourceInstrumentId,
        sourceStaffId: n.sourceStaffId,
        sourceStaffIndex: lanes.size,
      });
    }
  }
  return normalizeClipboardFragment({
    version: CLIPBOARD_FRAGMENT_VERSION,
    origin: { startMeasureId: MEASURE_0, startPosition: zeroOffset() },
    duration: computeClipboardFragmentDuration(notes),
    lanes: [...lanes.values()],
    notes,
    metadata: {
      noteRouting: [],
      voiceRouting: [],
      relations: [],
      expressiveMarks: [],
      performanceMarks: [],
      staffTimeSpans: [],
    },
  });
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
  return { note, staffId, voiceId, instrument };
}

function stateWithNotes(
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

function pasteContextFor(
  instruments: string[],
  idFactory = createSequentialEditingIdFactory({ prefix: "p4" })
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
    measureId: MEASURE_0,
    position: zeroOffset(),
    voiceId: voice1(instrument, staffId),
    ...overrides,
  };
}

function mappingFromChangeSet(changeSet: {
  noteIds: readonly { toString(): string }[];
  staffIds: readonly { toString(): string }[];
  instrumentIds: readonly { toString(): string }[];
  measureIds: readonly { toString(): string }[];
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

function runPaste(input: {
  state: CommandBusHistoryState;
  fragment: ClipboardFragment;
  destination: ClipboardPasteDestination;
  options?: Parameters<typeof executePasteClipboardV1>[0]["payload"]["options"];
  instruments?: string[];
  historyAdapter?: ReturnType<typeof createInMemoryEditHistoryAdapter>;
  store?: ReturnType<typeof createInMemoryClipboardFragmentStore>;
  previousSelection?: ReturnType<typeof createEmptyFullScoreSelection>;
  mapping?: EditSystemMapping;
}) {
  const instruments = input.instruments ?? ["piano"];
  const store =
    input.store ?? createInMemoryClipboardFragmentStore(input.fragment);
  const historyAdapter =
    input.historyAdapter ?? createInMemoryEditHistoryAdapter();
  return {
    store,
    historyAdapter,
    result: executePasteClipboardV1({
      state: input.state,
      clipboardStore: store,
      payload: {
        destination: input.destination,
        options: input.options,
      },
      pasteContext: pasteContextFor(instruments),
      scoreDocument: documentSlice,
      voiceDefinitions: allVoiceDefs(...instruments),
      measures: MEASURES,
      measureBeats: 4,
      historyAdapter,
      systemMapping: input.mapping,
      previousSelection: input.previousSelection,
      selectionSystemId: String(SYS_A),
    }),
  };
}

describe("Phase 3E.4 PASTE_CLIPBOARD_V1 execution", () => {
  it("1. Paste one note", () => {
    const fragment = fragmentFrom([
      makeEntry({
        sourceNoteId: asNoteId("src1"),
        sourceInstrumentId: asInstrumentId("piano"),
        note: { pitch: "E4", duration: 1, velocity: 80, instrument: "piano" },
      }),
    ]);
    const { result } = runPaste({
      state: emptyState(),
      fragment,
      destination: dest("piano"),
    });
    expect(result.status).toBe("applied");
    expect(result.command.type).toBe(PASTE_CLIPBOARD_V1);
    expect(result.state.tracks.strings).toHaveLength(1);
    expect(result.state.tracks.strings[0]?.pitch).toBe("E4");
    expect(result.state.noteRouting.assignments[result.state.tracks.strings[0]!.id]).toBeDefined();
  });

  it("2. Paste chord", () => {
    const fragment = fragmentFrom([
      makeEntry({
        sourceNoteId: asNoteId("c1"),
        sourceInstrumentId: asInstrumentId("piano"),
        note: { pitch: "C4", duration: 1, velocity: 80, instrument: "piano" },
      }),
      makeEntry({
        sourceNoteId: asNoteId("c2"),
        sourceInstrumentId: asInstrumentId("piano"),
        note: { pitch: "E4", duration: 1, velocity: 80, instrument: "piano" },
      }),
      makeEntry({
        sourceNoteId: asNoteId("c3"),
        sourceInstrumentId: asInstrumentId("piano"),
        note: { pitch: "G4", duration: 1, velocity: 80, instrument: "piano" },
      }),
    ]);
    const { result } = runPaste({
      state: emptyState(),
      fragment,
      destination: dest("piano"),
    });
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings).toHaveLength(3);
    expect(result.plan?.generatedNoteIds).toHaveLength(3);
  });

  it("3. Paste Piano two-staff fragment", () => {
    const upper = staffFor("piano", 0);
    const lower = staffFor("piano", 1);
    const fragment = fragmentFrom([
      makeEntry({
        sourceNoteId: asNoteId("pu"),
        sourceInstrumentId: asInstrumentId("piano"),
        sourceStaffId: upper,
        note: { pitch: "C5", duration: 1, velocity: 80, instrument: "piano" },
      }),
      makeEntry({
        sourceNoteId: asNoteId("pl"),
        sourceInstrumentId: asInstrumentId("piano"),
        sourceStaffId: lower,
        note: { pitch: "C3", duration: 1, velocity: 80, instrument: "piano" },
      }),
    ]);
    const { result } = runPaste({
      state: emptyState(),
      fragment,
      destination: dest("piano"),
      options: { staffMapping: "relative" },
    });
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings).toHaveLength(2);
    const staffs = new Set(
      result.state.tracks.strings.map(
        (n) => result.state.noteRouting.assignments[n.id]?.staffId
      )
    );
    expect(staffs.has(upper)).toBe(true);
    expect(staffs.has(lower)).toBe(true);
  });

  it("4. Paste Harp two-staff fragment", () => {
    const upper = staffFor("harp", 0);
    const lower = staffFor("harp", 1);
    const fragment = fragmentFrom([
      makeEntry({
        sourceNoteId: asNoteId("hu"),
        sourceInstrumentId: asInstrumentId("harp"),
        sourceStaffId: upper,
        note: { pitch: "G4", duration: 1, velocity: 80, instrument: "harp" },
      }),
      makeEntry({
        sourceNoteId: asNoteId("hl"),
        sourceInstrumentId: asInstrumentId("harp"),
        sourceStaffId: lower,
        note: { pitch: "G2", duration: 1, velocity: 80, instrument: "harp" },
      }),
    ]);
    const { result } = runPaste({
      state: emptyState(),
      fragment,
      destination: dest("harp"),
      instruments: ["harp"],
      options: { staffMapping: "relative" },
    });
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings).toHaveLength(2);
    const staffs = new Set(
      result.state.tracks.strings.map(
        (n) => result.state.noteRouting.assignments[n.id]?.staffId
      )
    );
    expect(staffs.has(upper)).toBe(true);
    expect(staffs.has(lower)).toBe(true);
  });

  it("5. Paste multiple instruments", () => {
    const fragment = fragmentFrom([
      makeEntry({
        sourceNoteId: asNoteId("vn"),
        sourceInstrumentId: asInstrumentId("violin1"),
        note: {
          pitch: "A4",
          duration: 1,
          velocity: 80,
          instrument: "violin1",
        },
      }),
      makeEntry({
        sourceNoteId: asNoteId("vc"),
        sourceInstrumentId: asInstrumentId("cello"),
        note: { pitch: "C3", duration: 1, velocity: 80, instrument: "cello" },
      }),
    ]);
    const { result } = runPaste({
      state: emptyState(),
      fragment,
      destination: dest("violin1"),
      instruments: ["violin1", "cello"],
      options: { instrumentMapping: "relativeOrder" },
    });
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings).toHaveLength(2);
    const instruments = new Set(
      result.state.tracks.strings.map((n) => n.instrument)
    );
    expect(instruments.has("violin1")).toBe(true);
    expect(instruments.has("cello")).toBe(true);
  });

  it("6. Relative instrument mapping", () => {
    const fragment = fragmentFrom([
      makeEntry({
        sourceNoteId: asNoteId("a"),
        sourceInstrumentId: asInstrumentId("violin1"),
      }),
      makeEntry({
        sourceNoteId: asNoteId("b"),
        sourceInstrumentId: asInstrumentId("viola"),
      }),
    ]);
    const { result } = runPaste({
      state: emptyState(),
      fragment,
      destination: dest("violin1"),
      instruments: ["violin1", "viola", "cello"],
      options: { instrumentMapping: "relativeOrder" },
    });
    expect(result.status).toBe("applied");
    expect(result.plan?.instrumentMap.violin1).toBe(
      asInstrumentId("violin1")
    );
    expect(result.plan?.instrumentMap.viola).toBe(asInstrumentId("viola"));
  });

  it("7. Explicit instrument mapping", () => {
    const vnStaff = staffFor("violin1", 0);
    const vcStaff = staffFor("cello", 0);
    const fragment = fragmentFrom([
      makeEntry({
        sourceNoteId: asNoteId("s1"),
        sourceInstrumentId: asInstrumentId("violin1"),
        sourceStaffId: vnStaff,
      }),
      makeEntry({
        sourceNoteId: asNoteId("s2"),
        sourceInstrumentId: asInstrumentId("viola"),
        sourceStaffId: staffFor("viola", 0),
      }),
    ]);
    const { result } = runPaste({
      state: emptyState(),
      fragment,
      destination: dest("cello"),
      instruments: ["cello", "violin1", "viola"],
      options: {
        instrumentMapping: "explicit",
        explicitInstrumentMap: {
          violin1: asInstrumentId("cello"),
          viola: asInstrumentId("violin1"),
        },
        staffMapping: "explicit",
        explicitStaffMap: {
          [String(vnStaff)]: vcStaff,
          [String(staffFor("viola", 0))]: staffFor("violin1", 0),
        },
      },
    });
    expect(result.status).toBe("applied");
    expect(result.plan?.instrumentMap.violin1).toBe(asInstrumentId("cello"));
    expect(result.plan?.instrumentMap.viola).toBe(asInstrumentId("violin1"));
  });

  it("8. One invalid group rolls back all", () => {
    // Fill measure 0 of piano voice so a second paste quarter at beat 0 overlaps.
    const blocker = makeLiveNote("block", "piano", { time: 0, duration: 4 });
    const state = stateWithNotes([blocker]);
    const fragment = fragmentFrom([
      makeEntry({
        sourceNoteId: asNoteId("ok-vn"),
        sourceInstrumentId: asInstrumentId("violin1"),
        note: {
          pitch: "A4",
          duration: 1,
          velocity: 80,
          instrument: "violin1",
        },
      }),
      makeEntry({
        sourceNoteId: asNoteId("bad-p"),
        sourceInstrumentId: asInstrumentId("piano"),
        note: { pitch: "C4", duration: 1, velocity: 80, instrument: "piano" },
      }),
    ]);
    const { result } = runPaste({
      state,
      fragment,
      destination: dest("violin1"),
      instruments: ["violin1", "piano"],
      options: {
        instrumentMapping: "explicit",
        explicitInstrumentMap: {
          violin1: asInstrumentId("violin1"),
          piano: asInstrumentId("piano"),
        },
        staffMapping: "explicit",
        explicitStaffMap: {
          [String(staffFor("violin1", 0))]: staffFor("violin1", 0),
          [String(staffFor("piano", 0))]: staffFor("piano", 0),
        },
      },
    });
    expect(result.status).toBe("rejected");
    expect(result.historyEntryCreated).toBe(false);
    expect(result.revisionIncremented).toBe(false);
    expect(result.state.tracks.strings).toHaveLength(1);
    expect(result.state.tracks.strings[0]?.id).toBe("block");
  });

  it("9. One history entry", () => {
    const fragment = fragmentFrom([
      makeEntry({
        sourceNoteId: asNoteId("h1"),
        sourceInstrumentId: asInstrumentId("piano"),
      }),
    ]);
    const adapter = createInMemoryEditHistoryAdapter();
    const { result } = runPaste({
      state: emptyState(),
      fragment,
      destination: dest("piano"),
      historyAdapter: adapter,
    });
    expect(result.historyEntryCreated).toBe(true);
    expect(adapter.getPastLength()).toBe(1);
  });

  it("10. One revision increment", () => {
    const fragment = fragmentFrom([
      makeEntry({
        sourceNoteId: asNoteId("r1"),
        sourceInstrumentId: asInstrumentId("piano"),
      }),
    ]);
    const { result } = runPaste({
      state: emptyState(4),
      fragment,
      destination: dest("piano"),
    });
    expect(result.revisionIncremented).toBe(true);
    expect(Number(result.state.editRevision)).toBe(5);
  });

  it("11. Merged ChangeSet", () => {
    const fragment = fragmentFrom([
      makeEntry({
        sourceNoteId: asNoteId("m1"),
        sourceInstrumentId: asInstrumentId("piano"),
      }),
      makeEntry({
        sourceNoteId: asNoteId("m2"),
        sourceInstrumentId: asInstrumentId("piano"),
        relativePosition: { numerator: 1, denominator: 4 },
      }),
    ]);
    const { result } = runPaste({
      state: emptyState(),
      fragment,
      destination: dest("piano"),
    });
    expect(result.status).toBe("applied");
    expect(result.changeSet.noteIds.length).toBe(2);
    expect(result.changeSet.instrumentIds).toContain(asInstrumentId("piano"));
  });

  it("12. Multi-system invalidation", () => {
    const fragment = fragmentFrom([
      makeEntry({
        sourceNoteId: asNoteId("i1"),
        sourceInstrumentId: asInstrumentId("piano"),
      }),
    ]);
    const { result } = runPaste({
      state: emptyState(),
      fragment,
      destination: dest("piano"),
    });
    expect(result.status).toBe("applied");
    const mapping = mappingFromChangeSet(result.changeSet);
    const inv = deriveFullScoreMultiEditInvalidation({
      changeSet: result.changeSet,
      systemMapping: mapping,
    });
    expect(inv.plan.affectedSystemIds).toContain(SYS_A);
    expect(inv.plan.affectedSystemIds).not.toContain(SYS_B);
    expect(inv.plan.invalidateAllSystems).toBe(false);
  });

  it("13. Unrelated systems remain reusable", () => {
    const fragment = fragmentFrom([
      makeEntry({
        sourceNoteId: asNoteId("u1"),
        sourceInstrumentId: asInstrumentId("piano"),
      }),
    ]);
    const { result } = runPaste({
      state: emptyState(),
      fragment,
      destination: dest("piano"),
    });
    expect(result.status).toBe("applied");
    const mapping = mappingFromChangeSet(result.changeSet);
    const inv = deriveFullScoreMultiEditInvalidation({
      changeSet: result.changeSet,
      systemMapping: mapping,
    });
    expect(inv.plan.invalidateAllSystems).toBe(false);
    expect(inv.plan.affectedSystemIds).not.toContain(SYS_B);
  });

  it("14. Newly pasted notes selected", () => {
    const fragment = fragmentFrom([
      makeEntry({
        sourceNoteId: asNoteId("sel1"),
        sourceInstrumentId: asInstrumentId("piano"),
      }),
    ]);
    const { result } = runPaste({
      state: emptyState(),
      fragment,
      destination: dest("piano"),
      previousSelection: createEmptyFullScoreSelection(),
    });
    expect(result.selection).not.toBeNull();
    expect(result.selection!.selectedEntities.length).toBe(1);
    expect(result.selection!.selectedEntities[0]?.type).toBe("note");
    if (result.selection!.selectedEntities[0]?.type === "note") {
      expect(result.selection!.selectedEntities[0].noteId).toBe(
        result.plan!.generatedNoteIds[0]
      );
    }
  });

  it("15. Selection update creates no history", () => {
    const fragment = fragmentFrom([
      makeEntry({
        sourceNoteId: asNoteId("selh"),
        sourceInstrumentId: asInstrumentId("piano"),
      }),
    ]);
    const adapter = createInMemoryEditHistoryAdapter();
    const { result } = runPaste({
      state: emptyState(),
      fragment,
      destination: dest("piano"),
      historyAdapter: adapter,
      previousSelection: createEmptyFullScoreSelection(),
    });
    expect(adapter.getPastLength()).toBe(1);
    expect(result.selection?.revision).toBeGreaterThan(0);
    // Selection is separate from history — only one paste commit
    expect(result.historyEntryCreated).toBe(true);
  });

  it("16. Source IDs not reused", () => {
    const fragment = fragmentFrom([
      makeEntry({
        sourceNoteId: asNoteId("keep-src-id"),
        sourceInstrumentId: asInstrumentId("piano"),
      }),
    ]);
    const { result } = runPaste({
      state: emptyState(),
      fragment,
      destination: dest("piano"),
    });
    expect(result.status).toBe("applied");
    expect(
      result.state.tracks.strings.find((n) => n.id === "keep-src-id")
    ).toBeUndefined();
    expect(result.plan!.generatedNoteIds[0]).not.toBe("keep-src-id");
  });

  it("17. Undo removes full paste", () => {
    const fragment = fragmentFrom([
      makeEntry({
        sourceNoteId: asNoteId("undo1"),
        sourceInstrumentId: asInstrumentId("piano"),
      }),
      makeEntry({
        sourceNoteId: asNoteId("undo2"),
        sourceInstrumentId: asInstrumentId("piano"),
        relativePosition: { numerator: 1, denominator: 4 },
      }),
    ]);
    const adapter = createInMemoryEditHistoryAdapter();
    const { result } = runPaste({
      state: emptyState(),
      fragment,
      destination: dest("piano"),
      historyAdapter: adapter,
    });
    expect(result.state.tracks.strings).toHaveLength(2);
    const undone = adapter.undo(result.state);
    expect(undone.ok).toBe(true);
    if (undone.ok) {
      expect(undone.state.tracks.strings).toHaveLength(0);
    }
  });

  it("18. Redo restores exact generated IDs", () => {
    const fragment = fragmentFrom([
      makeEntry({
        sourceNoteId: asNoteId("redo1"),
        sourceInstrumentId: asInstrumentId("piano"),
      }),
    ]);
    const adapter = createInMemoryEditHistoryAdapter();
    const { result } = runPaste({
      state: emptyState(),
      fragment,
      destination: dest("piano"),
      historyAdapter: adapter,
    });
    const generatedId = result.plan!.generatedNoteIds[0]!;
    expect(result.state.tracks.strings[0]?.id).toBe(generatedId);
    const undone = adapter.undo(result.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(redone.state.tracks.strings[0]?.id).toBe(generatedId);
  });

  it("19. Clipboard remains unchanged", () => {
    const fragment = fragmentFrom([
      makeEntry({
        sourceNoteId: asNoteId("clip1"),
        sourceInstrumentId: asInstrumentId("piano"),
      }),
    ]);
    const store = createInMemoryClipboardFragmentStore(fragment);
    const before = JSON.stringify(store.read());
    const { result } = runPaste({
      state: emptyState(),
      fragment,
      destination: dest("piano"),
      store,
    });
    expect(result.status).toBe("applied");
    expect(JSON.stringify(store.read())).toBe(before);
  });

  it("20. Full Score and Current Part stay synchronized", () => {
    // Both surfaces read the same CommandBusHistoryState tracks/routing.
    const fragment = fragmentFrom([
      makeEntry({
        sourceNoteId: asNoteId("sync1"),
        sourceInstrumentId: asInstrumentId("piano"),
        note: { pitch: "F4", duration: 1, velocity: 80, instrument: "piano" },
      }),
    ]);
    const { result } = runPaste({
      state: emptyState(),
      fragment,
      destination: dest("piano"),
    });
    expect(result.status).toBe("applied");
    const note = result.state.tracks.strings[0]!;
    expect(note.pitch).toBe("F4");
    expect(result.state.noteRouting.assignments[note.id]?.staffId).toBe(
      staffFor("piano", 0)
    );
    expect(result.state.voiceRouting?.assignments[note.id]?.voiceId).toBe(
      voice1("piano", staffFor("piano", 0))
    );
    // Canonical note appears once in the single tracks source
    const allIds = [
      ...result.state.tracks.strings,
      ...result.state.tracks.woodwinds,
      ...result.state.tracks.brass,
      ...result.state.tracks.percussion,
    ].map((n) => n.id);
    expect(allIds.filter((id) => id === note.id)).toHaveLength(1);
  });
});
