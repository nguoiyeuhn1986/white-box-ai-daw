/**
 * Phase 3H.3 — REORDER_INSTRUMENT_V1 / REORDER_FAMILY_V1.
 */
import { describe, expect, it, beforeEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  asEditRevision,
  createEditCommandContext,
  createEditCommandEnvelope,
  createEditTransaction,
  createEmptyCommandBusHistoryState,
  createInMemoryEditHistoryAdapter,
  createSequentialEditingIdFactory,
  deriveEditInvalidationPlan,
  executeEditTransactionWithHistory,
  isFullScoreSurfaceMutationAllowed,
  type CommandBusHistoryState,
  type EditHistoryAdapter,
} from "@/lib/editing/commandBus";
import { createNote, emptyTracks, type Tracks } from "@/types/music";
import {
  asInstrumentId,
  asProjectId,
  asStaffId,
  type InstrumentDefinition,
  type OrchestralScoreDocument,
  type StaffDefinition,
} from "@/types/orchestralScore";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { getCanonicalInstrument } from "@/lib/instrumentRegistry/canonicalInstruments";
import { resolveProjectPartInstruments } from "@/lib/instrumentRegistry/projectPartInstruments";
import {
  REORDER_FAMILY_V1,
  REORDER_INSTRUMENT_V1,
  TOPOLOGY_COMMAND_VERSION,
  TOPOLOGY_DIAGNOSTIC_CODES,
  createAddRemoveInstrumentRegistry,
  orderedInstruments,
  type ReorderFamilyPayloadV1,
  type ReorderInstrumentPayloadV1,
  type ScoreTopologySnapshot,
} from "@/lib/instrumentTopology";
import { setCurrentPartPilotEditRevision } from "@/lib/editing/commandBus/currentPartPilotDiagnostics";
import { resetFullScoreTopologyRegistryForTests } from "@/lib/editing/commandBus/fullScoreTopologyAdapter";
import {
  commitReorderInstrumentToStore,
  type TopologyStoreHooks,
} from "@/lib/fullScoreTopology";
import { createInstrumentBraceGroup } from "@/lib/orchestralScore/groups/orchestralGroupTopology";

const MODULE_ROOT = join(process.cwd(), "src/lib/instrumentTopology");

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function seedInstrument(
  id: string,
  templateKey: string,
  scoreOrder: number,
  family: InstrumentDefinition["family"],
  staffIds: string[],
  visible = true
): { instrument: InstrumentDefinition; staves: StaffDefinition[] } {
  const instrument: InstrumentDefinition = {
    id: asInstrumentId(id),
    templateKey,
    displayName: getCanonicalInstrument(templateKey)?.label ?? templateKey,
    shortName:
      getCanonicalInstrument(templateKey)?.shortName ?? templateKey.slice(0, 3),
    family,
    scoreOrder,
    staffTemplates: staffIds.map((_, i) => ({
      staffIndex: i,
      defaultClef: i === 1 ? "bass" : "treble",
      role: i === 0 ? "upper" : "lower",
    })),
    supportsDivisi: false,
    supportsMultipleVoices: true,
    visible,
    legacyTrackId: templateKey,
  };
  const staves = staffIds.map((sid, i) => ({
    id: asStaffId(sid),
    instrumentId: instrument.id,
    staffIndex: i,
    defaultClef: (i === 1 ? "bass" : "treble") as StaffDefinition["defaultClef"],
    visible,
    showEmptyStaff: visible,
  }));
  return { instrument, staves };
}

