/**
 * Phase 3H.5 — CREATE / UPDATE / RETURN_TO_UNISON / REMOVE divisi structures.
 */
import { describe, expect, it, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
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
  asMeasureId,
  asProjectId,
  asStaffId,
  asVoiceId,
  type InstrumentDefinition,
  type OrchestralScoreDocument,
  type StaffDefinition,
} from "@/types/orchestralScore";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { getCanonicalInstrument } from "@/lib/instrumentRegistry/canonicalInstruments";
import { resolveProjectPartInstruments } from "@/lib/instrumentRegistry/projectPartInstruments";
import {
  CREATE_DIVISI_STRUCTURE_V1,
  RETURN_TO_UNISON_V1,
  REMOVE_DIVISI_STRUCTURE_V1,
  TOPOLOGY_COMMAND_VERSION,
  TOPOLOGY_DIAGNOSTIC_CODES,
  createAddRemoveInstrumentRegistry,
  type CreateDivisiStructurePayloadV1,
  type ReturnToUnisonPayloadV1,
  type RemoveDivisiStructurePayloadV1,
  type ScoreTopologySnapshot,
} from "@/lib/instrumentTopology";
import { setCurrentPartPilotEditRevision } from "@/lib/editing/commandBus/currentPartPilotDiagnostics";
import { resetFullScoreTopologyRegistryForTests } from "@/lib/editing/commandBus/fullScoreTopologyAdapter";
import {
  commitCreateDivisiStructureToStore,
  type TopologyStoreHooks,
} from "@/lib/fullScoreTopology";

const MODULE_ROOT = join(process.cwd(), "src/lib/instrumentTopology");

function routingFor(noteId: string, staffId: string, voiceId?: string) {
  return {
    noteId: noteId as never,
    staffId: asStaffId(staffId),
    voiceId: voiceId ? asVoiceId(voiceId) : undefined,
    origin: "explicit" as const,
  };
}

function seedInstrument(
  id: string,
  templateKey: string,
  scoreOrder: number,
  family: InstrumentDefinition["family"],
  staffIds: string[]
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
      defaultClef: "treble",
      role: i === 0 ? "main" : "auxiliary",
    })),
    supportsDivisi: false,
    supportsMultipleVoices: true,
    visible: true,
    legacyTrackId: templateKey,
  };
  const staves = staffIds.map((sid, i) => ({
    id: asStaffId(sid),
    instrumentId: instrument.id,
    staffIndex: i,
    defaultClef: "treble" as const,
    visible: true,
    showEmptyStaff: true,
  }));
  return { instrument, staves };
}

