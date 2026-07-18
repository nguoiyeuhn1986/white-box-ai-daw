/**
 * Phase 3H.6 — Instrument doubling and timed instrument changes.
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
  asMeasureId,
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
  ADD_INSTRUMENT_CHANGE_V1,
  REMOVE_INSTRUMENT_CHANGE_V1,
  SET_INSTRUMENT_DOUBLING_V1,
  UPDATE_INSTRUMENT_CHANGE_V1,
  TOPOLOGY_COMMAND_VERSION,
  TOPOLOGY_DIAGNOSTIC_CODES,
  asCanonicalInstrumentId,
  createAddRemoveInstrumentRegistry,
  resolveDisplayInstrumentAt,
  type AddInstrumentChangePayloadV1,
  type RemoveInstrumentChangePayloadV1,
  type ScoreTopologySnapshot,
  type SetInstrumentDoublingPayloadV1,
  type UpdateInstrumentChangePayloadV1,
} from "@/lib/instrumentTopology";
import { setCurrentPartPilotEditRevision } from "@/lib/editing/commandBus/currentPartPilotDiagnostics";
import { resetFullScoreTopologyRegistryForTests } from "@/lib/editing/commandBus/fullScoreTopologyAdapter";
import {
  commitAddInstrumentChangeToStore,
  commitSetInstrumentDoublingToStore,
  type TopologyStoreHooks,
} from "@/lib/fullScoreTopology";

const MODULE_ROOT = join(process.cwd(), "src/lib/instrumentTopology");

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
      defaultClef: family === "percussion" ? "percussion" : "treble",
      role: "main",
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
    defaultClef: (family === "percussion"
      ? "percussion"
      : "treble") as StaffDefinition["defaultClef"],
    visible: true,
    showEmptyStaff: true,
  }));
  return { instrument, staves };
}

function baseTopology(): ScoreTopologySnapshot {
  const fl = seedInstrument("inst-fl", "flute", 10, "woodwinds", ["staff-fl"]);
  const ob = seedInstrument("inst-ob", "oboe", 20, "woodwinds", ["staff-ob"]);
  const cl = seedInstrument("inst-cl", "clarinet", 30, "woodwinds", [
    "staff-cl",
  ]);
  const bn = seedInstrument("inst-bn", "bassoon", 40, "woodwinds", [
    "staff-bn",
  ]);
  const timp = seedInstrument("inst-timp", "timpani", 50, "percussion", [
    "staff-timp",
  ]);
  const vln = seedInstrument("inst-vln", "violin1", 60, "strings", [
    "staff-vln",
  ]);
  const instruments = [
    fl.instrument,
    ob.instrument,
    cl.instrument,
    bn.instrument,
    timp.instrument,
    vln.instrument,
  ];
  const staves = [
    ...fl.staves,
    ...ob.staves,
    ...cl.staves,
    ...bn.staves,
    ...timp.staves,
    ...vln.staves,
  ];
  return {
    instruments,
    staves,
    groups: [],
    staffTrackMappings: staves.map((s, i) => ({
      staffId: s.id,
      instrumentId: instruments[i]!.id,
      legacyInstrumentId: instruments[i]!.templateKey,
    })),
    divisiStructures: [],
    instrumentDoublings: [],
    instrumentChanges: [],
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
  type:
    | typeof SET_INSTRUMENT_DOUBLING_V1
    | typeof ADD_INSTRUMENT_CHANGE_V1
    | typeof UPDATE_INSTRUMENT_CHANGE_V1
    | typeof REMOVE_INSTRUMENT_CHANGE_V1;
  payload:
    | SetInstrumentDoublingPayloadV1
    | AddInstrumentChangePayloadV1
    | UpdateInstrumentChangePayloadV1
    | RemoveInstrumentChangePayloadV1;
  adapter: EditHistoryAdapter;
}) {
  const revision = asEditRevision(Number(input.state.editRevision));
  const idFactory = createSequentialEditingIdFactory({
    prefix: "topo-dbl",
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
      instrumentDoublings: topology.instrumentDoublings,
      instrumentChanges: topology.instrumentChanges,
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

function setDoubling(
  state: CommandBusHistoryState,
  adapter: EditHistoryAdapter,
  instrumentId: string,
  primary: string,
  available: string[]
) {
  return runCommand({
    state,
    type: SET_INSTRUMENT_DOUBLING_V1,
    payload: {
      instrumentId: asInstrumentId(instrumentId),
      primaryRegistryInstrumentId: asCanonicalInstrumentId(primary),
      availableRegistryInstrumentIds: available.map((id) =>
        asCanonicalInstrumentId(id)
      ),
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
    instrumentDoublings: topology.instrumentDoublings ?? [],
    instrumentChanges: topology.instrumentChanges ?? [],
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

describe("Phase 3H.6 instrument doubling and changes", () => {
  let adapter: EditHistoryAdapter;

  beforeEach(() => {
    adapter = createInMemoryEditHistoryAdapter();
    setCurrentPartPilotEditRevision(0);
    resetFullScoreTopologyRegistryForTests();
  });

  it("1. Flute/Piccolo doubling definition", () => {
    const result = setDoubling(makeState(), adapter, "inst-fl", "flute", [
      "flute",
      "piccolo",
    ]);
    expect(result.status).toBe("applied");
    const d = result.state.scoreTopology!.instrumentDoublings![0]!;
    expect(d.primaryRegistryInstrumentId).toBe("flute");
    expect(d.availableRegistryInstrumentIds.map(String).sort()).toEqual([
      "flute",
      "piccolo",
    ]);
  });

  it("2. Oboe/English Horn", () => {
    const result = setDoubling(makeState(), adapter, "inst-ob", "oboe", [
      "oboe",
      "english_horn",
    ]);
    expect(result.status).toBe("applied");
    expect(
      result.state.scoreTopology!.instrumentDoublings![0]!.availableRegistryInstrumentIds.map(
        String
      )
    ).toContain("english_horn");
  });

  it("3. Clarinet/Bass Clarinet", () => {
    const result = setDoubling(makeState(), adapter, "inst-cl", "clarinet", [
      "clarinet",
      "bass_clarinet",
    ]);
    expect(result.status).toBe("applied");
    expect(
      result.state.scoreTopology!.instrumentDoublings![0]!.availableRegistryInstrumentIds.map(
        String
      )
    ).toContain("bass_clarinet");
  });

  it("4. Unsupported doubling rejection", () => {
    const result = setDoubling(makeState(), adapter, "inst-fl", "flute", [
      "flute",
      "violin1",
    ]);
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) => d.code === TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DOUBLING_UNSUPPORTED
      )
    ).toBe(true);
  });

  it("5. Add instrument change", () => {
    const doubled = setDoubling(makeState(), adapter, "inst-fl", "flute", [
      "flute",
      "piccolo",
    ]);
    const result = runCommand({
      state: doubled.state,
      type: ADD_INSTRUMENT_CHANGE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
        toRegistryInstrumentId: asCanonicalInstrumentId("piccolo"),
        displayText: "to Picc.",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const ev = result.state.scoreTopology!.instrumentChanges![0]!;
    expect(ev.toRegistryInstrumentId).toBe("piccolo");
    expect(ev.fromRegistryInstrumentId).toBe("flute");
    expect(ev.displayText).toBe("to Picc.");
  });

  it("6. Update/remove change", () => {
    const doubled = setDoubling(makeState(), adapter, "inst-fl", "flute", [
      "flute",
      "piccolo",
    ]);
    const added = runCommand({
      state: doubled.state,
      type: ADD_INSTRUMENT_CHANGE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
        toRegistryInstrumentId: asCanonicalInstrumentId("piccolo"),
      },
      adapter,
    });
    const id = added.state.scoreTopology!.instrumentChanges![0]!.id;
    const updated = runCommand({
      state: added.state,
      type: UPDATE_INSTRUMENT_CHANGE_V1,
      payload: {
        instrumentChangeId: id,
        displayText: "Picc.",
      },
      adapter,
    });
    expect(updated.status).toBe("applied");
    expect(updated.state.scoreTopology!.instrumentChanges![0]!.displayText).toBe(
      "Picc."
    );
    const removed = runCommand({
      state: updated.state,
      type: REMOVE_INSTRUMENT_CHANGE_V1,
      payload: { instrumentChangeId: id },
      adapter,
    });
    expect(removed.status).toBe("applied");
    expect(removed.state.scoreTopology!.instrumentChanges ?? []).toHaveLength(0);
  });

  it("7. Same-anchor conflict rejection", () => {
    const doubled = setDoubling(makeState(), adapter, "inst-fl", "flute", [
      "flute",
      "piccolo",
    ]);
    const first = runCommand({
      state: doubled.state,
      type: ADD_INSTRUMENT_CHANGE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
        toRegistryInstrumentId: asCanonicalInstrumentId("piccolo"),
      },
      adapter,
    });
    const second = runCommand({
      state: first.state,
      type: ADD_INSTRUMENT_CHANGE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
        toRegistryInstrumentId: asCanonicalInstrumentId("flute"),
      },
      adapter,
    });
    expect(second.status).toBe("rejected");
    expect(
      second.diagnostics.some(
        (d) =>
          d.code ===
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_INSTRUMENT_CHANGE_CONFLICT
      )
    ).toBe(true);
  });

  it("8. Ordered change sequence", () => {
    const doubled = setDoubling(makeState(), adapter, "inst-fl", "flute", [
      "flute",
      "piccolo",
    ]);
    const a = runCommand({
      state: doubled.state,
      type: ADD_INSTRUMENT_CHANGE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
        toRegistryInstrumentId: asCanonicalInstrumentId("piccolo"),
      },
      adapter,
    });
    const b = runCommand({
      state: a.state,
      type: ADD_INSTRUMENT_CHANGE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        measureId: asMeasureId("m4"),
        position: { numerator: 0, denominator: 1 },
        toRegistryInstrumentId: asCanonicalInstrumentId("flute"),
      },
      adapter,
    });
    expect(b.status).toBe("applied");
    const events = b.state.scoreTopology!.instrumentChanges!;
    expect(events[0]!.toRegistryInstrumentId).toBe("piccolo");
    expect(events[1]!.fromRegistryInstrumentId).toBe("piccolo");
    expect(events[1]!.toRegistryInstrumentId).toBe("flute");
  });

  it("9. Stable project instrument ID", () => {
    const before = String(
      makeState().scoreTopology!.instruments.find(
        (i) => String(i.id) === "inst-fl"
      )!.id
    );
    const doubled = setDoubling(makeState(), adapter, "inst-fl", "flute", [
      "flute",
      "piccolo",
    ]);
    const changed = runCommand({
      state: doubled.state,
      type: ADD_INSTRUMENT_CHANGE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
        toRegistryInstrumentId: asCanonicalInstrumentId("piccolo"),
      },
      adapter,
    });
    expect(
      String(
        changed.state.scoreTopology!.instruments.find(
          (i) => i.templateKey === "flute"
        )!.id
      )
    ).toBe(before);
  });

  it("10. Notes remain owned by same project instrument", () => {
    const note = createNote({
      id: "n-fl",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "flute",
    });
    const tracks = emptyTracks();
    tracks.woodwinds = [note];
    const state = makeState({
      tracks,
      noteRouting: {
        assignments: {
          "n-fl": {
            noteId: "n-fl" as never,
            staffId: asStaffId("staff-fl"),
            origin: "explicit",
          },
        },
        contentFingerprint: "",
        staleHeuristicNoteIds: [],
      },
    });
    const doubled = setDoubling(state, adapter, "inst-fl", "flute", [
      "flute",
      "piccolo",
    ]);
    const changed = runCommand({
      state: doubled.state,
      type: ADD_INSTRUMENT_CHANGE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
        toRegistryInstrumentId: asCanonicalInstrumentId("piccolo"),
      },
      adapter,
    });
    expect(changed.state.tracks.woodwinds[0]!.id).toBe("n-fl");
    expect(changed.state.tracks.woodwinds[0]!.instrument).toBe("flute");
    expect(String(changed.state.noteRouting.assignments["n-fl"]!.staffId)).toBe(
      "staff-fl"
    );
  });

  it("11. Stored concert pitch unchanged", () => {
    const note = createNote({
      id: "n-fl",
      pitch: "A4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "flute",
    });
    const tracks = emptyTracks();
    tracks.woodwinds = [note];
    const doubled = setDoubling(
      makeState({ tracks }),
      adapter,
      "inst-fl",
      "flute",
      ["flute", "piccolo"]
    );
    const changed = runCommand({
      state: doubled.state,
      type: ADD_INSTRUMENT_CHANGE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
        toRegistryInstrumentId: asCanonicalInstrumentId("piccolo"),
      },
      adapter,
    });
    expect(changed.state.tracks.woodwinds[0]!.pitch).toBe("A4");
  });

  it("12. Display instrument resolution before/after event", () => {
    const doubled = setDoubling(makeState(), adapter, "inst-fl", "flute", [
      "flute",
      "piccolo",
    ]);
    const changed = runCommand({
      state: doubled.state,
      type: ADD_INSTRUMENT_CHANGE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
        toRegistryInstrumentId: asCanonicalInstrumentId("piccolo"),
        displayText: "Picc.",
      },
      adapter,
    });
    const fl = changed.state.scoreTopology!.instruments.find(
      (i) => String(i.id) === "inst-fl"
    )!;
    const doubling = changed.state.scoreTopology!.instrumentDoublings![0]!;
    const changes = changed.state.scoreTopology!.instrumentChanges!;
    const before = resolveDisplayInstrumentAt({
      instrument: fl,
      doubling,
      changes,
      measureId: asMeasureId("m1"),
      position: { numerator: 0, denominator: 1 },
    });
    const after = resolveDisplayInstrumentAt({
      instrument: fl,
      doubling,
      changes,
      measureId: asMeasureId("m2"),
      position: { numerator: 0, denominator: 1 },
    });
    expect(before.registryInstrumentId).toBe("flute");
    expect(after.registryInstrumentId).toBe("piccolo");
    expect(after.displayLabel).toBe("Picc.");
  });

  it("13. Part remains one player part", () => {
    const doubled = setDoubling(makeState(), adapter, "inst-fl", "flute", [
      "flute",
      "piccolo",
    ]);
    const doc = documentFromTopology(doubled.state.scoreTopology!);
    const parts = resolveProjectPartInstruments({
      activeTrack: "woodwinds",
      activeInstrument: "flute",
      orchestralDocument: doc,
      partMode: true,
    });
    expect(doc.instruments.filter((i) => i.templateKey === "flute")).toHaveLength(
      1
    );
    expect(parts.filter((p) => p.id === "flute").length).toBeLessThanOrEqual(1);
  });

  it("14. Percussion unsafe conversion rejection", () => {
    const doubled = setDoubling(makeState(), adapter, "inst-timp", "timpani", [
      "timpani",
      "cymbal",
    ]);
    const note = createNote({
      id: "n-timp",
      pitch: "C3",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "timpani",
    });
    const tracks = emptyTracks();
    tracks.percussion = [note];
    const withNote: CommandBusHistoryState = {
      ...doubled.state,
      tracks,
      noteRouting: {
        assignments: {
          "n-timp": {
            noteId: "n-timp" as never,
            staffId: asStaffId("staff-timp"),
            origin: "explicit",
          },
        },
        contentFingerprint: "",
        staleHeuristicNoteIds: [],
      },
    };
    const result = runCommand({
      state: withNote,
      type: ADD_INSTRUMENT_CHANGE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-timp"),
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
        toRegistryInstrumentId: asCanonicalInstrumentId("cymbal"),
      },
      adapter,
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code ===
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_INSTRUMENT_CHANGE_UNSAFE_PERCUSSION
      )
    ).toBe(true);
  });

  it("15. One history/revision", () => {
    const result = setDoubling(makeState(), adapter, "inst-fl", "flute", [
      "flute",
      "piccolo",
    ]);
    expect(adapter.getEntries()).toHaveLength(1);
    expect(Number(result.state.editRevision)).toBe(1);
  });

  it("16. Undo/Redo exact event IDs", () => {
    const doubled = setDoubling(makeState(), adapter, "inst-fl", "flute", [
      "flute",
      "piccolo",
    ]);
    const applied = runCommand({
      state: doubled.state,
      type: ADD_INSTRUMENT_CHANGE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
        toRegistryInstrumentId: asCanonicalInstrumentId("piccolo"),
      },
      adapter,
    });
    const eventId = String(applied.state.scoreTopology!.instrumentChanges![0]!.id);
    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(undone.state.scoreTopology!.instrumentChanges ?? []).toHaveLength(0);
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(String(redone.state.scoreTopology!.instrumentChanges![0]!.id)).toBe(
      eventId
    );
  });

  it("17. Save/load", () => {
    const doubled = setDoubling(makeState(), adapter, "inst-fl", "flute", [
      "flute",
      "piccolo",
    ]);
    const changed = runCommand({
      state: doubled.state,
      type: ADD_INSTRUMENT_CHANGE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
        toRegistryInstrumentId: asCanonicalInstrumentId("piccolo"),
      },
      adapter,
    });
    const json = JSON.stringify(changed.state.scoreTopology);
    const parsed = JSON.parse(json) as ScoreTopologySnapshot;
    expect(parsed.instrumentDoublings).toHaveLength(1);
    expect(parsed.instrumentChanges).toHaveLength(1);
  });

  it("18. Current Part label sync", () => {
    const hooks = createStoreHooks({
      document: documentFromTopology(baseTopology()),
    });
    expect(
      commitSetInstrumentDoublingToStore({
        hooks,
        payload: {
          instrumentId: asInstrumentId("inst-fl"),
          primaryRegistryInstrumentId: asCanonicalInstrumentId("flute"),
          availableRegistryInstrumentIds: [
            asCanonicalInstrumentId("flute"),
            asCanonicalInstrumentId("piccolo"),
          ],
        },
      }).status
    ).toBe("applied");
    expect(
      commitAddInstrumentChangeToStore({
        hooks,
        payload: {
          instrumentId: asInstrumentId("inst-fl"),
          measureId: asMeasureId("m2"),
          position: { numerator: 0, denominator: 1 },
          toRegistryInstrumentId: asCanonicalInstrumentId("piccolo"),
          displayText: "Picc.",
        },
      }).status
    ).toBe("applied");
    const doc = hooks.getDocument();
    expect(doc).not.toBeNull();
    const fl = doc!.instruments.find((i) => String(i.id) === "inst-fl")!;
    const resolved = resolveDisplayInstrumentAt({
      instrument: fl,
      doubling: doc!.instrumentDoublings![0],
      changes: doc!.instrumentChanges ?? [],
      measureId: asMeasureId("m2"),
      position: { numerator: 0, denominator: 1 },
    });
    expect(resolved.displayLabel).toBe("Picc.");
  });

  it("19. Full Score label sync", () => {
    const doubled = setDoubling(makeState(), adapter, "inst-fl", "flute", [
      "flute",
      "piccolo",
    ]);
    const changed = runCommand({
      state: doubled.state,
      type: ADD_INSTRUMENT_CHANGE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
        toRegistryInstrumentId: asCanonicalInstrumentId("piccolo"),
        displayText: "to Piccolo",
      },
      adapter,
    });
    const fl = changed.state.scoreTopology!.instruments.find(
      (i) => String(i.id) === "inst-fl"
    )!;
    const resolved = resolveDisplayInstrumentAt({
      instrument: fl,
      doubling: changed.state.scoreTopology!.instrumentDoublings![0],
      changes: changed.state.scoreTopology!.instrumentChanges ?? [],
      measureId: asMeasureId("m3"),
      position: { numerator: 0, denominator: 1 },
    });
    expect(resolved.displayLabel).toBe("to Piccolo");
    expect(isFullScoreSurfaceMutationAllowed(SET_INSTRUMENT_DOUBLING_V1)).toBe(
      true
    );
    expect(isFullScoreSurfaceMutationAllowed(ADD_INSTRUMENT_CHANGE_V1)).toBe(
      true
    );
    const plan = deriveEditInvalidationPlan({
      changeSet: changed.transactionResult.changeSet,
    });
    expect(changed.transactionResult.changeSet.structuralChange).toBe(true);
    expect(plan.invalidateTopology).toBe(true);
  });

  it("20. No playback/MIDI changes", () => {
    for (const file of readdirSync(MODULE_ROOT).filter(
      (f) =>
        f.endsWith(".ts") &&
        !f.startsWith("__") &&
        (f.includes("Doubling") ||
          f.includes("doubling") ||
          f.includes("InstrumentChange") ||
          f.includes("DisplayInstrument"))
    )) {
      const src = readFileSync(join(MODULE_ROOT, file), "utf8");
      expect(src).not.toMatch(/midi|Midi|MIDI|sample library|AudioContext|program change|channel change/i);
    }
  });
});
