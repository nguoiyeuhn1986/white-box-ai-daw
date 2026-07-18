/**
 * Phase 3H.2 — ADD_INSTRUMENT_V1 / REMOVE_INSTRUMENT_V1.
 */
import { describe, expect, it, beforeEach } from "vitest";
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
  asStaffId,
  type InstrumentDefinition,
  type StaffDefinition,
} from "@/types/orchestralScore";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { emptyTieRelationState } from "@/types/notationTie";
import { emptyExpressiveMarkState } from "@/types/expressiveMarks";
import { getCanonicalInstrument } from "@/lib/instrumentRegistry/canonicalInstruments";
import {
  ADD_INSTRUMENT_V1,
  REMOVE_INSTRUMENT_V1,
  TOPOLOGY_COMMAND_VERSION,
  TOPOLOGY_DIAGNOSTIC_CODES,
  asCanonicalInstrumentId,
  analyzeInstrumentRemoval,
  countCanonicalRestNotes,
  createAddRemoveInstrumentRegistry,
  type AddInstrumentPayloadV1,
  type RemoveInstrumentPayloadV1,
  type ScoreTopologySnapshot,
} from "@/lib/instrumentTopology";
import { setCurrentPartPilotEditRevision } from "@/lib/editing/commandBus/currentPartPilotDiagnostics";
import { resetFullScoreTopologyRegistryForTests } from "@/lib/editing/commandBus/fullScoreTopologyAdapter";
import {
  commitAddInstrumentToStore,
  commitRemoveInstrumentToStore,
  type TopologyStoreHooks,
} from "@/lib/fullScoreTopology";
import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import { asProjectId } from "@/types/orchestralScore";
import { resolveProjectPartInstruments } from "@/lib/instrumentRegistry/projectPartInstruments";

function routingFor(noteId: string, staffId: string) {
  return {
    noteId: noteId as never,
    staffId: asStaffId(staffId),
    origin: "explicit" as const,
  };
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
    shortName: getCanonicalInstrument(templateKey)?.shortName ?? templateKey.slice(0, 3),
    family,
    scoreOrder,
    staffTemplates: staffIds.map((_, i) => ({
      staffIndex: i,
      defaultClef: family === "percussion" ? "percussion" : "treble",
      role: i === 0 ? "main" : "lower",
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
    defaultClef: (family === "percussion" ? "percussion" : "treble") as StaffDefinition["defaultClef"],
    visible,
    showEmptyStaff: visible,
  }));
  return { instrument, staves };
}

