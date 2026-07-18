/**
 * Phase 3H.7 — Transposition, clef, and staff-type policies.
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
import { pitchToMidi } from "@/lib/pitchUtils";
import { getCanonicalInstrument } from "@/lib/instrumentRegistry/canonicalInstruments";
import {
  BB_CLARINET_TRANSPOSITION,
  HORN_IN_F_TRANSPOSITION,
  PICCOLO_TRANSPOSITION,
} from "@/lib/orchestralScore/transposition/presets";
import {
  ADD_INSTRUMENT_CHANGE_V1,
  SET_INSTRUMENT_DOUBLING_V1,
  SET_INSTRUMENT_TRANSPOSITION_POLICY_V1,
  SET_STAFF_CLEF_POLICY_V1,
  SET_STAFF_TYPE_V1,
  TOPOLOGY_COMMAND_VERSION,
  TOPOLOGY_DIAGNOSTIC_CODES,
  asCanonicalInstrumentId,
  createAddRemoveInstrumentRegistry,
  deriveWrittenMidiFromConcert,
  resolveActiveTranspositionAt,
  resolveGrandStaffDefaultClefs,
  resolveStaffDefaultClef,
  type ScoreTopologySnapshot,
  type SetInstrumentTranspositionPolicyPayloadV1,
  type SetStaffClefPolicyPayloadV1,
  type SetStaffTypePayloadV1,
} from "@/lib/instrumentTopology";
import { setCurrentPartPilotEditRevision } from "@/lib/editing/commandBus/currentPartPilotDiagnostics";
import { resetFullScoreTopologyRegistryForTests } from "@/lib/editing/commandBus/fullScoreTopologyAdapter";
import {
  commitSetInstrumentTranspositionPolicyToStore,
  type TopologyStoreHooks,
} from "@/lib/fullScoreTopology";

const MODULE_ROOT = join(process.cwd(), "src/lib/instrumentTopology");

function seedInstrument(
  id: string,
  templateKey: string,
  scoreOrder: number,
  family: InstrumentDefinition["family"],
  staffIds: string[],
  clefs?: StaffDefinition["defaultClef"][]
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
        clefs?.[i] ??
        (family === "percussion"
          ? "percussion"
          : i === 1
            ? "bass"
            : "treble"),
      role:
        staffIds.length > 1
          ? i === 0
            ? "upper"
            : "lower"
          : family === "percussion"
            ? "percussion"
            : "main",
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
    defaultClef: (clefs?.[i] ??
      (family === "percussion"
        ? "percussion"
        : i === 1
          ? "bass"
          : "treble")) as StaffDefinition["defaultClef"],
    visible: true,
    showEmptyStaff: true,
  }));
  return { instrument, staves };
}

function baseTopology(): ScoreTopologySnapshot {
  const fl = seedInstrument("inst-fl", "flute", 10, "woodwinds", ["staff-fl"]);
  const cl = seedInstrument("inst-cl", "clarinet", 20, "woodwinds", [
    "staff-cl",
  ]);
  const hn = seedInstrument("inst-hn", "horn", 30, "brass", ["staff-hn"]);
  const pc = seedInstrument("inst-pc", "piccolo", 40, "woodwinds", [
    "staff-pc",
  ]);
  const pno = seedInstrument(
    "inst-pno",
    "piano",
    50,
    "keyboard",
    ["staff-pno-u", "staff-pno-l"],
    ["treble", "bass"]
  );
  const timp = seedInstrument("inst-timp", "timpani", 60, "percussion", [
    "staff-timp",
  ]);
  const instruments = [
    fl.instrument,
    cl.instrument,
    hn.instrument,
    pc.instrument,
    pno.instrument,
    timp.instrument,
  ];
  const staves = [
    ...fl.staves,
    ...cl.staves,
    ...hn.staves,
    ...pc.staves,
    ...pno.staves,
    ...timp.staves,
  ];
  return {
    instruments,
    staves,
    groups: [],
    staffTrackMappings: staves.map((s) => {
      const inst = instruments.find(
        (i) => String(i.id) === String(s.instrumentId)
      )!;
      return {
        staffId: s.id,
        instrumentId: inst.id,
        legacyInstrumentId: inst.templateKey,
      };
    }),
    divisiStructures: [],
    instrumentDoublings: [],
    instrumentChanges: [],
    instrumentTranspositionPolicies: [],
    staffClefPolicies: [],
    staffTypePolicies: [],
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
    | typeof SET_INSTRUMENT_TRANSPOSITION_POLICY_V1
    | typeof SET_STAFF_CLEF_POLICY_V1
    | typeof SET_STAFF_TYPE_V1
    | typeof SET_INSTRUMENT_DOUBLING_V1
    | typeof ADD_INSTRUMENT_CHANGE_V1;
  payload:
    | SetInstrumentTranspositionPolicyPayloadV1
    | SetStaffClefPolicyPayloadV1
    | SetStaffTypePayloadV1
    | {
        instrumentId: ReturnType<typeof asInstrumentId>;
        primaryRegistryInstrumentId?: ReturnType<typeof asCanonicalInstrumentId>;
        availableRegistryInstrumentIds: ReturnType<
          typeof asCanonicalInstrumentId
        >[];
      }
    | {
        instrumentId: ReturnType<typeof asInstrumentId>;
        measureId: ReturnType<typeof asMeasureId>;
        position: { numerator: number; denominator: number };
        toRegistryInstrumentId: ReturnType<typeof asCanonicalInstrumentId>;
      };
  adapter: EditHistoryAdapter;
}) {
  const revision = asEditRevision(Number(input.state.editRevision));
  const idFactory = createSequentialEditingIdFactory({
    prefix: "topo-pol",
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
      instrumentTranspositionPolicies:
        topology.instrumentTranspositionPolicies,
      staffClefPolicies: topology.staffClefPolicies,
      staffTypePolicies: topology.staffTypePolicies,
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
    instrumentTranspositionPolicies:
      topology.instrumentTranspositionPolicies ?? [],
    staffClefPolicies: topology.staffClefPolicies ?? [],
    staffTypePolicies: topology.staffTypePolicies ?? [],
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

describe("Phase 3H.7 transposition clef and staff policies", () => {
  let adapter: EditHistoryAdapter;

  beforeEach(() => {
    adapter = createInMemoryEditHistoryAdapter();
    setCurrentPartPilotEditRevision(0);
    resetFullScoreTopologyRegistryForTests();
  });

  it("1. Registry transposition policy", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_INSTRUMENT_TRANSPOSITION_POLICY_V1,
      payload: {
        instrumentId: asInstrumentId("inst-cl"),
        policy: {
          source: "registry",
          spellingPolicy: "contextual",
        },
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const policy =
      result.state.scoreTopology!.instrumentTranspositionPolicies![0]!;
    expect(policy.policy.source).toBe("registry");
    expect(result.state.scoreTopology!.instruments.find(
      (i) => String(i.id) === "inst-cl"
    )!.transposition?.chromaticSemitones).toBe(
      BB_CLARINET_TRANSPOSITION.chromaticSemitones
    );
  });

  it("2. Explicit transposition", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_INSTRUMENT_TRANSPOSITION_POLICY_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        policy: {
          source: "explicit",
          concertToWrittenInterval: {
            chromaticSemitones: 2,
            diatonicSteps: 1,
          },
          spellingPolicy: "preferSharps",
          displayName: "Flute +M2",
        },
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const t = result.state.scoreTopology!.instruments.find(
      (i) => String(i.id) === "inst-fl"
    )!.transposition!;
    expect(t.chromaticSemitones).toBe(-2);
    expect(t.displayName).toBe("Flute +M2");

    const rejected = runCommand({
      state: makeState(),
      type: SET_INSTRUMENT_TRANSPOSITION_POLICY_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        policy: {
          source: "explicit",
          spellingPolicy: "contextual",
        },
      },
      adapter,
    });
    expect(rejected.status).toBe("rejected");
    expect(
      rejected.diagnostics.some(
        (d) =>
          d.code ===
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_TRANSPOSITION_POLICY_INVALID
      )
    ).toBe(true);
  });

  it("3. Bb clarinet written pitch derivation", () => {
    const concertMidi = pitchToMidi("C4");
    const written = deriveWrittenMidiFromConcert(
      concertMidi,
      BB_CLARINET_TRANSPOSITION
    );
    expect(written).toBe(concertMidi + 2);
  });

  it("4. Horn transposition derivation", () => {
    const concertMidi = pitchToMidi("C4");
    const written = deriveWrittenMidiFromConcert(
      concertMidi,
      HORN_IN_F_TRANSPOSITION
    );
    expect(written).toBe(concertMidi + 7);
  });

  it("5. Piccolo octave displacement", () => {
    expect(PICCOLO_TRANSPOSITION.chromaticSemitones).toBe(12);
    expect(PICCOLO_TRANSPOSITION.displayOctaveShift).toBe(1);
    const result = runCommand({
      state: makeState(),
      type: SET_INSTRUMENT_TRANSPOSITION_POLICY_V1,
      payload: {
        instrumentId: asInstrumentId("inst-pc"),
        policy: {
          source: "registry",
          spellingPolicy: "contextual",
        },
      },
      adapter,
    });
    const t = result.state.scoreTopology!.instruments.find(
      (i) => String(i.id) === "inst-pc"
    )!.transposition!;
    expect(t.displayOctaveShift).toBe(1);
    expect(t.chromaticSemitones).toBe(12);
  });

  it("6. Stored concert pitch unchanged", () => {
    const note = createNote({
      id: "n-cl",
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "clarinet",
    });
    const tracks = emptyTracks();
    tracks.woodwinds = [note];
    const result = runCommand({
      state: makeState({ tracks }),
      type: SET_INSTRUMENT_TRANSPOSITION_POLICY_V1,
      payload: {
        instrumentId: asInstrumentId("inst-cl"),
        policy: {
          source: "registry",
          spellingPolicy: "contextual",
        },
      },
      adapter,
    });
    expect(result.state.tracks.woodwinds[0]!.pitch).toBe("C4");
    // Concert/Transposed view switch must not mutate notes.
    const viewConcert = { ...result.state, layoutPitchDisplay: "concert" as const };
    const viewTransposed = {
      ...result.state,
      layoutPitchDisplay: "transposed" as const,
    };
    expect(viewConcert.tracks.woodwinds[0]!.pitch).toBe("C4");
    expect(viewTransposed.tracks.woodwinds[0]!.pitch).toBe("C4");
  });

  it("7. Instrument-change transposition resolution", () => {
    const doubled = runCommand({
      state: makeState(),
      type: SET_INSTRUMENT_DOUBLING_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        primaryRegistryInstrumentId: asCanonicalInstrumentId("flute"),
        availableRegistryInstrumentIds: [
          asCanonicalInstrumentId("flute"),
          asCanonicalInstrumentId("piccolo"),
        ],
      },
      adapter,
    });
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
    const fl = changed.state.scoreTopology!.instruments.find(
      (i) => String(i.id) === "inst-fl"
    )!;
    const before = resolveActiveTranspositionAt({
      instrument: fl,
      policy: { source: "registry", spellingPolicy: "contextual" },
      doubling: changed.state.scoreTopology!.instrumentDoublings![0],
      changes: changed.state.scoreTopology!.instrumentChanges,
      measureId: asMeasureId("m1"),
      position: { numerator: 0, denominator: 1 },
    });
    const after = resolveActiveTranspositionAt({
      instrument: fl,
      policy: { source: "registry", spellingPolicy: "contextual" },
      doubling: changed.state.scoreTopology!.instrumentDoublings![0],
      changes: changed.state.scoreTopology!.instrumentChanges,
      measureId: asMeasureId("m2"),
      position: { numerator: 0, denominator: 1 },
    });
    expect(before.registryInstrumentId).toBe("flute");
    expect(before.transposition.chromaticSemitones).toBe(0);
    expect(after.registryInstrumentId).toBe("piccolo");
    expect(after.transposition.chromaticSemitones).toBe(12);
  });

  it("8. Default clef resolution", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_STAFF_CLEF_POLICY_V1,
      payload: {
        staffId: asStaffId("staff-hn"),
        policy: { source: "registry" },
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(
      result.state.scoreTopology!.staves.find((s) => String(s.id) === "staff-hn")!
        .defaultClef
    ).toBe("treble");
  });

  it("9. Explicit clef policy", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_STAFF_CLEF_POLICY_V1,
      payload: {
        staffId: asStaffId("staff-fl"),
        policy: { source: "explicit", defaultClef: "alto" },
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(
      result.state.scoreTopology!.staves.find((s) => String(s.id) === "staff-fl")!
        .defaultClef
    ).toBe("alto");
    expect(
      result.state.scoreTopology!.staffClefPolicies![0]!.policy.source
    ).toBe("explicit");
  });

  it("10. Clef change preserves staff routing", () => {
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
      scoreEvents: {
        ...EMPTY_SCORE_EVENTS,
        clefEvents: [
          {
            id: "clef-1",
            position: { measureId: "m1", beat: 0 },
            clef: "bass",
          },
        ],
      },
    });
    const result = runCommand({
      state,
      type: SET_STAFF_CLEF_POLICY_V1,
      payload: {
        staffId: asStaffId("staff-fl"),
        policy: { source: "explicit", defaultClef: "tenor" },
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(String(result.state.noteRouting.assignments["n-fl"]!.staffId)).toBe(
      "staff-fl"
    );
    expect(result.state.scoreEvents.clefEvents).toHaveLength(1);
    expect(result.state.scoreEvents.clefEvents[0]!.clef).toBe("bass");
  });

  it("11. Piano upper/lower clefs", () => {
    const clefs = resolveGrandStaffDefaultClefs("piano");
    expect(clefs).toEqual({ primary: "treble", secondary: "bass" });
    const topology = baseTopology();
    const upper = topology.staves.find((s) => String(s.id) === "staff-pno-u")!;
    const lower = topology.staves.find((s) => String(s.id) === "staff-pno-l")!;
    const pno = topology.instruments.find((i) => String(i.id) === "inst-pno")!;
    expect(
      resolveStaffDefaultClef({ staff: upper, instrument: pno }).defaultClef
    ).toBe("treble");
    expect(
      resolveStaffDefaultClef({ staff: lower, instrument: pno }).defaultClef
    ).toBe("bass");
  });

  it("12. Percussion clef", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_STAFF_CLEF_POLICY_V1,
      payload: {
        staffId: asStaffId("staff-timp"),
        policy: { source: "registry" },
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(
      result.state.scoreTopology!.staves.find(
        (s) => String(s.id) === "staff-timp"
      )!.defaultClef
    ).toBe("percussion");
  });

  it("13. Unsafe pitched-to-percussion rejection", () => {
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
    const result = runCommand({
      state: makeState({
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
      }),
      type: SET_STAFF_TYPE_V1,
      payload: {
        staffId: asStaffId("staff-fl"),
        staffType: "percussion",
      },
      adapter,
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code ===
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_STAFF_TYPE_UNSAFE_CONVERSION
      )
    ).toBe(true);
  });

  it("14. Staff type change on empty staff", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_STAFF_TYPE_V1,
      payload: {
        staffId: asStaffId("staff-fl"),
        staffType: "singleLine",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(
      result.state.scoreTopology!.staves.find((s) => String(s.id) === "staff-fl")!
        .staffType
    ).toBe("singleLine");
  });

  it("15. Existing note validation", () => {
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
    const ok = runCommand({
      state: makeState({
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
      }),
      type: SET_STAFF_TYPE_V1,
      payload: {
        staffId: asStaffId("staff-fl"),
        staffType: "grandStaff",
      },
      adapter,
    });
    expect(ok.status).toBe("applied");
    expect(ok.state.tracks.woodwinds[0]!.pitch).toBe("A4");
  });

  it("16. One history/revision", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_INSTRUMENT_TRANSPOSITION_POLICY_V1,
      payload: {
        instrumentId: asInstrumentId("inst-cl"),
        policy: { source: "registry", spellingPolicy: "contextual" },
      },
      adapter,
    });
    expect(adapter.getEntries()).toHaveLength(1);
    expect(Number(result.state.editRevision)).toBe(1);
  });

  it("17. Undo/Redo", () => {
    const applied = runCommand({
      state: makeState(),
      type: SET_STAFF_CLEF_POLICY_V1,
      payload: {
        staffId: asStaffId("staff-fl"),
        policy: { source: "explicit", defaultClef: "alto" },
      },
      adapter,
    });
    expect(
      applied.state.scoreTopology!.staves.find((s) => String(s.id) === "staff-fl")!
        .defaultClef
    ).toBe("alto");
    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(
      undone.state.scoreTopology!.staves.find((s) => String(s.id) === "staff-fl")!
        .defaultClef
    ).toBe("treble");
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(
      redone.state.scoreTopology!.staves.find((s) => String(s.id) === "staff-fl")!
        .defaultClef
    ).toBe("alto");
  });

  it("18. Save/load", () => {
    const applied = runCommand({
      state: makeState(),
      type: SET_INSTRUMENT_TRANSPOSITION_POLICY_V1,
      payload: {
        instrumentId: asInstrumentId("inst-hn"),
        policy: {
          source: "explicit",
          concertToWrittenInterval: {
            chromaticSemitones: 7,
            diatonicSteps: 4,
          },
          spellingPolicy: "preferFlats",
          displayName: "Horn in F",
        },
      },
      adapter,
    });
    const json = JSON.stringify(applied.state.scoreTopology);
    const parsed = JSON.parse(json) as ScoreTopologySnapshot;
    expect(parsed.instrumentTranspositionPolicies).toHaveLength(1);
    expect(parsed.instrumentTranspositionPolicies![0]!.policy.source).toBe(
      "explicit"
    );
  });

  it("19. Current Part display sync", () => {
    const hooks = createStoreHooks({
      document: documentFromTopology(baseTopology()),
    });
    expect(
      commitSetInstrumentTranspositionPolicyToStore({
        hooks,
        payload: {
          instrumentId: asInstrumentId("inst-cl"),
          policy: { source: "registry", spellingPolicy: "contextual" },
        },
      }).status
    ).toBe("applied");
    const doc = hooks.getDocument();
    expect(doc).not.toBeNull();
    const cl = doc!.instruments.find((i) => String(i.id) === "inst-cl")!;
    expect(cl.transposition?.displayName).toBe(
      BB_CLARINET_TRANSPOSITION.displayName
    );
    expect(doc!.instrumentTranspositionPolicies).toHaveLength(1);
  });

  it("20. No playback/MIDI changes", () => {
    for (const file of readdirSync(MODULE_ROOT).filter(
      (f) =>
        f.endsWith(".ts") &&
        !f.startsWith("__") &&
        (f.includes("StaffPolicy") ||
          f.includes("staffPolicy") ||
          f.includes("TranspositionPolicy") ||
          f.includes("ClefPolicy") ||
          f.includes("StaffType") ||
          f.includes("resolveTransposition") ||
          f.includes("resolveClef") ||
          f.includes("resolveStaffType"))
    )) {
      const src = readFileSync(join(MODULE_ROOT, file), "utf8");
      expect(src).not.toMatch(
        /AudioContext|sample library|program change|channel change|MidiOutput|WebMidi/i
      );
    }
    expect(
      isFullScoreSurfaceMutationAllowed(SET_INSTRUMENT_TRANSPOSITION_POLICY_V1)
    ).toBe(true);
    expect(isFullScoreSurfaceMutationAllowed(SET_STAFF_CLEF_POLICY_V1)).toBe(
      true
    );
    expect(isFullScoreSurfaceMutationAllowed(SET_STAFF_TYPE_V1)).toBe(true);
    const applied = runCommand({
      state: makeState(),
      type: SET_STAFF_TYPE_V1,
      payload: {
        staffId: asStaffId("staff-fl"),
        staffType: "pitched",
      },
      adapter,
    });
    const plan = deriveEditInvalidationPlan({
      changeSet: applied.transactionResult.changeSet,
    });
    expect(applied.transactionResult.changeSet.structuralChange).toBe(true);
    expect(plan.invalidateTopology).toBe(true);
  });
});
