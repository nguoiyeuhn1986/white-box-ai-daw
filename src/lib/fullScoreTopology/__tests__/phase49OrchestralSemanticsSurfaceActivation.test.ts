/**
 * Phase 4.9 gate — Orchestral semantics history, persistence, cache, surface activation.
 *
 * Run: npx vitest run src/lib/fullScoreTopology/__tests__/phase49OrchestralSemanticsSurfaceActivation.test.ts
 */

import { beforeEach, describe, expect, it } from "vitest";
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
import {
  CREATE_CONDENSING_GROUP_V1,
  CREATE_PART_DEFINITION_V1,
  CREATE_PERCUSSION_MAP_V1,
  TOPOLOGY_COMMAND_TYPES,
  TOPOLOGY_COMMAND_VERSION,
  asCanonicalInstrumentId,
  asPercussionMapId,
  asPercussionSoundId,
  buildDefaultUnpitchedPercussionMap,
  createAddRemoveInstrumentRegistry,
  emptyOrchestralSemanticsInvalidation,
  topologyChangeSetToEditChangeSet,
  normalizeTopologyChangeSet,
  type ScoreTopologySnapshot,
} from "@/lib/instrumentTopology";
import {
  CURRENT_PART_ORCHESTRAL_SEMANTICS_ALLOWLIST,
  FULL_SCORE_ORCHESTRAL_SEMANTICS_COMMAND_TYPES,
  buildOrchestralSemanticsCacheContextHash,
  createFullScoreCondensingGroupViaStore,
  createFullScorePartDefinitionViaStore,
  createFullScorePercussionMapViaStore,
  hashCueDirectivesForCache,
  hashPartDefinitionsForCache,
  hashPercussionMapsForCache,
  isTopologyMigrationIdempotent,
  listFullScoreTopologyCommands,
  migrateOrchestralTopologyFields,
  resolveFullScoreTopologyCommands,
  resolveOrchestralSemanticsSurfacePolicy,
  shouldRouteFullScoreTopologyShortcut,
  type TopologyStoreHooks,
} from "@/lib/fullScoreTopology";
import { buildEngravingLayoutCacheKey } from "@/lib/fullScoreLayout/layoutCacheKey";
import { buildSystemContentHash } from "@/lib/engraving/systemRenderCacheKey";
import { resetFullScoreTopologyRegistryForTests } from "@/lib/editing/commandBus/fullScoreTopologyAdapter";
import { asCondensingGroupId } from "@/lib/orchestralSemantics/types";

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
    defaultClef:
      family === "percussion"
        ? ("percussion" as const)
        : ("treble" as const),
    visible: true,
    showEmptyStaff: true,
  }));
  return { instrument, staves };
}