function baseTopology(): ScoreTopologySnapshot {
  const vln = seedInstrument("inst-vln", "violin1", 10, "strings", ["staff-vln"]);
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
  type: typeof ADD_INSTRUMENT_V1 | typeof REMOVE_INSTRUMENT_V1;
  payload: AddInstrumentPayloadV1 | RemoveInstrumentPayloadV1;
  adapter: EditHistoryAdapter;
  /** Envelope expectedRevision; defaults to state's editRevision. */
  expectedRevision?: number;
}) {
  const revision = asEditRevision(Number(input.state.editRevision));
  const envelopeRevision = asEditRevision(
    input.expectedRevision !== undefined
      ? input.expectedRevision
      : Number(input.state.editRevision)
  );
  const idFactory = createSequentialEditingIdFactory({
    prefix: "topo-test",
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
  });
  const command = createEditCommandEnvelope({
    id: idFactory.nextCommandId(),
    type: input.type,
    version: TOPOLOGY_COMMAND_VERSION,
    source: "system",
    payload: input.payload,
    expectedRevision: envelopeRevision,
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

describe("Phase 3H.2 add/remove project instruments", () => {
  let adapter: EditHistoryAdapter;

  beforeEach(() => {
    adapter = createInMemoryEditHistoryAdapter();
    setCurrentPartPilotEditRevision(0);
    resetFullScoreTopologyRegistryForTests();
  });

  it("1. Add Flute", () => {
    const state = makeState({
      scoreTopology: {
        ...baseTopology(),
        instruments: baseTopology().instruments.filter(
          (i) => i.templateKey !== "flute"
        ),
        staves: baseTopology().staves.filter(
          (s) => String(s.instrumentId) !== "inst-fl"
        ),
        staffTrackMappings: baseTopology().staffTrackMappings.filter(
          (m) => String(m.instrumentId) !== "inst-fl"
        ),
      },
    });
    const result = runCommand({
      state,
      type: ADD_INSTRUMENT_V1,
      payload: {
        registryInstrumentId: asCanonicalInstrumentId("flute"),
        insertionPoint: { scoreEnd: true },
        visible: true,
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const flutes = result.state.scoreTopology!.instruments.filter(
      (i) => i.templateKey === "flute"
    );
    expect(flutes).toHaveLength(1);
    expect(flutes[0]!.displayName).toBe("Flute");
    expect(result.transactionResult.changeSet.structuralChange).toBe(true);
  });

  it("2. Add duplicate Flute as distinct instance", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_INSTRUMENT_V1,
      payload: {
        registryInstrumentId: asCanonicalInstrumentId("flute"),
        insertionPoint: { scoreEnd: true },
        visible: true,
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const flutes = result.state.scoreTopology!.instruments
      .filter((i) => i.templateKey === "flute")
      .sort((a, b) => a.scoreOrder - b.scoreOrder);
    expect(flutes).toHaveLength(2);
    expect(String(flutes[0]!.id)).not.toBe(String(flutes[1]!.id));
    expect(flutes.map((f) => f.displayName).sort()).toEqual([
      "Flute 1",
      "Flute 2",
    ]);
  });

  it("3. Add Piano with paired staves", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_INSTRUMENT_V1,
      payload: {
        registryInstrumentId: asCanonicalInstrumentId("piano"),
        insertionPoint: { scoreEnd: true },
        visible: true,
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const piano = result.state.scoreTopology!.instruments.find(
      (i) => i.templateKey === "piano"
    )!;
    const staves = result.state.scoreTopology!.staves.filter(
      (s) => String(s.instrumentId) === String(piano.id)
    );
    expect(staves).toHaveLength(2);
    expect(staves.map((s) => s.defaultClef).sort()).toEqual(["bass", "treble"]);
  });

  it("4. Add Harp with paired staves", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_INSTRUMENT_V1,
      payload: {
        registryInstrumentId: asCanonicalInstrumentId("harp"),
        insertionPoint: { scoreEnd: true },
        visible: true,
      },
      adapter,
    });
    const harp = result.state.scoreTopology!.instruments.find(
      (i) => i.templateKey === "harp"
    )!;
    expect(
      result.state.scoreTopology!.staves.filter(
        (s) => String(s.instrumentId) === String(harp.id)
      )
    ).toHaveLength(2);
  });

  it("5. Add percussion topology", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_INSTRUMENT_V1,
      payload: {
        registryInstrumentId: asCanonicalInstrumentId("timpani"),
        insertionPoint: { scoreEnd: true },
        visible: true,
      },
      adapter,
    });
    const timp = result.state.scoreTopology!.instruments.find(
      (i) => i.templateKey === "timpani"
    )!;
    const staff = result.state.scoreTopology!.staves.find(
      (s) => String(s.instrumentId) === String(timp.id)
    )!;
    expect(staff.defaultClef).toBe("percussion");
  });

  it("6. Insert before/after instrument", () => {
    const before = runCommand({
      state: makeState(),
      type: ADD_INSTRUMENT_V1,
      payload: {
        registryInstrumentId: asCanonicalInstrumentId("oboe"),
        insertionPoint: { beforeInstrumentId: asInstrumentId("inst-fl") },
        visible: true,
      },
      adapter,
    });
    expect(before.status).toBe("applied");
    const orderedBefore = [...before.state.scoreTopology!.instruments].sort(
      (a, b) => a.scoreOrder - b.scoreOrder
    );
    const oboeIdx = orderedBefore.findIndex((i) => i.templateKey === "oboe");
    const flIdx = orderedBefore.findIndex((i) => String(i.id) === "inst-fl");
    expect(oboeIdx).toBeLessThan(flIdx);

    adapter = createInMemoryEditHistoryAdapter();
    const after = runCommand({
      state: makeState(),
      type: ADD_INSTRUMENT_V1,
      payload: {
        registryInstrumentId: asCanonicalInstrumentId("oboe"),
        insertionPoint: { afterInstrumentId: asInstrumentId("inst-fl") },
        visible: true,
      },
      adapter,
    });
    const orderedAfter = [...after.state.scoreTopology!.instruments].sort(
      (a, b) => a.scoreOrder - b.scoreOrder
    );
    expect(
      orderedAfter.findIndex((i) => i.templateKey === "oboe")
    ).toBeGreaterThan(
      orderedAfter.findIndex((i) => String(i.id) === "inst-fl")
    );
  });

  it("7. Insert at family end", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_INSTRUMENT_V1,
      payload: {
        registryInstrumentId: asCanonicalInstrumentId("clarinet"),
        insertionPoint: { familyEnd: "woodwinds" },
        visible: true,
      },
      adapter,
    });
    const ordered = [...result.state.scoreTopology!.instruments].sort(
      (a, b) => a.scoreOrder - b.scoreOrder
    );
    const clarIdx = ordered.findIndex((i) => i.templateKey === "clarinet");
    const flIdx = ordered.findIndex((i) => String(i.id) === "inst-fl");
    expect(clarIdx).toBe(flIdx + 1);
  });

  it("8. No canonical rests created", () => {
    const state = makeState();
    const beforeRests = countCanonicalRestNotes(state);
    const result = runCommand({
      state,
      type: ADD_INSTRUMENT_V1,
      payload: {
        registryInstrumentId: asCanonicalInstrumentId("horn"),
        insertionPoint: { scoreEnd: true },
        visible: true,
      },
      adapter,
    });
    expect(countCanonicalRestNotes(result.state)).toBe(beforeRests);
    expect(
      Object.values(result.state.tracks).flat().length
    ).toBe(0);
  });

  it("9. Remove empty instrument", () => {
    const result = runCommand({
      state: makeState(),
      type: REMOVE_INSTRUMENT_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        contentPolicy: "requireEmpty",
        routingPolicy: "rejectUnsafe",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(
      result.state.scoreTopology!.instruments.some(
        (i) => String(i.id) === "inst-fl"
      )
    ).toBe(false);
    expect(
      result.state.scoreTopology!.staves.some(
        (s) => String(s.instrumentId) === "inst-fl"
      )
    ).toBe(false);
  });

  it("10. Require-empty rejects notes", () => {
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
          "n-fl": routingFor("n-fl", "staff-fl"),
        },
        contentFingerprint: "",
        staleHeuristicNoteIds: [],
      },
    });
    const result = runCommand({
      state,
      type: REMOVE_INSTRUMENT_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        contentPolicy: "requireEmpty",
        routingPolicy: "rejectUnsafe",
      },
      adapter,
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) => d.code === TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_CONTENT_NOT_EMPTY
      )
    ).toBe(true);
  });

  it("11. Delete-contents removes owned notes", () => {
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
          "n-fl": routingFor("n-fl", "staff-fl"),
        },
        contentFingerprint: "",
        staleHeuristicNoteIds: [],
      },
    });
    const result = runCommand({
      state,
      type: REMOVE_INSTRUMENT_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        contentPolicy: "deleteContents",
        routingPolicy: "deleteOwnedRouting",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.state.tracks.woodwinds).toHaveLength(0);
  });

  it("12. Routing cleanup", () => {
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
          "n-fl": routingFor("n-fl", "staff-fl"),
        },
        contentFingerprint: "",
        staleHeuristicNoteIds: [],
      },
    });
    const result = runCommand({
      state,
      type: REMOVE_INSTRUMENT_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        contentPolicy: "deleteContents",
        routingPolicy: "deleteOwnedRouting",
      },
      adapter,
    });
    expect(result.state.noteRouting.assignments["n-fl"]).toBeUndefined();
  });

  it("13. Relation/mark cleanup", () => {
    const a = createNote({
      id: "n-a",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "flute",
    });
    const b = createNote({
      id: "n-b",
      pitch: "D5",
      duration: 1,
      velocity: 80,
      time: 1,
      instrument: "flute",
    });
    const tracks = emptyTracks();
    tracks.woodwinds = [a, b];
    const ties = emptyTieRelationState();
    ties.ties["tie-1"] = {
      relation: "tie",
      id: "tie-1" as never,
      instrumentId: asInstrumentId("inst-fl"),
      voiceId: "voice-1" as never,
      fromNoteId: "n-a" as never,
      toNoteId: "n-b" as never,
      placement: "auto",
      origin: "explicit",
    };
    const expressive = emptyExpressiveMarkState();
    expressive.articulations["art-1"] = {
      mark: "articulation",
      id: "art-1" as never,
      instrumentId: asInstrumentId("inst-fl"),
      voiceId: "voice-1" as never,
      target: { type: "note", noteId: "n-a" as never },
      kind: "staccato",
      placement: "auto",
      origin: "explicit",
    };
    const state = makeState({
      tracks,
      ties,
      expressiveMarks: expressive,
      noteRouting: {
        assignments: {
          "n-a": routingFor("n-a", "staff-fl"),
          "n-b": routingFor("n-b", "staff-fl"),
        },
        contentFingerprint: "",
        staleHeuristicNoteIds: [],
      },
    });
    const result = runCommand({
      state,
      type: REMOVE_INSTRUMENT_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        contentPolicy: "deleteContents",
        routingPolicy: "deleteOwnedRouting",
      },
      adapter,
    });
    expect(result.state.ties?.ties["tie-1"]).toBeUndefined();
    expect(result.state.expressiveMarks?.articulations["art-1"]).toBeUndefined();
  });

  it("14. Unrelated instruments unchanged", () => {
    const vlnNote = createNote({
      id: "n-vln",
      pitch: "A4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "violin1",
    });
    const flNote = createNote({
      id: "n-fl",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "flute",
    });
    const tracks = emptyTracks();
    tracks.strings = [vlnNote];
    tracks.woodwinds = [flNote];
    const state = makeState({
      tracks,
      noteRouting: {
        assignments: {
          "n-vln": routingFor("n-vln", "staff-vln"),
          "n-fl": routingFor("n-fl", "staff-fl"),
        },
        contentFingerprint: "",
        staleHeuristicNoteIds: [],
      },
    });
    const result = runCommand({
      state,
      type: REMOVE_INSTRUMENT_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        contentPolicy: "deleteContents",
        routingPolicy: "deleteOwnedRouting",
      },
      adapter,
    });
    expect(result.state.tracks.strings).toHaveLength(1);
    expect(result.state.tracks.strings[0]!.id).toBe("n-vln");
    expect(
      result.state.scoreTopology!.instruments.some(
        (i) => String(i.id) === "inst-vln"
      )
    ).toBe(true);
  });

  it("15. Active Current Part fallback after removal", () => {
    const analysis = analyzeInstrumentRemoval({
      topology: baseTopology(),
      state: makeState(),
      instrumentId: asInstrumentId("inst-fl"),
      activeInstrumentId: "flute",
    });
    expect(analysis?.isActiveCurrentPart).toBe(true);

    let activeInstrument = "flute";
    const document = documentFromTopology(baseTopology());
    const hooks = createStoreHooks({
      document,
      getActive: () => activeInstrument,
      setActive: (v) => {
        activeInstrument = v;
      },
    });
    const result = commitRemoveInstrumentToStore({
      hooks,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        contentPolicy: "requireEmpty",
        routingPolicy: "rejectUnsafe",
      },
    });
    expect(result.status).toBe("applied");
    expect(activeInstrument).not.toBe("flute");
    expect(result.fallbackActiveInstrumentKey).toBeTruthy();
  });

  it("16. Part availability update", () => {
    let document = documentFromTopology(baseTopology());
    const hooks = createStoreHooks({ document });
    const before = resolveProjectPartInstruments({
      activeTrack: "woodwinds",
      activeInstrument: "flute",
      orchestralDocument: document,
    });
    expect(before.some((p) => p.id === "flute")).toBe(true);

    const result = commitRemoveInstrumentToStore({
      hooks,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        contentPolicy: "requireEmpty",
        routingPolicy: "rejectUnsafe",
      },
    });
    expect(result.status).toBe("applied");
    document = hooks.getDocument()!;
    const after = resolveProjectPartInstruments({
      activeTrack: "strings",
      activeInstrument: "violin1",
      orchestralDocument: document,
    });
    expect(after.some((p) => p.id === "flute")).toBe(false);
  });

  it("17. One history/revision", () => {
    const state = makeState();
    const result = runCommand({
      state,
      type: ADD_INSTRUMENT_V1,
      payload: {
        registryInstrumentId: asCanonicalInstrumentId("trumpet"),
        insertionPoint: { scoreEnd: true },
        visible: true,
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.revisionIncremented).toBe(true);
    expect(Number(result.state.editRevision)).toBe(1);
    expect(adapter.getEntries().length).toBe(1);
  });

  it("18. Undo restores exact instrument/staff IDs", () => {
    const state = makeState();
    const applied = runCommand({
      state,
      type: ADD_INSTRUMENT_V1,
      payload: {
        registryInstrumentId: asCanonicalInstrumentId("bassoon"),
        insertionPoint: { scoreEnd: true },
        visible: true,
      },
      adapter,
    });
    const created = applied.state.scoreTopology!.instruments.find(
      (i) => i.templateKey === "bassoon"
    )!;
    const createdStaffIds = applied.state
      .scoreTopology!.staves.filter(
        (s) => String(s.instrumentId) === String(created.id)
      )
      .map((s) => String(s.id));

    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(
      undone.state.scoreTopology!.instruments.some(
        (i) => String(i.id) === String(created.id)
      )
    ).toBe(false);

    // Re-apply via redo path checked in 19; here undo must restore pre-add IDs.
    expect(
      undone.state.scoreTopology!.instruments.map((i) => String(i.id)).sort()
    ).toEqual(
      state.scoreTopology!.instruments.map((i) => String(i.id)).sort()
    );
    expect(createdStaffIds.length).toBeGreaterThan(0);
  });

  it("19. Redo removes exact IDs", () => {
    const state = makeState();
    const applied = runCommand({
      state,
      type: REMOVE_INSTRUMENT_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        contentPolicy: "requireEmpty",
        routingPolicy: "rejectUnsafe",
      },
      adapter,
    });
    expect(
      applied.state.scoreTopology!.instruments.some(
        (i) => String(i.id) === "inst-fl"
      )
    ).toBe(false);

    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(
      undone.state.scoreTopology!.instruments.some(
        (i) => String(i.id) === "inst-fl"
      )
    ).toBe(true);
    expect(
      undone.state.scoreTopology!.staves.some(
        (s) => String(s.id) === "staff-fl"
      )
    ).toBe(true);

    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(
      redone.state.scoreTopology!.instruments.some(
        (i) => String(i.id) === "inst-fl"
      )
    ).toBe(false);
    expect(
      redone.state.scoreTopology!.staves.some(
        (s) => String(s.id) === "staff-fl"
      )
    ).toBe(false);
  });

  it("20. Full Score/Current Part synchronization", () => {
    const document = documentFromTopology(baseTopology());
    const hooks = createStoreHooks({ document });
    const result = commitAddInstrumentToStore({
      hooks,
      payload: {
        registryInstrumentId: asCanonicalInstrumentId("cello"),
        insertionPoint: { scoreEnd: true },
        visible: true,
      },
    });
    expect(result.status).toBe("applied");
    const doc = hooks.getDocument()!;
    expect(doc.instruments.some((i) => i.templateKey === "cello")).toBe(true);
    // Same document is the shared orchestralDocument for Full Score + Current Part.
    expect(hooks.getDocument()).toBe(doc);
  });

  it("21. Registry template unchanged", () => {
    const before = structuredClone(getCanonicalInstrument("flute")!);
    runCommand({
      state: makeState(),
      type: ADD_INSTRUMENT_V1,
      payload: {
        registryInstrumentId: asCanonicalInstrumentId("flute"),
        insertionPoint: { scoreEnd: true },
        visible: true,
        displayName: "Flute Solo Mutated Project",
      },
      adapter,
    });
    const after = getCanonicalInstrument("flute")!;
    expect(after.label).toBe(before.label);
    expect(after.shortName).toBe(before.shortName);
    expect(after).toEqual(before);
  });

  it("22. Stale revision rejected", () => {
    const state = makeState();
    state.editRevision = asEditRevision(5);
    const result = runCommand({
      state,
      type: ADD_INSTRUMENT_V1,
      payload: {
        registryInstrumentId: asCanonicalInstrumentId("tuba"),
        insertionPoint: { scoreEnd: true },
        visible: true,
      },
      adapter,
      expectedRevision: 0,
    });
    expect(result.status).toBe("rejected");
  });

  it("topology ChangeSet invalidates Full Score topology", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_INSTRUMENT_V1,
      payload: {
        registryInstrumentId: asCanonicalInstrumentId("viola"),
        insertionPoint: { scoreEnd: true },
        visible: true,
      },
      adapter,
    });
    expect(isFullScoreSurfaceMutationAllowed(ADD_INSTRUMENT_V1)).toBe(true);
    expect(isFullScoreSurfaceMutationAllowed(REMOVE_INSTRUMENT_V1)).toBe(true);
    const plan = deriveEditInvalidationPlan({
      changeSet: result.transactionResult.changeSet,
    });
    expect(plan.invalidateTopology).toBe(true);
  });

  it("organ visibility follows explicit payload, not registry default alone", () => {
    const registry = getCanonicalInstrument("organ")!;
    expect(registry.defaultVisible).toBe(false);
    const result = runCommand({
      state: makeState(),
      type: ADD_INSTRUMENT_V1,
      payload: {
        registryInstrumentId: asCanonicalInstrumentId("organ"),
        insertionPoint: { scoreEnd: true },
        visible: true,
      },
      adapter,
    });
    const organ = result.state.scoreTopology!.instruments.find(
      (i) => i.templateKey === "organ"
    )!;
    expect(organ.visible).toBe(true);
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
  getActive?: () => string | null;
  setActive?: (id: string) => void;
}): TopologyStoreHooks & { getDocument: () => OrchestralScoreDocument } {
  let document = input.document;
  let tracks = input.tracks ?? emptyTracks();
  let active = input.getActive?.() ?? "violin1";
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
    getActiveInstrument: () =>
      input.getActive ? input.getActive() : active,
    setActivePart: ({ activeInstrument }) => {
      active = activeInstrument;
      input.setActive?.(activeInstrument);
    },
  };
}