function baseTopology(): ScoreTopologySnapshot {
  const vln = seedInstrument("inst-vln", "violin1", 10, "strings", [
    "staff-vln",
  ]);
  const fl = seedInstrument("inst-fl", "flute", 20, "woodwinds", ["staff-fl"]);
  return {
    instruments: [vln.instrument, fl.instrument],
    staves: [...vln.staves, ...fl.staves],
    groups: [],
    staffTrackMappings: [
      {
        staffId: asStaffId("staff-vln"),
        instrumentId: asInstrumentId("inst-vln"),
        legacyInstrumentId: "violin1",
      },
      {
        staffId: asStaffId("staff-fl"),
        instrumentId: asInstrumentId("inst-fl"),
        legacyInstrumentId: "flute",
      },
    ],
    divisiStructures: [],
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

function anchor(measureId: string, num = 0, den = 1) {
  return {
    measureId: asMeasureId(measureId),
    position: { numerator: num, denominator: den },
  };
}

function runCommand(input: {
  state: CommandBusHistoryState;
  type:
    | typeof CREATE_DIVISI_STRUCTURE_V1
    | typeof RETURN_TO_UNISON_V1
    | typeof REMOVE_DIVISI_STRUCTURE_V1;
  payload:
    | CreateDivisiStructurePayloadV1
    | ReturnToUnisonPayloadV1
    | RemoveDivisiStructurePayloadV1;
  adapter: EditHistoryAdapter;
}) {
  const revision = asEditRevision(Number(input.state.editRevision));
  const idFactory = createSequentialEditingIdFactory({
    prefix: "topo-div",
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
      divisiStructures: topology.divisiStructures,
    },
  });
  const command = createEditCommandEnvelope({
    id: idFactory.nextCommandId(),
    type: input.type,
    version: TOPOLOGY_COMMAND_VERSION,
    source: "system",
    payload: input.payload,
    expectedRevision: revision,
  });
  const transaction = createEditTransaction({
    id: idFactory.nextTransactionId(),
    commands: [command],
  });
  return executeEditTransactionWithHistory({
    currentState: input.state,
    transaction,
    context,
    registry: createAddRemoveInstrumentRegistry(),
    historyAdapter: input.adapter,
  });
}

function createA2(
  state: CommandBusHistoryState,
  adapter: EditHistoryAdapter,
  extras?: Partial<CreateDivisiStructurePayloadV1>
) {
  return runCommand({
    state,
    type: CREATE_DIVISI_STRUCTURE_V1,
    payload: {
      instrumentId: asInstrumentId("inst-vln"),
      sourceStaffId: asStaffId("staff-vln"),
      start: anchor("m1"),
      mode: "a2",
      noteDistribution: { kind: "createEmptyDivisionStaves" },
      ...extras,
    },
    adapter,
  });
}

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
    divisiStructures: topology.divisiStructures ?? [],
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

describe("Phase 3H.5 explicit divisi and unison", () => {
  let adapter: EditHistoryAdapter;

  beforeEach(() => {
    adapter = createInMemoryEditHistoryAdapter();
    setCurrentPartPilotEditRevision(0);
    resetFullScoreTopologyRegistryForTests();
  });

  it("1. Create divisi a2", () => {
    const result = createA2(makeState(), adapter);
    expect(result.status).toBe("applied");
    const structures = result.state.scoreTopology!.divisiStructures ?? [];
    expect(structures).toHaveLength(1);
    expect(structures[0]!.mode).toBe("a2");
    expect(structures[0]!.divisionStaffIds).toHaveLength(2);
    expect(structures[0]!.labels).toEqual(["div. I", "div. II"]);
  });

  it("2. Create divisi a3", () => {
    const result = runCommand({
      state: makeState(),
      type: CREATE_DIVISI_STRUCTURE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-vln"),
        sourceStaffId: asStaffId("staff-vln"),
        start: anchor("m1"),
        mode: "a3",
        noteDistribution: { kind: "createEmptyDivisionStaves" },
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(
      result.state.scoreTopology!.divisiStructures![0]!.divisionStaffIds
    ).toHaveLength(3);
  });

  it("3. Solo/tutti structure", () => {
    const result = runCommand({
      state: makeState(),
      type: CREATE_DIVISI_STRUCTURE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-vln"),
        sourceStaffId: asStaffId("staff-vln"),
        start: anchor("m1"),
        mode: "soloTutti",
        noteDistribution: { kind: "createEmptyDivisionStaves" },
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const d = result.state.scoreTopology!.divisiStructures![0]!;
    expect(d.mode).toBe("soloTutti");
    expect(d.labels).toEqual(["solo", "tutti"]);
  });

  it("4. Open-ended divisi", () => {
    const result = createA2(makeState(), adapter);
    expect(result.state.scoreTopology!.divisiStructures![0]!.end).toBeUndefined();
  });

  it("5. Return to unison", () => {
    const created = createA2(makeState(), adapter);
    const id = created.state.scoreTopology!.divisiStructures![0]!.id;
    const result = runCommand({
      state: created.state,
      type: RETURN_TO_UNISON_V1,
      payload: {
        divisiStructureId: id,
        end: anchor("m4"),
        contentPolicy: "requireEmptyDivisionStaves",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const d = result.state.scoreTopology!.divisiStructures![0]!;
    expect(d.mode).toBe("unis");
    expect(d.end?.measureId).toBe(asMeasureId("m4"));
    for (const sid of d.divisionStaffIds) {
      const staff = result.state.scoreTopology!.staves.find(
        (s) => String(s.id) === String(sid)
      )!;
      expect(staff.visible).toBe(false);
    }
  });

  it("6. Unsupported instrument rejection", () => {
    const result = runCommand({
      state: makeState(),
      type: CREATE_DIVISI_STRUCTURE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        sourceStaffId: asStaffId("staff-fl"),
        start: anchor("m1"),
        mode: "a2",
        noteDistribution: { kind: "createEmptyDivisionStaves" },
      },
      adapter,
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) => d.code === TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DIVISI_UNSUPPORTED
      )
    ).toBe(true);
  });

  it("7. Overlap rejection", () => {
    const first = createA2(makeState(), adapter, {
      start: anchor("m1"),
      end: anchor("m4"),
    });
    const second = createA2(first.state, adapter, {
      start: anchor("m2"),
      end: anchor("m5"),
    });
    expect(second.status).toBe("rejected");
    expect(
      second.diagnostics.some(
        (d) => d.code === TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DIVISI_OVERLAP
      )
    ).toBe(true);
  });

  it("8. Empty division staves", () => {
    const result = createA2(makeState(), adapter);
    expect(result.state.tracks.strings).toHaveLength(0);
    expect(
      Object.keys(result.state.noteRouting.assignments)
    ).toHaveLength(0);
  });

  it("9. Explicit voice-to-staff mapping", () => {
    const noteA = createNote({
      id: "n-a",
      pitch: "A4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "violin1",
    });
    const noteB = createNote({
      id: "n-b",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 1,
      instrument: "violin1",
    });
    const tracks = emptyTracks();
    tracks.strings = [noteA, noteB];
    const state = makeState({
      tracks,
      noteRouting: {
        assignments: {
          "n-a": routingFor("n-a", "staff-vln", "voice-1"),
          "n-b": routingFor("n-b", "staff-vln", "voice-2"),
        },
        contentFingerprint: "",
        staleHeuristicNoteIds: [],
      },
    });
    const result = runCommand({
      state,
      type: CREATE_DIVISI_STRUCTURE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-vln"),
        sourceStaffId: asStaffId("staff-vln"),
        start: anchor("m1"),
        mode: "a2",
        noteDistribution: {
          kind: "mapSelectedVoicesToDivisionStaves",
          voiceToStaffMapping: [
            { voiceId: asVoiceId("voice-1"), divisionStaffIndex: 0 },
            { voiceId: asVoiceId("voice-2"), divisionStaffIndex: 1 },
          ],
        },
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const divIds =
      result.state.scoreTopology!.divisiStructures![0]!.divisionStaffIds;
    expect(String(result.state.noteRouting.assignments["n-a"]!.staffId)).toBe(
      String(divIds[0])
    );
    expect(String(result.state.noteRouting.assignments["n-b"]!.staffId)).toBe(
      String(divIds[1])
    );
  });

  it("10. Voice IDs preserved", () => {
    const note = createNote({
      id: "n-a",
      pitch: "A4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "violin1",
    });
    const tracks = emptyTracks();
    tracks.strings = [note];
    const state = makeState({
      tracks,
      noteRouting: {
        assignments: {
          "n-a": routingFor("n-a", "staff-vln", "voice-7"),
        },
        contentFingerprint: "",
        staleHeuristicNoteIds: [],
      },
    });
    const result = runCommand({
      state,
      type: CREATE_DIVISI_STRUCTURE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-vln"),
        sourceStaffId: asStaffId("staff-vln"),
        start: anchor("m1"),
        mode: "a2",
        noteDistribution: {
          kind: "mapSelectedVoicesToDivisionStaves",
          voiceToStaffMapping: [
            { voiceId: asVoiceId("voice-7"), divisionStaffIndex: 0 },
          ],
        },
      },
      adapter,
    });
    expect(String(result.state.noteRouting.assignments["n-a"]!.voiceId)).toBe(
      "voice-7"
    );
  });

  it("11. Staff routing updated", () => {
    const note = createNote({
      id: "n-a",
      pitch: "A4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "violin1",
    });
    const tracks = emptyTracks();
    tracks.strings = [note];
    const state = makeState({
      tracks,
      noteRouting: {
        assignments: {
          "n-a": routingFor("n-a", "staff-vln", "voice-1"),
        },
        contentFingerprint: "",
        staleHeuristicNoteIds: [],
      },
    });
    const result = runCommand({
      state,
      type: CREATE_DIVISI_STRUCTURE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-vln"),
        sourceStaffId: asStaffId("staff-vln"),
        start: anchor("m1"),
        mode: "a2",
        noteDistribution: {
          kind: "mapSelectedVoicesToDivisionStaves",
          voiceToStaffMapping: [
            { voiceId: asVoiceId("voice-1"), divisionStaffIndex: 1 },
          ],
        },
      },
      adapter,
    });
    const divIds =
      result.state.scoreTopology!.divisiStructures![0]!.divisionStaffIds;
    expect(String(result.state.noteRouting.assignments["n-a"]!.staffId)).toBe(
      String(divIds[1])
    );
    expect(String(result.state.noteRouting.assignments["n-a"]!.staffId)).not.toBe(
      "staff-vln"
    );
  });

  it("12. No stem-based inference", () => {
    for (const file of [
      "planCreateDivisiStructure.ts",
      "planReturnToUnison.ts",
      "planRemoveDivisiStructure.ts",
      "divisiStructureCommands.ts",
      "registryDivisiCapabilities.ts",
    ]) {
      const src = readFileSync(join(MODULE_ROOT, file), "utf8");
      expect(src).not.toMatch(/stem/i);
    }
  });

  it("13. Unsafe populated staff removal rejected", () => {
    const created = createA2(makeState(), adapter);
    const d = created.state.scoreTopology!.divisiStructures![0]!;
    const note = createNote({
      id: "n-div",
      pitch: "A4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "violin1",
    });
    const tracks = emptyTracks();
    tracks.strings = [note];
    const withNote: CommandBusHistoryState = {
      ...created.state,
      tracks,
      noteRouting: {
        assignments: {
          "n-div": routingFor("n-div", String(d.divisionStaffIds[0]), "voice-1"),
        },
        contentFingerprint: "",
        staleHeuristicNoteIds: [],
      },
    };
    const result = runCommand({
      state: withNote,
      type: REMOVE_DIVISI_STRUCTURE_V1,
      payload: {
        divisiStructureId: d.id,
        contentPolicy: "requireEmpty",
      },
      adapter,
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (x) => x.code === TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_CONTENT_NOT_EMPTY
      )
    ).toBe(true);
  });

  it("14. One history/revision", () => {
    const result = createA2(makeState(), adapter);
    expect(adapter.getEntries()).toHaveLength(1);
    expect(Number(result.state.editRevision)).toBe(1);
  });

  it("15. Undo/Redo exact divisi/staff IDs", () => {
    const applied = createA2(makeState(), adapter);
    const structureId = String(
      applied.state.scoreTopology!.divisiStructures![0]!.id
    );
    const staffIds = applied.state.scoreTopology!.divisiStructures![0]!
      .divisionStaffIds.map(String)
      .sort();

    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(undone.state.scoreTopology!.divisiStructures ?? []).toHaveLength(0);

    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(String(redone.state.scoreTopology!.divisiStructures![0]!.id)).toBe(
      structureId
    );
    expect(
      redone.state.scoreTopology!.divisiStructures![0]!.divisionStaffIds
        .map(String)
        .sort()
    ).toEqual(staffIds);
  });

  it("16. Full Score/Current Part synchronization", () => {
    const hooks = createStoreHooks({
      document: documentFromTopology(baseTopology()),
    });
    const result = commitCreateDivisiStructureToStore({
      hooks,
      payload: {
        instrumentId: asInstrumentId("inst-vln"),
        sourceStaffId: asStaffId("staff-vln"),
        start: anchor("m1"),
        mode: "a2",
        noteDistribution: { kind: "createEmptyDivisionStaves" },
      },
    });
    expect(result.status).toBe("applied");
    const doc = hooks.getDocument();
    expect(doc).not.toBeNull();
    expect(doc!.divisiStructures).toHaveLength(1);
    expect(doc!.staves.filter((s) => String(s.instrumentId) === "inst-vln")).toHaveLength(
      3
    );
  });

  it("17. Part availability not duplicated", () => {
    const created = createA2(makeState(), adapter);
    const doc = documentFromTopology(created.state.scoreTopology!);
    const parts = resolveProjectPartInstruments({
      activeTrack: "strings",
      activeInstrument: "violin1",
      orchestralDocument: doc,
      partMode: true,
    });
    const violinParts = parts.filter(
      (p) => p.id === "violin1" || p.id.includes("violin")
    );
    expect(violinParts.length).toBeLessThanOrEqual(1);
    expect(doc.instruments.filter((i) => i.templateKey === "violin1")).toHaveLength(
      1
    );
  });

  it("18. Topology invalidation", () => {
    const result = createA2(makeState(), adapter);
    expect(isFullScoreSurfaceMutationAllowed(CREATE_DIVISI_STRUCTURE_V1)).toBe(
      true
    );
    expect(isFullScoreSurfaceMutationAllowed(RETURN_TO_UNISON_V1)).toBe(true);
    expect(isFullScoreSurfaceMutationAllowed(REMOVE_DIVISI_STRUCTURE_V1)).toBe(
      true
    );
    const plan = deriveEditInvalidationPlan({
      changeSet: result.transactionResult.changeSet,
    });
    expect(result.transactionResult.changeSet.structuralChange).toBe(true);
    expect(plan.invalidateTopology).toBe(true);
  });

  it("19. Save/load", () => {
    const created = createA2(makeState(), adapter);
    const json = JSON.stringify(created.state.scoreTopology);
    const parsed = JSON.parse(json) as ScoreTopologySnapshot;
    expect(parsed.divisiStructures).toHaveLength(1);
    expect(parsed.divisiStructures![0]!.mode).toBe("a2");
    expect(parsed.divisiStructures![0]!.divisionStaffIds).toHaveLength(2);
  });

  it("20. No duplicate instrument instance", () => {
    const before = makeState().scoreTopology!.instruments.length;
    const result = createA2(makeState(), adapter);
    expect(result.state.scoreTopology!.instruments).toHaveLength(before);
    expect(
      result.state.scoreTopology!.instruments.filter(
        (i) => i.templateKey === "violin1"
      )
    ).toHaveLength(1);
  });
});
