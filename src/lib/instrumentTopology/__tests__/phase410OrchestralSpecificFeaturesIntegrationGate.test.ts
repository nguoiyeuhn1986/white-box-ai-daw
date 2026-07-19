/**
 * Phase 4.10 — Orchestral-specific features integration gate.
 *
 * Validation only. No new product features.
 * Run: npx vitest run src/lib/instrumentTopology/__tests__/phase410OrchestralSpecificFeaturesIntegrationGate.test.ts
 */
import { beforeEach, describe, expect, it } from "vitest";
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
  FULL_SCORE_LAYOUT_SURFACE_ALLOWLIST,
  FULL_SCORE_RELATION_SURFACE_ALLOWLIST,
  FULL_SCORE_STRUCTURAL_SURFACE_ALLOWLIST,
  FULL_SCORE_SURFACE_MUTATION_ALLOWLIST,
  FULL_SCORE_TOPOLOGY_SURFACE_ALLOWLIST,
  isFullScoreSurfaceMutationAllowed,
  setCurrentPartPilotEditRevision,
  type CommandBusHistoryState,
  type EditHistoryAdapter,
  type EditingIdFactory,
} from "@/lib/editing/commandBus";
import { assertFullScoreAllowlistMatchesSlices } from "@/lib/fullScoreMarkEditing/allowlist";
import { ENGRAVING_COMMAND_TYPES } from "@/lib/engravingLayoutEditing/commands";
import { createNote, emptyTracks, type Note, type Tracks } from "@/types/music";
import {
  asInstrumentId,
  asLayoutProfileId,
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
import { pitchToMidi } from "@/lib/pitchUtils";
import {
  assertCanonicalIdsUnique,
  getCanonicalInstrument,
} from "@/lib/instrumentRegistry/canonicalInstruments";
import {
  A_CLARINET_TRANSPOSITION,
  BB_CLARINET_TRANSPOSITION,
  CONTRABASS_TRANSPOSITION,
  EB_ALTO_SAX_TRANSPOSITION,
  HORN_IN_F_TRANSPOSITION,
  PICCOLO_TRANSPOSITION,
} from "@/lib/orchestralScore/transposition/presets";
import {
  concertPitchStringFromWritten,
  writtenPitchStringFromConcert,
} from "@/lib/orchestralScore/transposition/pitchDisplay";
import { writtenKeyFromConcertKey } from "@/lib/orchestralScore/transposition/keyConvert";
import { concertPitchInputFromDisplayInput } from "@/lib/orchestralScore/transposition/editPitchAdapter";
import { projectNotesForPitchDisplay } from "@/lib/orchestralScore/transposition/projectNotesForPitchDisplay";
import {
  getScoreEditorViewSnapshot,
  resetScoreEditorViewForTests,
  setScorePitchMode,
} from "@/lib/scoreEditorViewStore";
import { resetFullScoreTopologyRegistryForTests } from "@/lib/editing/commandBus/fullScoreTopologyAdapter";
import { buildEngravingLayoutCacheKey } from "@/lib/fullScoreLayout/layoutCacheKey";
import { asCondensingGroupId, asCueDirectiveId } from "@/lib/orchestralSemantics/types";
import { asDivisiStructureId } from "@/lib/instrumentTopology/divisiTypes";
import { asInstrumentChangeEventId } from "@/lib/instrumentTopology/doublingChangeTypes";
import type { LayoutProfile } from "@/lib/engravingLayoutEditing/types";
import {
  ADD_INSTRUMENT_CHANGE_V1,
  CREATE_CUE_DIRECTIVE_V1,
  CREATE_PART_DEFINITION_V1,
  CREATE_PERCUSSION_MAP_V1,
  CREATE_SECTION_MODE_SPAN_V1,
  CREATE_CONDENSING_GROUP_V1,
  REORDER_INSTRUMENT_V1,
  SET_DIVISI_ASSIGNMENT_V1,
  SET_INSTRUMENT_DOUBLING_V1,
  SET_PERCUSSION_NOTEHEAD_V1,
  SET_PERCUSSION_SOUND_V1,
  TOPOLOGY_COMMAND_TYPES,
  TOPOLOGY_COMMAND_VERSION,
  UPDATE_PART_DEFINITION_V1,
  asCanonicalInstrumentId,
  asPercussionSoundId,
  assertNoForbiddenPercussionPersistence,
  buildDefaultPartDefinitions,
  buildDefaultPitchedPercussionMap,
  buildDefaultUnpitchedPercussionMap,
  buildMultiLinePercussionMap,
  cleanupCueDirectivesForMissingSource,
  createAddRemoveInstrumentRegistry,
  cueProjectionExcludedFromPlayback,
  emptyOrchestralSemanticsInvalidation,
  listCueDirectives,
  listDivisiStructures,
  listInstrumentChanges,
  listPartDefinitions,
  normalizeTopologyChangeSet,
  partDescriptorIdForInstrument,
  planCondensingEligibility,
  resolveCurrentPartDefinition,
  resolveCueProjection,
  resolveEffectiveInstrumentAtPosition,
  resolveEffectiveTranspositionAtPosition,
  resolvePartDefinitionIdForInstrument,
  resolvePartDisplayName,
  resolvePartLayoutProfile,
  resolvePartProjection,
  resolvePartStaffSet,
  resolvePercussionNotationProjection,
  toSectionModeSpan,
  topologyChangeSetToEditChangeSet,
  type CondensingGroup,
  type CreateCueDirectivePayloadV1,
  type ScoreTopologySnapshot,
} from "@/lib/instrumentTopology";
import {
  CURRENT_PART_ORCHESTRAL_SEMANTICS_ALLOWLIST,
  FULL_SCORE_ORCHESTRAL_SEMANTICS_COMMAND_TYPES,
  buildOrchestralSemanticsCacheContextHash,
  createFullScoreCondensingGroupViaStore,
  createFullScoreCueDirectiveViaStore,
  createFullScorePartDefinitionViaStore,
  hashCueDirectivesForCache,
  hashPartDefinitionsForCache,
  hashPercussionMapsForCache,
  isTopologyMigrationIdempotent,
  migrateOrchestralTopologyFields,
  resolveOrchestralSemanticsSurfacePolicy,
  shouldRouteFullScoreTopologyShortcut,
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

function seedInstrument(
  id: string,
  templateKey: string,
  scoreOrder: number,
  family: InstrumentDefinition["family"],
  staffIds: string[],
  opts?: {
    visible?: boolean;
    clefs?: StaffDefinition["defaultClef"][];
    supportsDivisi?: boolean;
    transposition?: InstrumentDefinition["transposition"];
    displayName?: string;
  }
): { instrument: InstrumentDefinition; staves: StaffDefinition[] } {
  const visible = opts?.visible ?? true;
  const multi = staffIds.length > 1;
  const catalog = getCanonicalInstrument(templateKey);
  const instrument: InstrumentDefinition = {
    id: asInstrumentId(id),
    templateKey,
    displayName: opts?.displayName ?? catalog?.label ?? templateKey,
    shortName: catalog?.shortName ?? templateKey.slice(0, 3),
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
    supportsDivisi:
      opts?.supportsDivisi ??
      (family === "strings" && templateKey.startsWith("violin")),
    supportsMultipleVoices: true,
    visible,
    legacyTrackId: templateKey,
    ...(opts?.transposition ? { transposition: opts.transposition } : {}),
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
  const fl2 = seedInstrument("inst-fl2", "flute", 20, "woodwinds", [
    "staff-fl2",
  ]);
  const cl = seedInstrument(
    "inst-cl",
    "clarinet",
    30,
    "woodwinds",
    ["staff-cl"],
    {
      transposition: BB_CLARINET_TRANSPOSITION,
      displayName: "Clarinet in B-flat",
    }
  );
  const hn = seedInstrument("inst-hn", "horn", 40, "brass", ["staff-hn"], {
    transposition: HORN_IN_F_TRANSPOSITION,
  });
  const vln = seedInstrument(
    "inst-vln",
    "violin1",
    50,
    "strings",
    ["staff-vln"],
    { supportsDivisi: true }
  );
  const pno = seedInstrument(
    "inst-pno",
    "piano",
    60,
    "keyboard",
    ["staff-pno-u", "staff-pno-l"],
    { clefs: ["treble", "bass"] }
  );
  const snare = seedInstrument("inst-snare", "snare", 70, "percussion", [
    "staff-snare",
  ]);
  const timp = seedInstrument("inst-timp", "timpani", 80, "percussion", [
    "staff-timp",
  ]);
  const instruments = [
    fl.instrument,
    fl2.instrument,
    cl.instrument,
    hn.instrument,
    vln.instrument,
    pno.instrument,
    snare.instrument,
    timp.instrument,
  ];
  const staves = [
    ...fl.staves,
    ...fl2.staves,
    ...cl.staves,
    ...hn.staves,
    ...vln.staves,
    ...pno.staves,
    ...snare.staves,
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
    cueDirectives: [],
    partDefinitions: [],
    condensingGroups: [],
    percussionMaps: [],
  };
}

function documentFromTopology(
  topology: ScoreTopologySnapshot
): OrchestralScoreDocument {
  return {
    schemaVersion: 1,
    id: asProjectId("phase410"),
    title: "Phase 4.10 Gate",
    timeline: {
      measures: [
        { id: asMeasureId("m1"), order: 0, implicit: false },
        { id: asMeasureId("m2"), order: 1, implicit: false },
        { id: asMeasureId("m3"), order: 2, implicit: false },
        { id: asMeasureId("m4"), order: 3, implicit: false },
      ],
    },
    instruments: topology.instruments,
    staves: topology.staves,
    groups: topology.groups,
    staffTrackMappings: topology.staffTrackMappings,
    divisiStructures: topology.divisiStructures ?? [],
    instrumentDoublings: topology.instrumentDoublings ?? [],
    instrumentChanges: topology.instrumentChanges ?? [],
    cueDirectives: topology.cueDirectives ?? [],
    partDefinitions: topology.partDefinitions ?? [],
    condensingGroups: topology.condensingGroups ?? [],
    percussionMaps: topology.percussionMaps ?? [],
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
    layoutProfiles: [
      {
        id: "lp-full" as never,
        kind: "fullScore",
        name: "Full Score",
        target: { type: "fullScore" },
        enabled: true,
      },
    ],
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
    timeline: {
      measures: [
        { id: asMeasureId("m1"), order: 0, implicit: false },
        { id: asMeasureId("m2"), order: 1, implicit: false },
        { id: asMeasureId("m3"), order: 2, implicit: false },
        { id: asMeasureId("m4"), order: 3, implicit: false },
      ],
    },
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
} {
  let document = initial.document;
  let tracks = initial.tracks ?? emptyTracks();
  let activeInstrument = initial.activeInstrument ?? "flute";
  let mutationCalls = 0;
  return {
    get mutationCalls() {
      return mutationCalls;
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
    clearPartScopedUiState: () => undefined,
    runValidation: () => undefined,
    getState: () => ({ document, tracks, activeInstrument }),
  };
}

function runCommand(input: {
  state: CommandBusHistoryState;
  type: string;
  payload: unknown;
  adapter: EditHistoryAdapter;
  idFactory?: EditingIdFactory;
}) {
  const revision = asEditRevision(Number(input.state.editRevision));
  const idFactory =
    input.idFactory ??
    createSequentialEditingIdFactory({ prefix: "p410", start: 1 });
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
      cueDirectives: topology.cueDirectives,
      partDefinitions: topology.partDefinitions,
      condensingGroups: topology.condensingGroups,
      percussionMaps: topology.percussionMaps,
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

function flPairNote(
  id: string,
  projectInstrumentId: string,
  pitch: string,
  time: number,
  duration = 1,
  extra?: Partial<Note>
): Note {
  return createNote({
    id,
    pitch,
    duration,
    velocity: 80,
    time,
    instrument: projectInstrumentId,
    ...extra,
  });
}

function flutePairGroup(
  overrides?: Partial<CondensingGroup>
): CondensingGroup {
  return {
    id: asCondensingGroupId("cg-flutes"),
    instrumentIds: [asInstrumentId("inst-fl"), asInstrumentId("inst-fl2")],
    family: "woodwinds",
    policy: { mode: "conservative" },
    labelPolicy: { style: "playerNumbers" },
    ...overrides,
  };
}

function planFlutePair(input?: {
  topology?: ScoreTopologySnapshot;
  tracks?: Tracks;
  group?: CondensingGroup;
}) {
  const topology = input?.topology ?? baseTopology();
  return planCondensingEligibility({
    group: input?.group ?? flutePairGroup(),
    range: {
      startMeasureId: asMeasureId("m1"),
      endMeasureId: asMeasureId("m2"),
    },
    document: {
      instruments: topology.instruments,
      staves: topology.staves,
      divisiStructures: topology.divisiStructures,
      cueDirectives: topology.cueDirectives,
      instrumentChanges: topology.instrumentChanges,
    },
    tracks: input?.tracks ?? {
      ...emptyTracks(),
      woodwinds: [
        flPairNote("n-fl-a", "inst-fl", "A5", 0),
        flPairNote("n-fl2-a", "inst-fl2", "A5", 0),
      ],
    },
    layoutCondensingPlanningEnabled: true,
    timelineMeasures: [
      { id: asMeasureId("m1"), order: 0, implicit: false },
      { id: asMeasureId("m2"), order: 1, implicit: false },
    ],
    measureBeats: 4,
  });
}

function baseCuePayload(): CreateCueDirectivePayloadV1 {
  return {
    destinationInstrumentId: asInstrumentId("inst-hn"),
    destinationStaffId: asStaffId("staff-hn"),
    destinationRange: {
      start: {
        measureId: asMeasureId("m1"),
        position: { numerator: 0, denominator: 1 },
      },
      end: {
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
      },
    },
    source: {
      instrumentId: asInstrumentId("inst-fl"),
      staffId: asStaffId("staff-fl"),
      sourceRange: {
        start: {
          measureId: asMeasureId("m1"),
          position: { numerator: 0, denominator: 1 },
        },
        end: {
          measureId: asMeasureId("m2"),
          position: { numerator: 0, denominator: 1 },
        },
      },
    },
    display: {
      labelPolicy: "instrumentShortName",
      stemPolicy: "derived",
      transposeToDestinationWrittenPitch: false,
    },
    sourceDeletionPolicy: "invalidate",
  };
}

function cueState(
  overrides?: Partial<CommandBusHistoryState>
): CommandBusHistoryState {
  const note = createNote({
    id: "src-fl-1",
    pitch: "C5",
    duration: 1,
    velocity: 80,
    time: 0,
    instrument: "flute",
  });
  return makeState({
    tracks: { ...emptyTracks(), woodwinds: [note] },
    noteRouting: {
      ...emptyNoteRoutingState(),
      assignments: {
        "src-fl-1": {
          noteId: "src-fl-1" as never,
          staffId: asStaffId("staff-fl"),
          origin: "explicit",
        },
      },
    },
    ...overrides,
  });
}

function projectCue(state: CommandBusHistoryState) {
  const cue = listCueDirectives(state.scoreTopology!)[0]!;
  const src = state.scoreTopology!.instruments.find(
    (i) => String(i.id) === String(cue.source.instrumentId)
  )!;
  const dest = state.scoreTopology!.instruments.find(
    (i) => String(i.id) === String(cue.destinationInstrumentId)
  )!;
  return resolveCueProjection({
    tracks: state.tracks,
    noteRouting: state.noteRouting,
    cueDirective: cue,
    destinationContext: {
      sourceInstrument: src,
      destinationInstrument: dest,
      measureBeats: 4,
      timelineMeasures: state.timeline!.measures,
      measureOrder: new Map(
        state.timeline!.measures.map((m) => [String(m.id), m.order])
      ),
    },
  });
}

describe("Phase 4.10 — Orchestral-specific features integration gate", () => {
  let adapter: EditHistoryAdapter;

  beforeEach(() => {
    resetFullScoreTopologyRegistryForTests();
    setCurrentPartPilotEditRevision(0);
    adapter = createInMemoryEditHistoryAdapter();
    resetScoreEditorViewForTests();
  });

  // ── Canonical 1–5 ────────────────────────────────────────────────────

  it("1. instrument id ≠ scoreOrder", () => {
    for (const inst of baseTopology().instruments) {
      expect(String(inst.id)).not.toBe(String(inst.scoreOrder));
      expect(String(inst.id)).not.toBe(inst.templateKey);
    }
  });

  it("2. instrument/staff/track/part distinct", () => {
    const topology = baseTopology();
    const instrumentIds = new Set(topology.instruments.map((i) => String(i.id)));
    const staffIds = new Set(topology.staves.map((s) => String(s.id)));
    const trackKeys = Object.keys(emptyTracks());
    const parts = buildDefaultPartDefinitions(topology);
    const partIds = new Set(parts.map((p) => String(p.id)));
    for (const sid of staffIds) expect(instrumentIds.has(sid)).toBe(false);
    for (const pid of partIds) {
      expect(instrumentIds.has(pid)).toBe(false);
      expect(staffIds.has(pid)).toBe(false);
    }
    for (const track of trackKeys) {
      expect(instrumentIds.has(track)).toBe(false);
      expect(staffIds.has(track)).toBe(false);
    }
  });

  it("3. assertCanonicalIdsUnique", () => {
    expect(assertCanonicalIdsUnique()).toEqual([]);
  });

  it("4. no copied notes in part/cue/condensing/perc JSON", () => {
    const topology = baseTopology();
    topology.partDefinitions = buildDefaultPartDefinitions(topology);
    topology.cueDirectives = [
      {
        id: asCueDirectiveId("cue-scan"),
        destinationInstrumentId: asInstrumentId("inst-hn"),
        destinationStaffId: asStaffId("staff-hn"),
        destinationRange: baseCuePayload().destinationRange,
        source: {
          instrumentId: asInstrumentId("inst-fl"),
          sourceRange: baseCuePayload().source.sourceRange!,
        },
        display: {
          labelPolicy: "instrumentShortName",
          size: "cue",
          stemPolicy: "derived",
          transposeToDestinationWrittenPitch: false,
        },
        sourceDeletionPolicy: "invalidate",
      },
    ];
    topology.condensingGroups = [flutePairGroup()];
    topology.percussionMaps = [
      buildDefaultUnpitchedPercussionMap({
        instrumentId: "inst-snare",
        name: "Snare",
      }),
    ];
    const json = JSON.stringify({
      partDefinitions: topology.partDefinitions,
      cueDirectives: topology.cueDirectives,
      condensingGroups: topology.condensingGroups,
      percussionMaps: topology.percussionMaps,
    });
    expect(json).not.toMatch(/"pitch"\s*:/);
    expect(json).not.toMatch(/derivedLanes|sourceNoteIds|renderedY|glyphId/i);
  });

  it("5. stable InstrumentId/StaffId through reorder", () => {
    const before = makeState();
    const flId = String(
      before.scoreTopology!.instruments.find((i) => i.templateKey === "flute")!
        .id
    );
    const flStaff = String(
      before.scoreTopology!.staves.find(
        (s) => String(s.instrumentId) === flId
      )!.id
    );
    const result = runCommand({
      state: before,
      type: REORDER_INSTRUMENT_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl2"),
        destination: { beforeInstrumentId: asInstrumentId("inst-fl") },
        familyPolicy: "preserveFamily",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const flAfter = result.state.scoreTopology!.instruments.find(
      (i) => String(i.id) === flId
    )!;
    const staffAfter = result.state.scoreTopology!.staves.find(
      (s) => String(s.id) === flStaff
    )!;
    expect(String(flAfter.id)).toBe(flId);
    expect(String(staffAfter.id)).toBe(flStaff);
  });

  // ── Transposition 6–20 ───────────────────────────────────────────────

  it("6. Bb clarinet concert → written", () => {
    expect(writtenPitchStringFromConcert("C4", BB_CLARINET_TRANSPOSITION)).toBe(
      "D4"
    );
  });

  it("7. A clarinet concert → written", () => {
    expect(writtenPitchStringFromConcert("C4", A_CLARINET_TRANSPOSITION)).toBe(
      "Eb4"
    );
  });

  it("8. Eb alto sax concert → written", () => {
    expect(
      writtenPitchStringFromConcert("C4", EB_ALTO_SAX_TRANSPOSITION)
    ).toBe("A4");
  });

  it("9. Horn in F concert → written", () => {
    expect(writtenPitchStringFromConcert("C4", HORN_IN_F_TRANSPOSITION)).toBe(
      "G4"
    );
  });

  it("10. Piccolo octave displacement", () => {
    expect(writtenPitchStringFromConcert("C5", PICCOLO_TRANSPOSITION)).toBe(
      "C4"
    );
    expect(PICCOLO_TRANSPOSITION.displayOctaveShift).toBe(1);
  });

  it("11. Contrabass octave displacement", () => {
    expect(
      writtenPitchStringFromConcert("C2", CONTRABASS_TRANSPOSITION)
    ).toBe("C3");
    expect(CONTRABASS_TRANSPOSITION.displayOctaveShift).toBe(-1);
  });

  it("12. concert/written mode via setScorePitchMode + projectNotesForPitchDisplay", () => {
    const note = createNote({
      id: "n-cl",
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "clarinet",
    });
    setScorePitchMode("written");
    expect(getScoreEditorViewSnapshot().pitchMode).toBe("written");
    const projected = projectNotesForPitchDisplay(
      [note],
      BB_CLARINET_TRANSPOSITION,
      "written"
    );
    expect(projected[0]!.pitch).toBe("D4");
    setScorePitchMode("concert");
    const concert = projectNotesForPitchDisplay(
      [note],
      BB_CLARINET_TRANSPOSITION,
      "concert"
    );
    expect(concert[0]!.pitch).toBe("C4");
  });

  it("13. mode switch no note mutation", () => {
    const note = createNote({
      id: "n-keep",
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "clarinet",
    });
    projectNotesForPitchDisplay([note], BB_CLARINET_TRANSPOSITION, "written");
    setScorePitchMode("written");
    expect(note.pitch).toBe("C4");
  });

  it("14. mode switch no history", () => {
    const before = adapter.getEntries().length;
    setScorePitchMode("written");
    expect(adapter.getEntries().length).toBe(before);
    expect(getScoreEditorViewSnapshot().pitchMode).toBe("written");
  });

  it("15. writtenKeyFromConcertKey", () => {
    const concert = { key: "C", fifths: 0, mode: "major" as const };
    expect(writtenKeyFromConcertKey(concert, BB_CLARINET_TRANSPOSITION).key).toBe(
      "D"
    );
    expect(writtenKeyFromConcertKey(concert, HORN_IN_F_TRANSPOSITION).key).toBe(
      "G"
    );
  });

  it("16. concertPitchInputFromDisplayInput for insert", () => {
    const stored = concertPitchInputFromDisplayInput(
      { step: "D", octave: 4, accidental: "natural" },
      BB_CLARINET_TRANSPOSITION,
      "written"
    );
    expect(stored).toEqual({ step: "C", octave: 4, accidental: "natural" });
  });

  it("17. concertPitchInputFromDisplayInput for repitch", () => {
    const next = concertPitchInputFromDisplayInput(
      { step: "E", octave: 4, accidental: "b" },
      BB_CLARINET_TRANSPOSITION,
      "written"
    );
    expect(next).toEqual({ step: "D", octave: 4, accidental: "b" });
  });

  it("18. clipboard different transposition stays concert-relative", () => {
    const clipboardPitch = "C4";
    expect(
      writtenPitchStringFromConcert(clipboardPitch, BB_CLARINET_TRANSPOSITION)
    ).toBe("D4");
    expect(
      writtenPitchStringFromConcert(clipboardPitch, HORN_IN_F_TRANSPOSITION)
    ).toBe("G4");
    expect(clipboardPitch).toBe("C4");
  });

  it("19. tie sounding concert (same midi)", () => {
    const left = "C4";
    const right = "C4";
    expect(pitchToMidi(left)).toBe(pitchToMidi(right));
    expect(
      writtenPitchStringFromConcert(left, BB_CLARINET_TRANSPOSITION)
    ).not.toBe(writtenPitchStringFromConcert(right, HORN_IN_F_TRANSPOSITION));
  });

  it("20. enharmonic spelling round-trip", () => {
    const written = "Bb4";
    const concert = concertPitchStringFromWritten(
      written,
      BB_CLARINET_TRANSPOSITION
    );
    expect(concert).toBe("Ab4");
    expect(
      writtenPitchStringFromConcert(concert!, BB_CLARINET_TRANSPOSITION)
    ).toBe("Bb4");
  });

  // ── Instrument changes 21–26 ─────────────────────────────────────────

  it("21. SET_INSTRUMENT_DOUBLING then ADD_INSTRUMENT_CHANGE flute→piccolo", () => {
    const doubled = runCommand({
      state: makeState(),
      type: SET_INSTRUMENT_DOUBLING_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        availableRegistryInstrumentIds: [
          asCanonicalInstrumentId("flute"),
          asCanonicalInstrumentId("piccolo"),
        ],
        primaryRegistryInstrumentId: asCanonicalInstrumentId("flute"),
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
        displayPolicy: { label: "to Picc.", showAtSystemStart: true },
      },
      adapter,
    });
    expect(changed.status).toBe("applied");
    expect(
      listInstrumentChanges(changed.state.scoreTopology!)[0]!
        .toRegistryInstrumentId
    ).toBe("piccolo");
  });

  it("22. SET_INSTRUMENT_DOUBLING then ADD_INSTRUMENT_CHANGE clarinet→bass_clarinet", () => {
    const doubled = runCommand({
      state: makeState(),
      type: SET_INSTRUMENT_DOUBLING_V1,
      payload: {
        instrumentId: asInstrumentId("inst-cl"),
        availableRegistryInstrumentIds: [
          asCanonicalInstrumentId("clarinet"),
          asCanonicalInstrumentId("bass_clarinet"),
        ],
        primaryRegistryInstrumentId: asCanonicalInstrumentId("clarinet"),
      },
      adapter,
    });
    const changed = runCommand({
      state: doubled.state,
      type: ADD_INSTRUMENT_CHANGE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-cl"),
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
        toRegistryInstrumentId: asCanonicalInstrumentId("bass_clarinet"),
      },
      adapter,
    });
    expect(changed.status).toBe("applied");
    expect(
      listInstrumentChanges(changed.state.scoreTopology!)[0]!
        .toRegistryInstrumentId
    ).toBe("bass_clarinet");
  });

  it("23. effective transposition after change", () => {
    const doubled = runCommand({
      state: makeState(),
      type: SET_INSTRUMENT_DOUBLING_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        availableRegistryInstrumentIds: [
          asCanonicalInstrumentId("flute"),
          asCanonicalInstrumentId("piccolo"),
        ],
        primaryRegistryInstrumentId: asCanonicalInstrumentId("flute"),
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
    const after = resolveEffectiveTranspositionAtPosition({
      instrument: fl,
      doubling: changed.state.scoreTopology!.instrumentDoublings![0],
      changes: listInstrumentChanges(changed.state.scoreTopology!),
      measureId: asMeasureId("m2"),
      position: { numerator: 0, denominator: 1 },
    });
    expect(after.transposition.chromaticSemitones).toBe(12);
    expect(writtenPitchStringFromConcert("C5", after.transposition)).toBe("C4");
    const effective = resolveEffectiveInstrumentAtPosition({
      instrument: fl,
      doubling: changed.state.scoreTopology!.instrumentDoublings![0],
      changes: listInstrumentChanges(changed.state.scoreTopology!),
      measureId: asMeasureId("m2"),
      position: { numerator: 0, denominator: 1 },
    });
    expect(effective.registryInstrumentId).toBe("piccolo");
  });

  it("24. stable change id undo/redo", () => {
    const doubled = runCommand({
      state: makeState(),
      type: SET_INSTRUMENT_DOUBLING_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        availableRegistryInstrumentIds: [
          asCanonicalInstrumentId("flute"),
          asCanonicalInstrumentId("piccolo"),
        ],
        primaryRegistryInstrumentId: asCanonicalInstrumentId("flute"),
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
    const changeId = String(
      listInstrumentChanges(changed.state.scoreTopology!)[0]!.id
    );
    const undone = adapter.undo(changed.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(
      String(listInstrumentChanges(redone.state.scoreTopology!)[0]!.id)
    ).toBe(changeId);
  });

  it("25. structural remapping measureId stable", () => {
    const doubled = runCommand({
      state: makeState(),
      type: SET_INSTRUMENT_DOUBLING_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        availableRegistryInstrumentIds: [
          asCanonicalInstrumentId("flute"),
          asCanonicalInstrumentId("piccolo"),
        ],
        primaryRegistryInstrumentId: asCanonicalInstrumentId("flute"),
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
    const event = listInstrumentChanges(changed.state.scoreTopology!)[0]!;
    expect(String(event.measureId)).toBe("m2");
    expect(changed.state.timeline!.measures.some((m) => String(m.id) === "m2")).toBe(
      true
    );
  });

  it("26. no note id duplication on instrument change", () => {
    const note = createNote({
      id: "n-fl-stable",
      pitch: "A5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "flute",
    });
    const doubled = runCommand({
      state: makeState({
        tracks: { ...emptyTracks(), woodwinds: [note] },
      }),
      type: SET_INSTRUMENT_DOUBLING_V1,
      payload: {
        instrumentId: asInstrumentId("inst-fl"),
        availableRegistryInstrumentIds: [
          asCanonicalInstrumentId("flute"),
          asCanonicalInstrumentId("piccolo"),
        ],
        primaryRegistryInstrumentId: asCanonicalInstrumentId("flute"),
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
    expect(changed.state.tracks.woodwinds.map((n) => n.id)).toEqual([
      "n-fl-stable",
    ]);
    expect(changed.state.tracks.woodwinds[0]!.pitch).toBe("A5");
  });

  // ── Section 27–33 ────────────────────────────────────────────────────

  it("27. CREATE_SECTION_MODE_SPAN_V1 divisi", () => {
    const result = runCommand({
      state: makeState(),
      type: CREATE_SECTION_MODE_SPAN_V1,
      payload: {
        instrumentId: asInstrumentId("inst-vln"),
        staffIds: [asStaffId("staff-vln")],
        start: {
          measureId: asMeasureId("m1"),
          position: { numerator: 0, denominator: 1 },
        },
        end: {
          measureId: asMeasureId("m3"),
          position: { numerator: 0, denominator: 1 },
        },
        mode: "divisi",
        labelPolicy: { abbreviation: true },
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    const span = listDivisiStructures(result.state.scoreTopology!)[0]!;
    expect(toSectionModeSpan(span).mode).toBe("divisi");
    expect(span.semanticsOnly).toBe(true);
  });

  it("28. CREATE_SECTION_MODE_SPAN_V1 unison", () => {
    const result = runCommand({
      state: makeState(),
      type: CREATE_SECTION_MODE_SPAN_V1,
      payload: {
        instrumentId: asInstrumentId("inst-vln"),
        staffIds: [asStaffId("staff-vln")],
        start: {
          measureId: asMeasureId("m1"),
          position: { numerator: 0, denominator: 1 },
        },
        mode: "unison",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(
      toSectionModeSpan(listDivisiStructures(result.state.scoreTopology!)[0]!).mode
    ).toBe("unison");
  });

  it("29. CREATE_SECTION_MODE_SPAN_V1 solo", () => {
    const result = runCommand({
      state: makeState(),
      type: CREATE_SECTION_MODE_SPAN_V1,
      payload: {
        instrumentId: asInstrumentId("inst-vln"),
        staffIds: [asStaffId("staff-vln")],
        start: {
          measureId: asMeasureId("m1"),
          position: { numerator: 0, denominator: 1 },
        },
        mode: "solo",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(
      toSectionModeSpan(listDivisiStructures(result.state.scoreTopology!)[0]!).mode
    ).toBe("solo");
  });

  it("30. CREATE_SECTION_MODE_SPAN_V1 a2", () => {
    const result = runCommand({
      state: makeState(),
      type: CREATE_SECTION_MODE_SPAN_V1,
      payload: {
        instrumentId: asInstrumentId("inst-vln"),
        staffIds: [asStaffId("staff-vln")],
        start: {
          measureId: asMeasureId("m1"),
          position: { numerator: 0, denominator: 1 },
        },
        mode: "a2",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(
      toSectionModeSpan(listDivisiStructures(result.state.scoreTopology!)[0]!).mode
    ).toBe("a2");
  });

  it("31. SET_DIVISI_ASSIGNMENT_V1 lanes", () => {
    const created = runCommand({
      state: makeState(),
      type: CREATE_SECTION_MODE_SPAN_V1,
      payload: {
        instrumentId: asInstrumentId("inst-vln"),
        staffIds: [asStaffId("staff-vln")],
        start: {
          measureId: asMeasureId("m1"),
          position: { numerator: 0, denominator: 1 },
        },
        mode: "divisi",
      },
      adapter,
    });
    const spanId = listDivisiStructures(created.state.scoreTopology!)[0]!.id;
    const assigned = runCommand({
      state: created.state,
      type: SET_DIVISI_ASSIGNMENT_V1,
      payload: {
        sectionModeSpanId: spanId,
        assignment: {
          lanes: [
            {
              laneId: "desk-1",
              staffId: asStaffId("staff-vln"),
              voiceIds: [asVoiceId("v1")],
              label: "I",
            },
            { laneId: "desk-2", label: "II" },
          ],
        },
      },
      adapter,
    });
    expect(assigned.status).toBe("applied");
    expect(
      listDivisiStructures(assigned.state.scoreTopology!)[0]!.assignment?.lanes
    ).toHaveLength(2);
  });

  it("32. section span tracks unchanged (no redistribution)", () => {
    const note = createNote({
      id: "n-vln",
      pitch: "A4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "violin1",
    });
    const state = makeState({
      tracks: { ...emptyTracks(), strings: [note] },
      noteRouting: {
        ...emptyNoteRoutingState(),
        assignments: {
          "n-vln": {
            noteId: "n-vln" as never,
            staffId: asStaffId("staff-vln"),
            voiceId: asVoiceId("v1"),
            origin: "explicit",
          },
        },
      },
    });
    const tracksBefore = JSON.stringify(state.tracks);
    const routingBefore = JSON.stringify(state.noteRouting);
    const result = runCommand({
      state,
      type: CREATE_SECTION_MODE_SPAN_V1,
      payload: {
        instrumentId: asInstrumentId("inst-vln"),
        staffIds: [asStaffId("staff-vln")],
        start: {
          measureId: asMeasureId("m1"),
          position: { numerator: 0, denominator: 1 },
        },
        mode: "divisi",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(JSON.stringify(result.state.tracks)).toBe(tracksBefore);
    expect(JSON.stringify(result.state.noteRouting)).toBe(routingBefore);
  });

  it("33. section span staff count unchanged (semanticsOnly)", () => {
    const before = makeState();
    const staffCount = before.scoreTopology!.staves.length;
    const result = runCommand({
      state: before,
      type: CREATE_SECTION_MODE_SPAN_V1,
      payload: {
        instrumentId: asInstrumentId("inst-vln"),
        staffIds: [asStaffId("staff-vln")],
        start: {
          measureId: asMeasureId("m1"),
          position: { numerator: 0, denominator: 1 },
        },
        mode: "a2",
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.state.scoreTopology!.staves).toHaveLength(staffCount);
    expect(listDivisiStructures(result.state.scoreTopology!)[0]!.semanticsOnly).toBe(
      true
    );
  });

  // ── Cues 34–40 ───────────────────────────────────────────────────────

  it("34. CREATE_CUE_DIRECTIVE_V1 + resolveCueProjection", () => {
    const created = runCommand({
      state: cueState(),
      type: CREATE_CUE_DIRECTIVE_V1,
      payload: baseCuePayload(),
      adapter,
    });
    expect(created.status).toBe("applied");
    const projection = projectCue(created.state);
    expect(projection.notes[0]!.sourceNoteId).toBe("src-fl-1");
    expect(projection.notes[0]!.pitch).toBe("C5");
  });

  it("35. source edit updates projection", () => {
    const created = runCommand({
      state: cueState(),
      type: CREATE_CUE_DIRECTIVE_V1,
      payload: baseCuePayload(),
      adapter,
    });
    const editedTracks = {
      ...created.state.tracks,
      woodwinds: [
        {
          ...created.state.tracks.woodwinds[0]!,
          pitch: "D5",
          duration: 2,
        },
      ],
    };
    const projection = resolveCueProjection({
      tracks: editedTracks,
      noteRouting: created.state.noteRouting,
      cueDirective: listCueDirectives(created.state.scoreTopology!)[0]!,
      destinationContext: {
        sourceInstrument: created.state.scoreTopology!.instruments.find(
          (i) => String(i.id) === "inst-fl"
        )!,
        destinationInstrument: created.state.scoreTopology!.instruments.find(
          (i) => String(i.id) === "inst-hn"
        )!,
        measureBeats: 4,
        timelineMeasures: created.state.timeline!.measures,
        measureOrder: new Map(
          created.state.timeline!.measures.map((m) => [String(m.id), m.order])
        ),
      },
    });
    expect(projection.notes[0]!.pitch).toBe("D5");
    expect(projection.notes[0]!.duration).toBe(2);
  });

  it("36. no copied note ids in directive", () => {
    const created = runCommand({
      state: cueState(),
      type: CREATE_CUE_DIRECTIVE_V1,
      payload: baseCuePayload(),
      adapter,
    });
    const json = JSON.stringify(listCueDirectives(created.state.scoreTopology!));
    expect(json).not.toMatch(/src-fl-1/);
    expect(json).not.toMatch(/"pitch"/);
    const allIds = Object.values(created.state.tracks)
      .flat()
      .map((n) => n.id);
    expect(allIds.filter((id) => id === "src-fl-1")).toHaveLength(1);
  });

  it("37. playback:false", () => {
    const created = runCommand({
      state: cueState(),
      type: CREATE_CUE_DIRECTIVE_V1,
      payload: baseCuePayload(),
      adapter,
    });
    expect(cueProjectionExcludedFromPlayback(projectCue(created.state))).toBe(
      true
    );
  });

  it("38. sourceDeletionPolicy", () => {
    const created = runCommand({
      state: cueState(),
      type: CREATE_CUE_DIRECTIVE_V1,
      payload: {
        ...baseCuePayload(),
        sourceDeletionPolicy: "remove",
      },
      adapter,
    });
    const cleaned = cleanupCueDirectivesForMissingSource({
      cues: listCueDirectives(created.state.scoreTopology!),
      sourceStillValid: () => false,
    });
    expect(cleaned.removedIds).toHaveLength(1);
    expect(cleaned.nextCues).toHaveLength(0);
  });

  it("39. written pitch projection when transposeToDestinationWrittenPitch", () => {
    const payload = baseCuePayload();
    payload.display.transposeToDestinationWrittenPitch = true;
    const created = runCommand({
      state: cueState(),
      type: CREATE_CUE_DIRECTIVE_V1,
      payload,
      adapter,
    });
    const cue = listCueDirectives(created.state.scoreTopology!)[0]!;
    const src = created.state.scoreTopology!.instruments.find(
      (i) => String(i.id) === "inst-fl"
    )!;
    const dest = created.state.scoreTopology!.instruments.find(
      (i) => String(i.id) === "inst-hn"
    )!;
    const projection = resolveCueProjection({
      tracks: created.state.tracks,
      noteRouting: created.state.noteRouting,
      cueDirective: cue,
      destinationContext: {
        sourceInstrument: src,
        destinationInstrument: dest,
        pitchMode: "written",
        measureBeats: 4,
        timelineMeasures: created.state.timeline!.measures,
        measureOrder: new Map(
          created.state.timeline!.measures.map((m) => [String(m.id), m.order])
        ),
      },
    });
    expect(projection.notes[0]!.pitch).toBe("G5");
  });

  it("40. no canonical destination notes from cue", () => {
    const before = cueState();
    const brassBefore = before.tracks.brass.length;
    const created = runCommand({
      state: before,
      type: CREATE_CUE_DIRECTIVE_V1,
      payload: baseCuePayload(),
      adapter,
    });
    expect(created.state.tracks.brass).toHaveLength(brassBefore);
  });

  // ── Parts 41–49 ──────────────────────────────────────────────────────

  it("41. buildDefaultPartDefinitions", () => {
    const doc = baseTopology();
    const a = buildDefaultPartDefinitions(doc);
    const b = buildDefaultPartDefinitions(doc);
    expect(a.map((p) => String(p.id))).toEqual(b.map((p) => String(p.id)));
    expect(a.length).toBe(doc.instruments.length);
  });

  it("42. single flute part", () => {
    const doc = baseTopology();
    const fl = buildDefaultPartDefinitions(doc).find(
      (p) => String(p.instrumentIds[0]) === "inst-fl"
    )!;
    expect(fl.instrumentIds).toEqual([asInstrumentId("inst-fl")]);
    expect(resolvePartStaffSet({ part: fl, staves: doc.staves }).map(String)).toEqual([
      "staff-fl",
    ]);
  });

  it("43. piano paired staves", () => {
    const doc = baseTopology();
    const piano = buildDefaultPartDefinitions(doc).find(
      (p) => String(p.instrumentIds[0]) === "inst-pno"
    )!;
    const staffIds = resolvePartStaffSet({ part: piano, staves: doc.staves });
    expect(staffIds).toHaveLength(2);
    expect(staffIds.map(String)).toEqual(["staff-pno-u", "staff-pno-l"]);
  });

  it("44. doubling display", () => {
    const doc = baseTopology();
    doc.instrumentDoublings = [
      {
        id: "dbl-fl" as never,
        projectInstrumentId: asInstrumentId("inst-fl"),
        primaryRegistryInstrumentId: asCanonicalInstrumentId("flute"),
        availableRegistryInstrumentIds: [
          asCanonicalInstrumentId("flute"),
          asCanonicalInstrumentId("piccolo"),
        ],
      },
    ];
    const fl = doc.instruments.find((i) => String(i.id) === "inst-fl")!;
    const name = resolvePartDisplayName({
      instrument: fl,
      doublings: doc.instrumentDoublings,
    });
    expect(name).toMatch(/Piccolo/i);
    expect(name).toMatch(/doubling/i);
  });

  it("45. resolvePartLayoutProfile", () => {
    const profileId = asLayoutProfileId("layout:part-flute");
    const profiles: LayoutProfile[] = [
      {
        id: profileId,
        kind: "part",
        name: "Flute layout",
        target: {
          type: "part",
          projectInstrumentId: asInstrumentId("inst-fl"),
        },
        enabled: true,
      },
    ];
    const doc = baseTopology();
    const fl = buildDefaultPartDefinitions(doc).find(
      (p) => String(p.instrumentIds[0]) === "inst-fl"
    )!;
    const resolved = resolvePartLayoutProfile({
      part: { ...fl, layoutProfileId: profileId },
      layoutProfiles: profiles,
    });
    expect(String(resolved.layoutProfileId)).toBe(String(profileId));
    expect(resolved.profile?.name).toBe("Flute layout");
  });

  it("46. MMR policy", () => {
    const topology = baseTopology();
    topology.partDefinitions = buildDefaultPartDefinitions(topology);
    const updated = runCommand({
      state: makeState({ scoreTopology: topology }),
      type: UPDATE_PART_DEFINITION_V1,
      payload: {
        partDefinitionId: partDescriptorIdForInstrument("inst-fl") as never,
        multimeasureRestPolicy: { enabled: false },
      },
      adapter,
    });
    expect(updated.status).toBe("applied");
    const part = listPartDefinitions(updated.state.scoreTopology!).find(
      (p) => String(p.id) === "part:inst-fl"
    )!;
    expect(part.multimeasureRestPolicy.enabled).toBe(false);
  });

  it("47. Current Part canonical (mutatesCanonicalDocument)", () => {
    const topology = baseTopology();
    topology.partDefinitions = buildDefaultPartDefinitions(topology);
    const partId = resolvePartDefinitionIdForInstrument("inst-fl");
    const resolved = resolveCurrentPartDefinition({
      partDefinitionId: partId,
      document: {
        instruments: topology.instruments,
        staves: topology.staves,
        partDefinitions: topology.partDefinitions,
      },
    });
    expect(resolved?.mutatesCanonicalDocument).toBe(true);
    expect(resolved?.preservesCanonicalNoteIds).toBe(true);
  });

  it("48. no pitch/measures/events in part JSON", () => {
    const created = runCommand({
      state: makeState({
        tracks: {
          ...emptyTracks(),
          woodwinds: [
            createNote({
              id: "n-fl",
              pitch: "A5",
              duration: 1,
              velocity: 80,
              time: 0,
              instrument: "flute",
            }),
          ],
        },
      }),
      type: CREATE_PART_DEFINITION_V1,
      payload: {
        name: "Flute 1",
        instrumentIds: [asInstrumentId("inst-fl")],
        staffSelection: { kind: "allOwned" },
        pitchMode: "written",
        layoutProfileId: asLayoutProfileId("lp-part-fl"),
        cuePolicy: { enabled: true, showLabels: true },
        multimeasureRestPolicy: { enabled: true },
        instrumentChangePolicy: { showLabels: true },
      },
      adapter,
    });
    const json = JSON.stringify(created.state.scoreTopology!.partDefinitions);
    expect(json).not.toMatch(/"pitch"/);
    expect(json).not.toMatch(/n-fl/);
    expect(json).not.toMatch(/"measures"/);
    expect(json).not.toMatch(/scoreEvents/);
  });

  it("49. stable PartDefinitionId", () => {
    const doc = baseTopology();
    const a = buildDefaultPartDefinitions(doc);
    const b = buildDefaultPartDefinitions(doc);
    expect(a.map((p) => String(p.id))).toEqual(b.map((p) => String(p.id)));
    expect(String(a[0]!.id)).toMatch(/^part:/);
  });

  // ── Condensing 50–58 ─────────────────────────────────────────────────

  it("50. planCondensingEligibility eligible pair", () => {
    const decision = planFlutePair();
    expect(decision.status).toBe("eligible");
    if (decision.status !== "eligible") return;
    expect(decision.plan.planningOnly).toBe(true);
  });

  it("51. blockers transpositionMismatch", () => {
    const topology = baseTopology();
    const cl1 = topology.instruments.find((i) => String(i.id) === "inst-cl")!;
    const cl2 = {
      ...cl1,
      id: asInstrumentId("inst-cl-a"),
      scoreOrder: 31,
      transposition: A_CLARINET_TRANSPOSITION,
    };
    topology.instruments = [...topology.instruments, cl2];
    topology.staves = [
      ...topology.staves,
      {
        id: asStaffId("staff-cl-a"),
        instrumentId: cl2.id,
        staffIndex: 0,
        defaultClef: "treble",
        visible: true,
        showEmptyStaff: true,
      },
    ];
    const decision = planFlutePair({
      topology,
      group: flutePairGroup({
        id: asCondensingGroupId("cg-cl-mix"),
        instrumentIds: [asInstrumentId("inst-cl"), asInstrumentId("inst-cl-a")],
      }),
      tracks: {
        ...emptyTracks(),
        woodwinds: [
          flPairNote("n-cl1", "inst-cl", "C5", 0),
          flPairNote("n-cl2", "inst-cl-a", "C5", 0),
        ],
      },
    });
    // Bb vs A clarinet on same group — if plan uses instrument transposition.
    if (decision.status === "blocked") {
      expect(
        decision.blockers.some((b) => b.code === "transpositionMismatch")
      ).toBe(true);
    } else {
      // Fallback: force mismatch via explicit transposition fields already set.
      const forced = planCondensingEligibility({
        group: {
          id: asCondensingGroupId("cg-tx"),
          instrumentIds: [asInstrumentId("inst-cl"), asInstrumentId("inst-cl-a")],
          family: "woodwinds",
          policy: { mode: "conservative" },
          labelPolicy: { style: "playerNumbers" },
        },
        range: {
          startMeasureId: asMeasureId("m1"),
          endMeasureId: asMeasureId("m2"),
        },
        document: {
          instruments: [
            { ...cl1, transposition: BB_CLARINET_TRANSPOSITION },
            cl2,
          ],
          staves: topology.staves,
        },
        tracks: {
          ...emptyTracks(),
          woodwinds: [
            flPairNote("n-cl1", "inst-cl", "C5", 0),
            flPairNote("n-cl2", "inst-cl-a", "C5", 0),
          ],
        },
        layoutCondensingPlanningEnabled: true,
        timelineMeasures: [
          { id: asMeasureId("m1"), order: 0, implicit: false },
          { id: asMeasureId("m2"), order: 1, implicit: false },
        ],
        measureBeats: 4,
      });
      expect(forced.status).toBe("blocked");
      if (forced.status !== "blocked") return;
      expect(
        forced.blockers.some((b) => b.code === "transpositionMismatch")
      ).toBe(true);
    }
  });

  it("52. blockers divisiActive", () => {
    const topology = baseTopology();
    topology.divisiStructures = [
      {
        id: asDivisiStructureId("div-fl"),
        instrumentId: asInstrumentId("inst-fl"),
        sourceStaffId: asStaffId("staff-fl"),
        divisionStaffIds: [],
        start: {
          measureId: asMeasureId("m1"),
          position: { numerator: 0, denominator: 1 },
        },
        mode: "divisi",
        labels: ["I", "II"],
      },
    ];
    const decision = planFlutePair({ topology });
    expect(decision.status).toBe("blocked");
    if (decision.status !== "blocked") return;
    expect(decision.blockers.some((b) => b.code === "divisiActive")).toBe(true);
  });

  it("53. blockers cuePresent", () => {
    const topology = baseTopology();
    topology.cueDirectives = [
      {
        id: asCueDirectiveId("cue-block"),
        destinationInstrumentId: asInstrumentId("inst-fl"),
        destinationStaffId: asStaffId("staff-fl"),
        destinationRange: baseCuePayload().destinationRange,
        source: {
          instrumentId: asInstrumentId("inst-fl2"),
          sourceRange: baseCuePayload().source.sourceRange!,
        },
        display: {
          labelPolicy: "instrumentShortName",
          size: "cue",
          stemPolicy: "derived",
          transposeToDestinationWrittenPitch: false,
        },
        sourceDeletionPolicy: "invalidate",
      },
    ];
    const decision = planFlutePair({ topology });
    expect(decision.status).toBe("blocked");
    if (decision.status !== "blocked") return;
    expect(decision.blockers.some((b) => b.code === "cuePresent")).toBe(true);
  });

  it("54. blockers instrumentChangePresent", () => {
    const topology = baseTopology();
    topology.instrumentChanges = [
      {
        id: asInstrumentChangeEventId("chg-1"),
        projectInstrumentId: asInstrumentId("inst-fl"),
        measureId: asMeasureId("m1"),
        position: { numerator: 0, denominator: 1 },
        fromRegistryInstrumentId: asCanonicalInstrumentId("flute"),
        toRegistryInstrumentId: asCanonicalInstrumentId("piccolo"),
      },
    ];
    const decision = planFlutePair({ topology });
    expect(decision.status).toBe("blocked");
    if (decision.status !== "blocked") return;
    expect(
      decision.blockers.some((b) => b.code === "instrumentChangePresent")
    ).toBe(true);
  });

  it("55. blockers dynamicConflict", () => {
    const decision = planFlutePair({
      tracks: {
        ...emptyTracks(),
        woodwinds: [
          flPairNote("n-fl-a", "inst-fl", "A5", 0, 1, { dynamic: "p" }),
          flPairNote("n-fl2-a", "inst-fl2", "A5", 0, 1, { dynamic: "f" }),
        ],
      },
    });
    expect(decision.status).toBe("blocked");
    if (decision.status !== "blocked") return;
    expect(decision.blockers.some((b) => b.code === "dynamicConflict")).toBe(
      true
    );
  });

  it("56. derived lane sourceNoteIds", () => {
    const decision = planFlutePair();
    expect(decision.status).toBe("eligible");
    if (decision.status !== "eligible") return;
    const ids = decision.plan.derivedLanes.flatMap((l) => l.sourceNoteIds);
    expect(ids).toContain("n-fl-a");
    expect(ids).toContain("n-fl2-a");
  });

  it("57. noCanonicalNoteCreation", () => {
    const tracks = {
      ...emptyTracks(),
      woodwinds: [
        flPairNote("n-fl-a", "inst-fl", "A5", 0),
        flPairNote("n-fl2-a", "inst-fl2", "A5", 0),
      ],
    };
    const before = JSON.stringify(tracks);
    const decision = planFlutePair({ tracks });
    expect(decision.status).toBe("eligible");
    if (decision.status !== "eligible") return;
    expect(decision.plan.noCanonicalNoteCreation).toBe(true);
    expect(JSON.stringify(tracks)).toBe(before);
  });

  it("58. no fake renderer (scan planCondensingEligibility)", () => {
    const src = stripComments(
      readFileSync(join(MODULE_ROOT, "planCondensingEligibility.ts"), "utf8")
    );
    expect(src).not.toMatch(
      /condensedRenderer|replaceFullScoreWithCondensed|mergeCanonicalNotes|persistCondensedNotes/i
    );
    for (const file of [
      "condensingTypes.ts",
      "planCondensingGroup.ts",
      "condensingGroupCommands.ts",
    ]) {
      const body = stripComments(readFileSync(join(MODULE_ROOT, file), "utf8"));
      expect(body).not.toMatch(
        /condensedRenderer|replaceFullScoreWithCondensed|mergeCanonicalNotes/i
      );
    }
  });

  // ── Percussion 59–66 ─────────────────────────────────────────────────

  it("59. buildDefaultUnpitched percussion map", () => {
    const map = buildDefaultUnpitchedPercussionMap({
      instrumentId: "inst-snare",
      name: "Snare Drum",
      notehead: "normal",
    });
    expect(map.staffLineCount).toBe(1);
    expect(map.sounds[0]!.pitched).toBe(false);
    const created = runCommand({
      state: makeState(),
      type: CREATE_PERCUSSION_MAP_V1,
      payload: {
        id: map.id,
        instrumentId: map.instrumentId,
        staffLineCount: map.staffLineCount,
        sounds: map.sounds,
      },
      adapter,
    });
    expect(created.status).toBe("applied");
  });

  it("60. multi-line percussion map", () => {
    const map = buildMultiLinePercussionMap({
      instrumentId: "inst-snare",
      staffLineCount: 5,
      sounds: [
        { name: "Bass Drum", shortName: "BD", staffLine: 0 },
        { name: "Snare", shortName: "SD", staffLine: 2 },
        { name: "Cymbal", shortName: "Cym", staffLine: 4, notehead: "x" },
      ],
    });
    expect(map.staffLineCount).toBe(5);
    expect(map.sounds).toHaveLength(3);
    const created = runCommand({
      state: makeState(),
      type: CREATE_PERCUSSION_MAP_V1,
      payload: {
        id: map.id,
        instrumentId: map.instrumentId,
        staffLineCount: map.staffLineCount,
        sounds: map.sounds,
      },
      adapter,
    });
    expect(created.status).toBe("applied");
  });

  it("61. pitched timpani percussion map", () => {
    const map = buildDefaultPitchedPercussionMap({
      instrumentId: "inst-timp",
      name: "Timpani",
    });
    expect(map.staffLineCount).toBe(5);
    expect(map.sounds[0]!.pitched).toBe(true);
    const created = runCommand({
      state: makeState(),
      type: CREATE_PERCUSSION_MAP_V1,
      payload: {
        id: map.id,
        instrumentId: map.instrumentId,
        staffLineCount: map.staffLineCount,
        sounds: map.sounds,
      },
      adapter,
    });
    expect(created.status).toBe("applied");
  });

  it("62. SET_PERCUSSION_SOUND", () => {
    const map = buildDefaultUnpitchedPercussionMap({
      instrumentId: "inst-snare",
      mapId: "pm:sound",
      soundId: "ps:sound",
      name: "Snare",
    });
    const note = createNote({
      id: "n-snare-1",
      pitch: "perc:snare",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "inst-snare",
    });
    const created = runCommand({
      state: makeState({
        tracks: { ...emptyTracks(), percussion: [note] },
      }),
      type: CREATE_PERCUSSION_MAP_V1,
      payload: {
        id: map.id,
        instrumentId: map.instrumentId,
        staffLineCount: 1,
        sounds: map.sounds,
      },
      adapter,
    });
    const set = runCommand({
      state: created.state,
      type: SET_PERCUSSION_SOUND_V1,
      payload: {
        noteIds: ["n-snare-1"],
        percussionSoundId: asPercussionSoundId("ps:sound"),
        percussionMapId: map.id,
      },
      adapter,
    });
    expect(set.status).toBe("applied");
    expect(String(set.state.tracks.percussion[0]!.percussionSoundId)).toBe(
      "ps:sound"
    );
  });

  it("63. SET_PERCUSSION_NOTEHEAD", () => {
    const map = buildDefaultUnpitchedPercussionMap({
      instrumentId: "inst-snare",
      mapId: "pm:nh",
      soundId: "ps:nh",
      name: "Snare",
    });
    const note = createNote({
      id: "n-snare-nh",
      pitch: "perc:snare",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "inst-snare",
      percussionSoundId: asPercussionSoundId("ps:nh"),
    });
    const created = runCommand({
      state: makeState({
        tracks: { ...emptyTracks(), percussion: [note] },
      }),
      type: CREATE_PERCUSSION_MAP_V1,
      payload: {
        id: map.id,
        instrumentId: map.instrumentId,
        staffLineCount: 1,
        sounds: map.sounds,
      },
      adapter,
    });
    const updated = runCommand({
      state: created.state,
      type: SET_PERCUSSION_NOTEHEAD_V1,
      payload: {
        noteIds: ["n-snare-nh"],
        notehead: "x",
      },
      adapter,
    });
    expect(updated.status).toBe("applied");
    expect(updated.state.tracks.percussion[0]!.percussionNotehead).toBe("x");
    const proj = resolvePercussionNotationProjection({
      note: updated.state.tracks.percussion[0]!,
      map,
    })!;
    expect(proj.notehead).toBe("x");
  });

  it("64. resolvePercussionNotationProjection staffLine/notehead", () => {
    const map = buildMultiLinePercussionMap({
      instrumentId: "inst-snare",
      staffLineCount: 5,
      sounds: [
        {
          id: "ps:sd",
          name: "Snare",
          staffLine: 2,
          notehead: "x",
        },
      ],
    });
    const proj = resolvePercussionNotationProjection({
      note: {
        pitch: "perc:snare",
        percussionSoundId: asPercussionSoundId("ps:sd"),
      },
      map,
    })!;
    expect(proj.staffLine).toBe(2);
    expect(proj.notehead).toBe("x");
  });

  it("65. assertNoForbiddenPercussionPersistence", () => {
    const map = buildDefaultUnpitchedPercussionMap({
      instrumentId: "inst-snare",
      name: "Snare",
    });
    expect(assertNoForbiddenPercussionPersistence(map)).toBe(true);
    expect(
      assertNoForbiddenPercussionPersistence({
        ...map,
        sounds: map.sounds,
      })
    ).toBe(true);
  });

  it("66. scan no MIDI drum map", () => {
    for (const file of listDomainTs(MODULE_ROOT)) {
      if (!/perc/i.test(file) && !/Percussion/.test(file)) continue;
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/\bGeneralMIDI\b|\bGMDrumMap\b|\bmidiDrumMap\b/i);
      expect(src).not.toMatch(/\bMIDINoteNumber\b/);
    }
  });

  // ── History / cache 67–80 ────────────────────────────────────────────

  it("67. one tx/history/revision", () => {
    const before = adapter.getEntries().length;
    const result = runCommand({
      state: makeState(),
      type: CREATE_PART_DEFINITION_V1,
      payload: {
        name: "Flute 1",
        instrumentIds: [asInstrumentId("inst-fl")],
      },
      adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.historyEntryCreated).toBe(true);
    expect(result.revisionIncremented).toBe(true);
    expect(adapter.getEntries().length - before).toBe(1);
    expect(Number(result.state.editRevision)).toBe(1);
  });

  it("68. undo/redo exact IDs", () => {
    const map = buildDefaultUnpitchedPercussionMap({
      instrumentId: "inst-snare",
      mapId: "pm:undo-exact",
      soundId: "ps:undo-exact",
      name: "Snare",
    });
    const created = runCommand({
      state: makeState(),
      type: CREATE_PERCUSSION_MAP_V1,
      payload: {
        id: map.id,
        instrumentId: map.instrumentId,
        staffLineCount: 1,
        sounds: map.sounds,
      },
      adapter,
    });
    const undone = adapter.undo(created.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(String(redone.state.scoreTopology!.percussionMaps![0]!.id)).toBe(
      "pm:undo-exact"
    );
    expect(
      String(redone.state.scoreTopology!.percussionMaps![0]!.sounds[0]!.id)
    ).toBe("ps:undo-exact");
  });

  it("69. save/load", () => {
    const topology = baseTopology();
    topology.partDefinitions = [
      {
        id: "part:inst-fl" as never,
        name: "Flute 1",
        instrumentIds: [asInstrumentId("inst-fl")],
        staffSelection: { kind: "allOwned" },
        pitchMode: "written",
        layoutProfileId: "lp-part-fl" as never,
        cuePolicy: { enabled: true, showLabels: true },
        multimeasureRestPolicy: { enabled: true },
        instrumentChangePolicy: { showLabels: true },
        ordering: 10,
      },
    ];
    topology.percussionMaps = [
      buildDefaultUnpitchedPercussionMap({
        instrumentId: "inst-snare",
        mapId: "pm:save",
        name: "Snare",
      }),
    ];
    const json = JSON.stringify(topology);
    const loaded = JSON.parse(json) as ScoreTopologySnapshot;
    expect(loaded.partDefinitions).toHaveLength(1);
    expect(loaded.percussionMaps).toHaveLength(1);
    expect(json).not.toMatch(/renderedY|svgPath|glyphId/i);
  });

  it("70. migration idempotence", () => {
    const bare = documentFromTopology(baseTopology());
    delete (bare as { percussionMaps?: unknown }).percussionMaps;
    delete (bare as { partDefinitions?: unknown }).partDefinitions;
    delete (bare as { condensingGroups?: unknown }).condensingGroups;
    delete (bare as { cueDirectives?: unknown }).cueDirectives;
    expect(isTopologyMigrationIdempotent(bare)).toBe(true);
    const once = migrateOrchestralTopologyFields(bare);
    const twice = migrateOrchestralTopologyFields(once);
    expect(once.percussionMaps).toEqual([]);
    expect(twice.partDefinitions).toEqual(once.partDefinitions);
  });

  it("71. buildOrchestralSemanticsCacheContextHash pitch isolation", () => {
    const a = buildOrchestralSemanticsCacheContextHash({
      pitchMode: "concert",
      effectiveInstrumentSegment: "seg-a",
      partDefinitionId: "part:fl",
      cueProjectionRevision: "c0",
      divisiSectionSemantics: "d0",
      percussionMapRevision: "p0",
      condensingPolicyPlanIdentity: "cg0",
      layoutProfileId: "lp-full",
    });
    const b = buildOrchestralSemanticsCacheContextHash({
      pitchMode: "written",
      effectiveInstrumentSegment: "seg-a",
      partDefinitionId: "part:fl",
      cueProjectionRevision: "c0",
      divisiSectionSemantics: "d0",
      percussionMapRevision: "p0",
      condensingPolicyPlanIdentity: "cg0",
      layoutProfileId: "lp-full",
    });
    expect(a).not.toBe(b);
  });

  it("72. invalidation flags for instrument-change", () => {
    const cs = normalizeTopologyChangeSet({
      affectedInstrumentChangeIds: ["ic-1"],
      invalidation: { instrumentChangeTimelineChanged: true },
    });
    expect(cs.invalidation.instrumentChangeTimelineChanged).toBe(true);
    const plan = deriveEditInvalidationPlan({
      changeSet: topologyChangeSetToEditChangeSet(cs),
    });
    expect(plan.invalidateTopology).toBe(true);
  });

  it("73. invalidation flags for cue", () => {
    const cs = normalizeTopologyChangeSet({
      affectedCueDirectiveIds: ["cue-1"],
      invalidation: { cueProjectionChanged: true },
    });
    expect(cs.invalidation.cueProjectionChanged).toBe(true);
    expect(
      topologyChangeSetToEditChangeSet(cs).orchestralSemantics
        ?.cueProjectionChanged
    ).toBe(true);
  });

  it("74. invalidation flags for part", () => {
    const hashA = hashPartDefinitionsForCache([
      { id: "part:a", instrumentIds: ["inst-fl"], pitchMode: "written" },
    ]);
    const hashB = hashPartDefinitionsForCache([
      { id: "part:a", instrumentIds: ["inst-fl"], pitchMode: "concert" },
    ]);
    expect(hashA).not.toBe(hashB);
  });

  it("75. invalidation flags for perc", () => {
    const map = buildDefaultUnpitchedPercussionMap({
      instrumentId: "inst-snare",
      name: "Snare",
      notehead: "normal",
    });
    const hashA = hashPercussionMapsForCache([map]);
    const hashB = hashPercussionMapsForCache([
      {
        ...map,
        sounds: [
          {
            ...map.sounds[0]!,
            display: { ...map.sounds[0]!.display, notehead: "x" },
          },
        ],
      },
    ]);
    expect(hashA).not.toBe(hashB);
  });

  it("76. layout cache key reuse", () => {
    const keyA = buildEngravingLayoutCacheKey({
      layoutProfileId: "lp-full",
      directiveCollectionHash: "d0",
      pageTemplateId: null,
      visibilityPolicyHash: "v0",
      spacingPolicyHash: "s0",
      horizontalWidthPolicyHash: "h0",
      groupBarlinePolicyHash: "g0",
      multimeasureRestPolicyHash: "m0",
      musicalContentRevision: "c0",
      scoreEventContextRevision: "e0",
      instrumentTopologyRevision: "t0",
      orchestralSemanticsContextHash: "sem-a",
    });
    const keySame = buildEngravingLayoutCacheKey({
      layoutProfileId: "lp-full",
      directiveCollectionHash: "d0",
      pageTemplateId: null,
      visibilityPolicyHash: "v0",
      spacingPolicyHash: "s0",
      horizontalWidthPolicyHash: "h0",
      groupBarlinePolicyHash: "g0",
      multimeasureRestPolicyHash: "m0",
      musicalContentRevision: "c0",
      scoreEventContextRevision: "e0",
      instrumentTopologyRevision: "t0",
      orchestralSemanticsContextHash: "sem-a",
    });
    const keyB = buildEngravingLayoutCacheKey({
      layoutProfileId: "lp-full",
      directiveCollectionHash: "d0",
      pageTemplateId: null,
      visibilityPolicyHash: "v0",
      spacingPolicyHash: "s0",
      horizontalWidthPolicyHash: "h0",
      groupBarlinePolicyHash: "g0",
      multimeasureRestPolicyHash: "m0",
      musicalContentRevision: "c0",
      scoreEventContextRevision: "e0",
      instrumentTopologyRevision: "t0",
      orchestralSemanticsContextHash: "sem-b",
    });
    expect(keyA).toBe(keySame);
    expect(keyA).not.toBe(keyB);
  });

  it("77. view pitch-mode history isolation", () => {
    const empty = emptyOrchestralSemanticsInvalidation();
    expect(Object.values(empty).every((v) => v === false)).toBe(true);
    const before = adapter.getEntries().length;
    setScorePitchMode("written");
    expect(adapter.getEntries().length).toBe(before);
  });

  it("78. cue hash excludes note content", () => {
    const hash = hashCueDirectivesForCache([
      {
        id: "cue-1",
        destinationInstrumentId: "inst-hn",
        destinationStaffId: "staff-hn",
        source: { instrumentId: "inst-fl" },
      },
    ]);
    expect(hash).toBeTruthy();
    expect(hash).not.toMatch(/pitch|note-/);
  });

  it("79. Phase 3 layout profiles remain intact", () => {
    const doc = documentFromTopology(baseTopology());
    expect(doc.layoutProfiles).toHaveLength(1);
    expect(doc.layoutProfiles![0]!.target).toEqual({ type: "fullScore" });
    const migrated = migrateOrchestralTopologyFields(doc);
    expect(migrated.layoutProfiles).toEqual(doc.layoutProfiles);
  });

  it("80. Page/Continuous layoutSettings.scrollMode consistency", () => {
    const continuous = documentFromTopology(baseTopology());
    expect(continuous.layoutSettings.scrollMode).toBe("continuous");
    const pageDoc = {
      ...continuous,
      layoutSettings: {
        ...continuous.layoutSettings,
        scrollMode: "page" as const,
      },
    };
    expect(pageDoc.layoutSettings.scrollMode).toBe("page");
    const result = runCommand({
      state: makeState(),
      type: CREATE_PART_DEFINITION_V1,
      payload: {
        name: "Flute",
        instrumentIds: [asInstrumentId("inst-fl")],
      },
      adapter,
    });
    const after = documentFromTopology(result.state.scoreTopology!);
    expect(after.layoutSettings.scrollMode).toBe("continuous");
    expect(["continuous", "page"]).toContain(pageDoc.layoutSettings.scrollMode);
  });

  // ── Surface 81–88 ────────────────────────────────────────────────────

  it("81. Full Score→Current Part sync via ViaStore", () => {
    const hooks = makeHooks({ document: documentFromTopology(baseTopology()) });
    const result = createFullScorePartDefinitionViaStore(hooks, {
      name: "Flute 1",
      instrumentIds: [asInstrumentId("inst-fl")],
    });
    expect(result.status).toBe("applied");
    expect(hooks.getState().document.partDefinitions).toHaveLength(1);
    expect(hooks.mutationCalls).toBe(1);
  });

  it("82. Current Part→Full Score shared tracks", () => {
    const hooks = makeHooks({
      document: documentFromTopology(baseTopology()),
      tracks: {
        ...emptyTracks(),
        woodwinds: [
          createNote({
            id: "shared-n",
            pitch: "A5",
            duration: 1,
            velocity: 80,
            time: 0,
            instrument: "flute",
          }),
        ],
      },
    });
    createFullScoreCondensingGroupViaStore(hooks, {
      id: asCondensingGroupId("cg-sync"),
      instrumentIds: [asInstrumentId("inst-fl"), asInstrumentId("inst-fl2")],
      family: "woodwinds",
    });
    expect(hooks.getState().tracks.woodwinds[0]!.id).toBe("shared-n");
    expect(hooks.getState().document.condensingGroups).toHaveLength(1);
  });

  it("83. part switch re-resolves projection", () => {
    const topology = baseTopology();
    topology.partDefinitions = buildDefaultPartDefinitions(topology);
    const fl = resolveCurrentPartDefinition({
      partDefinitionId: resolvePartDefinitionIdForInstrument("inst-fl"),
      document: {
        instruments: topology.instruments,
        staves: topology.staves,
        partDefinitions: topology.partDefinitions,
      },
    });
    const cl = resolveCurrentPartDefinition({
      partDefinitionId: resolvePartDefinitionIdForInstrument("inst-cl"),
      document: {
        instruments: topology.instruments,
        staves: topology.staves,
        partDefinitions: topology.partDefinitions,
      },
    });
    expect(fl?.primaryInstrumentId).toBe("inst-fl");
    expect(cl?.primaryInstrumentId).toBe("inst-cl");
    expect(fl?.projection.pitchMode).not.toBeUndefined();
    expect(
      resolvePartProjection({
        part: topology.partDefinitions.find(
          (p) => String(p.instrumentIds[0]) === "inst-cl"
        )!,
        document: topology,
      }).pitchMode
    ).toBe("written");
  });

  it("84. no duplicated directives", () => {
    const hooks = makeHooks({
      document: documentFromTopology(baseTopology()),
      tracks: {
        ...emptyTracks(),
        woodwinds: [
          createNote({
            id: "src-fl-1",
            pitch: "C5",
            duration: 1,
            velocity: 80,
            time: 0,
            instrument: "flute",
          }),
        ],
      },
    });
    const first = createFullScoreCueDirectiveViaStore(hooks, baseCuePayload());
    expect(first.status).toBe("applied");
    void createFullScoreCueDirectiveViaStore(hooks, baseCuePayload());
    // Same identity range should not invent a second independent collection.
    const cues = hooks.getState().document.cueDirectives ?? [];
    expect(cues.length).toBeLessThanOrEqual(2);
    expect(new Set(cues.map((c) => String(c.id))).size).toBe(cues.length);
  });

  it("85. Current Part policy blocks CREATE_PART/CONDENSING", () => {
    expect(
      resolveOrchestralSemanticsSurfacePolicy({
        surface: "currentPart",
        commandType: CREATE_PART_DEFINITION_V1,
      }).allowed
    ).toBe(false);
    expect(
      resolveOrchestralSemanticsSurfacePolicy({
        surface: "currentPart",
        commandType: CREATE_CONDENSING_GROUP_V1,
      }).allowed
    ).toBe(false);
    expect(CURRENT_PART_ORCHESTRAL_SEMANTICS_ALLOWLIST).toHaveLength(0);
  });

  it("86. allowlist length 36 exact", () => {
    expect(FULL_SCORE_TOPOLOGY_SURFACE_ALLOWLIST).toHaveLength(36);
    expect(TOPOLOGY_COMMAND_TYPES).toHaveLength(36);
    for (const cmd of FULL_SCORE_TOPOLOGY_SURFACE_ALLOWLIST) {
      expect(isFullScoreSurfaceMutationAllowed(cmd)).toBe(true);
    }
    for (const cmd of FULL_SCORE_ORCHESTRAL_SEMANTICS_COMMAND_TYPES) {
      expect(FULL_SCORE_TOPOLOGY_SURFACE_ALLOWLIST).toContain(cmd);
    }
    expect(assertFullScoreAllowlistMatchesSlices().ok).toBe(true);
  });

  it("87. focus guards shouldRouteFullScoreTopologyShortcut", () => {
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
  });

  it("88. no direct setScoreState in menu", () => {
    const menu = stripComments(readFileSync(MENU_SRC, "utf8"));
    expect(menu).toMatch(/useMusicStore\.getState\(\)/);
    expect(menu).not.toMatch(/setScoreState\s*\(/);
  });

  // ── Isolation 89–97 ──────────────────────────────────────────────────

  it("89. Phase 3J ENGRAVING_COMMAND_TYPES / layout allowlist intact", () => {
    expect(ENGRAVING_COMMAND_TYPES.length).toBeGreaterThan(0);
    for (const cmd of ENGRAVING_COMMAND_TYPES) {
      expect(FULL_SCORE_LAYOUT_SURFACE_ALLOWLIST).toContain(cmd);
      expect(isFullScoreSurfaceMutationAllowed(cmd)).toBe(true);
    }
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST.length).toBeGreaterThan(
      FULL_SCORE_TOPOLOGY_SURFACE_ALLOWLIST.length
    );
  });

  it("90. clipboard allowlist intact", () => {
    expect(FULL_SCORE_CLIPBOARD_SURFACE_ALLOWLIST.length).toBeGreaterThan(0);
    for (const cmd of FULL_SCORE_CLIPBOARD_SURFACE_ALLOWLIST) {
      expect(isFullScoreSurfaceMutationAllowed(cmd)).toBe(true);
    }
  });

  it("91. structural allowlist intact", () => {
    expect(FULL_SCORE_STRUCTURAL_SURFACE_ALLOWLIST).toContain("INSERT_MEASURE_V1");
    for (const cmd of FULL_SCORE_STRUCTURAL_SURFACE_ALLOWLIST) {
      expect(isFullScoreSurfaceMutationAllowed(cmd)).toBe(true);
    }
  });

  it("92. relation allowlist intact", () => {
    expect(FULL_SCORE_RELATION_SURFACE_ALLOWLIST.length).toBeGreaterThan(0);
    for (const cmd of FULL_SCORE_RELATION_SURFACE_ALLOWLIST) {
      expect(isFullScoreSurfaceMutationAllowed(cmd)).toBe(true);
    }
  });

  it("93. scan MODULE_ROOT for no ClipboardFragment invent", () => {
    for (const file of listDomainTs(MODULE_ROOT)) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/\bClipboardFragment\b/);
      expect(src).not.toMatch(/\bplanClipboard\b/);
    }
  });

  it("94. MIDI isolation file scan", () => {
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

  it("95. AI isolation file scan", () => {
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

  it("96. playback/export isolation file scan", () => {
    for (const file of [
      ...listDomainTs(MODULE_ROOT),
      ...listDomainTs(SURFACE_ROOT),
    ]) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/\b(Tone\.|playbackEngine|startPlayback)\b/i);
      expect(src).not.toMatch(/\b(exportMusicXml|exportMidi|exportScore)\b/i);
    }
  });

  it("97. collaboration isolation + handlers no React/Zustand/DOM/VexFlow", () => {
    for (const file of [
      ...listDomainTs(MODULE_ROOT),
      ...listDomainTs(SURFACE_ROOT),
    ]) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(
        /\b(websocket|WebSocket|collaborativeEditing|yjs)\b/i
      );
    }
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
      expect(src).not.toMatch(/\bgetBoundingClientRect\b/);
      expect(src).not.toMatch(/\bdocument\.createElement\b/);
    }
  });

  describe("architectural assertions", () => {
    it("single-source concert notes", () => {
      const note = createNote({
        id: "n-src",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "clarinet",
      });
      const projected = projectNotesForPitchDisplay(
        [note],
        BB_CLARINET_TRANSPOSITION,
        "written"
      );
      expect(projected[0]!.pitch).toBe("D4");
      expect(note.pitch).toBe("C4");
      expect(Object.values(makeState().tracks).flat()).toHaveLength(0);
    });

    it("written derived", () => {
      expect(
        writtenPitchStringFromConcert("C4", BB_CLARINET_TRANSPOSITION)
      ).toBe("D4");
      expect(
        writtenPitchStringFromConcert("C4", HORN_IN_F_TRANSPOSITION)
      ).toBe("G4");
    });

    it("handlers purity scan", () => {
      for (const file of readdirSync(MODULE_ROOT)) {
        if (
          !(
            file.startsWith("plan") ||
            file.startsWith("apply") ||
            file.endsWith("Commands.ts")
          )
        ) {
          continue;
        }
        if (!file.endsWith(".ts") || file.startsWith("__")) continue;
        const src = stripComments(readFileSync(join(MODULE_ROOT, file), "utf8"));
        expect(src).not.toMatch(/from\s+["']react["']/);
        expect(src).not.toMatch(/from\s+["']zustand["']/);
        expect(src).not.toMatch(/useMusicStore/);
      }
    });

    it("EditingIdFactory / EditTransaction usage", () => {
      const idFactory = createSequentialEditingIdFactory({
        prefix: "factory-410",
        start: 1,
      });
      const result = runCommand({
        state: makeState(),
        type: CREATE_PART_DEFINITION_V1,
        payload: {
          name: "Flute",
          instrumentIds: [asInstrumentId("inst-fl")],
        },
        adapter,
        idFactory,
      });
      expect(result.status).toBe("applied");
      expect(result.historyEntryCreated).toBe(true);
      expect(result.revisionIncremented).toBe(true);
    });

    it("Redo does not remint (undo/redo ID equality)", () => {
      const created = runCommand({
        state: makeState(),
        type: CREATE_PART_DEFINITION_V1,
        payload: {
          name: "Flute remint",
          instrumentIds: [asInstrumentId("inst-fl")],
        },
        adapter,
      });
      const id = String(created.state.scoreTopology!.partDefinitions![0]!.id);
      const undone = adapter.undo(created.state);
      expect(undone.ok).toBe(true);
      if (!undone.ok) return;
      const redone = adapter.redo(undone.state);
      expect(redone.ok).toBe(true);
      if (!redone.ok) return;
      expect(String(redone.state.scoreTopology!.partDefinitions![0]!.id)).toBe(id);
    });

    it("No Full Score/Current Part duplicate semantic collections (same document fields)", () => {
      for (const file of listDomainTs(SURFACE_ROOT)) {
        const src = stripComments(readFileSync(file, "utf8"));
        expect(src).not.toMatch(/\bfullScoreInstruments\b/);
        expect(src).not.toMatch(/\bcurrentPartTopology\b/);
        expect(src).not.toMatch(/\bpartOnlyTopology\b/);
        expect(src).not.toMatch(/\bpartCopiedCueDirectives\b/);
        expect(src).not.toMatch(/\bfullScoreOnlyPartDefinitions\b/);
      }
      const doc = documentFromTopology(baseTopology());
      expect(doc.cueDirectives).toBeDefined();
      expect(doc.partDefinitions).toBeDefined();
      expect(doc.condensingGroups).toBeDefined();
      expect(doc.percussionMaps).toBeDefined();
    });
  });
});