function baseTopology(): ScoreTopologySnapshot {
  const fl = seedInstrument("inst-fl", "flute", 10, "woodwinds", ["staff-fl"]);
  const fl2 = seedInstrument("inst-fl2", "flute", 20, "woodwinds", [
    "staff-fl2",
  ]);
  const snare = seedInstrument("inst-snare", "snare", 30, "percussion", [
    "staff-snare",
  ]);
  const instruments = [fl.instrument, fl2.instrument, snare.instrument];
  const staves = [...fl.staves, ...fl2.staves, ...snare.staves];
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
    id: asProjectId("phase49"),
    title: "Test",
    timeline: {
      measures: [
        { id: asMeasureId("m1"), order: 0, implicit: false },
        { id: asMeasureId("m2"), order: 1, implicit: false },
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
}) {
  const revision = asEditRevision(Number(input.state.editRevision));
  const idFactory = createSequentialEditingIdFactory({
    prefix: "p49",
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
      percussionMaps: topology.percussionMaps,
      partDefinitions: topology.partDefinitions,
      condensingGroups: topology.condensingGroups,
      cueDirectives: topology.cueDirectives,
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

describe("Phase 4.9 — Orchestral semantics surface activation", () => {
  let adapter: EditHistoryAdapter;

  beforeEach(() => {
    adapter = createInMemoryEditHistoryAdapter();
    setCurrentPartPilotEditRevision(0);
    resetFullScoreTopologyRegistryForTests();
  });

  it("1. One history entry per orchestral mutation", () => {
    const map = buildDefaultUnpitchedPercussionMap({
      instrumentId: "inst-snare",
      name: "Snare",
    });
    const before = adapter.getEntries().length;
    const result = runCommand({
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
    expect(result.status).toBe("applied");
    expect(adapter.getEntries().length - before).toBe(1);
  });

  it("2. One revision per mutation", () => {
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
    expect(Number(result.state.editRevision)).toBe(1);
  });

  it("3. Exact IDs through Undo/Redo", () => {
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
    expect(String(created.state.scoreTopology!.percussionMaps![0]!.id)).toBe(
      "pm:undo-exact"
    );
    const undone = adapter.undo(created.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(undone.state.scoreTopology?.percussionMaps ?? []).toHaveLength(0);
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

  it("4. View pitch-mode history isolation", () => {
    const src = readFileSync(
      join(process.cwd(), "src/lib/scoreEditorViewStore.ts"),
      "utf8"
    );
    expect(src).toMatch(/setScorePitchMode/);
    expect(src).toMatch(/must not create musical history|musical history/i);
    const empty = emptyOrchestralSemanticsInvalidation();
    expect(Object.values(empty).every((v) => v === false)).toBe(true);
  });

  it("5. Save/load all Phase 4 models", () => {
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
    topology.condensingGroups = [
      {
        id: asCondensingGroupId("cg-fl"),
        instrumentIds: [asInstrumentId("inst-fl"), asInstrumentId("inst-fl2")],
        family: "woodwinds",
        policy: { mode: "conservative" },
        labelPolicy: { style: "playerNumbers" },
      },
    ];
    topology.percussionMaps = [
      buildDefaultUnpitchedPercussionMap({
        instrumentId: "inst-snare",
        mapId: "pm:save",
        name: "Snare",
      }),
    ];
    topology.cueDirectives = [
      {
        id: "cue-1" as never,
        destinationInstrumentId: asInstrumentId("inst-fl"),
        destinationStaffId: asStaffId("staff-fl"),
        destinationRange: {
          start: {
            measureId: asMeasureId("m1"),
            position: { numerator: 0, denominator: 1 },
          },
          end: {
            measureId: asMeasureId("m1"),
            position: { numerator: 1, denominator: 1 },
          },
        },
        source: {
          instrumentId: asInstrumentId("inst-fl2"),
          sourceRange: {
            start: {
              measureId: asMeasureId("m1"),
              position: { numerator: 0, denominator: 1 },
            },
            end: {
              measureId: asMeasureId("m1"),
              position: { numerator: 1, denominator: 1 },
            },
          },
        },
        display: {
          labelPolicy: "instrumentLongName",
          size: "cue",
          stemPolicy: "derived",
          transposeToDestinationWrittenPitch: false,
        },
        sourceDeletionPolicy: "invalidate",
      },
    ];
    const json = JSON.stringify(topology);
    const loaded = JSON.parse(json) as ScoreTopologySnapshot;
    expect(loaded.partDefinitions).toHaveLength(1);
    expect(loaded.condensingGroups).toHaveLength(1);
    expect(loaded.percussionMaps).toHaveLength(1);
    expect(loaded.cueDirectives).toHaveLength(1);
    expect(json).not.toMatch(/renderedY|svgPath|glyphId|midiNote/i);
  });

  it("6. Migration idempotence", () => {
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

  it("7. No duplicate instrument registry", () => {
    const src = readFileSync(
      join(process.cwd(), "src/lib/fullScoreTopology/migrateOrchestralTopology.ts"),
      "utf8"
    );
    expect(src).toMatch(/\.\.\.document/);
    expect(src).not.toMatch(/CANONICAL_COMPOSE_INSTRUMENTS\.map/);
    const once = migrateOrchestralTopologyFields(
      documentFromTopology(baseTopology())
    );
    expect(once.instruments).toHaveLength(3);
    const twice = migrateOrchestralTopologyFields(once);
    expect(twice.instruments.map((i) => String(i.id))).toEqual(
      once.instruments.map((i) => String(i.id))
    );
  });

  it("8. No copied part content", () => {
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
      },
      adapter,
    });
    const parts = created.state.scoreTopology!.partDefinitions!;
    expect(JSON.stringify(parts)).not.toMatch(/"pitch"/);
    expect(JSON.stringify(parts)).not.toMatch(/n-fl/);
  });

  it("9. No copied cue notes", () => {
    const hash = hashCueDirectivesForCache([
      {
        id: "cue-1",
        destinationInstrumentId: "inst-fl",
        destinationStaffId: "staff-fl",
        source: { instrumentId: "inst-fl2" },
      },
    ]);
    expect(hash).toBeTruthy();
    expect(hash).not.toMatch(/pitch|note-/);
  });

  it("10. No persisted condensed notes", () => {
    const created = runCommand({
      state: makeState(),
      type: CREATE_CONDENSING_GROUP_V1,
      payload: {
        id: asCondensingGroupId("cg-persist"),
        instrumentIds: [asInstrumentId("inst-fl"), asInstrumentId("inst-fl2")],
        family: "woodwinds",
      },
      adapter,
    });
    const json = JSON.stringify(created.state.scoreTopology!.condensingGroups);
    expect(json).not.toMatch(/derivedLanes|sourceNoteIds|"pitch"/);
  });

  it("11. Full Score surface activation", () => {
    const hooks = makeHooks({ document: documentFromTopology(baseTopology()) });
    const map = buildDefaultUnpitchedPercussionMap({
      instrumentId: "inst-snare",
      name: "Snare",
    });
    const result = createFullScorePercussionMapViaStore(hooks, {
      id: map.id,
      instrumentId: map.instrumentId,
      staffLineCount: 1,
      sounds: map.sounds,
    });
    expect(result.status).toBe("applied");
    expect(result.singleTransaction).toBe(true);
    expect(hooks.mutationCalls).toBe(1);
    expect(hooks.getState().document.percussionMaps).toHaveLength(1);
  });

  it("12. Current Part policy restrictions", () => {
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
    const partMode = resolveFullScoreTopologyCommands({
      layoutMode: "part",
      scoreEditorFocused: true,
      activeInstrumentId: asInstrumentId("inst-fl"),
    });
    expect(partMode.anyEnabled).toBe(false);
    expect(partMode.createPartDefinition.enabled).toBe(false);
    expect(partMode.createCondensingGroup.enabled).toBe(false);
  });

  it("13. Exact command allowlist", () => {
    expect(FULL_SCORE_TOPOLOGY_SURFACE_ALLOWLIST).toHaveLength(36);
    expect(TOPOLOGY_COMMAND_TYPES).toHaveLength(36);
    for (const cmd of FULL_SCORE_TOPOLOGY_SURFACE_ALLOWLIST) {
      expect(isFullScoreSurfaceMutationAllowed(cmd)).toBe(true);
    }
    expect(FULL_SCORE_ORCHESTRAL_SEMANTICS_COMMAND_TYPES.length).toBeGreaterThan(
      0
    );
    for (const cmd of FULL_SCORE_ORCHESTRAL_SEMANTICS_COMMAND_TYPES) {
      expect(FULL_SCORE_TOPOLOGY_SURFACE_ALLOWLIST).toContain(cmd);
    }
    expect(
      listFullScoreTopologyCommands().every((c) =>
        isFullScoreSurfaceMutationAllowed(c.commandType)
      )
    ).toBe(true);
    expect(assertFullScoreAllowlistMatchesSlices().ok).toBe(true);
    expect(isFullScoreSurfaceMutationAllowed("CREATE_PART_")).toBe(false);
  });

  it("14. Input-focus shortcut guards", () => {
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

  it("15. Pitch cache isolation", () => {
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

  it("16. Instrument-change cache invalidation", () => {
    const cs = normalizeTopologyChangeSet({
      affectedInstrumentChangeIds: ["ic-1"],
      invalidation: { instrumentChangeTimelineChanged: true },
    });
    expect(cs.invalidation.instrumentChangeTimelineChanged).toBe(true);
    const edit = topologyChangeSetToEditChangeSet(cs);
    expect(edit.orchestralSemantics?.instrumentChangeTimelineChanged).toBe(
      true
    );
    const plan = deriveEditInvalidationPlan({ changeSet: edit });
    expect(plan.invalidateTopology).toBe(true);
  });

  it("17. Cue projection invalidation", () => {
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

  it("18. Part projection invalidation", () => {
    const created = createFullScorePartDefinitionViaStore(
      makeHooks({ document: documentFromTopology(baseTopology()) }),
      {
        name: "Flute 1",
        instrumentIds: [asInstrumentId("inst-fl")],
      }
    );
    expect(created.status).toBe("applied");
    const hashA = hashPartDefinitionsForCache([
      {
        id: "part:a",
        instrumentIds: ["inst-fl"],
        pitchMode: "written",
      },
    ]);
    const hashB = hashPartDefinitionsForCache([
      {
        id: "part:a",
        instrumentIds: ["inst-fl"],
        pitchMode: "concert",
      },
    ]);
    expect(hashA).not.toBe(hashB);
  });

  it("19. Percussion mapping invalidation", () => {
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
    const noteHash = buildSystemContentHash({
      systemId: "sys-1",
      measureIndices: [0],
      measureBeats: 4,
      notes: [
        createNote({
          id: "n1",
          pitch: "perc:snare",
          duration: 1,
          velocity: 80,
          time: 0,
          instrument: "inst-snare",
          percussionSoundId: asPercussionSoundId("ps:a"),
        }),
      ],
    });
    const noteHash2 = buildSystemContentHash({
      systemId: "sys-1",
      measureIndices: [0],
      measureBeats: 4,
      notes: [
        createNote({
          id: "n1",
          pitch: "perc:snare",
          duration: 1,
          velocity: 80,
          time: 0,
          instrument: "inst-snare",
          percussionSoundId: asPercussionSoundId("ps:b"),
        }),
      ],
    });
    expect(noteHash).not.toBe(noteHash2);
  });

  it("20. Safe unrelated-system reuse", () => {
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

  it("21. Full Score ↔ Current Part synchronization", () => {
    const hooks = makeHooks({ document: documentFromTopology(baseTopology()) });
    createFullScoreCondensingGroupViaStore(hooks, {
      id: asCondensingGroupId("cg-sync"),
      instrumentIds: [asInstrumentId("inst-fl"), asInstrumentId("inst-fl2")],
      family: "woodwinds",
    });
    expect(hooks.getState().document.condensingGroups).toHaveLength(1);
    expect(String(hooks.getState().document.condensingGroups![0]!.id)).toBe(
      "cg-sync"
    );
  });

  it("22. Phase 3 layout profiles remain intact", () => {
    const doc = documentFromTopology(baseTopology());
    expect(doc.layoutProfiles).toHaveLength(1);
    const migrated = migrateOrchestralTopologyFields(doc);
    expect(migrated.layoutProfiles).toEqual(doc.layoutProfiles);
    expect(migrated.layoutProfiles![0]!.kind).toBe("fullScore");
  });

  it("23. No MIDI/AI/playback/export changes", () => {
    for (const file of [
      "orchestralSemanticsSurfacePolicy.ts",
      "orchestralSemanticsCacheContext.ts",
      "topologyViaStore.ts",
      "applyFullScoreTopologyToStore.ts",
    ]) {
      const src = readFileSync(join(SURFACE_ROOT, file), "utf8");
      expect(src).not.toMatch(/Tone\.js|sample library|exportPdf|MusicXML|openai/i);
    }
    const menuSrc = readFileSync(MENU_SRC, "utf8");
    expect(menuSrc).toMatch(/useMusicStore\.getState/);
    expect(menuSrc).not.toMatch(/setScoreState\(/);
  });
});
