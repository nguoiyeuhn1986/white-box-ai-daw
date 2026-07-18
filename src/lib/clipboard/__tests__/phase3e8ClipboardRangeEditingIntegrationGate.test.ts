import { countFullScoreSurfaceAllowlistFromSlices } from "@/lib/fullScoreMarkEditing/allowlist";
/**
 * Phase 3E.8 — Clipboard and range editing integration gate.
 *
 * Validates clipboard fragment, copy/cut/paste, range ops, metadata remapping,
 * history, cache, surface sync, and architectural isolation.
 * No new product features. Phase 3F out of scope.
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
  type StaffId,
} from "@/types/orchestralScore";
import { buildSymphonyStandardTemplate } from "@/lib/orchestralScore/templates/symphonyStandard";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import {
  emptyVoiceRoutingState,
  resolvePartVoiceCatalog,
} from "@/lib/notation/voices";
import { asTieRelationId, emptyTieRelationState } from "@/types/notationTie";
import { asSlurRelationId, emptySlurRelationState } from "@/types/notationSlur";
import {
  asTupletGroupId,
  emptyTupletGroupState,
} from "@/types/notationTuplet";
import {
  asBeamOverrideId,
  emptyBeamOverrideState,
} from "@/types/beamOverride";
import {
  asArticulationId,
  asDynamicMarkId,
  asExpressionTextId,
  emptyExpressiveMarkState,
} from "@/types/expressiveMarks";
import {
  asArpeggioId,
  asGlissandoId,
  asOttavaSpanId,
  asPedalSpanId,
  emptyPerformanceMarkState,
} from "@/types/performanceMarks";
import {
  compareRational,
  normalizeRational,
  zeroOffset,
} from "@/lib/orchestralScore/position/rational";
import {
  asEditRevision,
  createEmptyCommandBusHistoryState,
  createInMemoryEditHistoryAdapter,
  createSequentialEditingIdFactory,
  EMPTY_EDIT_CHANGE_SET,
  EMPTY_EDIT_INVALIDATION_PLAN,
  FULL_SCORE_SURFACE_MUTATION_ALLOWLIST,
  isFullScoreSurfaceMutationAllowed,
  toNotationHistorySnapshot,
  withCommandBusHistoryFields,
  type CommandBusHistoryState,
} from "@/lib/editing/commandBus";
import {
  CLIPBOARD_DIAGNOSTIC_CODES,
  CLIPBOARD_FRAGMENT_VERSION,
  assertClipboardAbsentFromHistorySnapshot,
  buildClipboardSystemMapping,
  collectTrackNoteIds,
  commitCopySelectionToClipboard,
  commitCutSelectionToClipboard,
  createInMemoryClipboardFragmentStore,
  deriveClipboardInvalidationWithDiagnostics,
  executeCopySelectionV1,
  executeCutSelectionV1,
  executeDeleteRangeV1,
  executeDuplicateRangeV1,
  executePasteClipboardV1,
  executeTransposeRangeV1,
  normalizeClipboardFragment,
  planClipboardPaste,
  selectAfterClipboardPaste,
  validateClipboardFragment,
  verifyClipboardCopySideEffects,
  verifyClipboardHistoryShape,
  verifyClipboardRedoIds,
  verifyClipboardSelectionOnlyNoInvalidation,
  verifyClipboardStoreRetained,
  verifyClipboardSurfaceSync,
  type ClipboardPasteContext,
  type ClipboardPasteDestination,
  type ClipboardSelectionScope,
  type CutSelectionResult,
  type NormalizedMutationSelection,
} from "@/lib/clipboard";

const MODULE_ROOT = join(process.cwd(), "src/lib/clipboard");
const projectId = asProjectId("phase3e8-gate");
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
      ties: emptyTieRelationState(),
      slurs: emptySlurRelationState(),
      tuplets: emptyTupletGroupState(),
      beamOverrides: emptyBeamOverrideState(),
      expressiveMarks: emptyExpressiveMarkState(),
      performanceMarks: emptyPerformanceMarkState(),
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
  extras: Partial<CommandBusHistoryState> = {},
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
      ...extras,
    },
    asEditRevision(revision)
  );
}

function scopeFrom(
  entries: Array<ReturnType<typeof makeLiveNote>>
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
    instrumentIds: [
      ...new Set(entities.map((e) => String(e.instrumentId))),
    ].map((id) => asInstrumentId(id)),
    staffIds: [...new Set(entities.map((e) => String(e.staffId)))].map(
      (id) => id as StaffId
    ),
    measureIds: [MEASURE_0],
  };
}

function selectionFrom(
  entries: Array<ReturnType<typeof makeLiveNote>>
): NormalizedMutationSelection {
  return { ...scopeFrom(entries) };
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
    idFactory: createSequentialEditingIdFactory({ prefix: "p8" }),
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

function anchor(instrument: string, staffId: StaffId) {
  return {
    instrumentId: asInstrumentId(instrument),
    staffId,
    measureId: MEASURE_0,
    position: zeroOffset(),
  };
}

function findNote(state: CommandBusHistoryState, id: string) {
  return state.tracks.strings.find((n) => n.id === id);
}

function readClipboardSources(): string[] {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "__tests__") continue;
        walk(full);
      } else if (entry.name.endsWith(".ts")) {
        files.push(full);
      }
    }
  };
  walk(MODULE_ROOT);
  return files;
}

describe("Phase 3E.8 clipboard and range editing integration gate", () => {
  it("1. Clipboard fragment serialization", () => {
    const a = makeLiveNote("s1", "piano");
    const state = stateWith([a]);
    const copy = executeCopySelectionV1({
      state,
      payload: { scope: scopeFrom([a]), includeSupportedMetadata: true },
      measures: MEASURES,
    });
    expect(copy.status).toBe("applied");
    const json = JSON.stringify(copy.fragment);
    const parsed = normalizeClipboardFragment(JSON.parse(json));
    expect(validateClipboardFragment(parsed).ok).toBe(true);
    expect(parsed.version).toBe(CLIPBOARD_FRAGMENT_VERSION);
  });

  it("2. Rational relative positions", () => {
    const a = makeLiveNote("r1", "piano", { time: 1 });
    const state = stateWith([a]);
    const copy = executeCopySelectionV1({
      state,
      payload: { scope: scopeFrom([a]), includeSupportedMetadata: false },
      measures: MEASURES,
    });
    const entry = copy.fragment!.notes[0]!;
    expect(entry.relativeMeasureOffset).toBe(0);
    expect(normalizeRational(entry.relativePosition)).toEqual(
      normalizeRational({ numerator: 1, denominator: 4 })
    );
    expect(compareRational(entry.relativePosition, zeroOffset())).toBe(1);
  });

  it("3. Copy one note", () => {
    const a = makeLiveNote("n1", "violin1", { pitch: "A4" });
    const copy = executeCopySelectionV1({
      state: stateWith([a]),
      payload: { scope: scopeFrom([a]), includeSupportedMetadata: false },
      measures: MEASURES,
    });
    expect(copy.fragment!.notes).toHaveLength(1);
    expect(copy.fragment!.notes[0]?.note.pitch).toBe("A4");
  });

  it("4. Copy chord", () => {
    const c1 = makeLiveNote("c1", "piano", { pitch: "C4" });
    const c2 = makeLiveNote("c2", "piano", { pitch: "E4" });
    const c3 = makeLiveNote("c3", "piano", { pitch: "G4" });
    const copy = executeCopySelectionV1({
      state: stateWith([c1, c2, c3]),
      payload: {
        scope: scopeFrom([c1, c2, c3]),
        includeSupportedMetadata: false,
      },
      measures: MEASURES,
    });
    expect(copy.fragment!.notes).toHaveLength(3);
  });

  it("5. Copy multi-staff range", () => {
    const u = makeLiveNote("pu", "piano", { pitch: "C5", staffIndex: 0 });
    const l = makeLiveNote("pl", "piano", { pitch: "C3", staffIndex: 1 });
    const copy = executeCopySelectionV1({
      state: stateWith([u, l]),
      payload: { scope: scopeFrom([u, l]), includeSupportedMetadata: false },
      measures: MEASURES,
    });
    expect(copy.fragment!.lanes.length).toBe(2);
  });

  it("6. Copy multi-instrument range", () => {
    const vn = makeLiveNote("vn", "violin1");
    const va = makeLiveNote("va", "viola");
    const copy = executeCopySelectionV1({
      state: stateWith([vn, va]),
      payload: {
        scope: scopeFrom([vn, va]),
        includeSupportedMetadata: false,
      },
      measures: MEASURES,
    });
    expect(copy.fragment!.notes).toHaveLength(2);
    expect(new Set(copy.fragment!.lanes.map((l) => String(l.sourceInstrumentId))).size).toBe(2);
  });

  it("7. Copy creates no history/revision/invalidation", () => {
    const a = makeLiveNote("nh", "piano");
    const state = stateWith([a], {}, 4);
    const copy = executeCopySelectionV1({
      state,
      payload: { scope: scopeFrom([a]), includeSupportedMetadata: false },
      measures: MEASURES,
    });
    expect(
      verifyClipboardCopySideEffects({
        result: copy,
        revisionBefore: 4,
        revisionAfter: Number(copy.state.editRevision),
      })
    ).toBeNull();
  });

  it("8. Atomic Cut", () => {
    const a = makeLiveNote("cutA", "piano");
    const b = makeLiveNote("cutB", "piano", { time: 2 });
    const adapter = createInMemoryEditHistoryAdapter();
    const cut = executeCutSelectionV1({
      state: stateWith([a, b]),
      payload: {
        scope: scopeFrom([a, b]),
        includeSupportedMetadata: true,
      },
      measures: MEASURES,
      historyAdapter: adapter,
    });
    expect(cut.status).toBe("applied");
    expect(cut.state.tracks.strings).toHaveLength(0);
    expect(cut.fragment!.notes).toHaveLength(2);
    expect(cut.historyEntryCreated).toBe(true);
  });

  it("9. Failed Cut rollback", () => {
    const a = makeLiveNote("fail", "piano");
    const state = stateWith([a]);
    const store = createInMemoryClipboardFragmentStore();
    const prior = executeCopySelectionV1({
      state,
      payload: { scope: scopeFrom([a]), includeSupportedMetadata: false },
      measures: MEASURES,
    });
    commitCopySelectionToClipboard(prior, store);
    const stale = scopeFrom([a]);
    stale.entities[0] = {
      ...stale.entities[0]!,
      noteId: asNoteId("missing"),
    };
    stale.noteIds = [asNoteId("missing")];
    const cut = executeCutSelectionV1({
      state,
      payload: { scope: stale, includeSupportedMetadata: false },
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(cut.status).toBe("rejected");
    expect(findNote(state, "fail")).toBeDefined();
    expect(store.read()?.notes[0]?.sourceNoteId).toBe(asNoteId("fail"));
  });

  it("10–14. Paste single / chord / Piano / Harp / multi-instrument", () => {
    const run = (
      entries: Array<ReturnType<typeof makeLiveNote>>,
      instruments: string[],
      options?: Parameters<typeof executePasteClipboardV1>[0]["payload"]["options"]
    ) => {
      const state = stateWith(entries);
      const copy = executeCopySelectionV1({
        state,
        payload: {
          scope: scopeFrom(entries),
          includeSupportedMetadata: false,
        },
        measures: MEASURES,
      });
      return executePasteClipboardV1({
        state,
        payload: {
          destination: dest(instruments[0]!),
          fragmentSnapshot: copy.fragment!,
          options,
        },
        pasteContext: pasteContextFor(instruments),
        scoreDocument: documentSlice,
        voiceDefinitions: allVoiceDefs(...instruments),
        measures: MEASURES,
        historyAdapter: createInMemoryEditHistoryAdapter(),
      });
    };

    expect(run([makeLiveNote("p1", "piano")], ["piano"]).status).toBe(
      "applied"
    );
    expect(
      run(
        [
          makeLiveNote("ch1", "piano", { pitch: "C4" }),
          makeLiveNote("ch2", "piano", { pitch: "E4" }),
          makeLiveNote("ch3", "piano", { pitch: "G4" }),
        ],
        ["piano"]
      ).status
    ).toBe("applied");

    const piano = run(
      [
        makeLiveNote("pu", "piano", { staffIndex: 0, pitch: "E5" }),
        makeLiveNote("pl", "piano", { staffIndex: 1, pitch: "E3" }),
      ],
      ["piano"],
      { staffMapping: "relative" }
    );
    expect(piano.status).toBe("applied");
    expect(piano.plan?.generatedNoteIds).toHaveLength(2);

    const harp = run(
      [
        makeLiveNote("hu", "harp", { staffIndex: 0, pitch: "G5" }),
        makeLiveNote("hl", "harp", { staffIndex: 1, pitch: "G3" }),
      ],
      ["harp"],
      { staffMapping: "relative" }
    );
    expect(harp.status).toBe("applied");

    const multi = run(
      [makeLiveNote("vn", "violin1"), makeLiveNote("va", "viola")],
      ["violin1", "viola"],
      { instrumentMapping: "relativeOrder", staffMapping: "relative" }
    );
    expect(multi.status).toBe("applied");
    expect(multi.plan?.generatedNoteIds).toHaveLength(2);
  });

  it("15. Invalid group rolls back all", () => {
    // Fill measure 0 of piano so paste into MEASURE_0 overlaps on that instrument.
    const blocker = makeLiveNote("block", "piano", { time: 0, duration: 4 });
    const state = stateWith([blocker]);
    const fragNotes = [
      makeLiveNote("ok", "violin1"),
      makeLiveNote("bad", "piano"),
    ];
    const clean = stateWith(fragNotes);
    const copy = executeCopySelectionV1({
      state: clean,
      payload: {
        scope: scopeFrom(fragNotes),
        includeSupportedMetadata: false,
      },
      measures: MEASURES,
    });
    const paste = executePasteClipboardV1({
      state,
      payload: {
        destination: dest("violin1", { measureId: MEASURE_0 }),
        fragmentSnapshot: copy.fragment!,
        options: {
          instrumentMapping: "explicit",
          explicitInstrumentMap: {
            violin1: asInstrumentId("violin1"),
            piano: asInstrumentId("piano"),
          },
          staffMapping: "explicit",
          explicitStaffMap: {
            [String(staffFor("violin1"))]: staffFor("violin1"),
            [String(staffFor("piano"))]: staffFor("piano"),
          },
        },
      },
      pasteContext: pasteContextFor(["violin1", "piano"]),
      scoreDocument: documentSlice,
      voiceDefinitions: allVoiceDefs("violin1", "piano"),
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(paste.status).toBe("rejected");
    expect(paste.historyEntryCreated).toBe(false);
    expect(state.tracks.strings).toHaveLength(1);
    expect(state.tracks.strings[0]?.id).toBe("block");
  });

  it("16–17. New IDs / multiple pastes distinct IDs", () => {
    const a = makeLiveNote("src", "piano");
    const state = stateWith([a]);
    const copy = executeCopySelectionV1({
      state,
      payload: { scope: scopeFrom([a]), includeSupportedMetadata: false },
      measures: MEASURES,
    });
    const paste1 = executePasteClipboardV1({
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
    const paste2 = executePasteClipboardV1({
      state: paste1.state,
      payload: {
        destination: dest("piano", {
          position: { numerator: 1, denominator: 4 },
        }),
        fragmentSnapshot: copy.fragment!,
      },
      pasteContext: pasteContextFor(["piano"]),
      scoreDocument: documentSlice,
      voiceDefinitions: allVoiceDefs("piano"),
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(paste1.status).toBe("applied");
    expect(paste2.status).toBe("applied");
    const id1 = String(paste1.plan!.generatedNoteIds[0]);
    const id2 = String(paste2.plan!.generatedNoteIds[0]);
    expect(id1).not.toBe("src");
    expect(id2).not.toBe("src");
    expect(id1).not.toBe(id2);
  });

  it("18–20. Paste history / revision / Undo Redo IDs", () => {
    const a = makeLiveNote("hist", "piano");
    const state = stateWith([a], {}, 2);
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
    });
    expect(paste.status).toBe("applied");
    expect(
      verifyClipboardHistoryShape({
        result: paste,
        revisionBefore: 2,
        revisionAfter: Number(paste.state.editRevision),
        historyPastLengthBefore: 0,
        historyPastLengthAfter: adapter.getPastLength(),
      })
    ).toBeNull();
    const generated = paste.plan!.generatedNoteIds.map(String);
    const undone = adapter.undo(paste.state);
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

  it("21. Range Delete", () => {
    const a = makeLiveNote("d1", "violin1");
    const b = makeLiveNote("d2", "violin1", { time: 2 });
    const result = executeDeleteRangeV1({
      state: stateWith([a, b]),
      payload: { selection: selectionFrom([a]) },
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(result.status).toBe("applied");
    expect(findNote(result.state, "d1")).toBeUndefined();
    expect(findNote(result.state, "d2")?.time).toBe(2);
  });

  it("22. Range Duplicate", () => {
    const a = makeLiveNote("dup", "piano");
    const result = executeDuplicateRangeV1({
      state: stateWith([a]),
      payload: {
        selection: selectionFrom([a]),
        destination: dest("piano"),
      },
      pasteContext: pasteContextFor(["piano"]),
      scoreDocument: documentSlice,
      voiceDefinitions: allVoiceDefs("piano"),
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(result.status).toBe("applied");
    expect(result.generatedNoteIds[0]).not.toBe(asNoteId("dup"));
    expect(findNote(result.state, "dup")).toBeDefined();
  });

  it("23–25. Chromatic / diatonic transpose; staff/voice/time preserved", () => {
    const a = makeLiveNote("xp", "piano", {
      pitch: "C4",
      time: 1,
      duration: 2,
    });
    const state = stateWith([a]);
    const staff = state.noteRouting.assignments.xp?.staffId;
    const voice = state.voiceRouting!.assignments.xp?.voiceId;

    const chromatic = executeTransposeRangeV1({
      state,
      payload: {
        selection: selectionFrom([a]),
        interval: { type: "chromatic", semitones: 2 },
        preserveSpellingPolicy: "chromatic",
      },
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
      scoreDocument: documentSlice,
      voiceDefinitions: allVoiceDefs("piano"),
    });
    expect(chromatic.status).toBe("applied");
    expect(findNote(chromatic.state, "xp")?.pitch).toBe("D4");

    const diatonic = executeTransposeRangeV1({
      state: chromatic.state,
      payload: {
        selection: selectionFrom([a]),
        interval: { type: "diatonic", steps: 1, direction: "up" },
        preserveSpellingPolicy: "bestEffort",
      },
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
      scoreDocument: documentSlice,
      voiceDefinitions: allVoiceDefs("piano"),
    });
    expect(diatonic.status).toBe("applied");
    const note = findNote(diatonic.state, "xp")!;
    expect(note.time).toBe(1);
    expect(note.duration).toBe(2);
    expect(diatonic.state.noteRouting.assignments.xp?.staffId).toBe(staff);
    expect(diatonic.state.voiceRouting!.assignments.xp?.voiceId).toBe(voice);
    expect(note.id).toBe("xp");
  });

  it("26–27. Tie conflict rejected; glissando revalidated", () => {
    const t1 = makeLiveNote("t1", "violin1", { pitch: "C4", time: 0 });
    const t2 = makeLiveNote("t2", "violin1", { pitch: "C4", time: 1 });
    const tieState = stateWith([t1, t2], {
      ties: {
        ties: {
          tie1: {
            relation: "tie",
            id: asTieRelationId("tie1"),
            instrumentId: asInstrumentId("violin1"),
            voiceId: t1.voiceId,
            fromNoteId: asNoteId("t1"),
            toNoteId: asNoteId("t2"),
            placement: "auto",
            origin: "explicit",
          },
        },
      },
    });
    const tieReject = executeTransposeRangeV1({
      state: tieState,
      payload: {
        selection: selectionFrom([t1]),
        interval: { type: "chromatic", semitones: 2 },
        preserveSpellingPolicy: "chromatic",
      },
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
      scoreDocument: documentSlice,
      voiceDefinitions: allVoiceDefs("violin1"),
    });
    expect(tieReject.status).toBe("rejected");

    const g1 = makeLiveNote("g1", "violin1", { pitch: "C4", time: 0 });
    const g2 = makeLiveNote("g2", "violin1", { pitch: "E4", time: 2 });
    const glissState = stateWith([g1, g2], {
      performanceMarks: {
        ...emptyPerformanceMarkState(),
        glissandos: {
          gl1: {
            mark: "glissando",
            id: asGlissandoId("gl1"),
            instrumentId: asInstrumentId("violin1"),
            voiceId: g1.voiceId,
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
    const both = executeTransposeRangeV1({
      state: glissState,
      payload: {
        selection: selectionFrom([g1, g2]),
        interval: { type: "chromatic", semitones: 2 },
        preserveSpellingPolicy: "chromatic",
      },
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
      scoreDocument: documentSlice,
      voiceDefinitions: allVoiceDefs("violin1"),
    });
    expect(both.status).toBe("applied");
    const samePitch = executeTransposeRangeV1({
      state: glissState,
      payload: {
        selection: selectionFrom([g1]),
        interval: { type: "chromatic", semitones: 4 },
        preserveSpellingPolicy: "chromatic",
      },
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
      scoreDocument: documentSlice,
      voiceDefinitions: allVoiceDefs("violin1"),
    });
    expect(samePitch.status).toBe("rejected");
  });

  it("28–35. Relation / group / expressive / performance remapping + policies", () => {
    const a = makeLiveNote("m1", "piano", { pitch: "C4", time: 0 });
    const b = makeLiveNote("m2", "piano", { pitch: "E4", time: 1 });
    const staffId = a.staffId;
    const state = stateWith([a, b], {
      ties: {
        ties: {
          tie1: {
            relation: "tie",
            id: asTieRelationId("tie1"),
            instrumentId: asInstrumentId("piano"),
            voiceId: a.voiceId,
            fromNoteId: asNoteId("m1"),
            toNoteId: asNoteId("m2"),
            placement: "auto",
            origin: "explicit",
          },
        },
      },
      slurs: {
        slurs: {
          slur1: {
            relation: "slur",
            id: asSlurRelationId("slur1"),
            instrumentId: asInstrumentId("piano"),
            voiceId: a.voiceId,
            startNoteId: asNoteId("m1"),
            endNoteId: asNoteId("m2"),
            placement: "auto",
            origin: "explicit",
          },
        },
      },
      tuplets: {
        tuplets: {
          tup1: {
            relation: "tuplet",
            id: asTupletGroupId("tup1"),
            instrumentId: asInstrumentId("piano"),
            voiceId: a.voiceId,
            noteIds: [asNoteId("m1"), asNoteId("m2")],
            actualNotes: 3,
            normalNotes: 2,
            bracket: "auto",
            numberDisplay: "ratio",
            origin: "explicit",
          },
        },
      },
      beamOverrides: {
        overrides: {
          beam1: {
            relation: "beamOverride",
            id: asBeamOverrideId("beam1"),
            instrumentId: asInstrumentId("piano"),
            voiceId: a.voiceId,
            noteIds: [asNoteId("m1"), asNoteId("m2")],
            mode: "beam",
            origin: "explicit",
          },
        },
      },
      expressiveMarks: {
        ...emptyExpressiveMarkState(),
        articulations: {
          art1: {
            mark: "articulation",
            id: asArticulationId("art1"),
            instrumentId: asInstrumentId("piano"),
            voiceId: a.voiceId,
            target: { type: "note", noteId: asNoteId("m1") },
            kind: "staccato",
            placement: "auto",
            origin: "explicit",
          },
        },
        dynamics: {
          dyn1: {
            mark: "dynamic",
            id: asDynamicMarkId("dyn1"),
            anchor: anchor("piano", staffId),
            kind: "f",
            placement: "below",
            origin: "explicit",
          },
        },
        expressionTexts: {
          ex1: {
            mark: "expressionText",
            id: asExpressionTextId("ex1"),
            anchor: anchor("piano", staffId),
            category: "expression",
            text: "dolce",
            placement: "above",
            textStyle: "italic",
            origin: "explicit",
          },
        },
      },
      performanceMarks: {
        ...emptyPerformanceMarkState(),
        pedals: {
          ped1: {
            mark: "pedal",
            id: asPedalSpanId("ped1"),
            instrumentId: asInstrumentId("piano"),
            staffId,
            start: anchor("piano", staffId),
            end: {
              ...anchor("piano", staffId),
              position: { numerator: 1, denominator: 4 },
            },
            kind: "sustain",
            style: "line",
            origin: "explicit",
          },
        },
        ottavas: {
          ott1: {
            mark: "ottava",
            id: asOttavaSpanId("ott1"),
            instrumentId: asInstrumentId("piano"),
            staffId,
            start: anchor("piano", staffId),
            end: {
              ...anchor("piano", staffId),
              position: { numerator: 1, denominator: 4 },
            },
            kind: "8va",
            placement: "above",
            origin: "explicit",
          },
        },
        arpeggios: {
          arp1: {
            mark: "arpeggio",
            id: asArpeggioId("arp1"),
            instrumentId: asInstrumentId("piano"),
            targetNoteIds: [asNoteId("m1"), asNoteId("m2")],
            direction: "up",
            style: "normal",
            spansStaves: false,
            origin: "explicit",
          },
        },
      },
    });

    const copy = executeCopySelectionV1({
      state,
      payload: {
        scope: scopeFrom([a, b]),
        includeSupportedMetadata: true,
        metadataPolicy: "completeDependencies",
      },
      measures: MEASURES,
    });
    expect(copy.status).toBe("applied");
    expect(copy.fragment!.metadata.relations.some((r) => r.kind === "tie")).toBe(
      true
    );
    expect(
      copy.fragment!.metadata.relations.some((r) => r.kind === "tuplet")
    ).toBe(true);
    expect(
      copy.fragment!.metadata.expressiveMarks.some((m) => m.kind === "articulation")
    ).toBe(true);
    expect(
      copy.fragment!.metadata.staffTimeSpans.some((s) => s.kind === "pedal")
    ).toBe(true);

    const paste = executePasteClipboardV1({
      state,
      payload: {
        destination: dest("piano"),
        fragmentSnapshot: copy.fragment!,
        options: { metadataPolicy: "completeDependencies" },
      },
      pasteContext: pasteContextFor(["piano"]),
      scoreDocument: documentSlice,
      voiceDefinitions: allVoiceDefs("piano"),
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(paste.status).toBe("applied");
    expect(
      Object.values(paste.state.ties!.ties).some((t) =>
        String(t.id).startsWith("paste-tie-")
      )
    ).toBe(true);
    expect(
      Object.values(paste.state.tuplets!.tuplets).some((t) =>
        String(t.id).startsWith("paste-tuplet-")
      )
    ).toBe(true);
    expect(
      Object.values(paste.state.beamOverrides!.overrides).some((o) =>
        String(o.id).startsWith("paste-beam-")
      )
    ).toBe(true);
    expect(
      Object.values(paste.state.expressiveMarks!.articulations).some((m) =>
        String(m.id).startsWith("paste-art-")
      )
    ).toBe(true);
    expect(
      Object.values(paste.state.expressiveMarks!.dynamics).some((m) =>
        String(m.id).startsWith("paste-dyn-")
      )
    ).toBe(true);
    expect(
      Object.values(paste.state.performanceMarks!.pedals).some((m) =>
        String(m.id).startsWith("paste-ped-")
      )
    ).toBe(true);
    expect(
      Object.values(paste.state.performanceMarks!.ottavas).some((m) =>
        String(m.id).startsWith("paste-ott-")
      )
    ).toBe(true);
    // 33. Ottava remapping must not alter stored pitch.
    const pastedPitch = findNote(
      paste.state,
      String(paste.plan!.generatedNoteIds[0])
    )?.pitch;
    expect(pastedPitch).toBe("C4");
    expect(findNote(paste.state, "m1")?.pitch).toBe("C4");

    // 34. Partial dependencies omitted
    const partial = executeCopySelectionV1({
      state,
      payload: {
        scope: scopeFrom([a]),
        includeSupportedMetadata: true,
        metadataPolicy: "completeDependencies",
      },
      measures: MEASURES,
    });
    expect(partial.fragment!.metadata.relations.some((r) => r.kind === "tie")).toBe(
      false
    );
    expect(
      partial.diagnostics.some(
        (d) => d.code === CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_METADATA_INCOMPLETE
      )
    ).toBe(true);

    // 35. Strict mode rejects
    const strict = executeCopySelectionV1({
      state,
      payload: {
        scope: scopeFrom([a]),
        includeSupportedMetadata: true,
        metadataPolicy: "strictComplete",
      },
      measures: MEASURES,
    });
    expect(strict.status).toBe("rejected");
  });

  it("36–37. Full Score ↔ Current Part sync; no duplicates", () => {
    const a = makeLiveNote("sync", "piano");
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
    const ids = paste.plan!.generatedNoteIds.map(String);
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
    const allIds = collectTrackNoteIds(paste.state.tracks);
    expect(new Set(allIds).size).toBe(allIds.length);
  });

  it("38–40. Invalidation precision / reuse / selection-only", () => {
    const a = makeLiveNote("inv", "piano");
    const state = stateWith([a]);
    const cut = executeCutSelectionV1({
      state,
      payload: { scope: scopeFrom([a]), includeSupportedMetadata: false },
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
      systemMapping: buildClipboardSystemMapping({
        measureByNoteId: { inv: MEASURE_0 },
        systemsByMeasureId: {
          [String(MEASURE_0)]: [SYS_A],
          [String(MEASURE_1)]: [SYS_B],
        },
        systemsByStaffId: { [String(a.staffId)]: [SYS_A] },
        systemsByInstrumentId: { piano: [SYS_A] },
        allSystemIds: [SYS_A, SYS_B],
      }),
    });
    expect(cut.status).toBe("applied");
    expect(cut.invalidationPlan.affectedSystemIds).toContain(SYS_A);
    expect(cut.invalidationPlan.affectedSystemIds).not.toContain(SYS_B);
    expect(cut.invalidationPlan.invalidateAllSystems).toBe(false);

    const inv = deriveClipboardInvalidationWithDiagnostics({
      changeSet: cut.changeSet,
      systemMapping: buildClipboardSystemMapping({
        measureByNoteId: { inv: MEASURE_0 },
        systemsByMeasureId: {
          [String(MEASURE_0)]: [SYS_A],
          [String(MEASURE_1)]: [SYS_B],
        },
        systemsByStaffId: { [String(a.staffId)]: [SYS_A] },
        systemsByInstrumentId: { piano: [SYS_A] },
        allSystemIds: [SYS_A, SYS_B],
      }),
    });
    expect(inv.plan.affectedSystemIds).not.toContain(SYS_B);

    const selection = selectAfterClipboardPaste({
      plannedInserts: [],
      systemId: String(SYS_A),
    });
    expect(selection.selectedEntities).toHaveLength(0);
    expect(
      verifyClipboardSelectionOnlyNoInvalidation({
        invalidationPlan: EMPTY_EDIT_INVALIDATION_PLAN,
      })
    ).toBeNull();
  });

  it("41–42. Save/load round-trip; clipboard not in project document", () => {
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
    const loaded = JSON.parse(JSON.stringify(snapshot));
    for (const id of paste.plan!.generatedNoteIds.map(String)) {
      expect(loaded.tracks.strings.some((n: { id: string }) => n.id === id)).toBe(
        true
      );
    }
    expect(assertClipboardAbsentFromHistorySnapshot(loaded)).toBeNull();
    expect(Object.keys(loaded)).not.toContain("clipboard");

    const typeSource = readFileSync(
      join(process.cwd(), "src/types/orchestralScore.ts"),
      "utf8"
    );
    expect(typeSource.includes("ClipboardFragment")).toBe(false);
  });

  it("43–46. MIDI / AI / playback / export isolation", () => {
    const a = makeLiveNote("iso", "piano");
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

    const sources = readClipboardSources().map((f) => readFileSync(f, "utf8"));
    const joined = sources.join("\n");
    expect(joined.includes("from \"midi\"")).toBe(false);
    expect(joined.includes("@/harmony/ai")).toBe(false);
    expect(joined.includes("exportScore")).toBe(false);
    expect(joined.includes("navigator.clipboard")).toBe(false);
  });

  it("47–48. Full Score clipboard + measure structure + mark editing surface-activated (3F.9/3G.9)", () => {
    expect(isFullScoreSurfaceMutationAllowed("PASTE_CLIPBOARD_V1")).toBe(true);
    expect(isFullScoreSurfaceMutationAllowed("COPY_SELECTION_V1")).toBe(true);
    expect(isFullScoreSurfaceMutationAllowed("CUT_SELECTION_V1")).toBe(true);
    expect(isFullScoreSurfaceMutationAllowed("DELETE_RANGE_V1")).toBe(true);
    expect(isFullScoreSurfaceMutationAllowed("TRANSPOSE_RANGE_V1")).toBe(true);
    expect(isFullScoreSurfaceMutationAllowed("INSERT_MEASURE_V1")).toBe(true);
    expect(isFullScoreSurfaceMutationAllowed("DELETE_MEASURE_V1")).toBe(true);
    expect(isFullScoreSurfaceMutationAllowed("ADD_TIE_V1")).toBe(false);
    expect(isFullScoreSurfaceMutationAllowed("ADD_DYNAMIC_V1")).toBe(true);
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST.length).toBe(countFullScoreSurfaceAllowlistFromSlices());
  });

  describe("architectural assertions", () => {
    it("ClipboardFragment has no store snapshot / DOM / VexFlow / pixels", () => {
      const sources = readClipboardSources();
      for (const file of sources) {
        const src = readFileSync(file, "utf8");
        expect(src.includes("from \"react\"")).toBe(false);
        expect(src.includes("from 'react'")).toBe(false);
        expect(src.includes("zustand")).toBe(false);
        expect(src.includes("vexflow")).toBe(false);
        expect(src.includes("document.createElement")).toBe(false);
        expect(src.includes("getBoundingClientRect")).toBe(false);
      }
      expect(
        readFileSync(join(MODULE_ROOT, "types.ts"), "utf8").includes(
          "pixel"
        )
      ).toBe(false);
    });

    it("Paste planning is pure; execution uses EditTransaction + EditingIdFactory", () => {
      const planner = readFileSync(
        join(MODULE_ROOT, "pastePlanner.ts"),
        "utf8"
      );
      expect(planner.includes("dispatchEditTransaction")).toBe(false);
      expect(planner.includes("historyAdapter")).toBe(false);

      const commands = readFileSync(
        join(MODULE_ROOT, "pasteCommands.ts"),
        "utf8"
      );
      expect(commands.includes("dispatchEditTransaction")).toBe(true);
      expect(commands.includes("createEditTransaction")).toBe(true);
      expect(commands.includes("createSequentialEditingIdFactory")).toBe(true);

      const a = makeLiveNote("idchk", "piano");
      const state = stateWith([a]);
      const copy = executeCopySelectionV1({
        state,
        payload: { scope: scopeFrom([a]), includeSupportedMetadata: false },
        measures: MEASURES,
      });
      const planned = planClipboardPaste({
        state,
        fragment: copy.fragment!,
        destination: dest("piano"),
        options: {},
        context: pasteContextFor(["piano"]),
      });
      expect(planned.ok).toBe(true);
      expect(String(planned.plan!.generatedNoteIds[0])).not.toBe("idchk");
    });

    it("Clipboard retained after paste; not required OS clipboard", () => {
      const a = makeLiveNote("os", "piano");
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
      const rejectedCut: CutSelectionResult = {
        status: "rejected",
        state,
        fragment: null,
        changeSet: EMPTY_EDIT_CHANGE_SET,
        diagnostics: [],
        historyEntryCreated: false,
        revisionIncremented: false,
        invalidationPlan: EMPTY_EDIT_INVALIDATION_PLAN,
        command: {
          type: "CUT_SELECTION_V1",
          id: copy.command.id,
          version: 1,
          source: "system",
          payload: {
            scope: scopeFrom([a]),
            includeSupportedMetadata: false,
          },
        },
      };
      commitCutSelectionToClipboard(rejectedCut, store);
      expect(store.read()).not.toBeNull();
    });

    it("No measure creation/deletion APIs added in clipboard module", () => {
      const joined = readClipboardSources()
        .map((f) => readFileSync(f, "utf8"))
        .join("\n");
      expect(joined.includes("INSERT_MEASURE")).toBe(false);
      expect(joined.includes("DELETE_MEASURE")).toBe(false);
      expect(joined.includes("createMeasure")).toBe(false);
    });
  });
});