/** Flute, Oboe, Clarinet (ww) + Violin, Viola (strings) + Piano (keyboard). */
function baseTopology(): ScoreTopologySnapshot {
  const fl = seedInstrument("inst-fl", "flute", 10, "woodwinds", ["staff-fl"]);
  const ob = seedInstrument("inst-ob", "oboe", 20, "woodwinds", ["staff-ob"]);
  const cl = seedInstrument("inst-cl", "clarinet", 30, "woodwinds", [
    "staff-cl",
  ]);
  const vln = seedInstrument("inst-vln", "violin1", 40, "strings", [
    "staff-vln",
  ]);
  const vla = seedInstrument("inst-vla", "viola", 50, "strings", ["staff-vla"]);
  const pno = seedInstrument("inst-pno", "piano", 60, "keyboard", [
    "staff-pno-u",
    "staff-pno-l",
  ]);
  const instruments = [
    fl.instrument,
    ob.instrument,
    cl.instrument,
    vln.instrument,
    vla.instrument,
    pno.instrument,
  ];
  const staves = [
    ...fl.staves,
    ...ob.staves,
    ...cl.staves,
    ...vln.staves,
    ...vla.staves,
    ...pno.staves,
  ];
  const brace = createInstrumentBraceGroup(
    "test-project",
    "piano",
    0,
    [asStaffId("staff-pno-u"), asStaffId("staff-pno-l")],
    "Pno."
  );
  return {
    instruments,
    staves,
    groups: [brace],
    staffTrackMappings: staves.map((s) => ({
      staffId: s.id,
      instrumentId: s.instrumentId,
      legacyInstrumentId: instruments.find(
        (i) => String(i.id) === String(s.instrumentId)
      )?.templateKey,
    })),
  };
}

function makeState(
  overrides?: Partial<CommandBusHistoryState>
): CommandBusHistoryState {
  const empty = createEmptyCommandBusHistoryState(asEditRevision(0));
  return {
    ...empty,
    scoreTopology: baseTopology(),
    tracks: emptyTracks(),
    scoreEvents: { ...EMPTY_SCORE_EVENTS },
    noteRouting: emptyNoteRoutingState(),
    ...overrides,
  };
}

function runCommand(input: {
  state: CommandBusHistoryState;
  type: typeof REORDER_INSTRUMENT_V1 | typeof REORDER_FAMILY_V1;
  payload: ReorderInstrumentPayloadV1 | ReorderFamilyPayloadV1;
  adapter: EditHistoryAdapter;
  expectedRevision?: number;
}) {
  const revision = asEditRevision(Number(input.state.editRevision));
  const envelopeRevision = asEditRevision(
    input.expectedRevision !== undefined
      ? input.expectedRevision
      : Number(input.state.editRevision)
  );
  const idFactory = createSequentialEditingIdFactory({
    prefix: "topo-reorder",
    start: 1,
  });
  const topology = input.state.scoreTopology ?? baseTopology();
  const context = createEditCommandContext({
    surface: "headless",
    currentRevision: revision,
    readOnly: false,
    idFactory,
    scoreDocument: {
      instruments: topology.instruments,
      staves: topology.staves,
      groups: topology.groups,
      staffTrackMappings: topology.staffTrackMappings,
    },
    availableScope: {
      instrumentIds: topology.instruments.map((i) => i.id),
    },
  });
  const command = createEditCommandEnvelope({
    id: idFactory.nextCommandId(),
    type: input.type,
    version: TOPOLOGY_COMMAND_VERSION,
    source: "system",
    payload: input.payload,
    expectedRevision: envelopeRevision,
  });
  return executeEditTransactionWithHistory({
    currentState: input.state,
    transaction: createEditTransaction({
      id: idFactory.nextTransactionId(),
      commands: [command],
    }),
    context,
    registry: createAddRemoveInstrumentRegistry(),
    historyAdapter: input.adapter,
  });
}

function idsInOrder(state: CommandBusHistoryState): string[] {
  return orderedInstruments(state.scoreTopology!).map((i) => String(i.id));
}

