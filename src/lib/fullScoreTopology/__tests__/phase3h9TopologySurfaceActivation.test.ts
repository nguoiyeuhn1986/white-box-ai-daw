/**
 * Phase 3H.9 — Full Score topology surface activation.
 *
 * History, allowlist, ViaStore dispatch, shortcut guards, persistence migration.
 * Does not add new topology domain features.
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
  FULL_SCORE_NOTE_EDIT_SURFACE_ALLOWLIST,
  FULL_SCORE_SURFACE_MUTATION_ALLOWLIST,
  FULL_SCORE_TOPOLOGY_SURFACE_ALLOWLIST,
  isFullScoreSurfaceMutationAllowed,
  setCurrentPartPilotEditRevision,
  type CommandBusHistoryState,
  type EditHistoryAdapter,
} from "@/lib/editing/commandBus";
import { assertFullScoreAllowlistMatchesSlices } from "@/lib/fullScoreMarkEditing/allowlist";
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
import {
  ADD_INSTRUMENT_V1,
  REMOVE_INSTRUMENT_V1,
  SET_INSTRUMENT_VISIBILITY_V1,
  TOPOLOGY_COMMAND_TYPES,
  TOPOLOGY_COMMAND_VERSION,
  asCanonicalInstrumentId,
  createAddRemoveInstrumentRegistry,
  resolveCanonicalPartDescriptors,
  type ScoreTopologySnapshot,
} from "@/lib/instrumentTopology";
import {
  addFullScoreInstrumentViaStore,
  isTopologyMigrationIdempotent,
  listFullScoreTopologyCommands,
  migrateOrchestralTopologyFields,
  removeFullScoreInstrumentViaStore,
  resolveFullScoreTopologyCommands,
  setFullScoreInstrumentVisibilityViaStore,
  shouldRouteFullScoreTopologyShortcut,
  type TopologyStoreHooks,
} from "@/lib/fullScoreTopology";
import { resetFullScoreTopologyRegistryForTests } from "@/lib/editing/commandBus/fullScoreTopologyAdapter";

const SURFACE_ROOT = join(process.cwd(), "src/lib/fullScoreTopology");
const MENU_SRC = join(
  process.cwd(),
  "src/components/notation/FullScoreTopologyMenuSection.tsx"
);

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
    defaultClef: "treble" as const,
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
  const vln = seedInstrument("inst-vln", "violin1", 30, "strings", [
    "staff-vln",
  ]);
  const instruments = [fl.instrument, cl.instrument, vln.instrument];
  const staves = [...fl.staves, ...cl.staves, ...vln.staves];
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
  };
}

function documentFromTopology(
  topology: ScoreTopologySnapshot
): OrchestralScoreDocument {
  return {
    schemaVersion: 1,
    id: asProjectId("phase3h9"),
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

function makeHooks(initial: {
  document: OrchestralScoreDocument;
  tracks?: Tracks;
  activeInstrument?: string;
}): TopologyStoreHooks & {
  getState: () => {
    document: OrchestralScoreDocument;
    tracks: Tracks;
    activeInstrument: string;
  };
  mutationCalls: number;
  clearedUi: boolean;
} {
  let document = initial.document;
  let tracks = initial.tracks ?? emptyTracks();
  let activeInstrument = initial.activeInstrument ?? "flute";
  let mutationCalls = 0;
  let clearedUi = false;
  return {
    get mutationCalls() {
      return mutationCalls;
    },
    get clearedUi() {
      return clearedUi;
    },
    getTracks: () => tracks,
    getScoreEvents: () => ({ ...EMPTY_SCORE_EVENTS }),
    getDocument: () => document,
    getActiveInstrument: () => activeInstrument,
    pushHistory: () => undefined,
    setScoreState: (patch) => {
      mutationCalls += 1;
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
    getState: () => ({ document, tracks, activeInstrument }),
  };
}

function runCommand(input: {
  state: CommandBusHistoryState;
  type: string;
  payload: unknown;
  adapter: EditHistoryAdapter;
}) {
  const revision = asEditRevision(Number(input.state.editRevision));
  const idFactory = createSequentialEditingIdFactory({
    prefix: "topo-h9",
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

describe("Phase 3H.9 — topology surface activation", () => {
  let adapter: EditHistoryAdapter;

  beforeEach(() => {
    adapter = createInMemoryEditHistoryAdapter();
    setCurrentPartPilotEditRevision(0);
    resetFullScoreTopologyRegistryForTests();
  });

  it("1. One history/revision per topology action", () => {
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
    expect(result.transactionResult.changeSet.structuralChange).toBe(true);
  });

  it("2. Stable IDs through Undo/Redo", () => {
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
    const oboe = added.state.scoreTopology!.instruments.find(
      (i) => i.templateKey === "oboe"
    )!;
    const staffIds = added.state
      .scoreTopology!.staves.filter(
        (s) => String(s.instrumentId) === String(oboe.id)
      )
      .map((s) => String(s.id));
    const undone = adapter.undo(added.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    const again = redone.state.scoreTopology!.instruments.find(
      (i) => i.templateKey === "oboe"
    )!;
    expect(String(again.id)).toBe(String(oboe.id));
    const againStaff = redone.state
      .scoreTopology!.staves.filter(
        (s) => String(s.instrumentId) === String(again.id)
      )
      .map((s) => String(s.id));
    expect(againStaff).toEqual(staffIds);
  });

  it("3. No duplicate instruments/staves", () => {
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
    const ids = added.state.scoreTopology!.instruments.map((i) => String(i.id));
    expect(new Set(ids).size).toBe(ids.length);
    const staffIds = added.state.scoreTopology!.staves.map((s) => String(s.id));
    expect(new Set(staffIds).size).toBe(staffIds.length);
  });

  it("4. Precise topology invalidation", () => {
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

  it("5. Page/Continuous rebuild", () => {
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
    // Full system rebuild for both page and continuous layouts.
    expect(plan.invalidateAllSystems).toBe(true);
    expect(plan.invalidateTopology).toBe(true);
  });

  it("6. Stale hitbox cleanup", () => {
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
    const plan = deriveEditInvalidationPlan({
      changeSet: removed.transactionResult.changeSet,
    });
    expect(plan.invalidateAllSystems).toBe(true);
    expect(
      removed.state.scoreTopology!.instruments.some(
        (i) => String(i.id) === "inst-cl"
      )
    ).toBe(false);
  });

  it("7. Current Part fallback after removal", () => {
    const hooks = makeHooks({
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
    expect(hooks.getState().activeInstrument).not.toBe("clarinet");
    expect(hooks.clearedUi).toBe(true);
  });

  it("8. Save/load", () => {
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
    expect(migrated.instrumentDoublings).toEqual([]);
    expect(migrated.staffClefPolicies).toEqual([]);
    expect(
      migrated.instruments.find((i) => String(i.id) === "inst-fl")!.visible
    ).toBe(false);
  });

  it("9. Migration idempotence", () => {
    const bare = documentFromTopology(baseTopology());
    delete (bare as { divisiStructures?: unknown }).divisiStructures;
    delete (bare as { instrumentDoublings?: unknown }).instrumentDoublings;
    expect(isTopologyMigrationIdempotent(bare)).toBe(true);
    const once = migrateOrchestralTopologyFields(bare);
    expect(once.divisiStructures).toEqual([]);
    expect(once.instrumentTranspositionPolicies).toEqual([]);
  });

  it("10. Exact allowlist activation", () => {
    expect(FULL_SCORE_TOPOLOGY_SURFACE_ALLOWLIST).toHaveLength(25);
    expect(TOPOLOGY_COMMAND_TYPES).toHaveLength(25);
    for (const cmd of FULL_SCORE_TOPOLOGY_SURFACE_ALLOWLIST) {
      expect(isFullScoreSurfaceMutationAllowed(cmd)).toBe(true);
    }
    const sliceCheck = assertFullScoreAllowlistMatchesSlices();
    expect(sliceCheck.ok).toBe(true);
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST).toHaveLength(sliceCheck.actual);
    expect(listFullScoreTopologyCommands().every((c) =>
      isFullScoreSurfaceMutationAllowed(c.commandType)
    )).toBe(true);
  });

  it("11. Existing commands preserved", () => {
    expect(FULL_SCORE_NOTE_EDIT_SURFACE_ALLOWLIST).toHaveLength(8);
    for (const cmd of FULL_SCORE_NOTE_EDIT_SURFACE_ALLOWLIST) {
      expect(isFullScoreSurfaceMutationAllowed(cmd)).toBe(true);
    }
    expect(isFullScoreSurfaceMutationAllowed("INSERT_MEASURE_V1")).toBe(true);
    expect(isFullScoreSurfaceMutationAllowed("CREATE_TIE_V1")).toBe(true);
  });

  it("12. Input-focus shortcut guards", () => {
    expect(
      shouldRouteFullScoreTopologyShortcut({
        action: "toggleInstrumentVisibility",
        layoutMode: "full",
        scoreEditorFocused: true,
        textOrInspectorFocused: true,
        hasInstrumentContext: true,
      })
    ).toBe(false);
    expect(
      shouldRouteFullScoreTopologyShortcut({
        action: "toggleInstrumentVisibility",
        layoutMode: "part",
        scoreEditorFocused: true,
        textOrInspectorFocused: false,
        hasInstrumentContext: true,
      })
    ).toBe(false);
    expect(
      shouldRouteFullScoreTopologyShortcut({
        action: "removeInstrument",
        layoutMode: "full",
        scoreEditorFocused: true,
        textOrInspectorFocused: false,
        hasInstrumentContext: true,
        activeInstrumentEmpty: false,
      })
    ).toBe(false);
    expect(
      shouldRouteFullScoreTopologyShortcut({
        action: "toggleInstrumentVisibility",
        layoutMode: "full",
        scoreEditorFocused: true,
        textOrInspectorFocused: false,
        hasInstrumentContext: true,
      })
    ).toBe(true);
  });

  it("13. Destructive policy required", () => {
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
    const hooks = makeHooks({
      document: documentFromTopology(baseTopology()),
      tracks,
      activeInstrument: "flute",
    });
    const blocked = removeFullScoreInstrumentViaStore(hooks, {
      instrumentId: asInstrumentId("inst-fl"),
      contentPolicy: "deleteContents",
      routingPolicy: "deleteOwnedRouting",
    });
    expect(blocked.status).toBe("rejected");
    expect(blocked.diagnostics[0]?.code).toBe(
      "TOPOLOGY_DELETE_CONFIRMATION_REQUIRED"
    );
    const confirmed = removeFullScoreInstrumentViaStore(
      hooks,
      {
        instrumentId: asInstrumentId("inst-fl"),
        contentPolicy: "deleteContents",
        routingPolicy: "deleteOwnedRouting",
      },
      { confirmDestructive: true }
    );
    expect(confirmed.status).toBe("applied");
  });

  it("14. No direct store mutation", () => {
    const applySrc = readFileSync(
      join(SURFACE_ROOT, "applyFullScoreTopologyToStore.ts"),
      "utf8"
    );
    expect(applySrc).toMatch(/runFullScoreTopologyTransaction/);
    expect(applySrc).not.toMatch(/tracks\.woodwinds\s*=/);
    const menuSrc = readFileSync(MENU_SRC, "utf8");
    expect(menuSrc).toMatch(/useMusicStore\.getState/);
    expect(menuSrc).not.toMatch(/setScoreState\(/);
    expect(menuSrc).toMatch(/store\.(add|remove|set)FullScore/);
  });

  it("15. Full Score/Current Part synchronization", () => {
    const hooks = makeHooks({
      document: documentFromTopology(baseTopology()),
      activeInstrument: "flute",
    });
    setFullScoreInstrumentVisibilityViaStore(hooks, {
      instrumentId: asInstrumentId("inst-fl"),
      visible: false,
    });
    const doc = hooks.getState().document;
    expect(doc.instruments.find((i) => String(i.id) === "inst-fl")!.visible).toBe(
      false
    );
    const descriptors = resolveCanonicalPartDescriptors(doc);
    expect(
      descriptors.find((d) => String(d.projectInstrumentId) === "inst-fl")!
        .visible
    ).toBe(false);
    expect(hooks.getState().activeInstrument).not.toBe("flute");
  });

  it("16. No note duplication", () => {
    const note = createNote({
      id: "n-vln",
      pitch: "A4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "violin1",
    });
    const tracks = emptyTracks();
    tracks.strings = [note];
    const hooks = makeHooks({
      document: documentFromTopology(baseTopology()),
      tracks,
    });
    addFullScoreInstrumentViaStore(hooks, {
      registryInstrumentId: asCanonicalInstrumentId("viola"),
      insertionPoint: { scoreEnd: true },
      visible: true,
    });
    expect(hooks.getState().tracks.strings.map((n) => n.id)).toEqual(["n-vln"]);
    expect(hooks.mutationCalls).toBe(1);
  });

  it("17. No playback/MIDI/export/AI changes", () => {
    for (const file of [
      "topologyCommandPolicy.ts",
      "topologyKeyboardPolicy.ts",
      "topologyUiCatalog.ts",
      "topologyViaStore.ts",
      "migrateOrchestralTopology.ts",
      "applyFullScoreTopologyToStore.ts",
    ]) {
      const src = readFileSync(join(SURFACE_ROOT, file), "utf8");
      expect(src).not.toMatch(
        /AudioContext|WebMidi|program change|Tone\.|openai|anthropic|jspdf|pdfkit|\bPDF\b|\bMusicXML\b/i
      );
    }
    const partMode = resolveFullScoreTopologyCommands({
      layoutMode: "part",
      scoreEditorFocused: true,
      activeInstrumentId: "inst-fl",
      activeStaffId: "staff-fl",
    });
    expect(partMode.anyEnabled).toBe(false);
  });
});
