/**
 * Phase 3H.4 — ADD_AUXILIARY_STAFF_V1 / REMOVE_AUXILIARY_STAFF_V1.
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
import { emptyExpressiveMarkState } from "@/types/expressiveMarks";
import {
  emptyCrossStaffBeamState,
  asCrossStaffBeamGroupId,
} from "@/types/crossStaffBeam";
import { getCanonicalInstrument } from "@/lib/instrumentRegistry/canonicalInstruments";
import {
  ADD_AUXILIARY_STAFF_V1,
  REMOVE_AUXILIARY_STAFF_V1,
  TOPOLOGY_COMMAND_VERSION,
  TOPOLOGY_DIAGNOSTIC_CODES,
  countCanonicalRestNotes,
  createAddRemoveInstrumentRegistry,
  getCanonicalStaffCapabilities,
  type AddAuxiliaryStaffPayloadV1,
  type RemoveAuxiliaryStaffPayloadV1,
  type ScoreTopologySnapshot,
} from "@/lib/instrumentTopology";
import { setCurrentPartPilotEditRevision } from "@/lib/editing/commandBus/currentPartPilotDiagnostics";
import { resetFullScoreTopologyRegistryForTests } from "@/lib/editing/commandBus/fullScoreTopologyAdapter";
import {
  commitAddAuxiliaryStaffToStore,
  type TopologyStoreHooks,
} from "@/lib/fullScoreTopology";
import { createInstrumentBraceGroup } from "@/lib/orchestralScore/groups/orchestralGroupTopology";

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
  staffIds: string[],
  roles?: InstrumentDefinition["staffTemplates"][number]["role"][]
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
      defaultClef:
        family === "percussion"
          ? "percussion"
          : i === 1
            ? "bass"
            : "treble",
      role:
        roles?.[i] ??
        (i === 0
          ? family === "keyboard"
            ? "upper"
            : "main"
          : family === "keyboard"
            ? "lower"
            : "auxiliary"),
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
      : i === 1
        ? "bass"
        : "treble") as StaffDefinition["defaultClef"],
    visible: true,
    showEmptyStaff: true,
  }));
  return { instrument, staves };
}

function baseTopology(): ScoreTopologySnapshot {
  const fl = seedInstrument("inst-fl", "flute", 10, "woodwinds", ["staff-fl"]);
  const pno = seedInstrument(
    "inst-pno",
    "piano",
    20,
    "keyboard",
    ["staff-pno-u", "staff-pno-l"],
    ["upper", "lower"]
  );
  const timp = seedInstrument("inst-timp", "timpani", 30, "percussion", [
    "staff-timp",
  ]);
  const instruments = [fl.instrument, pno.instrument, timp.instrument];
  const staves = [...fl.staves, ...pno.staves, ...timp.staves];
  const brace = createInstrumentBraceGroup(
    "project-topology",
    "piano",
    0,
    [asStaffId("staff-pno-u"), asStaffId("staff-pno-l")],
    "Pno"
  );
  return {
    instruments,
    staves,
    groups: [brace],
    staffTrackMappings: [
      {
        staffId: asStaffId("staff-fl"),
        instrumentId: asInstrumentId("inst-fl"),
        legacyInstrumentId: "flute",
      },
      {
        staffId: asStaffId("staff-pno-u"),
        instrumentId: asInstrumentId("inst-pno"),
        legacyInstrumentId: "piano",
      },
      {
        staffId: asStaffId("staff-pno-l"),
        instrumentId: asInstrumentId("inst-pno"),
        legacyInstrumentId: "piano",
      },
      {
        staffId: asStaffId("staff-timp"),
        instrumentId: asInstrumentId("inst-timp"),
        legacyInstrumentId: "timpani",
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
  type: typeof ADD_AUXILIARY_STAFF_V1 | typeof REMOVE_AUXILIARY_STAFF_V1;
  payload: AddAuxiliaryStaffPayloadV1 | RemoveAuxiliaryStaffPayloadV1;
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
    prefix: "topo-aux",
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

function pianoStaffIds(state: CommandBusHistoryState): string[] {
  return (state.scoreTopology?.staves ?? [])
    .filter((s) => String(s.instrumentId) === "inst-pno")
    .sort((a, b) => a.staffIndex - b.staffIndex)
    .map((s) => String(s.id));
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

describe("Phase 3H.4 auxiliary staff editing", () => {
  let adapter: EditHistoryAdapter;

  beforeEach(() => {
    adapter = createInMemoryEditHistoryAdapter();
    setCurrentPartPilotEditRevision(0);
    resetFullScoreTopologyRegistryForTests();
  });

  it("1. Add eligible auxiliary staff", () => {
    expect(getCanonicalStaffCapabilities("piano").supportsAuxiliaryStaff).toBe(
      true
    );
    const result = runCommand({
      state: makeState(),
      type: ADD_AUXILIARY_STAFF_V1,
      payload: {
        instrumentId: asInstrumentId("inst-pno"),
        role: "auxiliary",
        ordinal: 2,
        staffType: "pitched",
        clefPolicy: "treble",
        visible: true,
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const pno = result.state.scoreTopology!.instruments.find(
      (i) => String(i.id) === "inst-pno"
    )!;
    expect(pno.staffTemplates).toHaveLength(3);
    expect(pno.staffTemplates[2]!.role).toBe("auxiliary");
    expect(pianoStaffIds(result.state)).toHaveLength(3);
  });

  it("2. Add percussion auxiliary staff", () => {
    expect(
      getCanonicalStaffCapabilities("timpani").supportsMultiplePercussionStaves
    ).toBe(true);
    const result = runCommand({
      state: makeState(),
      type: ADD_AUXILIARY_STAFF_V1,
      payload: {
        instrumentId: asInstrumentId("inst-timp"),
        role: "percussion",
        ordinal: 1,
        staffType: "percussion",
        clefPolicy: "percussion",
        visible: true,
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const staves = result.state.scoreTopology!.staves.filter(
      (s) => String(s.instrumentId) === "inst-timp"
    );
    expect(staves).toHaveLength(2);
    const tmpl = result.state.scoreTopology!.instruments.find(
      (i) => String(i.id) === "inst-timp"
    )!.staffTemplates[1]!;
    expect(tmpl.role).toBe("percussion");
  });

  it("3. Add ossia role", () => {
    expect(getCanonicalStaffCapabilities("piano").supportsOssiaStaff).toBe(
      true
    );
    const result = runCommand({
      state: makeState(),
      type: ADD_AUXILIARY_STAFF_V1,
      payload: {
        instrumentId: asInstrumentId("inst-pno"),
        role: "ossia",
        ordinal: 2,
        staffType: "pitched",
        clefPolicy: "treble",
        visible: true,
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const tmpl = result.state.scoreTopology!.instruments.find(
      (i) => String(i.id) === "inst-pno"
    )!.staffTemplates[2]!;
    expect(tmpl.role).toBe("ossia");
  });

  it("4. Unsupported instrument rejection", () => {
    expect(getCanonicalStaffCapabilities("flute").supportsAuxiliaryStaff).toBe(
      false
    );
    const result = runCommand({
      state: makeState(),
      type: ADD_AUXILIARY_STAFF_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        role: "auxiliary",
        ordinal: 1,
        staffType: "pitched",
        clefPolicy: "treble",
        visible: true,
      },
      adapter,
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code ===
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_AUXILIARY_STAFF_UNSUPPORTED
      )
    ).toBe(true);
  });

  it("5. Stable StaffId generation", () => {
    const a = runCommand({
      state: makeState(),
      type: ADD_AUXILIARY_STAFF_V1,
      payload: {
        instrumentId: asInstrumentId("inst-pno"),
        role: "auxiliary",
        ordinal: 2,
        staffType: "pitched",
        clefPolicy: "treble",
        visible: true,
      },
      adapter: createInMemoryEditHistoryAdapter(),
    });
    const b = runCommand({
      state: makeState(),
      type: ADD_AUXILIARY_STAFF_V1,
      payload: {
        instrumentId: asInstrumentId("inst-pno"),
        role: "auxiliary",
        ordinal: 2,
        staffType: "pitched",
        clefPolicy: "treble",
        visible: true,
      },
      adapter: createInMemoryEditHistoryAdapter(),
    });
    const idA = pianoStaffIds(a.state).find(
      (id) => id !== "staff-pno-u" && id !== "staff-pno-l"
    )!;
    const idB = pianoStaffIds(b.state).find(
      (id) => id !== "staff-pno-u" && id !== "staff-pno-l"
    )!;
    expect(idA).toBe(idB);
    expect(idA).toMatch(/^staff-topo-/);
  });

  it("6. Existing staff IDs unchanged", () => {
    const before = pianoStaffIds(makeState());
    const result = runCommand({
      state: makeState(),
      type: ADD_AUXILIARY_STAFF_V1,
      payload: {
        instrumentId: asInstrumentId("inst-pno"),
        role: "auxiliary",
        ordinal: 1,
        staffType: "pitched",
        clefPolicy: "treble",
        visible: true,
      },
      adapter,
    });
    const after = pianoStaffIds(result.state);
    expect(after).toContain("staff-pno-u");
    expect(after).toContain("staff-pno-l");
    expect(before.every((id) => after.includes(id))).toBe(true);
    expect(after).toHaveLength(3);
  });

  it("7. Remove empty auxiliary staff", () => {
    const added = runCommand({
      state: makeState(),
      type: ADD_AUXILIARY_STAFF_V1,
      payload: {
        instrumentId: asInstrumentId("inst-pno"),
        role: "auxiliary",
        ordinal: 2,
        staffType: "pitched",
        clefPolicy: "treble",
        visible: true,
      },
      adapter,
    });
    const auxId = pianoStaffIds(added.state).find(
      (id) => id !== "staff-pno-u" && id !== "staff-pno-l"
    )!;
    const removed = runCommand({
      state: added.state,
      type: REMOVE_AUXILIARY_STAFF_V1,
      payload: {
        staffId: asStaffId(auxId),
        contentPolicy: "requireEmpty",
      },
      adapter,
    });
    expect(removed.status).toBe("applied");
    expect(pianoStaffIds(removed.state)).toEqual(["staff-pno-u", "staff-pno-l"]);
  });

  it("8. Require-empty rejection", () => {
    const added = runCommand({
      state: makeState(),
      type: ADD_AUXILIARY_STAFF_V1,
      payload: {
        instrumentId: asInstrumentId("inst-pno"),
        role: "auxiliary",
        ordinal: 2,
        staffType: "pitched",
        clefPolicy: "treble",
        visible: true,
      },
      adapter,
    });
    const auxId = pianoStaffIds(added.state).find(
      (id) => id !== "staff-pno-u" && id !== "staff-pno-l"
    )!;
    const note = createNote({
      id: "n-aux",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
    });
    const tracks = emptyTracks();
    tracks.strings = [note];
    const withNote: CommandBusHistoryState = {
      ...added.state,
      tracks,
      noteRouting: {
        assignments: {
          "n-aux": routingFor("n-aux", auxId, "voice-1"),
        },
        contentFingerprint: "",
        staleHeuristicNoteIds: [],
      },
    };
    const result = runCommand({
      state: withNote,
      type: REMOVE_AUXILIARY_STAFF_V1,
      payload: {
        staffId: asStaffId(auxId),
        contentPolicy: "requireEmpty",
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

  it("9. Delete-contents cleanup", () => {
    const added = runCommand({
      state: makeState(),
      type: ADD_AUXILIARY_STAFF_V1,
      payload: {
        instrumentId: asInstrumentId("inst-pno"),
        role: "auxiliary",
        ordinal: 2,
        staffType: "pitched",
        clefPolicy: "treble",
        visible: true,
      },
      adapter,
    });
    const auxId = pianoStaffIds(added.state).find(
      (id) => id !== "staff-pno-u" && id !== "staff-pno-l"
    )!;
    const note = createNote({
      id: "n-aux",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
    });
    const tracks = emptyTracks();
    tracks.strings = [note];
    const expressive = emptyExpressiveMarkState();
    expressive.dynamics["dyn-1"] = {
      mark: "dynamic",
      id: "dyn-1" as never,
      anchor: {
        instrumentId: asInstrumentId("inst-pno"),
        staffId: asStaffId(auxId),
        measureId: asMeasureId("m1"),
        position: { numerator: 0, denominator: 1 },
      },
      kind: "mf",
      placement: "auto",
      origin: "explicit",
    };
    const withContent: CommandBusHistoryState = {
      ...added.state,
      tracks,
      expressiveMarks: expressive,
      noteRouting: {
        assignments: {
          "n-aux": routingFor("n-aux", auxId),
        },
        contentFingerprint: "",
        staleHeuristicNoteIds: [],
      },
    };
    const result = runCommand({
      state: withContent,
      type: REMOVE_AUXILIARY_STAFF_V1,
      payload: {
        staffId: asStaffId(auxId),
        contentPolicy: "deleteContents",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings).toHaveLength(0);
    expect(result.state.noteRouting.assignments["n-aux"]).toBeUndefined();
    expect(result.state.expressiveMarks?.dynamics["dyn-1"]).toBeUndefined();
  });

  it("10. Move contents to primary staff", () => {
    const added = runCommand({
      state: makeState(),
      type: ADD_AUXILIARY_STAFF_V1,
      payload: {
        instrumentId: asInstrumentId("inst-pno"),
        role: "auxiliary",
        ordinal: 2,
        staffType: "pitched",
        clefPolicy: "treble",
        visible: true,
      },
      adapter,
    });
    const auxId = pianoStaffIds(added.state).find(
      (id) => id !== "staff-pno-u" && id !== "staff-pno-l"
    )!;
    const note = createNote({
      id: "n-aux",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
    });
    const tracks = emptyTracks();
    tracks.strings = [note];
    const withNote: CommandBusHistoryState = {
      ...added.state,
      tracks,
      noteRouting: {
        assignments: {
          "n-aux": routingFor("n-aux", auxId, "voice-1"),
        },
        contentFingerprint: "",
        staleHeuristicNoteIds: [],
      },
    };
    const result = runCommand({
      state: withNote,
      type: REMOVE_AUXILIARY_STAFF_V1,
      payload: {
        staffId: asStaffId(auxId),
        contentPolicy: "moveToStaff",
        destinationStaffId: asStaffId("staff-pno-u"),
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings).toHaveLength(1);
    expect(String(result.state.noteRouting.assignments["n-aux"]!.staffId)).toBe(
      "staff-pno-u"
    );
    expect(pianoStaffIds(result.state)).toEqual(["staff-pno-u", "staff-pno-l"]);
  });

  it("11. Voice identity preserved", () => {
    const added = runCommand({
      state: makeState(),
      type: ADD_AUXILIARY_STAFF_V1,
      payload: {
        instrumentId: asInstrumentId("inst-pno"),
        role: "auxiliary",
        ordinal: 2,
        staffType: "pitched",
        clefPolicy: "treble",
        visible: true,
      },
      adapter,
    });
    const auxId = pianoStaffIds(added.state).find(
      (id) => id !== "staff-pno-u" && id !== "staff-pno-l"
    )!;
    const note = createNote({
      id: "n-aux",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
    });
    const tracks = emptyTracks();
    tracks.strings = [note];
    const withNote: CommandBusHistoryState = {
      ...added.state,
      tracks,
      noteRouting: {
        assignments: {
          "n-aux": routingFor("n-aux", auxId, "voice-2"),
        },
        contentFingerprint: "",
        staleHeuristicNoteIds: [],
      },
    };
    const result = runCommand({
      state: withNote,
      type: REMOVE_AUXILIARY_STAFF_V1,
      payload: {
        staffId: asStaffId(auxId),
        contentPolicy: "moveToStaff",
        destinationStaffId: asStaffId("staff-pno-u"),
      },
      adapter,
    });
    expect(String(result.state.noteRouting.assignments["n-aux"]!.voiceId)).toBe(
      "voice-2"
    );
  });

  it("12. Staff/time mark remapping", () => {
    const added = runCommand({
      state: makeState(),
      type: ADD_AUXILIARY_STAFF_V1,
      payload: {
        instrumentId: asInstrumentId("inst-pno"),
        role: "auxiliary",
        ordinal: 2,
        staffType: "pitched",
        clefPolicy: "treble",
        visible: true,
      },
      adapter,
    });
    const auxId = pianoStaffIds(added.state).find(
      (id) => id !== "staff-pno-u" && id !== "staff-pno-l"
    )!;
    const expressive = emptyExpressiveMarkState();
    expressive.dynamics["dyn-1"] = {
      mark: "dynamic",
      id: "dyn-1" as never,
      anchor: {
        instrumentId: asInstrumentId("inst-pno"),
        staffId: asStaffId(auxId),
        measureId: asMeasureId("m1"),
        position: { numerator: 1, denominator: 4 },
      },
      kind: "f",
      placement: "auto",
      origin: "explicit",
    };
    const withMark: CommandBusHistoryState = {
      ...added.state,
      expressiveMarks: expressive,
    };
    const result = runCommand({
      state: withMark,
      type: REMOVE_AUXILIARY_STAFF_V1,
      payload: {
        staffId: asStaffId(auxId),
        contentPolicy: "moveToStaff",
        destinationStaffId: asStaffId("staff-pno-u"),
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(
      String(result.state.expressiveMarks?.dynamics["dyn-1"]!.anchor.staffId)
    ).toBe("staff-pno-u");
  });

  it("13. Unsafe relation rollback", () => {
    const added = runCommand({
      state: makeState(),
      type: ADD_AUXILIARY_STAFF_V1,
      payload: {
        instrumentId: asInstrumentId("inst-pno"),
        role: "auxiliary",
        ordinal: 2,
        staffType: "pitched",
        clefPolicy: "treble",
        visible: true,
      },
      adapter,
    });
    const auxId = pianoStaffIds(added.state).find(
      (id) => id !== "staff-pno-u" && id !== "staff-pno-l"
    )!;
    const note = createNote({
      id: "n-aux",
      pitch: "C5",
      duration: 0.25,
      velocity: 80,
      time: 0,
      instrument: "piano",
    });
    const tracks = emptyTracks();
    tracks.strings = [note];
    const beams = emptyCrossStaffBeamState();
    beams.groups["xbeam-1"] = {
      id: asCrossStaffBeamGroupId("xbeam-1"),
      instrumentId: asInstrumentId("inst-pno"),
      voiceId: asVoiceId("voice-1"),
      noteIds: ["n-aux" as never],
      homeStaffId: asStaffId(auxId),
      stemDirection: "auto",
      origin: "explicit",
    };
    const withBeam: CommandBusHistoryState = {
      ...added.state,
      tracks,
      crossStaffBeams: beams,
      noteRouting: {
        assignments: {
          "n-aux": routingFor("n-aux", auxId, "voice-1"),
        },
        contentFingerprint: "",
        staleHeuristicNoteIds: [],
      },
    };
    const before = JSON.stringify(withBeam.scoreTopology);
    const result = runCommand({
      state: withBeam,
      type: REMOVE_AUXILIARY_STAFF_V1,
      payload: {
        staffId: asStaffId(auxId),
        contentPolicy: "moveToStaff",
        destinationStaffId: asStaffId("staff-pno-u"),
      },
      adapter,
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code ===
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_CROSS_STAFF_RELATION_UNSAFE
      )
    ).toBe(true);
    expect(JSON.stringify(result.state.scoreTopology)).toBe(before);
  });

  it("14. Brace/bracket topology update", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_AUXILIARY_STAFF_V1,
      payload: {
        instrumentId: asInstrumentId("inst-pno"),
        role: "auxiliary",
        ordinal: 2,
        staffType: "pitched",
        clefPolicy: "treble",
        visible: true,
      },
      adapter,
    });
    const brace = result.state.scoreTopology!.groups.find(
      (g) => g.connector === "brace"
    )!;
    expect(brace.staffIds).toHaveLength(3);
    expect(brace.staffIds.map(String).sort()).toEqual(
      pianoStaffIds(result.state).slice().sort()
    );
  });

  it("15. Current Part multi-staff display", () => {
    const hooks = createStoreHooks({
      document: documentFromTopology(baseTopology()),
    });
    const result = commitAddAuxiliaryStaffToStore({
      hooks,
      payload: {
        instrumentId: asInstrumentId("inst-pno"),
        role: "auxiliary",
        ordinal: 2,
        staffType: "pitched",
        clefPolicy: "treble",
        visible: true,
      },
    });
    expect(result.status).toBe("applied");
    const doc = hooks.getDocument();
    expect(doc).not.toBeNull();
    const visible = doc!.staves.filter(
      (s) => String(s.instrumentId) === "inst-pno" && s.visible
    );
    expect(visible).toHaveLength(3);
  });

  it("16. One history/revision", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_AUXILIARY_STAFF_V1,
      payload: {
        instrumentId: asInstrumentId("inst-pno"),
        role: "auxiliary",
        ordinal: 2,
        staffType: "pitched",
        clefPolicy: "treble",
        visible: true,
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(adapter.getEntries()).toHaveLength(1);
    expect(Number(result.state.editRevision)).toBe(1);
  });

  it("17. Undo/Redo exact StaffId", () => {
    const applied = runCommand({
      state: makeState(),
      type: ADD_AUXILIARY_STAFF_V1,
      payload: {
        instrumentId: asInstrumentId("inst-pno"),
        role: "auxiliary",
        ordinal: 2,
        staffType: "pitched",
        clefPolicy: "treble",
        visible: true,
      },
      adapter,
    });
    const auxId = pianoStaffIds(applied.state).find(
      (id) => id !== "staff-pno-u" && id !== "staff-pno-l"
    )!;
    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(pianoStaffIds(undone.state)).toEqual(["staff-pno-u", "staff-pno-l"]);
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(pianoStaffIds(redone.state)).toContain(auxId);
  });

  it("18. Full Score topology invalidation", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_AUXILIARY_STAFF_V1,
      payload: {
        instrumentId: asInstrumentId("inst-pno"),
        role: "auxiliary",
        ordinal: 2,
        staffType: "pitched",
        clefPolicy: "treble",
        visible: true,
      },
      adapter,
    });
    expect(isFullScoreSurfaceMutationAllowed(ADD_AUXILIARY_STAFF_V1)).toBe(
      true
    );
    expect(isFullScoreSurfaceMutationAllowed(REMOVE_AUXILIARY_STAFF_V1)).toBe(
      true
    );
    const plan = deriveEditInvalidationPlan({
      changeSet: result.transactionResult.changeSet,
    });
    expect(result.transactionResult.changeSet.structuralChange).toBe(true);
    expect(plan.invalidateTopology).toBe(true);
  });

  it("19. No canonical rests", () => {
    const before = countCanonicalRestNotes(makeState());
    const result = runCommand({
      state: makeState(),
      type: ADD_AUXILIARY_STAFF_V1,
      payload: {
        instrumentId: asInstrumentId("inst-pno"),
        role: "auxiliary",
        ordinal: 2,
        staffType: "pitched",
        clefPolicy: "treble",
        visible: true,
      },
      adapter,
    });
    expect(countCanonicalRestNotes(result.state)).toBe(before);
  });

  it("20. No divisi metadata created automatically", () => {
    const before = makeState().scoreTopology!.instruments.find(
      (i) => String(i.id) === "inst-pno"
    )!;
    expect(before.supportsDivisi).toBe(false);
    const result = runCommand({
      state: makeState(),
      type: ADD_AUXILIARY_STAFF_V1,
      payload: {
        instrumentId: asInstrumentId("inst-pno"),
        role: "auxiliary",
        ordinal: 2,
        staffType: "pitched",
        clefPolicy: "treble",
        visible: true,
      },
      adapter,
    });
    const after = result.state.scoreTopology!.instruments.find(
      (i) => String(i.id) === "inst-pno"
    )!;
    expect(after.supportsDivisi).toBe(false);
    expect(
      after.staffTemplates.every(
        (t) => t.role !== ("divisi" as typeof t.role)
      )
    ).toBe(true);
  });
});
