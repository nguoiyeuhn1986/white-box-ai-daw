import { countFullScoreSurfaceAllowlistFromSlices } from "@/lib/fullScoreMarkEditing/allowlist";
/**
 * Phase 3G.8 — Atomic multi-staff / multi-instrument mark operations.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { createNote, emptyTracks, type Note } from "@/types/music";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asProjectId,
  asStaffId,
  asSystemId,
  type StaffId,
  type SystemId,
} from "@/types/orchestralScore";
import {
  emptyExpressiveMarkState,
  type DynamicMark,
} from "@/types/expressiveMarks";
import { emptyPerformanceMarkState } from "@/types/performanceMarks";
import { emptyVoiceRoutingState, resolvePartVoiceCatalog } from "@/lib/notation/voices";
import { buildSymphonyStandardTemplate } from "@/lib/orchestralScore/templates/symphonyStandard";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import {
  asEditRevision,
  createEditCommandContext,
  createEmptyCommandBusHistoryState,
  createInMemoryEditHistoryAdapter,
  createSequentialEditingIdFactory,
  FULL_SCORE_SURFACE_MUTATION_ALLOWLIST,
  toNotationHistorySnapshot,
  withCommandBusHistoryFields,
  type CommandBusHistoryState,
  type EditSystemMapping,
} from "@/lib/editing/commandBus";
import {
  getFullScoreMultiScopeMarksRegistry,
  resetFullScoreMultiScopeMarksRegistryForTests,
} from "@/lib/editing/commandBus/fullScoreMultiScopeMarksAdapter";
import {
  buildMixedMarkInspectorFields,
  executeMultiScopeNotationMutation,
  listSupportedMultiScopeMarkCommandTypes,
  MULTI_SCOPE_MARK_DIAGNOSTIC_CODES,
  planMultiScopeNotationMutation,
  uniqueOrMixedMarkValue,
  type NormalizedMultiScopeMarkSelection,
  type PlanMultiScopeNotationMutationInput,
} from "@/lib/fullScoreMultiScopeMarks";
import { buildCompositionInspector } from "@/lib/compositionInspector";
import type {
  CompositionInspectorInput,
  InspectorFieldDef,
} from "@/types/compositionInspector";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";

const MODULE_ROOT = join(process.cwd(), "src/lib/fullScoreMultiScopeMarks");
const projectId = asProjectId("phase3g8-multi");
const template = buildSymphonyStandardTemplate(projectId);
const documentSlice = {
  instruments: template.instruments,
  staves: template.staves,
  staffTrackMappings: template.mappings,
};

const M0 = asMeasureId("m-0");
const M1 = asMeasureId("m-1");
const POS_0 = { numerator: 0, denominator: 1 } as const;
const POS_2 = { numerator: 1, denominator: 2 } as const;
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

function voiceDefsMap() {
  const map: Record<string, ReturnType<typeof voiceCatalog>["voices"]> = {};
  for (const legacy of ["violin1", "viola", "cello", "piano"]) {
    map[legacy] = voiceCatalog(legacy).voices;
  }
  return map;
}

function makeNote(
  id: string,
  instrument: string,
  overrides: Partial<Note> & { staffIndex?: 0 | 1 } = {}
) {
  const staffIndex = overrides.staffIndex ?? 0;
  const staffId = staffFor(instrument, staffIndex as 0 | 1);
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
  return { note, staffId, instrument };
}

function scoreDocument(measures = [M0, M1]) {
  return {
    ...documentSlice,
    timeline: {
      measures: measures.map((id, order) => ({ id, order, implicit: false })),
    },
  };
}

function snapshotOf(
  entries: Array<{ note: Note; staffId: StaffId }>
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
  }
  return withCommandBusHistoryFields(
    {
      ...empty,
      tracks: { ...emptyTracks(), strings: entries.map((e) => e.note) },
      noteRouting,
      voiceRouting,
      expressiveMarks: emptyExpressiveMarkState(),
      performanceMarks: emptyPerformanceMarkState(),
    },
    asEditRevision(0)
  );
}

function noteSelection(
  entries: Array<{ note: Note; staffId: StaffId; instrument: string }>,
  revision = 1
): NormalizedMultiScopeMarkSelection {
  return {
    noteTargets: entries.map((e) => ({
      noteId: asNoteId(e.note.id),
      instrumentId: asInstrumentId(e.instrument),
      staffId: e.staffId,
    })),
    staffAnchors: [],
    rangeAnchors: [],
    selectedMarks: [],
    sourceSelectionRevision: revision,
  };
}

function staffAnchorSelection(
  anchors: Array<{
    instrument: string;
    staffId: StaffId;
    measureId?: typeof M0;
    position?: typeof POS_0;
  }>,
  revision = 1
): NormalizedMultiScopeMarkSelection {
  return {
    noteTargets: [],
    staffAnchors: anchors.map((a) => ({
      instrumentId: asInstrumentId(a.instrument),
      staffId: a.staffId,
      measureId: a.measureId ?? M0,
      position: a.position ?? POS_0,
    })),
    rangeAnchors: [],
    selectedMarks: [],
    sourceSelectionRevision: revision,
  };
}

function rangeAnchorSelection(
  ranges: Array<{
    instrument: string;
    staffId: StaffId;
  }>,
  revision = 1
): NormalizedMultiScopeMarkSelection {
  return {
    noteTargets: [],
    staffAnchors: [],
    rangeAnchors: ranges.map((r) => ({
      instrumentId: asInstrumentId(r.instrument),
      staffId: r.staffId,
      start: { measureId: M0, position: POS_0 },
      end: { measureId: M0, position: POS_2 },
    })),
    selectedMarks: [],
    sourceSelectionRevision: revision,
  };
}

function planCtx(
  overrides: Partial<PlanMultiScopeNotationMutationInput["context"]> = {}
): PlanMultiScopeNotationMutationInput["context"] {
  return {
    scoreDocument: scoreDocument(),
    voiceDefinitionsByInstrument: voiceDefsMap(),
    measureBeats: 4,
    currentRevision: asEditRevision(0),
    idFactory: createSequentialEditingIdFactory({ prefix: "g8" }),
    requireExplicitMeasurePosition: true,
    ...overrides,
  };
}

function systemMapping(
  noteMeasurePairs: Array<{ noteId: string; systemId: SystemId; measureId?: typeof M0 }> = []
): EditSystemMapping {
  const systems = new Set<SystemId>([SYS_A, SYS_B]);
  for (const p of noteMeasurePairs) systems.add(p.systemId);
  const measureByNoteId: Record<string, typeof M0> = {};
  const systemsByStaffId: Record<string, SystemId[]> = {};
  for (const p of noteMeasurePairs) {
    measureByNoteId[p.noteId] = p.measureId ?? M0;
  }
  return {
    reliable: true,
    allSystemIds: [...systems].sort((a, b) =>
      String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0
    ),
    measureByNoteId,
    systemsByMeasureId: {
      [String(M0)]: [SYS_A],
      [String(M1)]: [SYS_B],
    },
    systemsByStaffId,
    systemsByInstrumentId: {
      violin1: [SYS_A],
      viola: [SYS_B],
      cello: [SYS_A],
      piano: [SYS_A, SYS_B],
    },
  };
}

function editCtx() {
  return createEditCommandContext({
    surface: "fullScore",
    currentRevision: asEditRevision(0),
    readOnly: false,
    idFactory: createSequentialEditingIdFactory({ prefix: "g8-ctx" }),
    scoreDocument: scoreDocument(),
    measures: [
      { id: M0, order: 0 },
      { id: M1, order: 1 },
    ],
    measureBeats: 4,
  });
}

function runPlan(
  input: Omit<PlanMultiScopeNotationMutationInput, "context"> & {
    context?: Partial<PlanMultiScopeNotationMutationInput["context"]>;
  },
  state: CommandBusHistoryState,
  mapping?: EditSystemMapping
) {
  const plan = planMultiScopeNotationMutation({
    ...input,
    context: planCtx(input.context),
  });
  return executeMultiScopeNotationMutation({
    plan,
    currentState: state,
    context: editCtx(),
    registry: getFullScoreMultiScopeMarksRegistry(),
    historyAdapter: createInMemoryEditHistoryAdapter(),
    systemMapping: mapping ?? systemMapping(),
  });
}

beforeEach(() => {
  resetFullScoreMultiScopeMarksRegistryForTests();
});

describe("Phase 3G.8 — Atomic multi-instrument mark operations", () => {
  it("1. Articulation across string section", () => {
    const vn = makeNote("a1", "violin1");
    const va = makeNote("a2", "viola");
    const vc = makeNote("a3", "cello");
    const entries = [vn, va, vc];
    const state = snapshotOf(entries);
    const result = runPlan(
      {
        state: {
          tracks: state.tracks,
          expressiveMarks: state.expressiveMarks,
        },
        normalizedSelection: noteSelection(entries),
        operation: { type: "addArticulation", kind: "staccato" },
      },
      state
    );
    expect(result.status).toBe("applied");
    const arts = Object.values(result.state.expressiveMarks!.articulations);
    expect(arts).toHaveLength(3);
    expect(arts.every((m) => m.kind === "staccato")).toBe(true);
  });

  it("2. Dynamic across multiple staves", () => {
    const vnStaff = staffFor("violin1");
    const vaStaff = staffFor("viola");
    const state = snapshotOf([]);
    const result = runPlan(
      {
        state: { tracks: state.tracks, expressiveMarks: state.expressiveMarks },
        normalizedSelection: staffAnchorSelection([
          { instrument: "violin1", staffId: vnStaff },
          { instrument: "viola", staffId: vaStaff },
        ]),
        operation: { type: "addDynamic", kind: "f" },
      },
      state
    );
    expect(result.status).toBe("applied");
    expect(Object.keys(result.state.expressiveMarks!.dynamics)).toHaveLength(2);
  });

  it("3. Parallel hairpins", () => {
    const vnStaff = staffFor("violin1");
    const vaStaff = staffFor("viola");
    const state = snapshotOf([]);
    const result = runPlan(
      {
        state: { tracks: state.tracks, expressiveMarks: state.expressiveMarks },
        normalizedSelection: rangeAnchorSelection([
          { instrument: "violin1", staffId: vnStaff },
          { instrument: "viola", staffId: vaStaff },
        ]),
        operation: { type: "createHairpin", kind: "crescendo" },
      },
      state
    );
    expect(result.status).toBe("applied");
    const hairpins = Object.values(result.state.expressiveMarks!.hairpins);
    expect(hairpins).toHaveLength(2);
    expect(hairpins.every((h) => h.kind === "crescendo")).toBe(true);
  });

  it("4. Expression text across instruments", () => {
    const vnStaff = staffFor("violin1");
    const vaStaff = staffFor("viola");
    const state = snapshotOf([]);
    const result = runPlan(
      {
        state: { tracks: state.tracks, expressiveMarks: state.expressiveMarks },
        normalizedSelection: staffAnchorSelection([
          { instrument: "violin1", staffId: vnStaff },
          { instrument: "viola", staffId: vaStaff },
        ]),
        operation: {
          type: "addExpressionText",
          text: "espressivo",
          category: "expression",
        },
      },
      state
    );
    expect(result.status).toBe("applied");
    const texts = Object.values(result.state.expressiveMarks!.expressionTexts);
    expect(texts).toHaveLength(2);
    expect(texts.every((t) => t.text === "espressivo")).toBe(true);
  });

  it("5. Piano upper/lower dynamic batch", () => {
    const upper = staffFor("piano", 0);
    const lower = staffFor("piano", 1);
    const state = snapshotOf([]);
    const result = runPlan(
      {
        state: { tracks: state.tracks, expressiveMarks: state.expressiveMarks },
        normalizedSelection: staffAnchorSelection([
          { instrument: "piano", staffId: upper },
          { instrument: "piano", staffId: lower },
        ]),
        operation: { type: "addDynamic", kind: "p" },
      },
      state
    );
    expect(result.status).toBe("applied");
    const dyns = Object.values(result.state.expressiveMarks!.dynamics) as DynamicMark[];
    expect(dyns).toHaveLength(2);
    expect(new Set(dyns.map((d) => String(d.anchor.staffId))).size).toBe(2);
  });

  it("6. Tremolo batch on independent valid targets", () => {
    const vn = makeNote("t1", "violin1");
    const va = makeNote("t2", "viola");
    const entries = [vn, va];
    const state = snapshotOf(entries);
    const result = runPlan(
      {
        state: {
          tracks: state.tracks,
          performanceMarks: state.performanceMarks,
          noteRouting: state.noteRouting,
          voiceRouting: state.voiceRouting,
        },
        normalizedSelection: noteSelection(entries),
        operation: { type: "addTremolo", strokes: 3 },
      },
      state
    );
    expect(result.status).toBe("applied");
    expect(Object.keys(result.state.performanceMarks!.tremolos).length).toBe(2);
  });

  it("7. One invalid instrument rolls back all", () => {
    const vn = makeNote("rb1", "violin1");
    const va = makeNote("rb2", "viola");
    const entries = [vn, va];
    const state = snapshotOf(entries);
    const before = JSON.stringify(toNotationHistorySnapshot(state));
    const selection = noteSelection(entries);
    const badSelection: NormalizedMultiScopeMarkSelection = {
      ...selection,
      noteTargets: [
        ...selection.noteTargets,
        {
          noteId: asNoteId("ghost"),
          instrumentId: asInstrumentId("violin1"),
          staffId: asStaffId("missing-staff-xyz"),
        },
      ],
    };
    // Missing staff on anchor path:
    const plan = planMultiScopeNotationMutation({
      state: { tracks: state.tracks, expressiveMarks: state.expressiveMarks },
      normalizedSelection: staffAnchorSelection([
        { instrument: "violin1", staffId: staffFor("violin1") },
        { instrument: "viola", staffId: asStaffId("missing-staff-xyz") },
      ]),
      operation: { type: "addDynamic", kind: "ff" },
      context: planCtx(),
    });
    expect(plan.transaction).toBeUndefined();
    expect(plan.rejectedGroupKey).toContain("missing-staff");
    const result = executeMultiScopeNotationMutation({
      plan,
      currentState: state,
      context: editCtx(),
      registry: getFullScoreMultiScopeMarksRegistry(),
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(result.status).toBe("rejected");
    expect(JSON.stringify(toNotationHistorySnapshot(result.state))).toBe(before);
    void badSelection;
  });

  it("8. Duplicate articulation in one group rejects all", () => {
    const vn = makeNote("d1", "violin1");
    const va = makeNote("d2", "viola");
    const entries = [vn, va];
    const state = snapshotOf(entries);
    const first = runPlan(
      {
        state: { tracks: state.tracks, expressiveMarks: state.expressiveMarks },
        normalizedSelection: noteSelection(entries),
        operation: { type: "addArticulation", kind: "accent" },
      },
      state
    );
    expect(first.status).toBe("applied");
    const plan = planMultiScopeNotationMutation({
      state: {
        tracks: first.state.tracks,
        expressiveMarks: first.state.expressiveMarks,
      },
      normalizedSelection: noteSelection(entries),
      operation: { type: "addArticulation", kind: "accent" },
      context: planCtx({
        currentRevision: asEditRevision(1),
        idFactory: createSequentialEditingIdFactory({
          prefix: "g8-dup",
          start: 2000,
        }),
      }),
    });
    expect(plan.transaction).toBeUndefined();
    expect(
      plan.diagnostics.some(
        (d) => d.code === MULTI_SCOPE_MARK_DIAGNOSTIC_CODES.MULTI_SCOPE_MARK_DUPLICATE
      )
    ).toBe(true);
    expect(plan.rejectedGroupKey).toBeTruthy();
  });

  it("9. Mixed meter anchor mapping", () => {
    const plan = planMultiScopeNotationMutation({
      state: { tracks: emptyTracks(), expressiveMarks: emptyExpressiveMarkState() },
      normalizedSelection: {
        noteTargets: [],
        staffAnchors: [
          {
            instrumentId: asInstrumentId("violin1"),
            staffId: staffFor("violin1"),
            measureId: M0,
            position: POS_0,
          },
        ],
        rangeAnchors: [],
        selectedMarks: [],
        sourceSelectionRevision: 1,
      },
      operation: { type: "addDynamic", kind: "mf" },
      context: planCtx({ requireExplicitMeasurePosition: true }),
    });
    expect(plan.transaction).toBeDefined();

    const bad = planMultiScopeNotationMutation({
      state: { tracks: emptyTracks(), expressiveMarks: emptyExpressiveMarkState() },
      normalizedSelection: {
        noteTargets: [],
        staffAnchors: [
          {
            instrumentId: asInstrumentId("violin1"),
            staffId: staffFor("violin1"),
            measureId: M0,
            position: undefined as never,
          },
        ],
        rangeAnchors: [],
        selectedMarks: [],
        sourceSelectionRevision: 1,
      },
      operation: { type: "addDynamic", kind: "mf" },
      context: planCtx({ requireExplicitMeasurePosition: true }),
    });
    expect(bad.transaction).toBeUndefined();
    expect(
      bad.diagnostics.some(
        (d) =>
          d.code ===
          MULTI_SCOPE_MARK_DIAGNOSTIC_CODES.MULTI_SCOPE_MARK_MIXED_METER_UNALIGNED
      )
    ).toBe(true);
  });

  it("10. Missing staff rejection", () => {
    const plan = planMultiScopeNotationMutation({
      state: { tracks: emptyTracks() },
      normalizedSelection: staffAnchorSelection([
        { instrument: "violin1", staffId: asStaffId("no-such-staff") },
      ]),
      operation: { type: "addDynamic", kind: "p" },
      context: planCtx(),
    });
    expect(plan.transaction).toBeUndefined();
    expect(
      plan.diagnostics.some(
        (d) =>
          d.code === MULTI_SCOPE_MARK_DIAGNOSTIC_CODES.MULTI_SCOPE_MARK_MISSING_STAFF
      )
    ).toBe(true);
  });

  it("11. One history entry", () => {
    const vn = makeNote("h1", "violin1");
    const va = makeNote("h2", "viola");
    const entries = [vn, va];
    const state = snapshotOf(entries);
    const adapter = createInMemoryEditHistoryAdapter();
    const plan = planMultiScopeNotationMutation({
      state: { tracks: state.tracks, expressiveMarks: state.expressiveMarks },
      normalizedSelection: noteSelection(entries),
      operation: { type: "addArticulation", kind: "tenuto" },
      context: planCtx(),
    });
    const result = executeMultiScopeNotationMutation({
      plan,
      currentState: state,
      context: editCtx(),
      registry: getFullScoreMultiScopeMarksRegistry(),
      historyAdapter: adapter,
    });
    expect(result.historyEntryCreated).toBe(true);
    expect(adapter.getPastLength()).toBe(1);
  });

  it("12. One revision", () => {
    const vn = makeNote("r1", "violin1");
    const va = makeNote("r2", "viola");
    const entries = [vn, va];
    const state = snapshotOf(entries);
    const result = runPlan(
      {
        state: { tracks: state.tracks, expressiveMarks: state.expressiveMarks },
        normalizedSelection: noteSelection(entries),
        operation: { type: "addArticulation", kind: "staccato" },
      },
      state
    );
    expect(result.revisionIncremented).toBe(true);
    expect(result.state.editRevision).toBe(asEditRevision(1));
  });

  it("13. Merged ChangeSet", () => {
    const vn = makeNote("c1", "violin1");
    const va = makeNote("c2", "viola");
    const entries = [vn, va];
    const state = snapshotOf(entries);
    const result = runPlan(
      {
        state: { tracks: state.tracks, expressiveMarks: state.expressiveMarks },
        normalizedSelection: noteSelection(entries),
        operation: { type: "addArticulation", kind: "marcato" },
      },
      state
    );
    expect(result.status).toBe("applied");
    const ids = result.transactionResult.changeSet.engravingMarkIds ?? [];
    expect(ids.length).toBeGreaterThanOrEqual(2);
  });

  it("14. Multi-system invalidation", () => {
    const vn = makeNote("s1", "violin1");
    const va = makeNote("s2", "viola");
    const entries = [vn, va];
    const state = snapshotOf(entries);
    const result = runPlan(
      {
        state: { tracks: state.tracks, expressiveMarks: state.expressiveMarks },
        normalizedSelection: noteSelection(entries),
        operation: { type: "addArticulation", kind: "staccato" },
      },
      state,
      systemMapping([
        { noteId: "s1", systemId: SYS_A },
        { noteId: "s2", systemId: SYS_B },
      ])
    );
    expect(result.status).toBe("applied");
    expect(result.invalidationPlan.affectedSystemIds.length).toBeGreaterThan(0);
  });

  it("15. Unrelated systems reusable", () => {
    const vn = makeNote("u1", "violin1");
    const entries = [vn];
    const state = snapshotOf(entries);
    const mapping: EditSystemMapping = {
      reliable: true,
      allSystemIds: [SYS_A, SYS_B],
      measureByNoteId: { u1: M0 },
      systemsByMeasureId: {
        [String(M0)]: [SYS_A],
        [String(M1)]: [SYS_B],
      },
      systemsByStaffId: {
        [String(vn.staffId)]: [SYS_A],
      },
      systemsByInstrumentId: {
        violin1: [SYS_A],
      },
    };
    const result = runPlan(
      {
        state: { tracks: state.tracks, expressiveMarks: state.expressiveMarks },
        normalizedSelection: noteSelection(entries),
        operation: { type: "addArticulation", kind: "staccato" },
      },
      state,
      mapping
    );
    expect(result.status).toBe("applied");
    expect(result.invalidationPlan.invalidateAllSystems).toBe(false);
    const affected = result.invalidationPlan.affectedSystemIds.map(String);
    expect(affected).toContain(String(SYS_A));
    expect(affected).not.toContain(String(SYS_B));
  });

  it("16. Undo/Redo exact generated IDs", () => {
    const vn = makeNote("ur1", "violin1");
    const va = makeNote("ur2", "viola");
    const entries = [vn, va];
    const state = snapshotOf(entries);
    const adapter = createInMemoryEditHistoryAdapter();
    const plan = planMultiScopeNotationMutation({
      state: { tracks: state.tracks, expressiveMarks: state.expressiveMarks },
      normalizedSelection: noteSelection(entries),
      operation: { type: "addArticulation", kind: "staccato" },
      context: planCtx(),
    });
    const applied = executeMultiScopeNotationMutation({
      plan,
      currentState: state,
      context: editCtx(),
      registry: getFullScoreMultiScopeMarksRegistry(),
      historyAdapter: adapter,
    });
    expect(applied.status).toBe("applied");
    const afterIds = Object.keys(applied.state.expressiveMarks!.articulations).sort();
    expect(afterIds.length).toBe(2);
    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(Object.keys(undone.state.expressiveMarks?.articulations ?? {})).toHaveLength(
      0
    );
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(
      Object.keys(redone.state.expressiveMarks!.articulations).sort()
    ).toEqual(afterIds);
  });

  it("17. Mixed Inspector value", () => {
    expect(uniqueOrMixedMarkValue(["above", "above"])).toBe("above");
    expect(uniqueOrMixedMarkValue(["above", "below"])).toBe("Mixed");
    const fields = buildMixedMarkInspectorFields({
      family: "articulation",
      fields: [
        { id: "art-kind", label: "Kind", values: ["staccato", "accent"] },
        { id: "art-placement", label: "Placement", values: ["above", "above"] },
      ],
    });
    expect(fields[0]!.value).toBe("Mixed");
    expect(fields[0]!.editable).toBe(false);
    expect(fields[1]!.value).toBe("above");
    expect(fields[1]!.editable).toBe(true);

    const marks = emptyExpressiveMarkState();
    marks.articulations["m1"] = {
      id: "m1" as never,
      kind: "staccato",
      placement: "above",
      target: { type: "note", noteId: asNoteId("n1") },
      instrumentId: asInstrumentId("violin1"),
    } as never;
    marks.articulations["m2"] = {
      id: "m2" as never,
      kind: "accent",
      placement: "above",
      target: { type: "note", noteId: asNoteId("n2") },
      instrumentId: asInstrumentId("viola"),
    } as never;
    const input = {
      projectTree: { id: "root", type: "symphony", name: "S", children: [] },
      selectedProjectNodeId: null,
      selectedNoteIds: [],
      activeTrack: "strings",
      activeMeasure: null,
      tracks: emptyTracks(),
      globalSettings: { tempo: 120, key: "C", timeSignature: "4/4" },
      measureChords: {},
      timeSignature: "4/4",
      aiPrompt: "",
      leitmotif: null,
      step: "compose",
      themeLibrary: [],
      tempoWord: "Moderato",
      validationIssues: [],
      scoreEvents: EMPTY_SCORE_EVENTS,
      expressiveMarks: marks,
      selectedExpressiveMark: null,
      selectedExpressiveMarks: [
        {
          markType: "articulation",
          markId: "m1",
          instrumentId: asInstrumentId("violin1"),
        },
        {
          markType: "articulation",
          markId: "m2",
          instrumentId: asInstrumentId("viola"),
        },
      ],
      layoutMode: "full",
    } as unknown as CompositionInspectorInput;
    const snap = buildCompositionInspector(input);
    const kindField = snap.fields.find((f: InspectorFieldDef) => f.id === "art-kind");
    expect(kindField?.value).toBe("Mixed");
    expect(kindField?.editable).toBe(false);
  });

  it("18. Text focus guard", () => {
    const plan = planMultiScopeNotationMutation({
      state: { tracks: emptyTracks() },
      normalizedSelection: noteSelection([makeNote("tf1", "violin1")]),
      operation: { type: "addArticulation", kind: "staccato" },
      context: planCtx({ textOrInspectorFocused: true }),
    });
    expect(plan.transaction).toBeUndefined();
    expect(
      plan.diagnostics.some(
        (d) =>
          d.code === MULTI_SCOPE_MARK_DIAGNOSTIC_CODES.MULTI_SCOPE_MARK_TEXT_FOCUS
      )
    ).toBe(true);
  });

  it("19. Ambiguous multi-instrument tie rejected", () => {
    const plan = planMultiScopeNotationMutation({
      state: { tracks: emptyTracks() },
      normalizedSelection: noteSelection([
        makeNote("tie1", "violin1"),
        makeNote("tie2", "viola"),
      ]),
      operation: { type: "createTie" },
      context: planCtx(),
    });
    expect(plan.transaction).toBeUndefined();
    expect(
      plan.diagnostics.some(
        (d) =>
          d.code ===
          MULTI_SCOPE_MARK_DIAGNOSTIC_CODES.MULTI_SCOPE_MARK_AMBIGUOUS_RELATION
      )
    ).toBe(true);
  });

  it("20. Ambiguous multi-instrument glissando rejected", () => {
    const plan = planMultiScopeNotationMutation({
      state: { tracks: emptyTracks() },
      normalizedSelection: noteSelection([
        makeNote("g1", "violin1"),
        makeNote("g2", "viola"),
      ]),
      operation: { type: "createGlissando" },
      context: planCtx(),
    });
    expect(plan.transaction).toBeUndefined();
    expect(
      plan.diagnostics.some(
        (d) =>
          d.code ===
          MULTI_SCOPE_MARK_DIAGNOSTIC_CODES.MULTI_SCOPE_MARK_AMBIGUOUS_RELATION
      )
    ).toBe(true);
  });

  it("21. Current Part synchronization", () => {
    const vn = makeNote("cp1", "violin1");
    const va = makeNote("cp2", "viola");
    const entries = [vn, va];
    const state = snapshotOf(entries);
    const result = runPlan(
      {
        state: { tracks: state.tracks, expressiveMarks: state.expressiveMarks },
        normalizedSelection: noteSelection(entries),
        operation: { type: "addArticulation", kind: "staccato" },
      },
      state
    );
    expect(result.status).toBe("applied");
    // Full Score and Current Part share the same expressiveMarks document slice.
    const partView = result.state.expressiveMarks;
    expect(Object.keys(partView!.articulations).length).toBe(2);
    expect(toNotationHistorySnapshot(result.state).expressiveMarks).toEqual(
      partView
    );
  });

  it("22. No direct store mutation + gate", () => {
    const planSrc = readFileSync(
      join(MODULE_ROOT, "planMultiScopeNotationMutation.ts"),
      "utf8"
    );
    const execSrc = readFileSync(
      join(MODULE_ROOT, "executeMultiScopeNotationMutation.ts"),
      "utf8"
    );
    expect(planSrc).not.toMatch(/useMusicStore|setState\(/);
    expect(execSrc).toMatch(/executeEditTransactionWithHistory/);
    expect(listSupportedMultiScopeMarkCommandTypes().length).toBeGreaterThan(0);
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST.length).toBe(countFullScoreSurfaceAllowlistFromSlices());
  });
});
