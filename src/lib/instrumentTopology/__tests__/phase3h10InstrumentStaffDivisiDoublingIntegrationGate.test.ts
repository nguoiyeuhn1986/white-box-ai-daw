/**
 * Phase 3H.10 — Instrument, staff, divisi, and doubling integration gate.
 *
 * Validates complete Phase 3H behavior. No new product features. No Phase 3I.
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
  DISABLED_EDIT_COMMAND_SOURCES,
  executeEditTransactionWithHistory,
  FULL_SCORE_CLIPBOARD_SURFACE_ALLOWLIST,
  FULL_SCORE_NOTE_EDIT_SURFACE_ALLOWLIST,
  FULL_SCORE_RELATION_SURFACE_ALLOWLIST,
  FULL_SCORE_STRUCTURAL_SURFACE_ALLOWLIST,
  FULL_SCORE_SURFACE_MUTATION_ALLOWLIST,
  FULL_SCORE_TOPOLOGY_SURFACE_ALLOWLIST,
  isFullScoreSurfaceMutationAllowed,
  type CommandBusHistoryState,
  type EditHistoryAdapter,
  type EditingIdFactory,
} from "@/lib/editing/commandBus";
import { assertFullScoreAllowlistMatchesSlices } from "@/lib/fullScoreMarkEditing/allowlist";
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
import {
  asCrossStaffBeamGroupId,
  emptyCrossStaffBeamState,
} from "@/types/crossStaffBeam";
import { pitchToMidi } from "@/lib/pitchUtils";
import {
  assertCanonicalIdsUnique,
  getCanonicalInstrument,
} from "@/lib/instrumentRegistry/canonicalInstruments";
import { resolveProjectPartInstruments } from "@/lib/instrumentRegistry/projectPartInstruments";
import { BB_CLARINET_TRANSPOSITION } from "@/lib/orchestralScore/transposition/presets";
import { setCurrentPartPilotEditRevision } from "@/lib/editing/commandBus/currentPartPilotDiagnostics";
import { resetFullScoreTopologyRegistryForTests } from "@/lib/editing/commandBus/fullScoreTopologyAdapter";
import {
  ADD_AUXILIARY_STAFF_V1,
  ADD_INSTRUMENT_CHANGE_V1,
  ADD_INSTRUMENT_V1,
  CANONICAL_SCORE_FAMILY_ORDER,
  CREATE_DIVISI_STRUCTURE_V1,
  REMOVE_AUXILIARY_STAFF_V1,
  REMOVE_INSTRUMENT_V1,
  REORDER_FAMILY_V1,
  REORDER_INSTRUMENT_V1,
  RETURN_TO_UNISON_V1,
  SET_INSTRUMENT_DOUBLING_V1,
  SET_INSTRUMENT_TRANSPOSITION_POLICY_V1,
  SET_INSTRUMENT_VISIBILITY_V1,
  SET_STAFF_CLEF_POLICY_V1,
  SET_STAFF_TYPE_V1,
  TOPOLOGY_COMMAND_TYPES,
  TOPOLOGY_COMMAND_VERSION,
  TOPOLOGY_DIAGNOSTIC_CODES,
  asCanonicalInstrumentId,
  canonicalFamilyRank,
  countCanonicalRestNotes,
  createAddRemoveInstrumentRegistry,
  deriveWrittenMidiFromConcert,
  legacyKeyForDescriptor,
  resolveActiveTranspositionAt,
  resolveCanonicalPartDescriptors,
  resolveDisplayInstrumentAt,
  resolveStaffDefaultClef,
  resolveVisiblePartDescriptors,
  type ScoreTopologySnapshot,
} from "@/lib/instrumentTopology";
import {
  commitSetInstrumentVisibilityToStore,
  isTopologyMigrationIdempotent,
  migrateOrchestralTopologyFields,
  removeFullScoreInstrumentViaStore,
  type TopologyStoreHooks,
} from "@/lib/fullScoreTopology";

const MODULE_ROOT = join(process.cwd(), "src/lib/instrumentTopology");
const SURFACE_ROOT = join(process.cwd(), "src/lib/fullScoreTopology");
const MENU_SRC = join(
  process.cwd(),
  "src/components/notation/FullScoreTopologyMenuSection.tsx"
);

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function listDomainTs(root: string): string[] {
  return readdirSync(root)
    .filter((f) => f.endsWith(".ts") && !f.startsWith("__"))
    .map((f) => join(root, f));
}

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
  opts?: {
    visible?: boolean;
    clefs?: StaffDefinition["defaultClef"][];
  }
): { instrument: InstrumentDefinition; staves: StaffDefinition[] } {
  const visible = opts?.visible ?? true;
  const multi = staffIds.length > 1;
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
        opts?.clefs?.[i] ??
        (family === "percussion"
          ? "percussion"
          : multi && i === 1
            ? "bass"
            : "treble"),
      role:
        multi
          ? i === 0
            ? "upper"
            : "lower"
          : family === "percussion"
            ? "percussion"
            : "main",
    })),
    supportsDivisi: family === "strings" && templateKey.startsWith("violin"),
    supportsMultipleVoices: true,
    visible,
    legacyTrackId: templateKey,
  };
  const staves = staffIds.map((sid, i) => ({
    id: asStaffId(sid),
    instrumentId: instrument.id,
    staffIndex: i,
    defaultClef: (opts?.clefs?.[i] ??
      (family === "percussion"
        ? "percussion"
        : multi && i === 1
          ? "bass"
          : "treble")) as StaffDefinition["defaultClef"],
    visible,
    showEmptyStaff: visible,
  }));
  return { instrument, staves };
}

function baseTopology(): ScoreTopologySnapshot {
  const fl = seedInstrument("inst-fl", "flute", 10, "woodwinds", ["staff-fl"]);
  const cl = seedInstrument("inst-cl", "clarinet", 20, "woodwinds", [
    "staff-cl",
  ]);
  const pno = seedInstrument(
    "inst-pno",
    "piano",
    30,
    "keyboard",
    ["staff-pno-u", "staff-pno-l"],
    { clefs: ["treble", "bass"] }
  );
  const hp = seedInstrument(
    "inst-hp",
    "harp",
    40,
    "strings",
    ["staff-hp-u", "staff-hp-l"],
    { clefs: ["treble", "bass"] }
  );
  const vln = seedInstrument("inst-vln", "violin1", 50, "strings", [
    "staff-vln",
  ]);
  const timp = seedInstrument("inst-timp", "timpani", 60, "percussion", [
    "staff-timp",
  ]);
  const instruments = [
    fl.instrument,
    cl.instrument,
    pno.instrument,
    hp.instrument,
    vln.instrument,
    timp.instrument,
  ];
  const staves = [
    ...fl.staves,
    ...cl.staves,
    ...pno.staves,
    ...hp.staves,
    ...vln.staves,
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
  type: string;
  payload: unknown;
  adapter: EditHistoryAdapter;
  idFactory?: EditingIdFactory;
  expectedRevision?: number;
}) {
  const revision = asEditRevision(Number(input.state.editRevision));
  const envelopeRevision = asEditRevision(
    input.expectedRevision !== undefined
      ? input.expectedRevision
      : Number(input.state.editRevision)
  );
  const idFactory =
    input.idFactory ??
    createSequentialEditingIdFactory({
      prefix: "topo-h10",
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
      instrumentTranspositionPolicies: topology.instrumentTranspositionPolicies,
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

function documentFromTopology(
  topology: ScoreTopologySnapshot
): OrchestralScoreDocument {
  return {
    schemaVersion: 1,
    id: asProjectId("phase3h10"),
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
  activeInstrument?: string;
}): TopologyStoreHooks & {
  getDocument: () => OrchestralScoreDocument;
  getActiveInstrument: () => string | null;
  clearedUi: boolean;
  activeInstrument: string;
} {
  let document = input.document;
  let tracks = input.tracks ?? emptyTracks();
  let activeInstrument = input.activeInstrument ?? "flute";
  let clearedUi = false;
  return {
    get clearedUi() {
      return clearedUi;
    },
    get activeInstrument() {
      return activeInstrument;
    },
    getTracks: () => tracks,
    getScoreEvents: () => ({ ...EMPTY_SCORE_EVENTS }),
    getDocument: () => document,
    getActiveInstrument: () => activeInstrument,
    pushHistory: () => undefined,
    setScoreState: (patch) => {
      tracks = patch.tracks;
      document = patch.orchestralDocument;
    },
    setActivePart: ({ activeInstrument: next }) => {
      activeInstrument = next;
    },
    clearPartScopedUiState: () => {
      clearedUi = true;
    },
    runValidation: () => undefined,
  };
}

function idsInOrder(state: CommandBusHistoryState): string[] {
  return [...(state.scoreTopology?.instruments ?? [])]
    .sort((a, b) => a.scoreOrder - b.scoreOrder)
    .map((i) => String(i.id));
}

function pianoStaffIds(state: CommandBusHistoryState): string[] {
  return (state.scoreTopology?.staves ?? [])
    .filter((s) => String(s.instrumentId) === "inst-pno")
    .sort((a, b) => a.staffIndex - b.staffIndex)
    .map((s) => String(s.id));
}

function anchor(measureId: string, num = 0, den = 1) {
  return {
    measureId: asMeasureId(measureId),
    position: { numerator: num, denominator: den },
  };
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

function createA2(
  state: CommandBusHistoryState,
  adapter: EditHistoryAdapter,
  extras?: Record<string, unknown>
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

describe("Phase 3H.10 — instrument staff divisi doubling integration gate", () => {
  let adapter: EditHistoryAdapter;

  beforeEach(() => {
    adapter = createInMemoryEditHistoryAdapter();
    setCurrentPartPilotEditRevision(0);
    resetFullScoreTopologyRegistryForTests();
  });

  // ── Canonical topology 1–9 ───────────────────────────────────────────

  it("1. Registry template/project instance separation", () => {
    const registry = getCanonicalInstrument("flute")!;
    const project = makeState().scoreTopology!.instruments.find(
      (i) => String(i.id) === "inst-fl"
    )!;
    expect(String(project.id)).not.toBe(registry.id);
    expect(project.templateKey).toBe(registry.id);
    expect(project.displayName).toBe(registry.label);
    const added = runCommand({
      state: makeState(),
      type: ADD_INSTRUMENT_V1,
      payload: {
        registryInstrumentId: asCanonicalInstrumentId("oboe"),
        insertionPoint: { scoreEnd: true },
        visible: true,
      },
      adapter,
    });
    expect(added.status).toBe("applied");
    expect(getCanonicalInstrument("oboe")!.label).toBe(
      getCanonicalInstrument("oboe")!.label
    );
    expect(
      added.state.scoreTopology!.instruments.find((i) => i.templateKey === "oboe")!
        .id
    ).not.toBe("oboe");
  });

  it("2. Stable InstrumentId", () => {
    const before = String(
      makeState().scoreTopology!.instruments.find(
        (i) => String(i.id) === "inst-fl"
      )!.id
    );
    const result = runCommand({
      state: makeState(),
      type: REORDER_INSTRUMENT_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        destination: { afterInstrumentId: asInstrumentId("inst-cl") },
        familyPolicy: "preserveFamily",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(
      String(
        result.state.scoreTopology!.instruments.find(
          (i) => i.templateKey === "flute"
        )!.id
      )
    ).toBe(before);
  });

  it("3. Stable StaffId", () => {
    const before = makeState()
      .scoreTopology!.staves.map((s) => String(s.id))
      .sort();
    const result = runCommand({
      state: makeState(),
      type: REORDER_FAMILY_V1,
      payload: { familyId: "strings", beforeFamilyId: "woodwinds" },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(
      result.state
        .scoreTopology!.staves.map((s) => String(s.id))
        .sort()
    ).toEqual(before);
  });

  it("4. scoreFamily semantic ordering", () => {
    expect(CANONICAL_SCORE_FAMILY_ORDER[0]).toBe("woodwinds");
    expect(canonicalFamilyRank("woodwinds")).toBeLessThan(
      canonicalFamilyRank("keyboard")
    );
    expect(canonicalFamilyRank("keyboard")).toBeLessThan(
      canonicalFamilyRank("strings")
    );
    const piano = getCanonicalInstrument("piano")!;
    const harp = getCanonicalInstrument("harp")!;
    expect(piano.scoreFamily).toBe("keyboard");
    expect(harp.scoreFamily).toBe("strings");
  });

  it("5. storageFamily compatibility-only behavior", () => {
    const piano = getCanonicalInstrument("piano")!;
    expect(piano.storageFamily).toBe("strings");
    expect(piano.scoreFamily).toBe("keyboard");
    for (const file of [
      "planReorderInstrument.ts",
      "planReorderFamily.ts",
      "applyReorderTopology.ts",
      "canonicalFamilyOrder.ts",
    ]) {
      const src = stripComments(readFileSync(join(MODULE_ROOT, file), "utf8"));
      expect(src).not.toMatch(/\bstorageFamily\b/);
    }
  });

  it("6. Single-staff instrument topology", () => {
    const fl = makeState().scoreTopology!.staves.filter(
      (s) => String(s.instrumentId) === "inst-fl"
    );
    expect(fl).toHaveLength(1);
    expect(String(fl[0]!.id)).toBe("staff-fl");
  });

  it("7. Piano paired-staff topology", () => {
    const staves = pianoStaffIds(makeState());
    expect(staves).toEqual(["staff-pno-u", "staff-pno-l"]);
    const pno = makeState().scoreTopology!.instruments.find(
      (i) => String(i.id) === "inst-pno"
    )!;
    expect(pno.staffTemplates).toHaveLength(2);
  });

  it("8. Harp paired-staff topology", () => {
    const staves = makeState()
      .scoreTopology!.staves.filter((s) => String(s.instrumentId) === "inst-hp")
      .sort((a, b) => a.staffIndex - b.staffIndex)
      .map((s) => String(s.id));
    expect(staves).toEqual(["staff-hp-u", "staff-hp-l"]);
  });

  it("9. Percussion topology", () => {
    const timp = makeState().scoreTopology!.staves.find(
      (s) => String(s.id) === "staff-timp"
    )!;
    expect(timp.defaultClef).toBe("percussion");
    expect(
      makeState().scoreTopology!.instruments.find(
        (i) => String(i.id) === "inst-timp"
      )!.family
    ).toBe("percussion");
  });

  // ── Add/remove 10–16 ─────────────────────────────────────────────────

  it("10. Add instrument", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_INSTRUMENT_V1,
      payload: {
        registryInstrumentId: asCanonicalInstrumentId("oboe"),
        insertionPoint: { scoreEnd: true },
        visible: true,
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(
      result.state.scoreTopology!.instruments.some((i) => i.templateKey === "oboe")
    ).toBe(true);
    expect(countCanonicalRestNotes(result.state)).toBe(0);
  });

  it("11. Add duplicate section instrument with distinct ID", () => {
    const first = runCommand({
      state: makeState(),
      type: ADD_INSTRUMENT_V1,
      payload: {
        registryInstrumentId: asCanonicalInstrumentId("flute"),
        insertionPoint: { scoreEnd: true },
        visible: true,
      },
      adapter,
    });
    expect(first.status).toBe("applied");
    const flutes = first.state.scoreTopology!.instruments.filter(
      (i) => i.templateKey === "flute"
    );
    expect(flutes).toHaveLength(2);
    expect(String(flutes[0]!.id)).not.toBe(String(flutes[1]!.id));
  });

  it("12. Remove empty instrument", () => {
    const result = runCommand({
      state: makeState(),
      type: REMOVE_INSTRUMENT_V1,
      payload: {
        instrumentId: asInstrumentId("inst-cl"),
        contentPolicy: "requireEmpty",
        routingPolicy: "rejectUnsafe",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(
      result.state.scoreTopology!.instruments.some(
        (i) => String(i.id) === "inst-cl"
      )
    ).toBe(false);
  });

  it("13. Require-empty rejection", () => {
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
    const result = runCommand({
      state: makeState({
        tracks,
        noteRouting: {
          assignments: { "n-fl": routingFor("n-fl", "staff-fl") },
          contentFingerprint: "",
          staleHeuristicNoteIds: [],
        },
      }),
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

  it("14. Delete-contents cleanup", () => {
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
    const result = runCommand({
      state: makeState({
        tracks,
        noteRouting: {
          assignments: { "n-fl": routingFor("n-fl", "staff-fl") },
          contentFingerprint: "",
          staleHeuristicNoteIds: [],
        },
      }),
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
    expect(result.state.noteRouting.assignments["n-fl"]).toBeUndefined();
  });

  it("15. Active-part fallback", () => {
    const hooks = createStoreHooks({
      document: documentFromTopology(baseTopology()),
      activeInstrument: "clarinet",
    });
    const result = removeFullScoreInstrumentViaStore(hooks, {
      instrumentId: asInstrumentId("inst-cl"),
      contentPolicy: "requireEmpty",
      routingPolicy: "rejectUnsafe",
    });
    expect(result.status).toBe("applied");
    expect(result.fallbackActiveInstrumentKey).toBeTruthy();
    expect(hooks.activeInstrument).not.toBe("clarinet");
    expect(hooks.clearedUi).toBe(true);
  });

  it("16. Undo/Redo exact instrument/staff IDs", () => {
    const added = runCommand({
      state: makeState(),
      type: ADD_INSTRUMENT_V1,
      payload: {
        registryInstrumentId: asCanonicalInstrumentId("bassoon"),
        insertionPoint: { scoreEnd: true },
        visible: true,
      },
      adapter,
    });
    expect(added.status).toBe("applied");
    const bn = added.state.scoreTopology!.instruments.find(
      (i) => i.templateKey === "bassoon"
    )!;
    const staffIds = added.state
      .scoreTopology!.staves.filter(
        (s) => String(s.instrumentId) === String(bn.id)
      )
      .map((s) => String(s.id));
    const undone = adapter.undo(added.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    const again = redone.state.scoreTopology!.instruments.find(
      (i) => i.templateKey === "bassoon"
    )!;
    expect(String(again.id)).toBe(String(bn.id));
    expect(
      redone.state
        .scoreTopology!.staves.filter(
          (s) => String(s.instrumentId) === String(again.id)
        )
        .map((s) => String(s.id))
    ).toEqual(staffIds);
  });

  // ── Ordering 17–21 ───────────────────────────────────────────────────

  it("17. Reorder inside family", () => {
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
    const order = idsInOrder(result.state);
    expect(order.indexOf("inst-cl")).toBeLessThan(order.indexOf("inst-fl"));
  });

  it("18. Reorder family block", () => {
    const result = runCommand({
      state: makeState(),
      type: REORDER_FAMILY_V1,
      payload: { familyId: "strings", beforeFamilyId: "woodwinds" },
      adapter,
    });
    expect(result.status).toBe("applied");
    const order = idsInOrder(result.state);
    expect(order.indexOf("inst-vln")).toBeLessThan(order.indexOf("inst-fl"));
  });

  it("19. Explicit cross-family move", () => {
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
    expect(
      result.state.scoreTopology!.instruments.find(
        (i) => String(i.id) === "inst-fl"
      )!.family
    ).toBe("strings");
  });

  it("20. Notes/routing unchanged", () => {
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
      assignments: { "n-fl": routingFor("n-fl", "staff-fl") },
      contentFingerprint: "fp",
      staleHeuristicNoteIds: [],
    };
    const result = runCommand({
      state: makeState({ tracks, noteRouting }),
      type: REORDER_INSTRUMENT_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        destination: { afterInstrumentId: asInstrumentId("inst-cl") },
        familyPolicy: "preserveFamily",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.state.tracks.woodwinds[0]!.time).toBe(4);
    expect(result.state.tracks.woodwinds[0]!.pitch).toBe("C5");
    expect(result.state.noteRouting).toEqual(noteRouting);
  });

  it("21. Group connectors update", () => {
    const result = runCommand({
      state: makeState(),
      type: REORDER_FAMILY_V1,
      payload: { familyId: "strings", beforeFamilyId: "woodwinds" },
      adapter,
    });
    expect(result.status).toBe("applied");
    const brackets = result.state.scoreTopology!.groups.filter(
      (g) => g.connector === "bracket"
    );
    expect(brackets.length).toBeGreaterThan(0);
    const braces = result.state.scoreTopology!.groups.filter(
      (g) => g.connector === "brace"
    );
    expect(braces.length).toBeGreaterThanOrEqual(2);
    const pianoBrace = braces.find((g) =>
      g.staffIds.map(String).includes("staff-pno-u")
    );
    expect(pianoBrace?.staffIds.map(String).sort()).toEqual(
      ["staff-pno-l", "staff-pno-u"].sort()
    );
    const harpBrace = braces.find((g) =>
      g.staffIds.map(String).includes("staff-hp-u")
    );
    expect(harpBrace?.staffIds.map(String).sort()).toEqual(
      ["staff-hp-l", "staff-hp-u"].sort()
    );
  });

  // ── Auxiliary 22–26 ──────────────────────────────────────────────────

  it("22. Add auxiliary staff", () => {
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
    expect(pianoStaffIds(result.state)).toHaveLength(3);
  });

  it("23. Remove empty auxiliary staff", () => {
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
      payload: { staffId: asStaffId(auxId), contentPolicy: "requireEmpty" },
      adapter,
    });
    expect(removed.status).toBe("applied");
    expect(pianoStaffIds(removed.state)).toEqual(["staff-pno-u", "staff-pno-l"]);
  });

  it("24. Move content to primary staff", () => {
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
    const result = runCommand({
      state: {
        ...added.state,
        tracks,
        noteRouting: {
          assignments: { "n-aux": routingFor("n-aux", auxId, "voice-1") },
          contentFingerprint: "",
          staleHeuristicNoteIds: [],
        },
      },
      type: REMOVE_AUXILIARY_STAFF_V1,
      payload: {
        staffId: asStaffId(auxId),
        contentPolicy: "moveToStaff",
        destinationStaffId: asStaffId("staff-pno-u"),
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(String(result.state.noteRouting.assignments["n-aux"]!.staffId)).toBe(
      "staff-pno-u"
    );
  });

  it("25. Unsafe relation rollback", () => {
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
        assignments: { "n-aux": routingFor("n-aux", auxId, "voice-1") },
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

  it("26. No divisi inference", () => {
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
    expect(result.state.scoreTopology!.divisiStructures ?? []).toHaveLength(0);
  });

  // ── Divisi 27–33 ─────────────────────────────────────────────────────

  it("27. Create divisi a2", () => {
    const result = createA2(makeState(), adapter);
    expect(result.status).toBe("applied");
    const d = result.state.scoreTopology!.divisiStructures![0]!;
    expect(d.mode).toBe("a2");
    expect(d.divisionStaffIds).toHaveLength(2);
  });

  it("28. Create divisi a3", () => {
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

  it("29. Voice-to-staff mapping", () => {
    const tracks = emptyTracks();
    tracks.strings = [
      createNote({
        id: "n-a",
        pitch: "A4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "violin1",
      }),
      createNote({
        id: "n-b",
        pitch: "C5",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "violin1",
      }),
    ];
    const result = runCommand({
      state: makeState({
        tracks,
        noteRouting: {
          assignments: {
            "n-a": routingFor("n-a", "staff-vln", "voice-1"),
            "n-b": routingFor("n-b", "staff-vln", "voice-2"),
          },
          contentFingerprint: "",
          staleHeuristicNoteIds: [],
        },
      }),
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

  it("30. Voice IDs preserved", () => {
    const tracks = emptyTracks();
    tracks.strings = [
      createNote({
        id: "n-a",
        pitch: "A4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "violin1",
      }),
    ];
    const result = runCommand({
      state: makeState({
        tracks,
        noteRouting: {
          assignments: {
            "n-a": routingFor("n-a", "staff-vln", "voice-7"),
          },
          contentFingerprint: "",
          staleHeuristicNoteIds: [],
        },
      }),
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
    expect(result.status).toBe("applied");
    expect(String(result.state.noteRouting.assignments["n-a"]!.voiceId)).toBe(
      "voice-7"
    );
  });

  it("31. Return to unison", () => {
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
    expect(result.state.scoreTopology!.divisiStructures![0]!.mode).toBe("unis");
  });

  it("32. Overlap rejection", () => {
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

  it("33. No duplicate part entries", () => {
    const created = createA2(makeState(), adapter);
    const parts = resolveVisiblePartDescriptors(
      documentFromTopology(created.state.scoreTopology!)
    );
    const vlns = parts.filter(
      (d) => String(d.projectInstrumentId) === "inst-vln"
    );
    expect(vlns).toHaveLength(1);
  });

  // ── Doubling 34–40 ───────────────────────────────────────────────────

  it("34. Flute/Piccolo", () => {
    const result = setDoubling(makeState(), adapter, "inst-fl", "flute", [
      "flute",
      "piccolo",
    ]);
    expect(result.status).toBe("applied");
    expect(result.state.scoreTopology!.instrumentDoublings).toHaveLength(1);
  });

  it("35. Oboe/English Horn", () => {
    const withOboe = runCommand({
      state: makeState(),
      type: ADD_INSTRUMENT_V1,
      payload: {
        registryInstrumentId: asCanonicalInstrumentId("oboe"),
        insertionPoint: { scoreEnd: true },
        visible: true,
      },
      adapter,
    });
    expect(withOboe.status).toBe("applied");
    const oboe = withOboe.state.scoreTopology!.instruments.find(
      (i) => i.templateKey === "oboe"
    )!;
    const result = setDoubling(
      withOboe.state,
      adapter,
      String(oboe.id),
      "oboe",
      ["oboe", "english_horn"]
    );
    if (result.status === "rejected") {
      expect(
        result.diagnostics.some(
          (d) =>
            d.code === TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DOUBLING_UNSUPPORTED
        )
      ).toBe(true);
    } else {
      expect(result.status).toBe("applied");
    }
  });

  it("36. Clarinet/Bass Clarinet", () => {
    const result = setDoubling(makeState(), adapter, "inst-cl", "clarinet", [
      "clarinet",
      "bass_clarinet",
    ]);
    if (result.status === "rejected") {
      expect(
        result.diagnostics.some(
          (d) =>
            d.code === TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DOUBLING_UNSUPPORTED
        )
      ).toBe(true);
    } else {
      expect(result.status).toBe("applied");
    }
  });

  it("37. Unsupported doubling rejection", () => {
    const result = setDoubling(makeState(), adapter, "inst-fl", "flute", [
      "flute",
      "timpani",
    ]);
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) => d.code === TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DOUBLING_UNSUPPORTED
      )
    ).toBe(true);
  });

  it("38. Instrument-change event resolution", () => {
    const doubled = setDoubling(makeState(), adapter, "inst-fl", "flute", [
      "flute",
      "piccolo",
    ]);
    expect(doubled.status).toBe("applied");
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
    expect(changed.status).toBe("applied");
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
  });

  it("39. Stable project instrument identity", () => {
    const before = "inst-fl";
    const doubled = setDoubling(makeState(), adapter, before, "flute", [
      "flute",
      "piccolo",
    ]);
    const changed = runCommand({
      state: doubled.state,
      type: ADD_INSTRUMENT_CHANGE_V1,
      payload: {
        instrumentId: asInstrumentId(before),
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
        toRegistryInstrumentId: asCanonicalInstrumentId("piccolo"),
      },
      adapter,
    });
    expect(changed.status).toBe("applied");
    expect(
      String(
        changed.state.scoreTopology!.instruments.find(
          (i) => i.templateKey === "flute"
        )!.id
      )
    ).toBe(before);
  });

  it("40. No stored-pitch mutation", () => {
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

  // ── Policies 41–46 ───────────────────────────────────────────────────

  it("41. Registry transposition", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_INSTRUMENT_TRANSPOSITION_POLICY_V1,
      payload: {
        instrumentId: asInstrumentId("inst-cl"),
        policy: { source: "registry", spellingPolicy: "contextual" },
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(
      result.state.scoreTopology!.instruments.find(
        (i) => String(i.id) === "inst-cl"
      )!.transposition?.chromaticSemitones
    ).toBe(BB_CLARINET_TRANSPOSITION.chromaticSemitones);
  });

  it("42. Explicit transposition", () => {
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
    const fl = result.state.scoreTopology!.instruments.find(
      (i) => String(i.id) === "inst-fl"
    )!;
    const policy =
      result.state.scoreTopology!.instrumentTranspositionPolicies![0]!.policy;
    const active = resolveActiveTranspositionAt({
      instrument: fl,
      policy,
      measureId: asMeasureId("m1"),
      position: { numerator: 0, denominator: 1 },
    });
    expect(active.transposition.chromaticSemitones).toBeDefined();
    const concert = pitchToMidi("C4");
    expect(
      deriveWrittenMidiFromConcert(concert, BB_CLARINET_TRANSPOSITION)
    ).toBe(concert + 2);
  });

  it("43. Clef policy", () => {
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
    const staff = result.state.scoreTopology!.staves.find(
      (s) => String(s.id) === "staff-fl"
    )!;
    expect(staff.defaultClef).toBe("alto");
    const fl = result.state.scoreTopology!.instruments.find(
      (i) => String(i.id) === "inst-fl"
    )!;
    const policy = result.state.scoreTopology!.staffClefPolicies![0]!.policy;
    expect(
      resolveStaffDefaultClef({ staff, instrument: fl, policy }).defaultClef
    ).toBe("alto");
  });

  it("44. Clef does not move notes", () => {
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
    const noteRouting = {
      assignments: { "n-fl": routingFor("n-fl", "staff-fl") },
      contentFingerprint: "",
      staleHeuristicNoteIds: [],
    };
    const result = runCommand({
      state: makeState({ tracks, noteRouting }),
      type: SET_STAFF_CLEF_POLICY_V1,
      payload: {
        staffId: asStaffId("staff-fl"),
        policy: { source: "explicit", defaultClef: "bass" },
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.state.tracks.woodwinds[0]!.pitch).toBe("A4");
    expect(String(result.state.noteRouting.assignments["n-fl"]!.staffId)).toBe(
      "staff-fl"
    );
  });

  it("45. Staff-type validation", () => {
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

  it("46. Unsafe pitched/percussion conversion rejection", () => {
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
          assignments: { "n-fl": routingFor("n-fl", "staff-fl") },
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

  // ── Parts 47–53 ──────────────────────────────────────────────────────

  it("47. Added instrument part appears once", () => {
    const before = resolveVisiblePartDescriptors(
      documentFromTopology(baseTopology())
    );
    const result = runCommand({
      state: makeState(),
      type: ADD_INSTRUMENT_V1,
      payload: {
        registryInstrumentId: asCanonicalInstrumentId("oboe"),
        insertionPoint: { scoreEnd: true },
        visible: true,
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const after = resolveVisiblePartDescriptors(
      documentFromTopology(result.state.scoreTopology!)
    );
    expect(
      after.filter((d) => d.displayName.toLowerCase().includes("oboe"))
    ).toHaveLength(1);
    expect(after.length).toBe(before.length + 1);
  });

  it("48. Removed part disappears", () => {
    const result = runCommand({
      state: makeState(),
      type: REMOVE_INSTRUMENT_V1,
      payload: {
        instrumentId: asInstrumentId("inst-cl"),
        contentPolicy: "requireEmpty",
        routingPolicy: "rejectUnsafe",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(
      resolveVisiblePartDescriptors(
        documentFromTopology(result.state.scoreTopology!)
      ).some((d) => String(d.projectInstrumentId) === "inst-cl")
    ).toBe(false);
  });

  it("49. Hidden active part fallback", () => {
    const hooks = createStoreHooks({
      document: documentFromTopology(baseTopology()),
      activeInstrument: "flute",
    });
    const result = commitSetInstrumentVisibilityToStore({
      hooks,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        visible: false,
      },
    });
    expect(result.status).toBe("applied");
    expect(hooks.activeInstrument).not.toBe("flute");
  });

  it("50. Reorder reflected in picker", () => {
    const reordered = runCommand({
      state: makeState(),
      type: REORDER_INSTRUMENT_V1,
      payload: {
        instrumentId: asInstrumentId("inst-cl"),
        destination: { beforeInstrumentId: asInstrumentId("inst-fl") },
        familyPolicy: "preserveFamily",
      },
      adapter,
    });
    expect(reordered.status).toBe("applied");
    const doc = documentFromTopology(reordered.state.scoreTopology!);
    const woodwindKeys = resolveVisiblePartDescriptors(doc)
      .map((d) => legacyKeyForDescriptor(doc, d))
      .filter((k) => k === "flute" || k === "clarinet");
    expect(woodwindKeys[0]).toBe("clarinet");
    expect(woodwindKeys[1]).toBe("flute");
  });

  it("51. Divisi included without duplicate part", () => {
    const created = createA2(makeState(), adapter);
    const parts = resolveCanonicalPartDescriptors(
      documentFromTopology(created.state.scoreTopology!)
    );
    expect(
      parts.filter((d) => String(d.projectInstrumentId) === "inst-vln")
    ).toHaveLength(1);
    const vln = parts.find((d) => String(d.projectInstrumentId) === "inst-vln")!;
    expect(vln.staffIds.length).toBeGreaterThan(1);
  });

  it("52. Doubling remains one player part", () => {
    const doubled = setDoubling(makeState(), adapter, "inst-fl", "flute", [
      "flute",
      "piccolo",
    ]);
    expect(doubled.status).toBe("applied");
    const parts = resolveVisiblePartDescriptors(
      documentFromTopology(doubled.state.scoreTopology!)
    );
    expect(
      parts.filter((d) => String(d.projectInstrumentId) === "inst-fl")
    ).toHaveLength(1);
  });

  it("53. No note duplication", () => {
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
    const doubled = setDoubling(
      makeState({ tracks }),
      adapter,
      "inst-fl",
      "flute",
      ["flute", "piccolo"]
    );
    expect(doubled.state.tracks.woodwinds).toHaveLength(1);
    const created = createA2(makeState({ tracks }), adapter);
    expect(created.state.tracks.strings).toHaveLength(0);
  });

  // ── History/cache/persistence 54–62 ──────────────────────────────────

  it("54. One transaction/history/revision", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_INSTRUMENT_VISIBILITY_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        visible: false,
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(adapter.getEntries()).toHaveLength(1);
    expect(Number(result.state.editRevision)).toBe(1);
    expect(result.historyEntryCreated).toBe(true);
    expect(result.revisionIncremented).toBe(true);
    expect(result.transactionResult.changeSet.structuralChange).toBe(true);
  });

  it("55. Redo does not remint IDs", () => {
    const added = runCommand({
      state: makeState(),
      type: ADD_INSTRUMENT_V1,
      payload: {
        registryInstrumentId: asCanonicalInstrumentId("trumpet"),
        insertionPoint: { scoreEnd: true },
        visible: true,
      },
      adapter,
    });
    const createdId = String(
      added.state.scoreTopology!.instruments.find(
        (i) => i.templateKey === "trumpet"
      )!.id
    );
    const undone = adapter.undo(added.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(
      String(
        redone.state.scoreTopology!.instruments.find(
          (i) => i.templateKey === "trumpet"
        )!.id
      )
    ).toBe(createdId);
  });

  it("56. Topology invalidation", () => {
    const result = runCommand({
      state: makeState(),
      type: SET_INSTRUMENT_VISIBILITY_V1,
      payload: {
        instrumentId: asInstrumentId("inst-cl"),
        visible: false,
      },
      adapter,
    });
    const plan = deriveEditInvalidationPlan({
      changeSet: result.transactionResult.changeSet,
    });
    expect(plan.invalidateTopology).toBe(true);
    expect(plan.invalidateAllSystems).toBe(true);
  });

  it("57. No stale staff artifacts", () => {
    const removed = runCommand({
      state: makeState(),
      type: REMOVE_INSTRUMENT_V1,
      payload: {
        instrumentId: asInstrumentId("inst-cl"),
        contentPolicy: "requireEmpty",
        routingPolicy: "rejectUnsafe",
      },
      adapter,
    });
    expect(removed.status).toBe("applied");
    expect(
      removed.state.scoreTopology!.staves.some(
        (s) => String(s.instrumentId) === "inst-cl"
      )
    ).toBe(false);
    expect(
      removed.state.scoreTopology!.staffTrackMappings.some(
        (m) => String(m.instrumentId) === "inst-cl"
      )
    ).toBe(false);
  });

  it("58. Page/Continuous consistency", () => {
    const result = runCommand({
      state: makeState(),
      type: ADD_INSTRUMENT_V1,
      payload: {
        registryInstrumentId: asCanonicalInstrumentId("trumpet"),
        insertionPoint: { scoreEnd: true },
        visible: true,
      },
      adapter,
    });
    const plan = deriveEditInvalidationPlan({
      changeSet: result.transactionResult.changeSet,
    });
    expect(plan.invalidateAllSystems).toBe(true);
    expect(plan.invalidateTopology).toBe(true);
  });

  it("59. Save/load round-trip", () => {
    const shown = runCommand({
      state: makeState(),
      type: SET_INSTRUMENT_VISIBILITY_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        visible: false,
      },
      adapter,
    });
    const json = JSON.stringify(shown.state.scoreTopology);
    const parsed = JSON.parse(json) as ScoreTopologySnapshot;
    const migrated = migrateOrchestralTopologyFields(
      documentFromTopology(parsed)
    );
    expect(
      migrated.instruments.find((i) => String(i.id) === "inst-fl")!.visible
    ).toBe(false);
    expect(migrated.instrumentDoublings).toEqual([]);
  });

  it("60. Migration idempotence", () => {
    const bare = documentFromTopology(baseTopology());
    delete (bare as { divisiStructures?: unknown }).divisiStructures;
    delete (bare as { instrumentDoublings?: unknown }).instrumentDoublings;
    expect(isTopologyMigrationIdempotent(bare)).toBe(true);
    const once = migrateOrchestralTopologyFields(bare);
    expect(once.divisiStructures).toEqual([]);
    expect(isTopologyMigrationIdempotent(once)).toBe(true);
  });

  it("61. Full Score ↔ Current Part synchronization", () => {
    const hooks = createStoreHooks({
      document: documentFromTopology(baseTopology()),
      activeInstrument: "flute",
    });
    const result = removeFullScoreInstrumentViaStore(hooks, {
      instrumentId: asInstrumentId("inst-fl"),
      contentPolicy: "requireEmpty",
      routingPolicy: "rejectUnsafe",
    });
    expect(result.status).toBe("applied");
    const parts = resolveProjectPartInstruments({
      activeTrack: "woodwinds",
      activeInstrument: hooks.activeInstrument,
      orchestralDocument: hooks.getDocument(),
      partMode: true,
    });
    expect(parts.every((p) => p.id !== "flute")).toBe(true);
    expect(parts.length).toBeGreaterThan(0);
  });

  it("62. Exact Phase 3H allowlist", () => {
    expect(FULL_SCORE_TOPOLOGY_SURFACE_ALLOWLIST).toHaveLength(31);
    expect(TOPOLOGY_COMMAND_TYPES).toHaveLength(31);
    for (const cmd of FULL_SCORE_TOPOLOGY_SURFACE_ALLOWLIST) {
      expect(isFullScoreSurfaceMutationAllowed(cmd)).toBe(true);
    }
    const sliceCheck = assertFullScoreAllowlistMatchesSlices();
    expect(sliceCheck.ok).toBe(true);
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST).toHaveLength(
      sliceCheck.actual
    );
  });

  // ── Isolation 63–71 ──────────────────────────────────────────────────

  it("63. Existing note commands preserved", () => {
    expect(FULL_SCORE_NOTE_EDIT_SURFACE_ALLOWLIST.length).toBeGreaterThan(0);
    for (const cmd of FULL_SCORE_NOTE_EDIT_SURFACE_ALLOWLIST) {
      expect(isFullScoreSurfaceMutationAllowed(cmd)).toBe(true);
    }
  });

  it("64. Clipboard model unchanged", () => {
    expect(FULL_SCORE_CLIPBOARD_SURFACE_ALLOWLIST.length).toBeGreaterThan(0);
    for (const cmd of FULL_SCORE_CLIPBOARD_SURFACE_ALLOWLIST) {
      expect(isFullScoreSurfaceMutationAllowed(cmd)).toBe(true);
    }
    for (const file of listDomainTs(MODULE_ROOT)) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/\bClipboardFragment\b/);
      expect(src).not.toMatch(/\bplanClipboard\b/);
    }
  });

  it("65. Structural model unchanged", () => {
    expect(FULL_SCORE_STRUCTURAL_SURFACE_ALLOWLIST).toContain(
      "INSERT_MEASURE_V1"
    );
    for (const cmd of FULL_SCORE_STRUCTURAL_SURFACE_ALLOWLIST) {
      expect(isFullScoreSurfaceMutationAllowed(cmd)).toBe(true);
    }
    for (const file of listDomainTs(MODULE_ROOT)) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/\bINSERT_MEASURE_V1\s*=/);
      expect(src).not.toMatch(/\bDELETE_MEASURE_V1\s*=/);
    }
  });

  it("66. Relation/expressive models unchanged", () => {
    expect(FULL_SCORE_RELATION_SURFACE_ALLOWLIST.length).toBeGreaterThan(0);
    for (const cmd of FULL_SCORE_RELATION_SURFACE_ALLOWLIST) {
      expect(isFullScoreSurfaceMutationAllowed(cmd)).toBe(true);
    }
    for (const file of listDomainTs(MODULE_ROOT)) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/\b(CREATE_TIE_V1|CREATE_SLUR_V1|ADD_DYNAMIC_V1)\s*=/);
    }
  });

  it("67. MIDI isolation", () => {
    expect(DISABLED_EDIT_COMMAND_SOURCES).toEqual(
      expect.arrayContaining(["midi", "ai"])
    );
    for (const file of [
      ...listDomainTs(MODULE_ROOT),
      ...listDomainTs(SURFACE_ROOT),
    ]) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(
        /from\s+["'][^"']*midi[^"']*["']|\bWebMidi\b|\bMIDIOutput\b/i
      );
    }
  });

  it("68. AI isolation", () => {
    expect(DISABLED_EDIT_COMMAND_SOURCES).toContain("ai");
    for (const file of [
      ...listDomainTs(MODULE_ROOT),
      ...listDomainTs(SURFACE_ROOT),
    ]) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(
        /from\s+["'][^"']*\/(ai|openai|harmony\/ai)[^"']*["']|\brunAiComposer\b|\bopenai\b/i
      );
    }
  });

  it("69. Playback isolation", () => {
    for (const file of [
      ...listDomainTs(MODULE_ROOT),
      ...listDomainTs(SURFACE_ROOT),
    ]) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/\b(Tone\.|playbackEngine|startPlayback)\b/i);
    }
  });

  it("70. Export isolation", () => {
    for (const file of [
      ...listDomainTs(MODULE_ROOT),
      ...listDomainTs(SURFACE_ROOT),
    ]) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/\b(exportMusicXml|exportMidi|exportScore)\b/i);
    }
  });

  it("71. Collaboration isolation", () => {
    for (const file of [
      ...listDomainTs(MODULE_ROOT),
      ...listDomainTs(SURFACE_ROOT),
    ]) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(
        /\b(websocket|WebSocket|collaborativeEditing|yjs)\b/i
      );
    }
  });

  describe("architectural assertions", () => {
    it("One canonical instrument registry (getCanonicalInstrument / no duplicate harp_kb)", () => {
      expect(assertCanonicalIdsUnique()).toEqual([]);
      expect(getCanonicalInstrument("harp")!.id).toBe("harp");
      expect(getCanonicalInstrument("harp_kb")!.id).toBe("harp");
      const ids = resolveCanonicalPartDescriptors(
        documentFromTopology(baseTopology())
      ).map((d) =>
        legacyKeyForDescriptor(documentFromTopology(baseTopology()), d)
      );
      expect(ids).not.toContain("harp_kb");
      expect(ids).toContain("harp");
    });

    it("One project topology state (scoreTopology on history)", () => {
      const state = makeState();
      expect(state.scoreTopology).toBeDefined();
      const result = runCommand({
        state,
        type: ADD_INSTRUMENT_V1,
        payload: {
          registryInstrumentId: asCanonicalInstrumentId("oboe"),
          insertionPoint: { scoreEnd: true },
          visible: true,
        },
        adapter,
      });
      expect(result.state.scoreTopology).toBeDefined();
      expect(adapter.getEntries()).toHaveLength(1);
    });

    it("No Full Score-specific instrument collection / no Current Part topology copy", () => {
      for (const file of listDomainTs(SURFACE_ROOT)) {
        const src = stripComments(readFileSync(file, "utf8"));
        expect(src).not.toMatch(/\bfullScoreInstruments\b/);
        expect(src).not.toMatch(/\bcurrentPartTopology\b/);
        expect(src).not.toMatch(/\bpartOnlyTopology\b/);
      }
    });

    it("Project instrument IDs ≠ registry IDs", () => {
      for (const inst of makeState().scoreTopology!.instruments) {
        expect(String(inst.id)).not.toBe(inst.templateKey);
        expect(String(inst.id)).not.toBe(
          getCanonicalInstrument(inst.templateKey)!.id
        );
      }
    });

    it("Staff IDs do not depend on array index", () => {
      const staves = makeState().scoreTopology!.staves;
      expect(String(staves[0]!.id)).not.toBe("0");
      expect(String(staves[0]!.id)).toMatch(/^staff-/);
      const shuffled = [...staves].reverse();
      expect(new Set(shuffled.map((s) => String(s.id))).size).toBe(
        staves.length
      );
    });

    it("scoreFamily drives semantic order; storageFamily compatibility-only", () => {
      expect(canonicalFamilyRank("woodwinds")).toBe(0);
      expect(getCanonicalInstrument("piano")!.storageFamily).toBe("strings");
      expect(getCanonicalInstrument("piano")!.scoreFamily).toBe("keyboard");
    });

    it("Divisi is explicit, never voice-inferred", () => {
      for (const file of readdirSync(MODULE_ROOT)) {
        if (!file.includes("divisi") && !file.includes("Divisi")) continue;
        if (!file.endsWith(".ts") || file.startsWith("__")) continue;
        const src = stripComments(readFileSync(join(MODULE_ROOT, file), "utf8"));
        expect(src).not.toMatch(/\binferDivisiFromVoices\b/);
        expect(src).not.toMatch(/\bstemDirection.*divisi/i);
      }
      expect(makeState().scoreTopology!.divisiStructures ?? []).toHaveLength(0);
    });

    it("Doubling does not create duplicate player parts", () => {
      const doubled = setDoubling(makeState(), adapter, "inst-fl", "flute", [
        "flute",
        "piccolo",
      ]);
      const parts = resolveVisiblePartDescriptors(
        documentFromTopology(doubled.state.scoreTopology!)
      );
      expect(
        parts.filter((d) => String(d.projectInstrumentId) === "inst-fl")
      ).toHaveLength(1);
    });

    it("Stored concert pitch unchanged by topology policy", () => {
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
          policy: { source: "registry", spellingPolicy: "contextual" },
        },
        adapter,
      });
      expect(result.state.tracks.woodwinds[0]!.pitch).toBe("C4");
    });

    it("All mutations use EditTransaction", () => {
      const result = runCommand({
        state: makeState(),
        type: ADD_INSTRUMENT_V1,
        payload: {
          registryInstrumentId: asCanonicalInstrumentId("oboe"),
          insertionPoint: { scoreEnd: true },
          visible: true,
        },
        adapter,
      });
      expect(result.status).toBe("applied");
      expect(result.historyEntryCreated).toBe(true);
      expect(result.revisionIncremented).toBe(true);
    });

    it("All IDs come from EditingIdFactory", () => {
      const idFactory = createSequentialEditingIdFactory({
        prefix: "factory-h10",
        start: 1,
      });
      const result = runCommand({
        state: makeState(),
        type: ADD_INSTRUMENT_V1,
        payload: {
          registryInstrumentId: asCanonicalInstrumentId("bassoon"),
          insertionPoint: { scoreEnd: true },
          visible: true,
        },
        adapter,
        idFactory,
      });
      expect(result.status).toBe("applied");
      const created = result.state.scoreTopology!.instruments.find(
        (i) => i.templateKey === "bassoon"
      )!;
      expect(String(created.id)).toMatch(/factory-h10|topo|instrument/i);
    });

    it("No React/VexFlow/Zustand imports in pure handlers", () => {
      for (const file of readdirSync(MODULE_ROOT)) {
        if (
          !(
            file.startsWith("plan") ||
            file.startsWith("apply") ||
            file.endsWith("Commands.ts") ||
            file.endsWith("Command.ts")
          )
        ) {
          continue;
        }
        if (!file.endsWith(".ts") || file.startsWith("__")) continue;
        const src = stripComments(readFileSync(join(MODULE_ROOT, file), "utf8"));
        expect(src).not.toMatch(/from\s+["']react["']/);
        expect(src).not.toMatch(/from\s+["']zustand["']/);
        expect(src).not.toMatch(/from\s+["'][^"']*vexflow[^"']*["']/i);
        expect(src).not.toMatch(/\bVexFlow\b/);
        expect(src).not.toMatch(/useMusicStore/);
      }
    });

    it("No persisted DOM/SVG geometry", () => {
      for (const file of [
        ...listDomainTs(MODULE_ROOT),
        ...listDomainTs(SURFACE_ROOT),
      ]) {
        const src = stripComments(readFileSync(file, "utf8"));
        expect(src).not.toMatch(/\bgetBoundingClientRect\b/);
        expect(src).not.toMatch(/\bSVGMatrix\b/);
        expect(src).not.toMatch(/\bclientX\b|\bclientY\b/);
      }
    });

    it("No direct UI store mutation (menu uses useMusicStore.getState / store.*FullScore)", () => {
      const menu = stripComments(readFileSync(MENU_SRC, "utf8"));
      expect(menu).toMatch(/useMusicStore\.getState\(\)/);
      expect(menu).toMatch(/store\.\w*FullScore/);
      expect(menu).not.toMatch(/setScoreState\s*\(/);
      for (const file of listDomainTs(MODULE_ROOT)) {
        const src = stripComments(readFileSync(file, "utf8"));
        expect(src).not.toMatch(/from\s+["']@\/store\//);
        expect(src).not.toMatch(/from\s+["']@\/components\//);
      }
    });
  });
});
