/**
 * Phase 3E.2 — COPY_SELECTION_V1 / CUT_SELECTION_V1 command tests.
 * No paste. No UI wiring.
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
  asDynamicMarkId,
  emptyExpressiveMarkState,
} from "@/types/expressiveMarks";
import {
  asOttavaSpanId,
  asPedalSpanId,
  emptyPerformanceMarkState,
} from "@/types/performanceMarks";
import {
  asEditRevision,
  createEmptyCommandBusHistoryState,
  createInMemoryEditHistoryAdapter,
  withCommandBusHistoryFields,
  type CommandBusHistoryState,
} from "@/lib/editing/commandBus";
import {
  CLIPBOARD_DIAGNOSTIC_CODES,
  COPY_SELECTION_V1,
  CUT_SELECTION_V1,
  createInMemoryClipboardFragmentStore,
  createCopySelectionCommand,
  createCutSelectionCommand,
  executeCopySelectionV1,
  executeCutSelectionV1,
  normalizeClipboardSelectionScope,
  runCopySelectionWithClipboard,
  runCutSelectionWithClipboard,
  type ClipboardSelectionScope,
} from "@/lib/clipboard";

const MODULE_ROOT = join(process.cwd(), "src/lib/clipboard");

const projectId = asProjectId("phase3e2-copy-cut");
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

function freezeDeep<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.freeze(value);
    for (const child of Object.values(value as object)) {
      freezeDeep(child);
    }
  }
  return value;
}

function staffFor(legacy: string, index: 0 | 1 = 0) {
  return findStaffForLegacyInstrument(documentSlice, legacy, index)!;
}

function voice1(instrumentId: string, staffId: StaffId) {
  return resolvePartVoiceCatalog({
    instrumentId,
    orchestralDocument: {
      ...documentSlice,
      noteRouting: emptyNoteRoutingState(),
    } as never,
  })!.voices.find(
    (v) => v.ordinal === 1 && String(v.homeStaffId) === String(staffId)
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

function scopeFrom(
  entries: Array<{
    note: Note;
    staffId: StaffId;
    voiceId: ReturnType<typeof voice1>;
    instrument: string;
    measureId?: typeof MEASURE_0;
  }>,
  revision = 1
): ClipboardSelectionScope {
  return normalizeClipboardSelectionScope({
    entities: entries.map((e) => ({
      noteId: asNoteId(e.note.id),
      instrumentId: asInstrumentId(e.instrument),
      staffId: e.staffId,
      voiceId: e.voiceId,
      measureId: e.measureId ?? MEASURE_0,
    })),
    noteIds: [],
    instrumentIds: [],
    staffIds: [],
    measureIds: [],
    sourceSelectionRevision: revision,
  }).scope;
}

function snapshotFrom(input: {
  notes: Note[];
  routing: Array<{
    noteId: string;
    staffId: StaffId;
    voiceId: ReturnType<typeof voice1>;
  }>;
  ties?: CommandBusHistoryState["ties"];
  expressiveMarks?: CommandBusHistoryState["expressiveMarks"];
  performanceMarks?: CommandBusHistoryState["performanceMarks"];
  revision?: number;
}): CommandBusHistoryState {
  const empty = createEmptyCommandBusHistoryState(
    asEditRevision(input.revision ?? 0)
  );
  const noteRouting = emptyNoteRoutingState();
  const voiceRouting = emptyVoiceRoutingState();
  for (const entry of input.routing) {
    noteRouting.assignments[entry.noteId] = {
      noteId: asNoteId(entry.noteId),
      staffId: entry.staffId,
      origin: "explicit",
    };
    voiceRouting.assignments[entry.noteId] = {
      noteId: asNoteId(entry.noteId),
      voiceId: entry.voiceId,
      origin: "explicit",
    };
  }
  return withCommandBusHistoryFields(
    {
      ...empty,
      tracks: { ...emptyTracks(), strings: input.notes },
      noteRouting,
      voiceRouting,
      ties: input.ties ?? emptyTieRelationState(),
      expressiveMarks: input.expressiveMarks ?? emptyExpressiveMarkState(),
      performanceMarks:
        input.performanceMarks ?? emptyPerformanceMarkState(),
    },
    asEditRevision(input.revision ?? 0)
  );
}

describe("Phase 3E.2 COPY_SELECTION_V1 and CUT_SELECTION_V1", () => {
  it("1. Copy one note", () => {
    const a = makeNote("n1", "piano", { pitch: "E4", time: 1 });
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "n1", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const store = createInMemoryClipboardFragmentStore();
    const result = runCopySelectionWithClipboard(
      {
        state,
        payload: {
          scope: scopeFrom([a]),
          includeSupportedMetadata: true,
        },
        measures: MEASURES,
      },
      store
    );
    expect(result.status).toBe("applied");
    expect(result.command.type).toBe(COPY_SELECTION_V1);
    expect(result.fragment?.notes).toHaveLength(1);
    expect(result.fragment?.notes[0]?.note.pitch).toBe("E4");
    expect(store.read()?.notes[0]?.sourceNoteId).toBe("n1");
    expect(state.tracks.strings).toHaveLength(1);
  });

  it("2. Copy one chord", () => {
    const c = makeNote("c1", "piano", { pitch: "C4", time: 0 });
    const e = makeNote("c2", "piano", { pitch: "E4", time: 0 });
    const g = makeNote("c3", "piano", { pitch: "G4", time: 0 });
    const state = snapshotFrom({
      notes: [c.note, e.note, g.note],
      routing: [
        { noteId: "c1", staffId: c.staffId, voiceId: c.voiceId },
        { noteId: "c2", staffId: e.staffId, voiceId: e.voiceId },
        { noteId: "c3", staffId: g.staffId, voiceId: g.voiceId },
      ],
    });
    const result = executeCopySelectionV1({
      state,
      payload: {
        scope: scopeFrom([c, e, g]),
        includeSupportedMetadata: false,
      },
      measures: MEASURES,
    });
    expect(result.status).toBe("applied");
    expect(result.fragment?.notes).toHaveLength(3);
    expect(result.fragment?.notes.map((n) => n.note.pitch).sort()).toEqual([
      "C4",
      "E4",
      "G4",
    ]);
  });

  it("3. Copy range", () => {
    const a = makeNote("r1", "piano", { time: 0 });
    const b = makeNote("r2", "piano", { time: 1 });
    const c = makeNote("r3", "piano", { time: 2 });
    const state = snapshotFrom({
      notes: [a.note, b.note, c.note],
      routing: [
        { noteId: "r1", staffId: a.staffId, voiceId: a.voiceId },
        { noteId: "r2", staffId: b.staffId, voiceId: b.voiceId },
        { noteId: "r3", staffId: c.staffId, voiceId: c.voiceId },
      ],
    });
    const result = executeCopySelectionV1({
      state,
      payload: {
        scope: scopeFrom([a, b, c]),
        includeSupportedMetadata: false,
      },
      measures: MEASURES,
    });
    expect(result.status).toBe("applied");
    expect(result.fragment?.notes).toHaveLength(3);
    expect(
      result.fragment?.notes.map((n) => n.sourceNoteId)
    ).toEqual(["r1", "r2", "r3"]);
  });

  it("4. Copy multi-staff selection", () => {
    const upper = makeNote("u1", "piano", { staffIndex: 0, pitch: "C5" });
    const lower = makeNote("l1", "piano", { staffIndex: 1, pitch: "C3" });
    const state = snapshotFrom({
      notes: [upper.note, lower.note],
      routing: [
        { noteId: "u1", staffId: upper.staffId, voiceId: upper.voiceId },
        { noteId: "l1", staffId: lower.staffId, voiceId: lower.voiceId },
      ],
    });
    const result = executeCopySelectionV1({
      state,
      payload: {
        scope: scopeFrom([upper, lower]),
        includeSupportedMetadata: true,
      },
      measures: MEASURES,
    });
    expect(result.status).toBe("applied");
    expect(result.fragment?.lanes.length).toBeGreaterThanOrEqual(2);
    expect(
      new Set(result.fragment!.notes.map((n) => n.sourceStaffId)).size
    ).toBe(2);
  });

  it("5. Copy multi-instrument selection", () => {
    const vn = makeNote("vn1", "violin1", { pitch: "A4" });
    const vc = makeNote("vc1", "cello", { pitch: "C3" });
    const state = snapshotFrom({
      notes: [vn.note, vc.note],
      routing: [
        { noteId: "vn1", staffId: vn.staffId, voiceId: vn.voiceId },
        { noteId: "vc1", staffId: vc.staffId, voiceId: vc.voiceId },
      ],
    });
    const result = executeCopySelectionV1({
      state,
      payload: {
        scope: scopeFrom([vn, vc]),
        includeSupportedMetadata: true,
      },
      measures: MEASURES,
    });
    expect(result.status).toBe("applied");
    expect(
      new Set(result.fragment!.notes.map((n) => n.sourceInstrumentId)).size
    ).toBe(2);
  });

  it("6. Copy creates no history", () => {
    const a = makeNote("h1", "piano");
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "h1", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const adapter = createInMemoryEditHistoryAdapter();
    const result = executeCopySelectionV1({
      state,
      payload: { scope: scopeFrom([a]), includeSupportedMetadata: false },
      measures: MEASURES,
    });
    expect(result.historyEntryCreated).toBe(false);
    expect(adapter.undo(state).ok).toBe(false);
  });

  it("7. Copy creates no revision", () => {
    const a = makeNote("rev1", "piano");
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "rev1", staffId: a.staffId, voiceId: a.voiceId }],
      revision: 3,
    });
    const result = executeCopySelectionV1({
      state,
      payload: { scope: scopeFrom([a]), includeSupportedMetadata: false },
      measures: MEASURES,
    });
    expect(result.revisionIncremented).toBe(false);
    expect(result.state.editRevision).toBe(state.editRevision);
    expect(result.state).toBe(state);
  });

  it("8. Copy creates no invalidation", () => {
    const a = makeNote("inv1", "piano");
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "inv1", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const result = executeCopySelectionV1({
      state,
      payload: { scope: scopeFrom([a]), includeSupportedMetadata: false },
      measures: MEASURES,
    });
    expect(result.invalidationPlan.affectedSystemIds).toEqual([]);
    expect(result.changeSet.noteIds).toEqual([]);
  });

  it("9. Cut removes selected notes", () => {
    const a = makeNote("cut1", "piano");
    const b = makeNote("keep1", "piano", { time: 2 });
    const state = snapshotFrom({
      notes: [a.note, b.note],
      routing: [
        { noteId: "cut1", staffId: a.staffId, voiceId: a.voiceId },
        { noteId: "keep1", staffId: b.staffId, voiceId: b.voiceId },
      ],
    });
    const result = executeCutSelectionV1({
      state,
      payload: { scope: scopeFrom([a]), includeSupportedMetadata: true },
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(result.status).toBe("applied");
    expect(result.command.type).toBe(CUT_SELECTION_V1);
    expect(
      result.state.tracks.strings.find((n) => n.id === "cut1")
    ).toBeUndefined();
    expect(result.state.tracks.strings.find((n) => n.id === "keep1")).toBeDefined();
  });

  it("10. Cut creates one history entry", () => {
    const a = makeNote("hist1", "piano");
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "hist1", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const adapter = createInMemoryEditHistoryAdapter();
    const result = executeCutSelectionV1({
      state,
      payload: { scope: scopeFrom([a]), includeSupportedMetadata: false },
      measures: MEASURES,
      historyAdapter: adapter,
    });
    expect(result.historyEntryCreated).toBe(true);
    const undone = adapter.undo(result.state);
    expect(undone.ok).toBe(true);
    if (undone.ok) {
      expect(undone.state.tracks.strings.find((n) => n.id === "hist1")).toBeDefined();
    }
  });

  it("11. Cut increments revision once", () => {
    const a = makeNote("revCut", "piano");
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "revCut", staffId: a.staffId, voiceId: a.voiceId }],
      revision: 5,
    });
    const result = executeCutSelectionV1({
      state,
      payload: { scope: scopeFrom([a]), includeSupportedMetadata: false },
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(result.revisionIncremented).toBe(true);
    expect(Number(result.state.editRevision)).toBe(6);
  });

  it("12. Cut writes clipboard only after success", () => {
    const a = makeNote("clip1", "piano", { pitch: "G4" });
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "clip1", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const store = createInMemoryClipboardFragmentStore();
    const beforeWrite = executeCutSelectionV1({
      state,
      payload: { scope: scopeFrom([a]), includeSupportedMetadata: true },
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(beforeWrite.status).toBe("applied");
    expect(store.read()).toBeNull();
    runCutSelectionWithClipboard(
      {
        state,
        payload: { scope: scopeFrom([a]), includeSupportedMetadata: true },
        measures: MEASURES,
        historyAdapter: createInMemoryEditHistoryAdapter(),
      },
      store
    );
    // Re-run on fresh state for commit path
    const store2 = createInMemoryClipboardFragmentStore();
    const committed = runCutSelectionWithClipboard(
      {
        state,
        payload: { scope: scopeFrom([a]), includeSupportedMetadata: true },
        measures: MEASURES,
        historyAdapter: createInMemoryEditHistoryAdapter(),
      },
      store2
    );
    expect(committed.status).toBe("applied");
    expect(store2.read()?.notes[0]?.note.pitch).toBe("G4");
  });

  it("13. Failed cut rolls back score and clipboard", () => {
    const a = makeNote("fail1", "piano");
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "fail1", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const priorFragment = executeCopySelectionV1({
      state,
      payload: { scope: scopeFrom([a]), includeSupportedMetadata: false },
      measures: MEASURES,
    }).fragment!;
    const store = createInMemoryClipboardFragmentStore(priorFragment);

    // Stale note id → build fails before delete; score + clipboard unchanged
    const staleScope = scopeFrom([a]);
    staleScope.entities[0] = {
      ...staleScope.entities[0]!,
      noteId: asNoteId("missing-note"),
    };
    staleScope.noteIds = [asNoteId("missing-note")];

    const result = runCutSelectionWithClipboard(
      {
        state,
        payload: {
          scope: staleScope,
          includeSupportedMetadata: false,
        },
        measures: MEASURES,
        historyAdapter: createInMemoryEditHistoryAdapter(),
      },
      store
    );
    expect(result.status).toBe("rejected");
    expect(result.state).toBe(state);
    expect(state.tracks.strings).toHaveLength(1);
    expect(store.read()?.notes[0]?.sourceNoteId).toBe("fail1");
    expect(result.historyEntryCreated).toBe(false);
    expect(result.revisionIncremented).toBe(false);
  });

  it("14. Routing cleanup reused", () => {
    const a = makeNote("rt1", "piano");
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "rt1", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const result = executeCutSelectionV1({
      state,
      payload: { scope: scopeFrom([a]), includeSupportedMetadata: true },
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(result.status).toBe("applied");
    expect(result.state.noteRouting.assignments["rt1"]).toBeUndefined();
    expect(result.state.voiceRouting?.assignments["rt1"]).toBeUndefined();
  });

  it("15. Relations cleaned deterministically", () => {
    const a = makeNote("t1", "piano", { time: 0 });
    const b = makeNote("t2", "piano", { time: 1 });
    const state = snapshotFrom({
      notes: [a.note, b.note],
      routing: [
        { noteId: "t1", staffId: a.staffId, voiceId: a.voiceId },
        { noteId: "t2", staffId: b.staffId, voiceId: b.voiceId },
      ],
      ties: {
        ties: {
          tie1: {
            relation: "tie",
            id: asTieRelationId("tie1"),
            instrumentId: asInstrumentId("piano"),
            voiceId: a.voiceId,
            fromNoteId: asNoteId("t1"),
            toNoteId: asNoteId("t2"),
            placement: "auto",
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
      },
      measures: MEASURES,
    });
    expect(copy.fragment?.metadata.relations.some((r) => r.kind === "tie")).toBe(
      true
    );

    const cut = executeCutSelectionV1({
      state,
      payload: {
        scope: scopeFrom([a]),
        includeSupportedMetadata: true,
      },
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(cut.status).toBe("applied");
    expect(cut.state.ties?.ties.tie1).toBeUndefined();
  });

  it("16. Staff/time spans preserved where appropriate", () => {
    const a = makeNote("mk1", "piano");
    const lower = staffFor("piano", 1);
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "mk1", staffId: a.staffId, voiceId: a.voiceId }],
      performanceMarks: {
        ...emptyPerformanceMarkState(),
        pedals: {
          ped1: {
            mark: "pedal",
            id: asPedalSpanId("ped1"),
            instrumentId: asInstrumentId("piano"),
            staffId: lower,
            start: {
              instrumentId: asInstrumentId("piano"),
              staffId: lower,
              measureId: MEASURE_0,
              position: { numerator: 0, denominator: 1 },
            },
            end: {
              instrumentId: asInstrumentId("piano"),
              staffId: lower,
              measureId: MEASURE_0,
              position: { numerator: 1, denominator: 1 },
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
            staffId: a.staffId,
            start: {
              instrumentId: asInstrumentId("piano"),
              staffId: a.staffId,
              measureId: MEASURE_0,
              position: { numerator: 0, denominator: 1 },
            },
            end: {
              instrumentId: asInstrumentId("piano"),
              staffId: a.staffId,
              measureId: MEASURE_0,
              position: { numerator: 1, denominator: 1 },
            },
            kind: "8va",
            placement: "auto",
            origin: "explicit",
          },
        },
      },
      expressiveMarks: {
        ...emptyExpressiveMarkState(),
        dynamics: {
          dyn1: {
            mark: "dynamic",
            id: asDynamicMarkId("dyn1"),
            anchor: {
              instrumentId: asInstrumentId("piano"),
              staffId: a.staffId,
              measureId: MEASURE_0,
              position: { numerator: 0, denominator: 1 },
            },
            kind: "f",
            placement: "auto",
            origin: "explicit",
          },
        },
      },
    });
    const result = executeCutSelectionV1({
      state,
      payload: { scope: scopeFrom([a]), includeSupportedMetadata: true },
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(result.status).toBe("applied");
    expect(result.state.performanceMarks?.pedals.ped1).toBeDefined();
    expect(result.state.performanceMarks?.ottavas.ott1).toBeDefined();
    expect(result.state.expressiveMarks?.dynamics.dyn1).toBeDefined();
  });

  it("17. Stale selection rejected", () => {
    const a = makeNote("stale1", "piano");
    const state = snapshotFrom({
      notes: [a.note],
      routing: [{ noteId: "stale1", staffId: a.staffId, voiceId: a.voiceId }],
    });
    const scope = scopeFrom([a]);
    scope.entities[0] = {
      ...scope.entities[0]!,
      noteId: asNoteId("gone"),
    };
    scope.noteIds = [asNoteId("gone")];

    const copy = executeCopySelectionV1({
      state,
      payload: { scope, includeSupportedMetadata: false },
      measures: MEASURES,
    });
    expect(copy.status).toBe("rejected");
    expect(
      copy.diagnostics.some(
        (d) => d.code === CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_SCOPE_STALE
      )
    ).toBe(true);

    const cut = executeCutSelectionV1({
      state,
      payload: { scope, includeSupportedMetadata: false },
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(cut.status).toBe("rejected");
    expect(cut.state).toBe(state);
  });

  it("18. Input immutability", () => {
    const a = makeNote("im1", "piano");
    const b = makeNote("im2", "violin1");
    const state = freezeDeep(
      snapshotFrom({
        notes: [a.note, b.note],
        routing: [
          { noteId: "im1", staffId: a.staffId, voiceId: a.voiceId },
          { noteId: "im2", staffId: b.staffId, voiceId: b.voiceId },
        ],
      })
    );
    const payload = freezeDeep({
      scope: scopeFrom([a, b]),
      includeSupportedMetadata: true,
    });
    const before = JSON.stringify(state);
    const beforePayload = JSON.stringify(payload);

    const copy = executeCopySelectionV1({
      state,
      payload,
      measures: MEASURES,
    });
    expect(copy.status).toBe("applied");
    expect(JSON.stringify(state)).toBe(before);
    expect(JSON.stringify(payload)).toBe(beforePayload);

    const cut = executeCutSelectionV1({
      state,
      payload,
      measures: MEASURES,
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(cut.status).toBe("applied");
    expect(JSON.stringify(state)).toBe(before);
    expect(JSON.stringify(payload)).toBe(beforePayload);
  });

  it("commands are versioned envelopes and serialize", () => {
    const a = makeNote("ser1", "piano");
    const scope = scopeFrom([a]);
    const copyCmd = createCopySelectionCommand({
      scope,
      includeSupportedMetadata: true,
    });
    const cutCmd = createCutSelectionCommand({
      scope,
      includeSupportedMetadata: false,
    });
    expect(copyCmd.type).toBe(COPY_SELECTION_V1);
    expect(copyCmd.version).toBe(1);
    expect(cutCmd.type).toBe(CUT_SELECTION_V1);
    expect(JSON.parse(JSON.stringify(copyCmd))).toEqual(copyCmd);
    expect(JSON.parse(JSON.stringify(cutCmd))).toEqual(cutCmd);
  });

  it("empty selection rejected", () => {
    const state = snapshotFrom({ notes: [], routing: [] });
    const result = executeCopySelectionV1({
      state,
      payload: {
        scope: {
          entities: [],
          noteIds: [],
          instrumentIds: [],
          staffIds: [],
          measureIds: [],
        },
        includeSupportedMetadata: false,
      },
      measures: MEASURES,
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) => d.code === CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_SCOPE_EMPTY
      )
    ).toBe(true);
  });

  it("module remains free of React/Zustand/VexFlow imports", () => {
    const files = readdirSync(MODULE_ROOT).filter((f) => f.endsWith(".ts"));
    const forbidden = [
      /from\s+["']react["']/,
      /from\s+["']zustand["']/,
      /useMusicStore/,
      /from\s+["'][^"']*vexflow/i,
      /\bdocument\.(get|query|create|body)/,
      /\bnavigator\.clipboard/,
    ];
    for (const file of files) {
      const source = readFileSync(join(MODULE_ROOT, file), "utf8");
      for (const pattern of forbidden) {
        expect(source, `${file} matches ${pattern}`).not.toMatch(pattern);
      }
    }
  });
});
