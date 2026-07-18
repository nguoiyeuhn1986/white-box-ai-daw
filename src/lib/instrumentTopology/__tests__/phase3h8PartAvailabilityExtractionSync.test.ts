/**
 * Phase 3H.8 — Part availability and extraction synchronization.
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
  ADD_AUXILIARY_STAFF_V1,
  ADD_INSTRUMENT_CHANGE_V1,
  ADD_INSTRUMENT_V1,
  CREATE_DIVISI_STRUCTURE_V1,
  REMOVE_INSTRUMENT_V1,
  REORDER_INSTRUMENT_V1,
  SET_INSTRUMENT_DOUBLING_V1,
  SET_INSTRUMENT_VISIBILITY_V1,
  TOPOLOGY_COMMAND_VERSION,
  asCanonicalInstrumentId,
  createAddRemoveInstrumentRegistry,
  legacyKeyForDescriptor,
  resolveCanonicalPartDescriptors,
  resolvePartInstrumentChanges,
  resolvePartStaffTopology,
  resolveVisiblePartDescriptors,
  validatePartDescriptor,
  type ScoreTopologySnapshot,
} from "@/lib/instrumentTopology";
import { setCurrentPartPilotEditRevision } from "@/lib/editing/commandBus/currentPartPilotDiagnostics";
import { resetFullScoreTopologyRegistryForTests } from "@/lib/editing/commandBus/fullScoreTopologyAdapter";
import {
  commitAddInstrumentToStore,
  commitRemoveInstrumentToStore,
  commitSetInstrumentVisibilityToStore,
  type TopologyStoreHooks,
} from "@/lib/fullScoreTopology";

const MODULE_ROOT = join(process.cwd(), "src/lib/instrumentTopology");
const PARTS_FILES = [
  "partDescriptorTypes.ts",
  "resolvePartAvailability.ts",
  "planSetInstrumentVisibility.ts",
  "applyInstrumentVisibilityPlan.ts",
  "instrumentVisibilityCommand.ts",
];

function seedInstrument(
  id: string,
  templateKey: string,
  scoreOrder: number,
  family: InstrumentDefinition["family"],
  staffIds: string[],
  opts?: { visible?: boolean; clefs?: StaffDefinition["defaultClef"][] }
): { instrument: InstrumentDefinition; staves: StaffDefinition[] } {
  const visible = opts?.visible ?? true;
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
    supportsDivisi: family === "strings",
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
        : i === 1
          ? "bass"
          : "treble")) as StaffDefinition["defaultClef"],
    visible,
    showEmptyStaff: true,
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
  const organ = seedInstrument(
    "inst-organ",
    "organ",
    60,
    "keyboard",
    ["staff-organ-u", "staff-organ-l"],
    { visible: false, clefs: ["treble", "bass"] }
  );
  const instruments = [
    fl.instrument,
    cl.instrument,
    pno.instrument,
    hp.instrument,
    vln.instrument,
    organ.instrument,
  ];
  const staves = [
    ...fl.staves,
    ...cl.staves,
    ...pno.staves,
    ...hp.staves,
    ...vln.staves,
    ...organ.staves,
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
}) {
  const revision = asEditRevision(Number(input.state.editRevision));
  const idFactory = createSequentialEditingIdFactory({
    prefix: "topo-part",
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

describe("Phase 3H.8 part availability and extraction sync", () => {
  let adapter: EditHistoryAdapter;

  beforeEach(() => {
    adapter = createInMemoryEditHistoryAdapter();
    setCurrentPartPilotEditRevision(0);
    resetFullScoreTopologyRegistryForTests();
  });

  it("1. Added instrument appears once", () => {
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
    const oboes = after.filter((d) => d.displayName.toLowerCase().includes("oboe"));
    expect(oboes).toHaveLength(1);
    expect(after.length).toBe(before.length + 1);
  });

  it("2. Removed instrument disappears", () => {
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
    const parts = resolveVisiblePartDescriptors(
      documentFromTopology(result.state.scoreTopology!)
    );
    expect(parts.some((d) => String(d.projectInstrumentId) === "inst-cl")).toBe(
      false
    );
  });

  it("3. Hidden active part falls back", () => {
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
    expect(result.fallbackActiveInstrumentKey).toBeTruthy();
    expect(result.fallbackActiveInstrumentKey).not.toBe("flute");
    expect(hooks.activeInstrument).not.toBe("flute");
    const visible = resolveVisiblePartDescriptors(hooks.getDocument()!);
    expect(visible.some((d) => String(d.projectInstrumentId) === "inst-fl")).toBe(
      false
    );
  });

  it("4. Reordered instruments reorder picker", () => {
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
    const parts = resolveVisiblePartDescriptors(
      documentFromTopology(reordered.state.scoreTopology!)
    );
    const woodwindKeys = parts
      .map((d) =>
        legacyKeyForDescriptor(
          documentFromTopology(reordered.state.scoreTopology!),
          d
        )
      )
      .filter((k) => k === "flute" || k === "clarinet");
    expect(woodwindKeys[0]).toBe("clarinet");
    expect(woodwindKeys[1]).toBe("flute");
  });

  it("5. Piano part includes paired staves", () => {
    const doc = documentFromTopology(baseTopology());
    const piano = resolveCanonicalPartDescriptors(doc).find(
      (d) => String(d.projectInstrumentId) === "inst-pno"
    )!;
    expect(piano.staffIds.map(String).sort()).toEqual([
      "staff-pno-l",
      "staff-pno-u",
    ]);
    const topology = resolvePartStaffTopology({ document: doc, descriptor: piano });
    expect(topology.staves).toHaveLength(2);
  });

  it("6. Harp part includes paired staves", () => {
    const doc = documentFromTopology(baseTopology());
    const harp = resolveCanonicalPartDescriptors(doc).find(
      (d) => String(d.projectInstrumentId) === "inst-hp"
    )!;
    expect(harp.staffIds).toHaveLength(2);
    expect(harp.extractionPolicy).toBe("singlePlayerPart");
  });

  it("7. Auxiliary staff included", () => {
    const added = runCommand({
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
    expect(added.status).toBe("applied");
    const doc = documentFromTopology(added.state.scoreTopology!);
    const piano = resolveCanonicalPartDescriptors(doc).find(
      (d) => String(d.projectInstrumentId) === "inst-pno"
    )!;
    expect(piano.staffIds).toHaveLength(3);
    expect(
      resolveCanonicalPartDescriptors(doc).filter(
        (d) => String(d.projectInstrumentId) === "inst-pno"
      )
    ).toHaveLength(1);
  });

  it("8. Divisi staves included without duplicate part", () => {
    const created = runCommand({
      state: makeState(),
      type: CREATE_DIVISI_STRUCTURE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-vln"),
        sourceStaffId: asStaffId("staff-vln"),
        start: {
          measureId: asMeasureId("m1"),
          position: { numerator: 0, denominator: 1 },
        },
        mode: "a2",
        noteDistribution: { kind: "createEmptyDivisionStaves" },
      },
      adapter,
    });
    expect(created.status).toBe("applied");
    const doc = documentFromTopology(created.state.scoreTopology!);
    const violinParts = resolveCanonicalPartDescriptors(doc).filter(
      (d) => String(d.projectInstrumentId) === "inst-vln"
    );
    expect(violinParts).toHaveLength(1);
    expect(violinParts[0]!.includedDivisiStaffIds.length).toBeGreaterThan(0);
    expect(violinParts[0]!.extractionPolicy).toBe("combinedDivisi");
  });

  it("9. Doubling remains one player part", () => {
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
    const doc = documentFromTopology(doubled.state.scoreTopology!);
    const flutes = resolveCanonicalPartDescriptors(doc).filter(
      (d) => String(d.projectInstrumentId) === "inst-fl"
    );
    expect(flutes).toHaveLength(1);
    expect(flutes[0]!.doublingDefinitionId).toBeTruthy();
    expect(flutes[0]!.extractionPolicy).toBe("singlePlayerPart");
  });

  it("10. Instrument-change labels resolve", () => {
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
        displayText: "to Picc.",
      },
      adapter,
    });
    const doc = documentFromTopology(changed.state.scoreTopology!);
    const fl = resolveCanonicalPartDescriptors(doc).find(
      (d) => String(d.projectInstrumentId) === "inst-fl"
    )!;
    const labels = resolvePartInstrumentChanges({ document: doc, descriptor: fl });
    expect(labels).toHaveLength(1);
    expect(labels[0]!.displayLabel).toBe("to Picc.");
  });

  it("11. Organ hidden remains absent", () => {
    const visible = resolveVisiblePartDescriptors(
      documentFromTopology(baseTopology())
    );
    expect(
      visible.some((d) => String(d.projectInstrumentId) === "inst-organ")
    ).toBe(false);
    const picker = resolveProjectPartInstruments({
      activeTrack: "strings",
      activeInstrument: "violin1",
      orchestralDocument: documentFromTopology(baseTopology()),
    });
    expect(picker.some((p) => p.id === "organ")).toBe(false);
  });

  it("12. Enabled Organ appears once", () => {
    const shown = runCommand({
      state: makeState(),
      type: SET_INSTRUMENT_VISIBILITY_V1,
      payload: {
        instrumentId: asInstrumentId("inst-organ"),
        visible: true,
      },
      adapter,
    });
    expect(shown.status).toBe("applied");
    const organs = resolveVisiblePartDescriptors(
      documentFromTopology(shown.state.scoreTopology!)
    ).filter((d) => String(d.projectInstrumentId) === "inst-organ");
    expect(organs).toHaveLength(1);
  });

  it("13. harp_kb alias does not return", () => {
    const doc = documentFromTopology(baseTopology());
    const keys = resolveCanonicalPartDescriptors(doc).map((d) =>
      legacyKeyForDescriptor(doc, d)
    );
    expect(keys).not.toContain("harp_kb");
    expect(keys).toContain("harp");
  });

  it("14. Removed part leaves no stale caret/selection", () => {
    const hooks = createStoreHooks({
      document: documentFromTopology(baseTopology()),
      activeInstrument: "clarinet",
    });
    const result = commitRemoveInstrumentToStore({
      hooks,
      payload: {
        instrumentId: asInstrumentId("inst-cl"),
        contentPolicy: "requireEmpty",
        routingPolicy: "rejectUnsafe",
      },
    });
    expect(result.status).toBe("applied");
    expect(hooks.clearedUi).toBe(true);
    expect(hooks.activeInstrument).not.toBe("clarinet");
  });

  it("15. Current Part not blank after fallback", () => {
    const hooks = createStoreHooks({
      document: documentFromTopology(baseTopology()),
      activeInstrument: "flute",
    });
    commitSetInstrumentVisibilityToStore({
      hooks,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        visible: false,
      },
    });
    const partMode = resolveProjectPartInstruments({
      activeTrack: "woodwinds",
      activeInstrument: hooks.activeInstrument,
      orchestralDocument: hooks.getDocument(),
      partMode: true,
    });
    expect(partMode.length).toBeGreaterThan(0);
    expect(partMode[0]!.id).toBe(hooks.activeInstrument);
  });

  it("16. Full Score visibility sync", () => {
    const hooks = createStoreHooks({
      document: documentFromTopology(baseTopology()),
      activeInstrument: "violin1",
    });
    commitSetInstrumentVisibilityToStore({
      hooks,
      payload: {
        instrumentId: asInstrumentId("inst-organ"),
        visible: true,
      },
    });
    const doc = hooks.getDocument()!;
    const organ = doc.instruments.find((i) => String(i.id) === "inst-organ")!;
    expect(organ.visible).toBe(true);
    expect(
      doc.staves
        .filter((s) => String(s.instrumentId) === "inst-organ")
        .every((s) => s.visible)
    ).toBe(true);
    expect(
      resolveVisiblePartDescriptors(doc).some(
        (d) => String(d.projectInstrumentId) === "inst-organ"
      )
    ).toBe(true);
  });

  it("17. Descriptor serialization", () => {
    const descriptors = resolveCanonicalPartDescriptors(
      documentFromTopology(baseTopology())
    );
    const json = JSON.stringify(descriptors);
    const parsed = JSON.parse(json) as typeof descriptors;
    expect(parsed).toHaveLength(descriptors.length);
    expect(parsed[0]!.projectInstrumentId).toBe(
      descriptors[0]!.projectInstrumentId
    );
    expect(
      validatePartDescriptor({
        document: documentFromTopology(baseTopology()),
        descriptor: descriptors[0]!,
      }).ok
    ).toBe(true);
  });

  it("18. No note duplication", () => {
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
    const state = makeState({ tracks });
    const beforeIds = state.tracks.woodwinds.map((n) => n.id);
    const result = runCommand({
      state,
      type: ADD_INSTRUMENT_V1,
      payload: {
        registryInstrumentId: asCanonicalInstrumentId("bassoon"),
        insertionPoint: { scoreEnd: true },
        visible: true,
      },
      adapter,
    });
    expect(result.state.tracks.woodwinds.map((n) => n.id)).toEqual(beforeIds);
    const descriptors = resolveCanonicalPartDescriptors(
      documentFromTopology(result.state.scoreTopology!)
    );
    // Descriptors are views — no note arrays on the descriptor.
    expect(
      Object.keys(descriptors[0]!).every(
        (k) => !["notes", "tracks", "events"].includes(k)
      )
    ).toBe(true);
  });

  it("19. Save/load", () => {
    const shown = runCommand({
      state: makeState(),
      type: SET_INSTRUMENT_VISIBILITY_V1,
      payload: {
        instrumentId: asInstrumentId("inst-organ"),
        visible: true,
      },
      adapter,
    });
    const json = JSON.stringify(shown.state.scoreTopology);
    const parsed = JSON.parse(json) as ScoreTopologySnapshot;
    const descriptors = resolveCanonicalPartDescriptors(
      documentFromTopology(parsed)
    );
    expect(
      descriptors.some(
        (d) => String(d.projectInstrumentId) === "inst-organ" && d.visible
      )
    ).toBe(true);
  });

  it("20. No export generation", () => {
    for (const file of PARTS_FILES) {
      const src = readFileSync(join(MODULE_ROOT, file), "utf8");
      expect(src).not.toMatch(
        /\bPDF\b|\bMusicXML\b|exporterService|generatePartScore|jspdf|pdfkit|writeFileSync\([^)]*part/i
      );
    }
    for (const file of readdirSync(MODULE_ROOT).filter(
      (f) => f.includes("Visibility") || f.includes("PartAvailability")
    )) {
      const src = readFileSync(join(MODULE_ROOT, file), "utf8");
      expect(src).not.toMatch(/AudioContext|program change|WebMidi/i);
    }
    expect(isFullScoreSurfaceMutationAllowed(SET_INSTRUMENT_VISIBILITY_V1)).toBe(
      true
    );
    expect(
      commitAddInstrumentToStore({
        hooks: createStoreHooks({
          document: documentFromTopology(baseTopology()),
        }),
        payload: {
          registryInstrumentId: asCanonicalInstrumentId("trumpet"),
          insertionPoint: { scoreEnd: true },
          visible: true,
        },
      }).status
    ).toBe("applied");
  });
});