describe("Phase 3H.3 instrument and family reordering", () => {
  let adapter: EditHistoryAdapter;

  beforeEach(() => {
    adapter = createInMemoryEditHistoryAdapter();
    setCurrentPartPilotEditRevision(0);
    resetFullScoreTopologyRegistryForTests();
  });

  it("1. Reorder within woodwinds", () => {
    const result = runCommand({
      state: makeState(),
      type: REORDER_INSTRUMENT_V1,
      payload: {
        instrumentId: asInstrumentId("inst-cl"),
        destination: { beforeInstrumentId: asInstrumentId("inst-fl") },
        familyPolicy: "preserveFamily",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const ww = idsInOrder(result.state).filter((id) =>
      ["inst-fl", "inst-ob", "inst-cl"].includes(id)
    );
    expect(ww).toEqual(["inst-cl", "inst-fl", "inst-ob"]);
  });

  it("2. Reorder within strings", () => {
    const result = runCommand({
      state: makeState(),
      type: REORDER_INSTRUMENT_V1,
      payload: {
        instrumentId: asInstrumentId("inst-vla"),
        destination: { beforeInstrumentId: asInstrumentId("inst-vln") },
        familyPolicy: "preserveFamily",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const strings = idsInOrder(result.state).filter((id) =>
      ["inst-vln", "inst-vla"].includes(id)
    );
    expect(strings).toEqual(["inst-vla", "inst-vln"]);
  });

  it("3. Move instrument before/after", () => {
    const before = runCommand({
      state: makeState(),
      type: REORDER_INSTRUMENT_V1,
      payload: {
        instrumentId: asInstrumentId("inst-ob"),
        destination: { beforeInstrumentId: asInstrumentId("inst-fl") },
        familyPolicy: "preserveFamily",
      },
      adapter,
    });
    expect(idsInOrder(before.state).slice(0, 3)).toEqual([
      "inst-ob",
      "inst-fl",
      "inst-cl",
    ]);

    adapter = createInMemoryEditHistoryAdapter();
    const after = runCommand({
      state: makeState(),
      type: REORDER_INSTRUMENT_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        destination: { afterInstrumentId: asInstrumentId("inst-cl") },
        familyPolicy: "preserveFamily",
      },
      adapter,
    });
    expect(idsInOrder(after.state).slice(0, 3)).toEqual([
      "inst-ob",
      "inst-cl",
      "inst-fl",
    ]);
  });

  it("4. Cross-family move rejected by preserve policy", () => {
    const result = runCommand({
      state: makeState(),
      type: REORDER_INSTRUMENT_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        destination: { afterInstrumentId: asInstrumentId("inst-vln") },
        familyPolicy: "preserveFamily",
      },
      adapter,
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) => d.code === TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_FAMILY_MOVE_REJECTED
      )
    ).toBe(true);
  });

  it("5. Explicit cross-family move", () => {
    const result = runCommand({
      state: makeState(),
      type: REORDER_INSTRUMENT_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        destination: { afterInstrumentId: asInstrumentId("inst-vln") },
        familyPolicy: "allowFamilyMove",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const fl = result.state.scoreTopology!.instruments.find(
      (i) => String(i.id) === "inst-fl"
    )!;
    expect(fl.family).toBe("strings");
    const order = idsInOrder(result.state);
    expect(order.indexOf("inst-fl")).toBeGreaterThan(order.indexOf("inst-vln"));
  });

  it("6. Family block reorder", () => {
    const result = runCommand({
      state: makeState(),
      type: REORDER_FAMILY_V1,
      payload: {
        familyId: "strings",
        beforeFamilyId: "woodwinds",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const order = idsInOrder(result.state);
    expect(order.indexOf("inst-vln")).toBeLessThan(order.indexOf("inst-fl"));
  });

  it("7. Relative family contents preserved", () => {
    const result = runCommand({
      state: makeState(),
      type: REORDER_FAMILY_V1,
      payload: {
        familyId: "woodwinds",
        afterFamilyId: "strings",
      },
      adapter,
    });
    const ww = idsInOrder(result.state).filter((id) =>
      ["inst-fl", "inst-ob", "inst-cl"].includes(id)
    );
    expect(ww).toEqual(["inst-fl", "inst-ob", "inst-cl"]);
  });

  it("8. Instrument IDs stable", () => {
    const before = new Set(
      makeState().scoreTopology!.instruments.map((i) => String(i.id))
    );
    const result = runCommand({
      state: makeState(),
      type: REORDER_INSTRUMENT_V1,
      payload: {
        instrumentId: asInstrumentId("inst-ob"),
        destination: { familyEnd: "woodwinds" },
        familyPolicy: "preserveFamily",
      },
      adapter,
    });
    const after = new Set(
      result.state.scoreTopology!.instruments.map((i) => String(i.id))
    );
    expect(after).toEqual(before);
  });

  it("9. Staff IDs stable", () => {
    const before = makeState()
      .scoreTopology!.staves.map((s) => String(s.id))
      .sort();
    const result = runCommand({
      state: makeState(),
      type: REORDER_FAMILY_V1,
      payload: { familyId: "keyboard", beforeFamilyId: "woodwinds" },
      adapter,
    });
    const after = result.state
      .scoreTopology!.staves.map((s) => String(s.id))
      .sort();
    expect(after).toEqual(before);
  });

  it("10. Notes/routing unchanged", () => {
    const note = createNote({
      id: "n-fl",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 4,
      instrument: "flute",
    });
    const tracks = emptyTracks();
    tracks.woodwinds = [note];
    const noteRouting = {
      assignments: {
        "n-fl": {
          noteId: "n-fl" as never,
          staffId: asStaffId("staff-fl"),
          origin: "explicit" as const,
        },
      },
      contentFingerprint: "fp",
      staleHeuristicNoteIds: [],
    };
    const state = makeState({ tracks, noteRouting });
    const result = runCommand({
      state,
      type: REORDER_INSTRUMENT_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        destination: { afterInstrumentId: asInstrumentId("inst-cl") },
        familyPolicy: "preserveFamily",
      },
      adapter,
    });
    expect(result.state.tracks.woodwinds[0]!.time).toBe(4);
    expect(result.state.tracks.woodwinds[0]!.pitch).toBe("C5");
    expect(result.state.noteRouting).toEqual(noteRouting);
  });

  it("11. Group connectors update", () => {
    const result = runCommand({
      state: makeState(),
      type: REORDER_FAMILY_V1,
      payload: { familyId: "strings", beforeFamilyId: "woodwinds" },
      adapter,
    });
    const brackets = result.state.scoreTopology!.groups.filter(
      (g) => g.connector === "bracket"
    );
    expect(brackets.length).toBeGreaterThan(0);
    const brace = result.state.scoreTopology!.groups.find(
      (g) => g.connector === "brace"
    );
    expect(brace?.staffIds.map(String)).toEqual([
      "staff-pno-u",
      "staff-pno-l",
    ]);
  });

  it("12. Piano paired-staff order preserved", () => {
    const result = runCommand({
      state: makeState(),
      type: REORDER_INSTRUMENT_V1,
      payload: {
        instrumentId: asInstrumentId("inst-pno"),
        destination: { beforeInstrumentId: asInstrumentId("inst-fl") },
        familyPolicy: "allowFamilyMove",
      },
      adapter,
    });
    const pnoStaves = result.state
      .scoreTopology!.staves.filter((s) => String(s.instrumentId) === "inst-pno")
      .sort((a, b) => a.staffIndex - b.staffIndex);
    expect(pnoStaves.map((s) => String(s.id))).toEqual([
      "staff-pno-u",
      "staff-pno-l",
    ]);
    expect(pnoStaves.map((s) => s.staffIndex)).toEqual([0, 1]);
  });

  it("13. Current Part list follows project order", () => {
    let document = documentFromTopology(baseTopology());
    const hooks = createStoreHooks({ document });
    const result = commitReorderInstrumentToStore({
      hooks,
      payload: {
        instrumentId: asInstrumentId("inst-cl"),
        destination: { beforeInstrumentId: asInstrumentId("inst-fl") },
        familyPolicy: "preserveFamily",
      },
    });
    expect(result.status).toBe("applied");
    document = hooks.getDocument()!;
    const parts = resolveProjectPartInstruments({
      activeTrack: "woodwinds",
      activeInstrument: "clarinet",
      orchestralDocument: document,
    });
    expect(parts.map((p) => p.id)).toEqual(["clarinet", "flute", "oboe"]);
  });

  it("14. One history/revision", () => {
    const result = runCommand({
      state: makeState(),
      type: REORDER_INSTRUMENT_V1,
      payload: {
        instrumentId: asInstrumentId("inst-ob"),
        destination: { familyEnd: "woodwinds" },
        familyPolicy: "preserveFamily",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.revisionIncremented).toBe(true);
    expect(Number(result.state.editRevision)).toBe(1);
    expect(adapter.getEntries()).toHaveLength(1);
  });

  it("15. Undo/Redo exact order", () => {
    const state = makeState();
    const beforeOrder = idsInOrder(state);
    const applied = runCommand({
      state,
      type: REORDER_FAMILY_V1,
      payload: { familyId: "keyboard", beforeFamilyId: "woodwinds" },
      adapter,
    });
    const afterOrder = idsInOrder(applied.state);
    expect(afterOrder).not.toEqual(beforeOrder);

    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(idsInOrder(undone.state)).toEqual(beforeOrder);

    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(idsInOrder(redone.state)).toEqual(afterOrder);
  });

  it("16. Full Score topology invalidation", () => {
    const result = runCommand({
      state: makeState(),
      type: REORDER_INSTRUMENT_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        destination: { afterInstrumentId: asInstrumentId("inst-ob") },
        familyPolicy: "preserveFamily",
      },
      adapter,
    });
    expect(isFullScoreSurfaceMutationAllowed(REORDER_INSTRUMENT_V1)).toBe(true);
    expect(isFullScoreSurfaceMutationAllowed(REORDER_FAMILY_V1)).toBe(true);
    const plan = deriveEditInvalidationPlan({
      changeSet: result.transactionResult.changeSet,
    });
    expect(result.transactionResult.changeSet.structuralChange).toBe(true);
    expect(plan.invalidateTopology).toBe(true);
  });

  it("17. No content-system invalidation beyond required topology", () => {
    const result = runCommand({
      state: makeState(),
      type: REORDER_FAMILY_V1,
      payload: { familyId: "strings", afterFamilyId: "keyboard" },
      adapter,
    });
    const cs = result.transactionResult.changeSet;
    expect(cs.noteIds).toHaveLength(0);
    expect(cs.relationIds).toHaveLength(0);
    expect(cs.engravingMarkIds).toHaveLength(0);
    expect(cs.measureIds).toHaveLength(0);
    expect(cs.structuralChange).toBe(true);
  });

  it("18. scoreFamily semantic behavior", () => {
    const result = runCommand({
      state: makeState(),
      type: REORDER_INSTRUMENT_V1,
      payload: {
        instrumentId: asInstrumentId("inst-ob"),
        destination: { familyStart: "strings" },
        familyPolicy: "allowFamilyMove",
      },
      adapter,
    });
    const ob = result.state.scoreTopology!.instruments.find(
      (i) => String(i.id) === "inst-ob"
    )!;
    expect(ob.family).toBe("strings");
  });

  it("19. storageFamily ignored for ordering", () => {
    for (const file of readdirSync(MODULE_ROOT).filter(
      (f) => f.endsWith(".ts") && !f.startsWith("__")
    )) {
      const src = stripComments(
        readFileSync(join(MODULE_ROOT, file), "utf8")
      );
      expect(src).not.toMatch(/\bstorageFamily\b/);
    }
    // Piano registry storageFamily is strings; reorder uses scoreFamily keyboard.
    expect(getCanonicalInstrument("piano")!.storageFamily).toBe("strings");
    const result = runCommand({
      state: makeState(),
      type: REORDER_FAMILY_V1,
      payload: { familyId: "keyboard", beforeFamilyId: "woodwinds" },
      adapter,
    });
    expect(idsInOrder(result.state)[0]).toBe("inst-pno");
  });
});

function documentFromTopology(
  topology: ScoreTopologySnapshot
): OrchestralScoreDocument {
  return {
    schemaVersion: 1,
    id: asProjectId("test-project"),
    title: "Test",
    timeline: { measures: [] },
    instruments: topology.instruments,
    staves: topology.staves,
    groups: topology.groups,
    staffTrackMappings: topology.staffTrackMappings,
    layoutSettings: {
      hideEmptyStaves: false,
      showAllStaves: true,
      staffSpacing: 1,
      systemSpacing: 1,
      pageMargins: { top: 0, right: 0, bottom: 0, left: 0 },
      defaultView: "fullScore",
      scrollMode: "continuous",
      pitchDisplay: "concert",
      activeTemplateId: "symphonyStandard",
      useOrchestralScoreRenderer: true,
    },
    scoreEvents: [],
    scoreEventsRevision: "0",
    noteRouting: emptyNoteRoutingState(),
    retiredMeasureIds: [],
  };
}

function createStoreHooks(input: {
  document: OrchestralScoreDocument;
  tracks?: Tracks;
}): TopologyStoreHooks & { getDocument: () => OrchestralScoreDocument } {
  let document = input.document;
  let tracks = input.tracks ?? emptyTracks();
  return {
    getTracks: () => tracks,
    getScoreEvents: () => ({ ...EMPTY_SCORE_EVENTS }),
    getDocument: () => document,
    pushHistory: () => undefined,
    setScoreState: (patch) => {
      tracks = patch.tracks;
      document = patch.orchestralDocument;
    },
    runValidation: () => undefined,
  };
}
