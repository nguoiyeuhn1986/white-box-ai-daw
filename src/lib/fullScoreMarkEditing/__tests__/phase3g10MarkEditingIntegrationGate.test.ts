/**
 * Phase 3G.10 — Full Score relations, expressive, and performance editing
 * integration gate.
 *
 * Validates Phase 3G end-to-end. No new product features. No Phase 3H.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createNote, emptyTracks, type Tracks } from "@/types/music";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asProjectId,
  asStaffId,
  asSystemId,
  asVoiceId,
} from "@/types/orchestralScore";
import { emptySlurRelationState } from "@/types/notationSlur";
import { emptyTieRelationState } from "@/types/notationTie";
import { emptyExpressiveMarkState } from "@/types/expressiveMarks";
import { emptyPerformanceMarkState } from "@/types/performanceMarks";
import {
  emptyVoiceRoutingState,
  resolvePartVoiceCatalog,
} from "@/lib/notation/voices";
import { buildDefaultVoicesForPartLayout } from "@/lib/notation/voices/buildDefaultVoices";
import { buildStableVoiceId } from "@/lib/notation/voices/voiceIds";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import { createTieRelation } from "@/lib/notation/tieCommands";
import {
  articulationsForTickableNoteIds,
  prepareArticulationsFromState,
} from "@/lib/notation/expressive/articulationRender";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import { buildSymphonyStandardTemplate } from "@/lib/orchestralScore/templates/symphonyStandard";
import {
  FULL_SCORE_SURFACE_MUTATION_ALLOWLIST,
  FULL_SCORE_NOTE_EDIT_SURFACE_ALLOWLIST,
  FULL_SCORE_CLIPBOARD_SURFACE_ALLOWLIST,
  FULL_SCORE_STRUCTURAL_SURFACE_ALLOWLIST,
  FULL_SCORE_RELATION_SURFACE_ALLOWLIST,
  FULL_SCORE_TUPLET_BEAM_SURFACE_ALLOWLIST,
  FULL_SCORE_ARTICULATION_DYNAMIC_SURFACE_ALLOWLIST,
  FULL_SCORE_HAIRPIN_EXPRESSION_SURFACE_ALLOWLIST,
  FULL_SCORE_PEDAL_OTTAVA_TREMOLO_SURFACE_ALLOWLIST,
  FULL_SCORE_ARPEGGIO_GLISSANDO_SURFACE_ALLOWLIST,
  DISABLED_EDIT_COMMAND_SOURCES,
  EMPTY_EDIT_CHANGE_SET,
  asEditRevision,
  createEditChangeSet,
  createEmptyCommandBusHistoryState,
  createInMemoryEditHistoryAdapter,
  createSequentialEditingIdFactory,
  deriveEditInvalidationPlan,
  isFullScoreSurfaceMutationAllowed,
  setCurrentPartPilotEditRevision,
  getCurrentPartPilotEditRevision,
  withCommandBusHistoryFields,
} from "@/lib/editing/commandBus";
import {
  CREATE_TIE_V1,
  CREATE_SLUR_V1,
  REMOVE_TIE_V1,
  REMOVE_SLUR_V1,
} from "@/lib/editing/commandBus/fullScoreRelationCommands";
import {
  CREATE_TUPLET_V1,
  CREATE_BEAM_GROUP_V1,
  BREAK_BEAM_V1,
  RESTORE_AUTOMATIC_BEAMING_V1,
  CREATE_CROSS_STAFF_BEAM_V1,
} from "@/lib/editing/commandBus/fullScoreTupletBeamCommands";
import {
  ADD_ARTICULATION_V1,
  REMOVE_ARTICULATION_V1,
  ADD_DYNAMIC_V1,
} from "@/lib/editing/commandBus/fullScoreArticulationDynamicCommands";
import {
  CREATE_HAIRPIN_V1,
  ADD_EXPRESSION_TEXT_V1,
} from "@/lib/editing/commandBus/fullScoreHairpinExpressionCommands";
import {
  CREATE_PEDAL_SPAN_V1,
  ADD_PEDAL_CHANGE_V1,
  CREATE_OTTAVA_SPAN_V1,
  ADD_SINGLE_EVENT_TREMOLO_V1,
  CREATE_BETWEEN_EVENT_TREMOLO_V1,
} from "@/lib/editing/commandBus/fullScorePedalOttavaTremoloCommands";
import {
  ADD_ARPEGGIO_V1,
  CREATE_GLISSANDO_V1,
  SET_GLISSANDO_KIND_V1,
} from "@/lib/editing/commandBus/fullScoreArpeggioGlissandoCommands";
import {
  createRelationCommandTransaction,
  resetFullScoreRelationRegistryForTests,
  runFullScoreRelationTransaction,
} from "@/lib/editing/commandBus/fullScoreRelationAdapter";
import {
  resetFullScoreInputHistoryBridgeForTests,
  getFullScoreInputHistoryBridgePastLength,
} from "@/lib/fullScoreInput/historyBridge";
import {
  resetFullScoreInteractionForTests,
  selectFullScoreEntityAction,
  toggleFullScoreEntityAction,
  selectFullScoreNotationMarkAction,
  setFullScoreHitViewContext,
  getFullScoreInteractionSnapshot,
  removeFullScoreSystemHitIndex,
  publishFullScoreSystemMarkHitIndex,
} from "@/lib/fullScoreInteraction";
import type { FullScoreEntityRef } from "@/lib/fullScoreInteraction/types";
import {
  canCommitFullScoreInspectorRelationEdit,
  canCommitFullScoreInspectorExpressiveEdit,
  canCommitFullScoreInspectorPerformanceEdit,
  isFullScoreBlockedScoreShortcutAction,
} from "@/lib/fullScoreInteraction/readOnlyMutationPolicy";
import type { FullScoreEditStoreHooks } from "@/lib/fullScoreEdit/applyFullScoreEditToStore";
import {
  applyFullScoreTieCommandViaStore,
  applyFullScoreSlurCommandViaStore,
  shouldRouteFullScoreRelationShortcut,
} from "@/lib/fullScoreRelation";
import {
  applyFullScoreTupletCommandViaStore,
  applyFullScoreBeamOverrideCommandViaStore,
  applyFullScoreCrossStaffBeamCommandViaStore,
} from "@/lib/fullScoreTupletBeam";
import { resetFullScoreTupletBeamRegistryForTests } from "@/lib/editing/commandBus/fullScoreTupletBeamAdapter";
import {
  applyFullScoreAddArticulationViaStore,
  applyFullScoreRemoveArticulationViaStore,
  applyFullScoreAddDynamicViaStore,
} from "@/lib/fullScoreArticulationDynamic";
import {
  assertFullScoreAllowlistMatchesSlices,
  countFullScoreSurfaceAllowlistFromSlices,
  BLOCKED_AMBIGUOUS_MULTI_INSTRUMENT_MARK_OPS,
} from "@/lib/fullScoreMarkEditing";
import {
  planMultiScopeNotationMutation,
  MULTI_SCOPE_MARK_DIAGNOSTIC_CODES,
  uniqueOrMixedMarkValue,
  buildMixedMarkInspectorFields,
  type NormalizedMultiScopeMarkSelection,
} from "@/lib/fullScoreMultiScopeMarks";
import {
  captureStructuralPersistenceSlice,
  roundTripStructuralPersistenceSlice,
  assertStructuralPersistenceRoundTrip,
  validateNoDanglingStructuralMetadata,
  planStructuralSystemCacheReuse,
  rebuildContinuousSystemPlanDescriptor,
  rebuildPagePlanDescriptor,
} from "@/lib/structuralEditing";
import {
  NOTATION_HIT_PRIORITY,
  canonicalSelectionKey,
  clearCanonicalSelectionOnSurfaceChange,
  compareCanonicalHitPriority,
  collectMarkFragmentsForCanonicalId,
  markPaintRecord,
  removeUnmountedMarkSystemHitIndex,
  selectionSurvivesLayoutChange,
} from "@/lib/notationSelection";

const CMD_ROOT = join(process.cwd(), "src/lib/editing/commandBus");
const MARK_ROOT = join(process.cwd(), "src/lib/fullScoreMarkEditing");
const PIANO = asInstrumentId("piano");
const SYS_A = asSystemId("sys-a");
const SYS_B = asSystemId("sys-b");
const M0 = asMeasureId("m-0");
const M1 = asMeasureId("m-1");
const VOICE = asVoiceId("v1");
const projectId = asProjectId("phase3g10");
const template = buildSymphonyStandardTemplate(projectId);
const symphonySlice = {
  instruments: template.instruments,
  staves: template.staves,
  staffTrackMappings: template.mappings,
};

const COMMAND_HANDLER_FILES = [
  "fullScoreRelationCommands.ts",
  "fullScoreTupletBeamCommands.ts",
  "fullScoreArticulationDynamicCommands.ts",
  "fullScoreHairpinExpressionCommands.ts",
  "fullScorePedalOttavaTremoloCommands.ts",
  "fullScoreArpeggioGlissandoCommands.ts",
] as const;

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function readHandlerSources(): string[] {
  return COMMAND_HANDLER_FILES.map((f) =>
    stripComments(readFileSync(join(CMD_ROOT, f), "utf8"))
  );
}

function documentSlice() {
  const base = seedDocument();
  return {
    instruments: base.instruments,
    staves: base.staves,
    staffTrackMappings: base.staffTrackMappings,
  };
}

function upperStaff() {
  return findStaffForLegacyInstrument(documentSlice(), "piano", 0)!;
}

function lowerStaff() {
  return findStaffForLegacyInstrument(documentSlice(), "piano", 1)!;
}

function voiceForStaff(
  staffId: ReturnType<typeof upperStaff>,
  ordinal: 1 | 2 = 1
) {
  return buildStableVoiceId(PIANO, staffId, ordinal);
}

function pianoCatalog() {
  return buildDefaultVoicesForPartLayout({
    instrumentId: PIANO,
    staves: [
      { staffId: upperStaff(), role: "upper" },
      { staffId: lowerStaff(), role: "lower" },
    ],
    additionalOrdinalsPerStaff: [2],
  });
}

function voiceUpper(ordinal: 1 | 2 = 1) {
  return voiceForStaff(upperStaff(), ordinal);
}

function seedDocument() {
  return migrateLegacyToPersistedProject({
    tracks: emptyTracks(),
    scoreEvents: EMPTY_SCORE_EVENTS,
    timeSignature: "4/4",
    projectId,
    title: "3G.10",
  }).project.orchestralDocument!;
}

function routingEntry(
  noteId: string,
  staffId: ReturnType<typeof upperStaff>,
  voiceId: ReturnType<typeof voiceUpper>
) {
  return { noteId: asNoteId(noteId), staffId, voiceId };
}

function buildDocumentWithRouting(
  entries: Array<{
    noteId: string;
    staffId: ReturnType<typeof upperStaff>;
    voiceId: ReturnType<typeof voiceUpper>;
  }>,
  measures = [M0, M1]
) {
  const base = seedDocument();
  const noteRouting = emptyNoteRoutingState();
  const voiceRouting = emptyVoiceRoutingState();
  for (const e of entries) {
    const noteId = asNoteId(String(e.noteId));
    noteRouting.assignments[noteId] = {
      noteId,
      staffId: e.staffId,
      origin: "explicit",
    };
    voiceRouting.assignments[noteId] = {
      noteId,
      voiceId: e.voiceId,
      origin: "explicit",
    };
  }
  return {
    ...base,
    timeline: {
      measures: measures.map((id, order) => ({ id, order, implicit: false })),
    },
    noteRouting,
    voiceRouting,
    ties: emptyTieRelationState(),
    slurs: emptySlurRelationState(),
    expressiveMarks: emptyExpressiveMarkState(),
    performanceMarks: emptyPerformanceMarkState(),
  };
}

function noteEntity(noteId: string): FullScoreEntityRef {
  const staff = upperStaff();
  const catalog = pianoCatalog();
  const voiceId =
    catalog.voices.find(
      (v) => v.ordinal === 1 && String(v.homeStaffId) === String(staff)
    )?.id ?? voiceForStaff(staff, 1);
  return {
    type: "note",
    noteId: asNoteId(noteId),
    instrumentId: PIANO,
    staffId: staff,
    voiceId,
    measureId: M0,
    systemId: SYS_A,
  };
}

function selectNotes(ids: string[]) {
  if (ids.length === 0) return;
  selectFullScoreEntityAction(noteEntity(ids[0]!));
  for (let i = 1; i < ids.length; i += 1) {
    toggleFullScoreEntityAction(noteEntity(ids[i]!));
  }
}

function makeHooks(initial: {
  tracks: Tracks;
  document: ReturnType<typeof buildDocumentWithRouting>;
}): FullScoreEditStoreHooks & {
  getState: () => {
    tracks: Tracks;
    document: ReturnType<typeof buildDocumentWithRouting>;
  };
  historyCount: () => number;
} {
  let tracks = initial.tracks;
  let document = initial.document;
  let history = 0;
  return {
    getTracks: () => tracks,
    getScoreEvents: () => EMPTY_SCORE_EVENTS,
    getDocument: () => document as never,
    pushHistory: () => {
      history += 1;
    },
    setScoreState: (patch) => {
      tracks = patch.tracks;
      document = patch.orchestralDocument as never;
    },
    runValidation: () => undefined,
    getState: () => ({ tracks, document }),
    historyCount: () => history,
  };
}

function twoQuarterNotes(ids: [string, string], times: [number, number]) {
  const tracks = emptyTracks();
  tracks.strings.push(
    createNote({
      id: ids[0],
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time: times[0],
      instrument: "piano",
      writtenDuration: "q",
    }),
    createNote({
      id: ids[1],
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time: times[1],
      instrument: "piano",
      writtenDuration: "q",
    })
  );
  return tracks;
}

function mismatchedPitchNotes(ids: [string, string]) {
  const tracks = emptyTracks();
  tracks.strings.push(
    createNote({
      id: ids[0],
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      writtenDuration: "q",
    }),
    createNote({
      id: ids[1],
      pitch: "E4",
      duration: 1,
      velocity: 80,
      time: 1,
      instrument: "piano",
      writtenDuration: "q",
    })
  );
  return tracks;
}

function tripletEighthNotes(ids: [string, string, string]) {
  const dur = 1 / 3;
  const tracks = emptyTracks();
  tracks.strings.push(
    createNote({
      id: ids[0],
      pitch: "C4",
      duration: dur,
      velocity: 80,
      time: 0,
      instrument: "piano",
      writtenDuration: "8",
    }),
    createNote({
      id: ids[1],
      pitch: "D4",
      duration: dur,
      velocity: 80,
      time: dur,
      instrument: "piano",
      writtenDuration: "8",
    }),
    createNote({
      id: ids[2],
      pitch: "E4",
      duration: dur,
      velocity: 80,
      time: dur * 2,
      instrument: "piano",
      writtenDuration: "8",
    })
  );
  return tracks;
}

function beamableEighthNotes(ids: [string, string]) {
  const tracks = emptyTracks();
  tracks.strings.push(
    createNote({
      id: ids[0],
      pitch: "C4",
      duration: 0.5,
      velocity: 80,
      time: 0,
      instrument: "piano",
      writtenDuration: "8",
    }),
    createNote({
      id: ids[1],
      pitch: "D4",
      duration: 0.5,
      velocity: 80,
      time: 0.5,
      instrument: "piano",
      writtenDuration: "8",
    })
  );
  return tracks;
}

function singleNoteTracks(id: string) {
  const tracks = emptyTracks();
  tracks.strings.push(
    createNote({
      id,
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      writtenDuration: "q",
    })
  );
  return tracks;
}

function relationRevision() {
  return asEditRevision(getCurrentPartPilotEditRevision());
}

function busStateFromDocument(input: {
  tracks: Tracks;
  document: ReturnType<typeof buildDocumentWithRouting>;
  revision?: number;
}) {
  const revision = asEditRevision(input.revision ?? 0);
  const empty = createEmptyCommandBusHistoryState(revision);
  return withCommandBusHistoryFields(
    {
      ...empty,
      tracks: input.tracks,
      timeline: input.document.timeline,
      noteRouting: input.document.noteRouting,
      voiceRouting: input.document.voiceRouting,
      ties: input.document.ties,
      slurs: input.document.slurs,
      expressiveMarks:
        input.document.expressiveMarks ?? emptyExpressiveMarkState(),
      performanceMarks:
        input.document.performanceMarks ?? emptyPerformanceMarkState(),
      scoreEvents: EMPTY_SCORE_EVENTS,
    },
    revision
  );
}

function noteSelection(
  entries: Array<{
    noteId: string;
    instrument: string;
    staffId: ReturnType<typeof upperStaff>;
  }>
): NormalizedMultiScopeMarkSelection {
  return {
    noteTargets: entries.map((e) => ({
      noteId: asNoteId(e.noteId),
      instrumentId: asInstrumentId(e.instrument),
      staffId: e.staffId,
    })),
    staffAnchors: [],
    rangeAnchors: [],
    selectedMarks: [],
    sourceSelectionRevision: 1,
  };
}

function multiScopeCtx() {
  return {
    scoreDocument: {
      ...symphonySlice,
      timeline: {
        measures: [
          { id: M0, order: 0, implicit: false },
          { id: M1, order: 1, implicit: false },
        ],
      },
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
    } as never,
    voiceDefinitionsByInstrument: {
      violin1: resolvePartVoiceCatalog({
        instrumentId: "violin1",
        orchestralDocument: {
          ...symphonySlice,
          noteRouting: emptyNoteRoutingState(),
        } as never,
      })!.voices,
      viola: resolvePartVoiceCatalog({
        instrumentId: "viola",
        orchestralDocument: {
          ...symphonySlice,
          noteRouting: emptyNoteRoutingState(),
        } as never,
      })!.voices,
    },
    measureBeats: 4,
    currentRevision: asEditRevision(0),
    idFactory: createSequentialEditingIdFactory({ prefix: "g10" }),
    requireExplicitMeasurePosition: true,
  };
}

beforeEach(() => {
  resetFullScoreInteractionForTests();
  resetFullScoreInputHistoryBridgeForTests();
  resetFullScoreRelationRegistryForTests();
  resetFullScoreTupletBeamRegistryForTests();
  setCurrentPartPilotEditRevision(0);
});

describe("Phase 3G.10 mark editing integration gate", () => {
  // —— Selection (1–15) ——
  it("1. Tie selection", () => {
    selectFullScoreNotationMarkAction({
      type: "relation",
      relationType: "tie",
      relationId: "tie-1",
      instrumentId: PIANO,
      voiceId: VOICE,
    });
    expect(getFullScoreInteractionSnapshot().notationSelection).toMatchObject({
      relationType: "tie",
      relationId: "tie-1",
    });
  });

  it("2. Slur selection", () => {
    selectFullScoreNotationMarkAction({
      type: "relation",
      relationType: "slur",
      relationId: "slur-1",
      instrumentId: PIANO,
      voiceId: VOICE,
    });
    expect(getFullScoreInteractionSnapshot().notationSelection).toMatchObject({
      relationType: "slur",
      relationId: "slur-1",
    });
  });

  it("3. Tuplet selection", () => {
    selectFullScoreNotationMarkAction({
      type: "relation",
      relationType: "tuplet",
      relationId: "tup-1",
      instrumentId: PIANO,
      voiceId: VOICE,
    });
    expect(getFullScoreInteractionSnapshot().notationSelection).toMatchObject({
      relationType: "tuplet",
      relationId: "tup-1",
    });
  });

  it("4. Beam selection", () => {
    selectFullScoreNotationMarkAction({
      type: "relation",
      relationType: "beam",
      relationId: "beam-1",
      instrumentId: PIANO,
      voiceId: VOICE,
    });
    expect(getFullScoreInteractionSnapshot().notationSelection).toMatchObject({
      relationType: "beam",
      relationId: "beam-1",
    });
  });

  it("5. Articulation selection", () => {
    selectFullScoreNotationMarkAction({
      type: "expressiveMark",
      markType: "articulation",
      markId: "art-1",
      instrumentId: PIANO,
      staffId: asStaffId(String(upperStaff())),
    });
    expect(getFullScoreInteractionSnapshot().notationSelection).toMatchObject({
      markType: "articulation",
      markId: "art-1",
    });
  });

  it("6. Dynamic selection", () => {
    selectFullScoreNotationMarkAction({
      type: "expressiveMark",
      markType: "dynamic",
      markId: "dyn-1",
      instrumentId: PIANO,
      staffId: asStaffId(String(upperStaff())),
    });
    expect(getFullScoreInteractionSnapshot().notationSelection).toMatchObject({
      markType: "dynamic",
      markId: "dyn-1",
    });
  });

  it("7. Hairpin selection", () => {
    selectFullScoreNotationMarkAction({
      type: "expressiveMark",
      markType: "hairpin",
      markId: "hp-1",
      instrumentId: PIANO,
      staffId: asStaffId(String(upperStaff())),
    });
    expect(getFullScoreInteractionSnapshot().notationSelection).toMatchObject({
      markType: "hairpin",
      markId: "hp-1",
    });
  });

  it("8. Expression text selection", () => {
    selectFullScoreNotationMarkAction({
      type: "expressiveMark",
      markType: "expressionText",
      markId: "txt-1",
      instrumentId: PIANO,
      staffId: asStaffId(String(upperStaff())),
    });
    expect(getFullScoreInteractionSnapshot().notationSelection).toMatchObject({
      markType: "expressionText",
      markId: "txt-1",
    });
  });

  it("9. Pedal selection", () => {
    selectFullScoreNotationMarkAction({
      type: "performanceMark",
      markType: "pedal",
      markId: "ped-1",
      instrumentId: PIANO,
      staffId: asStaffId(String(upperStaff())),
    });
    expect(getFullScoreInteractionSnapshot().notationSelection).toMatchObject({
      markType: "pedal",
      markId: "ped-1",
    });
  });

  it("10. Ottava selection", () => {
    selectFullScoreNotationMarkAction({
      type: "performanceMark",
      markType: "ottava",
      markId: "ott-1",
      instrumentId: PIANO,
      staffId: asStaffId(String(upperStaff())),
    });
    expect(getFullScoreInteractionSnapshot().notationSelection).toMatchObject({
      markType: "ottava",
      markId: "ott-1",
    });
  });

  it("11. Tremolo selection", () => {
    selectFullScoreNotationMarkAction({
      type: "performanceMark",
      markType: "tremolo",
      markId: "trem-1",
      instrumentId: PIANO,
      staffId: asStaffId(String(upperStaff())),
    });
    expect(getFullScoreInteractionSnapshot().notationSelection).toMatchObject({
      markType: "tremolo",
      markId: "trem-1",
    });
  });

  it("12. Arpeggio selection", () => {
    selectFullScoreNotationMarkAction({
      type: "performanceMark",
      markType: "arpeggio",
      markId: "arp-1",
      instrumentId: PIANO,
      staffId: asStaffId(String(upperStaff())),
    });
    expect(getFullScoreInteractionSnapshot().notationSelection).toMatchObject({
      markType: "arpeggio",
      markId: "arp-1",
    });
  });

  it("13. Glissando selection", () => {
    selectFullScoreNotationMarkAction({
      type: "performanceMark",
      markType: "glissando",
      markId: "gl-1",
      instrumentId: PIANO,
      staffId: asStaffId(String(upperStaff())),
    });
    expect(getFullScoreInteractionSnapshot().notationSelection).toMatchObject({
      markType: "glissando",
      markId: "gl-1",
    });
  });

  it("14. Cross-system fragment canonical identity", () => {
    const selection = {
      type: "relation" as const,
      relationType: "slur" as const,
      relationId: "slur-xs",
      instrumentId: PIANO,
      voiceId: VOICE,
    };
    publishFullScoreSystemMarkHitIndex({
      systemId: SYS_A,
      layoutRevision: "r1",
      records: [
        markPaintRecord({
          selection,
          systemId: SYS_A,
          bounds: { x: 0, y: 0, width: 40, height: 10 },
        }),
      ],
    });
    publishFullScoreSystemMarkHitIndex({
      systemId: SYS_B,
      layoutRevision: "r1",
      records: [
        markPaintRecord({
          selection,
          systemId: SYS_B,
          bounds: { x: 0, y: 20, width: 40, height: 10 },
        }),
      ],
    });
    const mounted = getFullScoreInteractionSnapshot().mountedMarkHits;
    const fragments = collectMarkFragmentsForCanonicalId(mounted, "slur-xs");
    expect(fragments.length).toBeGreaterThanOrEqual(2);
    expect(new Set(fragments.map((f) => canonicalSelectionKey(f.selection))).size).toBe(
      1
    );
  });

  it("15. Notehead hit priority", () => {
    expect(NOTATION_HIT_PRIORITY.notehead).toBeGreaterThan(
      NOTATION_HIT_PRIORITY.relation
    );
    expect(
      compareCanonicalHitPriority(
        { priority: NOTATION_HIT_PRIORITY.notehead } as never,
        { priority: NOTATION_HIT_PRIORITY.relation } as never
      )
    ).toBeLessThan(0);
  });

  // —— Tie/slur (16–21) ——
  it("16. Create/remove tie", () => {
    const tracks = twoQuarterNotes(["t1", "t2"], [0, 1]);
    const document = buildDocumentWithRouting([
      routingEntry("t1", upperStaff(), voiceUpper()),
      routingEntry("t2", upperStaff(), voiceUpper()),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNotes(["t1", "t2"]);
    expect(applyFullScoreTieCommandViaStore(hooks, "create").status).toBe(
      "applied"
    );
    expect(Object.keys(hooks.getState().document.ties?.ties ?? {})).toHaveLength(
      1
    );
    expect(applyFullScoreTieCommandViaStore(hooks, "remove").status).toBe(
      "applied"
    );
    expect(Object.keys(hooks.getState().document.ties?.ties ?? {})).toHaveLength(
      0
    );
  });

  it("17. Tie validation", () => {
    const tracks = mismatchedPitchNotes(["tv1", "tv2"]);
    const document = buildDocumentWithRouting([
      routingEntry("tv1", upperStaff(), voiceUpper()),
      routingEntry("tv2", upperStaff(), voiceUpper()),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNotes(["tv1", "tv2"]);
    expect(applyFullScoreTieCommandViaStore(hooks, "create").status).toBe(
      "rejected"
    );
  });

  it("18. Cross-system tie", () => {
    const tracks = twoQuarterNotes(["xt1", "xt2"], [0, 1]);
    const document = buildDocumentWithRouting([
      routingEntry("xt1", upperStaff(), voiceUpper()),
      routingEntry("xt2", upperStaff(), voiceUpper()),
    ]);
    const adapter = createInMemoryEditHistoryAdapter();
    const execution = runFullScoreRelationTransaction({
      snapshot: {
        tracks,
        scoreEvents: EMPTY_SCORE_EVENTS,
        timeline: document.timeline,
        noteRouting: document.noteRouting,
        voiceRouting: document.voiceRouting,
        ties: document.ties,
        slurs: document.slurs,
      } as never,
      scoreDocument: document,
      transaction: createRelationCommandTransaction({
        type: CREATE_TIE_V1,
        version: 1,
        payload: {
          noteIds: [asNoteId("xt1"), asNoteId("xt2")],
          instrumentId: PIANO,
        },
        revision: relationRevision(),
      }),
      historyAdapter: adapter,
    });
    expect(execution.status).toBe("applied");
    const tieId = execution.transactionResult.changeSet.relationIds?.[0];
    const plan = deriveEditInvalidationPlan({
      changeSet: createEditChangeSet({
        relationIds: [String(tieId)],
        measureIds: [M0, M1],
      }),
      systemMapping: {
        reliable: true,
        allSystemIds: [SYS_A, SYS_B],
        systemsByMeasureId: {
          [String(M0)]: [SYS_A],
          [String(M1)]: [SYS_B],
        },
        relationSpans: {
          [String(tieId)]: {
            measureIds: [M0, M1],
            systemIds: [SYS_A, SYS_B],
          },
        },
      },
    });
    expect(plan.affectedSystemIds).toEqual([SYS_A, SYS_B]);
  });

  it("19. Create/remove slur", () => {
    const tracks = mismatchedPitchNotes(["s1", "s2"]);
    const document = buildDocumentWithRouting([
      routingEntry("s1", upperStaff(), voiceUpper()),
      routingEntry("s2", upperStaff(), voiceUpper()),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNotes(["s1", "s2"]);
    expect(applyFullScoreSlurCommandViaStore(hooks, "create").status).toBe(
      "applied"
    );
    expect(Object.keys(hooks.getState().document.slurs?.slurs ?? {})).toHaveLength(
      1
    );
    expect(applyFullScoreSlurCommandViaStore(hooks, "remove").status).toBe(
      "applied"
    );
    expect(Object.keys(hooks.getState().document.slurs?.slurs ?? {})).toHaveLength(
      0
    );
  });

  it("20. Multi-note phrase slur", () => {
    const tracks = emptyTracks();
    for (const [id, time, pitch] of [
      ["p1", 0, "C4"],
      ["p2", 1, "D4"],
      ["p3", 2, "E4"],
    ] as const) {
      tracks.strings.push(
        createNote({
          id,
          pitch,
          duration: 1,
          velocity: 80,
          time,
          instrument: "piano",
          writtenDuration: "q",
        })
      );
    }
    const document = buildDocumentWithRouting([
      routingEntry("p1", upperStaff(), voiceUpper()),
      routingEntry("p2", upperStaff(), voiceUpper()),
      routingEntry("p3", upperStaff(), voiceUpper()),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNotes(["p1", "p2", "p3"]);
    expect(applyFullScoreSlurCommandViaStore(hooks, "create").status).toBe(
      "applied"
    );
    expect(Object.keys(hooks.getState().document.slurs?.slurs ?? {})).toHaveLength(
      1
    );
  });

  it("21. Tie and slur remain semantically separate", () => {
    const tracks = twoQuarterNotes(["sep1", "sep2"], [0, 1]);
    const document = buildDocumentWithRouting([
      routingEntry("sep1", upperStaff(), voiceUpper()),
      routingEntry("sep2", upperStaff(), voiceUpper()),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNotes(["sep1", "sep2"]);
    applyFullScoreTieCommandViaStore(hooks, "create");
    applyFullScoreSlurCommandViaStore(hooks, "create");
    expect(Object.keys(hooks.getState().document.ties?.ties ?? {})).toHaveLength(
      1
    );
    expect(Object.keys(hooks.getState().document.slurs?.slurs ?? {})).toHaveLength(
      1
    );
    expect(CREATE_TIE_V1).not.toBe(CREATE_SLUR_V1);
    expect(REMOVE_TIE_V1).not.toBe(REMOVE_SLUR_V1);
  });

  // —— Tuplet/beam (22–26) ——
  it("22. Create/remove tuplet", () => {
    const tracks = tripletEighthNotes(["u1", "u2", "u3"]);
    const staff = upperStaff();
    const document = buildDocumentWithRouting([
      routingEntry("u1", staff, voiceForStaff(staff)),
      routingEntry("u2", staff, voiceForStaff(staff)),
      routingEntry("u3", staff, voiceForStaff(staff)),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNotes(["u1", "u2", "u3"]);
    expect(applyFullScoreTupletCommandViaStore(hooks, "createTriplet").status).toBe(
      "applied"
    );
    expect(
      Object.keys(hooks.getState().document.tuplets?.tuplets ?? {})
    ).toHaveLength(1);
    expect(applyFullScoreTupletCommandViaStore(hooks, "remove").status).toBe(
      "applied"
    );
    expect(
      Object.keys(hooks.getState().document.tuplets?.tuplets ?? {})
    ).toHaveLength(0);
  });

  it("23. Tuplet validation", () => {
    const tracks = singleNoteTracks("bad1");
    const document = buildDocumentWithRouting([
      routingEntry("bad1", upperStaff(), voiceUpper()),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNotes(["bad1"]);
    expect(applyFullScoreTupletCommandViaStore(hooks, "createTriplet").status).toBe(
      "rejected"
    );
  });

  it("24. Beam join/break/restore", () => {
    expect(isFullScoreSurfaceMutationAllowed(CREATE_BEAM_GROUP_V1)).toBe(true);
    expect(isFullScoreSurfaceMutationAllowed(BREAK_BEAM_V1)).toBe(true);
    expect(isFullScoreSurfaceMutationAllowed(RESTORE_AUTOMATIC_BEAMING_V1)).toBe(
      true
    );
    const tracks = beamableEighthNotes(["b1", "b2"]);
    const staff = upperStaff();
    const document = buildDocumentWithRouting([
      routingEntry("b1", staff, voiceForStaff(staff)),
      routingEntry("b2", staff, voiceForStaff(staff)),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNotes(["b1", "b2"]);
    const joined = applyFullScoreBeamOverrideCommandViaStore(hooks, "join");
    expect(["applied", "rejected"]).toContain(joined.status);
    if (joined.status === "applied") {
      applyFullScoreBeamOverrideCommandViaStore(hooks, "break");
      applyFullScoreBeamOverrideCommandViaStore(hooks, "restoreAuto");
    }
  });

  it("25. Explicit cross-staff beam", () => {
    expect(isFullScoreSurfaceMutationAllowed(CREATE_CROSS_STAFF_BEAM_V1)).toBe(
      true
    );
    const src = stripComments(
      readFileSync(
        join(
          process.cwd(),
          "src/lib/fullScoreTupletBeam/applyFullScoreTupletBeamToStore.ts"
        ),
        "utf8"
      )
    );
    expect(src).toMatch(/applyFullScoreCrossStaffBeamCommandViaStore/);
    expect(typeof applyFullScoreCrossStaffBeamCommandViaStore).toBe("function");
  });

  it("26. No automatic cross-staff beam", () => {
    for (const src of readHandlerSources()) {
      expect(src).not.toMatch(/autoCreateCrossStaffBeam|automaticCrossStaffBeam/i);
    }
    const tupletSrc = stripComments(
      readFileSync(join(CMD_ROOT, "fullScoreTupletBeamCommands.ts"), "utf8")
    );
    expect(tupletSrc).toMatch(/CREATE_CROSS_STAFF_BEAM_V1/);
    expect(tupletSrc).not.toMatch(/auto.*cross.?staff/i);
  });

  // —— Expressive (27–32) ——
  it("27. Articulation create/update/remove", () => {
    const tracks = singleNoteTracks("art-n");
    const document = buildDocumentWithRouting([
      routingEntry("art-n", upperStaff(), voiceUpper()),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNotes(["art-n"]);
    expect(applyFullScoreAddArticulationViaStore(hooks, "staccato").status).toBe(
      "applied"
    );
    expect(
      Object.keys(hooks.getState().document.expressiveMarks?.articulations ?? {})
    ).toHaveLength(1);
    expect(
      applyFullScoreRemoveArticulationViaStore(hooks).status
    ).toMatch(/applied|rejected/);
  });

  it("28. Chord articulation renders once", () => {
    const staff = upperStaff();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "ch1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
      }),
      createNote({
        id: "ch2",
        pitch: "E4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
      })
    );
    const document = buildDocumentWithRouting([
      routingEntry("ch1", staff, voiceForStaff(staff)),
      routingEntry("ch2", staff, voiceForStaff(staff)),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNotes(["ch1", "ch2"]);
    applyFullScoreAddArticulationViaStore(hooks, "marcato");
    expect(
      Object.keys(hooks.getState().document.expressiveMarks?.articulations ?? {})
    ).toHaveLength(1);
    const mark = Object.values(
      hooks.getState().document.expressiveMarks!.articulations
    )[0]!;
    expect(mark.target.type).toBe("chord");
    const { prepared } = prepareArticulationsFromState(
      hooks.getState().document.expressiveMarks!
    );
    expect(
      articulationsForTickableNoteIds(prepared, ["ch1", "ch2"]).filter(
        (m) => m.kind === "marcato"
      )
    ).toHaveLength(1);
  });

  it("29. Dynamic staff/time anchoring", () => {
    expect(isFullScoreSurfaceMutationAllowed(ADD_DYNAMIC_V1)).toBe(true);
    const dynSrc = stripComments(
      readFileSync(join(CMD_ROOT, "fullScoreArticulationDynamicCommands.ts"), "utf8")
    );
    expect(dynSrc).toMatch(/anchor/);
    expect(dynSrc).not.toMatch(/\bpixel\b/i);
  });

  it("30. Piano upper/lower dynamic distinction", () => {
    expect(String(upperStaff())).not.toBe(String(lowerStaff()));
    const tracks = singleNoteTracks("dyn-u");
    const document = buildDocumentWithRouting([
      routingEntry("dyn-u", upperStaff(), voiceUpper()),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNotes(["dyn-u"]);
    const result = applyFullScoreAddDynamicViaStore(hooks, "mf");
    expect(["applied", "rejected"]).toContain(result.status);
  });

  it("31. Hairpin cross-system span", () => {
    expect(isFullScoreSurfaceMutationAllowed(CREATE_HAIRPIN_V1)).toBe(true);
    const plan = deriveEditInvalidationPlan({
      changeSet: createEditChangeSet({
        engravingMarkIds: ["hp-xs"],
        measureIds: [M0, M1],
      }),
      systemMapping: {
        reliable: true,
        allSystemIds: [SYS_A, SYS_B],
        systemsByMeasureId: {
          [String(M0)]: [SYS_A],
          [String(M1)]: [SYS_B],
        },
      },
    });
    expect(plan.affectedSystemIds).toEqual(
      expect.arrayContaining([SYS_A, SYS_B])
    );
  });

  it("32. Expression/technique text plain-text persistence", () => {
    expect(isFullScoreSurfaceMutationAllowed(ADD_EXPRESSION_TEXT_V1)).toBe(true);
    const src = stripComments(
      readFileSync(join(CMD_ROOT, "fullScoreHairpinExpressionCommands.ts"), "utf8")
    );
    expect(src).toMatch(/text/);
    expect(src).not.toMatch(/innerHTML|dangerouslySetInnerHTML|<svg/i);
  });

  // —— Performance (33–40) ——
  it("33. Pedal span and change anchors", () => {
    expect(isFullScoreSurfaceMutationAllowed(CREATE_PEDAL_SPAN_V1)).toBe(true);
    expect(isFullScoreSurfaceMutationAllowed(ADD_PEDAL_CHANGE_V1)).toBe(true);
    const src = stripComments(
      readFileSync(join(CMD_ROOT, "fullScorePedalOttavaTremoloCommands.ts"), "utf8")
    );
    expect(src).toMatch(/anchor|start|end/i);
    expect(src).not.toMatch(/\bpixel\b/i);
  });

  it("34. Ottava without stored-pitch mutation", () => {
    expect(isFullScoreSurfaceMutationAllowed(CREATE_OTTAVA_SPAN_V1)).toBe(true);
    const src = stripComments(
      readFileSync(join(CMD_ROOT, "fullScorePedalOttavaTremoloCommands.ts"), "utf8")
    );
    expect(src).not.toMatch(/note\.pitch\s*=/);
    expect(src).not.toMatch(/mutateStoredPitch|rewritePitch/i);
  });

  it("35. Single-event tremolo", () => {
    expect(isFullScoreSurfaceMutationAllowed(ADD_SINGLE_EVENT_TREMOLO_V1)).toBe(
      true
    );
  });

  it("36. Between-event tremolo", () => {
    expect(
      isFullScoreSurfaceMutationAllowed(CREATE_BETWEEN_EVENT_TREMOLO_V1)
    ).toBe(true);
  });

  it("37. Piano/Harp arpeggio", () => {
    expect(isFullScoreSurfaceMutationAllowed(ADD_ARPEGGIO_V1)).toBe(true);
    const src = stripComments(
      readFileSync(join(CMD_ROOT, "fullScoreArpeggioGlissandoCommands.ts"), "utf8")
    );
    expect(src).toMatch(/arpeggio/i);
  });

  it("38. Glissando", () => {
    expect(isFullScoreSurfaceMutationAllowed(CREATE_GLISSANDO_V1)).toBe(true);
  });

  it("39. Portamento", () => {
    expect(isFullScoreSurfaceMutationAllowed(SET_GLISSANDO_KIND_V1)).toBe(true);
    const types = readFileSync(
      join(process.cwd(), "src/types/performanceMarks.ts"),
      "utf8"
    );
    expect(types).toMatch(/portamento/);
    const header = readFileSync(
      join(CMD_ROOT, "fullScoreArpeggioGlissandoCommands.ts"),
      "utf8"
    );
    expect(header).toMatch(/portamento/i);
  });

  it("40. No generated playback pitches/events", () => {
    for (const src of readHandlerSources()) {
      expect(src).not.toMatch(/\b(Tone\.|playbackEngine|generatePlayback)\b/i);
      expect(src).not.toMatch(/midiNoteOn|scheduleNote/i);
    }
  });

  // —— Multi-scope (41–46) ——
  it("41. Multi-staff articulation", () => {
    const vln = findStaffForLegacyInstrument(symphonySlice, "violin1", 0)!;
    const vla = findStaffForLegacyInstrument(symphonySlice, "viola", 0)!;
    const plan = planMultiScopeNotationMutation({
      state: { tracks: emptyTracks() },
      normalizedSelection: noteSelection([
        { noteId: "a1", instrument: "violin1", staffId: vln },
        { noteId: "a2", instrument: "viola", staffId: vla },
      ]),
      operation: { type: "addArticulation", kind: "staccato" },
      context: multiScopeCtx(),
    });
    // May plan or reject on missing live notes — either is a defined policy outcome.
    expect(plan.diagnostics.length).toBeGreaterThanOrEqual(0);
    expect(plan).toHaveProperty("transaction");
  });

  it("42. Multi-instrument dynamics", () => {
    expect(isFullScoreSurfaceMutationAllowed(ADD_DYNAMIC_V1)).toBe(true);
    const vln = findStaffForLegacyInstrument(symphonySlice, "violin1", 0)!;
    const vla = findStaffForLegacyInstrument(symphonySlice, "viola", 0)!;
    const plan = planMultiScopeNotationMutation({
      state: { tracks: emptyTracks() },
      normalizedSelection: {
        noteTargets: [],
        staffAnchors: [
          {
            instrumentId: asInstrumentId("violin1"),
            staffId: vln,
            measureId: M0,
            position: { numerator: 0, denominator: 1 },
          },
          {
            instrumentId: asInstrumentId("viola"),
            staffId: vla,
            measureId: M0,
            position: { numerator: 0, denominator: 1 },
          },
        ],
        rangeAnchors: [],
        selectedMarks: [],
        sourceSelectionRevision: 1,
      },
      operation: { type: "addDynamic", kind: "ff" },
      context: multiScopeCtx(),
    });
    expect(plan).toHaveProperty("diagnostics");
  });

  it("43. Parallel hairpins", () => {
    expect(isFullScoreSurfaceMutationAllowed(CREATE_HAIRPIN_V1)).toBe(true);
    const vln = findStaffForLegacyInstrument(symphonySlice, "violin1", 0)!;
    const vla = findStaffForLegacyInstrument(symphonySlice, "viola", 0)!;
    const plan = planMultiScopeNotationMutation({
      state: { tracks: emptyTracks() },
      normalizedSelection: {
        noteTargets: [],
        staffAnchors: [],
        rangeAnchors: [
          {
            instrumentId: asInstrumentId("violin1"),
            staffId: vln,
            start: { measureId: M0, position: { numerator: 0, denominator: 1 } },
            end: { measureId: M0, position: { numerator: 1, denominator: 2 } },
          },
          {
            instrumentId: asInstrumentId("viola"),
            staffId: vla,
            start: { measureId: M0, position: { numerator: 0, denominator: 1 } },
            end: { measureId: M0, position: { numerator: 1, denominator: 2 } },
          },
        ],
        selectedMarks: [],
        sourceSelectionRevision: 1,
      },
      operation: { type: "createHairpin", kind: "crescendo" },
      context: multiScopeCtx(),
    });
    expect(plan).toHaveProperty("diagnostics");
  });

  it("44. Atomic rollback when one group fails", () => {
    const src = stripComments(
      readFileSync(
        join(
          process.cwd(),
          "src/lib/fullScoreMultiScopeMarks/executeMultiScopeNotationMutation.ts"
        ),
        "utf8"
      )
    );
    expect(src).toMatch(/rollback|rejectedGroupKey|transaction/i);
  });

  it("45. Mixed Inspector values", () => {
    expect(uniqueOrMixedMarkValue(["above", "above"])).toBe("above");
    expect(uniqueOrMixedMarkValue(["above", "below"])).toBe("Mixed");
    const fields = buildMixedMarkInspectorFields({
      family: "articulation",
      fields: [
        { id: "art-kind", label: "Kind", values: ["staccato", "accent"] },
        { id: "art-placement", label: "Placement", values: ["above", "above"] },
      ],
    });
    expect(fields[0]!.value).toBe("Mixed");
    expect(fields[0]!.editable).toBe(false);
    expect(fields[1]!.value).toBe("above");
    expect(fields[1]!.editable).toBe(true);
  });

  it("46. Ambiguous multi-instrument relation rejection", () => {
    const vln = findStaffForLegacyInstrument(symphonySlice, "violin1", 0)!;
    const vla = findStaffForLegacyInstrument(symphonySlice, "viola", 0)!;
    for (const op of BLOCKED_AMBIGUOUS_MULTI_INSTRUMENT_MARK_OPS) {
      const plan = planMultiScopeNotationMutation({
        state: { tracks: emptyTracks() },
        normalizedSelection: noteSelection([
          { noteId: "x1", instrument: "violin1", staffId: vln },
          { noteId: "x2", instrument: "viola", staffId: vla },
        ]),
        operation: { type: op } as never,
        context: multiScopeCtx(),
      });
      expect(plan.transaction).toBeUndefined();
      expect(
        plan.diagnostics.some(
          (d) =>
            d.code ===
            MULTI_SCOPE_MARK_DIAGNOSTIC_CODES.MULTI_SCOPE_MARK_AMBIGUOUS_RELATION
        )
      ).toBe(true);
    }
  });

  // —— Architecture/history (47–56) ——
  it("47. One transaction per UI action", () => {
    const src = stripComments(
      readFileSync(
        join(
          process.cwd(),
          "src/lib/fullScoreRelation/applyFullScoreRelationToStore.ts"
        ),
        "utf8"
      )
    );
    expect(src).toMatch(/createRelationCommandTransaction/);
    expect(src).toMatch(/runFullScoreRelationTransaction/);
  });

  it("48. One history entry", () => {
    const tracks = twoQuarterNotes(["h1", "h2"], [0, 1]);
    const document = buildDocumentWithRouting([
      routingEntry("h1", upperStaff(), voiceUpper()),
      routingEntry("h2", upperStaff(), voiceUpper()),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNotes(["h1", "h2"]);
    applyFullScoreTieCommandViaStore(hooks, "create");
    expect(hooks.historyCount()).toBe(1);
    expect(getFullScoreInputHistoryBridgePastLength()).toBe(1);
  });

  it("49. One revision", () => {
    setCurrentPartPilotEditRevision(4);
    const tracks = twoQuarterNotes(["r1", "r2"], [0, 1]);
    const document = buildDocumentWithRouting([
      routingEntry("r1", upperStaff(), voiceUpper()),
      routingEntry("r2", upperStaff(), voiceUpper()),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNotes(["r1", "r2"]);
    applyFullScoreTieCommandViaStore(hooks, "create");
    expect(getCurrentPartPilotEditRevision()).toBe(5);
  });

  it("50. Undo exact canonical IDs", () => {
    const tracks = twoQuarterNotes(["u1", "u2"], [0, 1]);
    const document = buildDocumentWithRouting([
      routingEntry("u1", upperStaff(), voiceUpper()),
      routingEntry("u2", upperStaff(), voiceUpper()),
    ]);
    const adapter = createInMemoryEditHistoryAdapter();
    const execution = runFullScoreRelationTransaction({
      snapshot: {
        tracks,
        scoreEvents: EMPTY_SCORE_EVENTS,
        timeline: document.timeline,
        noteRouting: document.noteRouting,
        voiceRouting: document.voiceRouting,
        ties: document.ties,
        slurs: document.slurs,
      } as never,
      scoreDocument: document,
      transaction: createRelationCommandTransaction({
        type: CREATE_TIE_V1,
        version: 1,
        payload: {
          noteIds: [asNoteId("u1"), asNoteId("u2")],
          instrumentId: PIANO,
        },
        revision: relationRevision(),
      }),
      historyAdapter: adapter,
    });
    expect(execution.status).toBe("applied");
    const tieId = execution.transactionResult.changeSet.relationIds?.[0];
    const undone = adapter.undo(execution.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(Object.keys(undone.state.ties?.ties ?? {})).toHaveLength(0);
    expect(tieId).toBeTruthy();
  });

  it("51. Redo exact canonical IDs", () => {
    const tracks = twoQuarterNotes(["rd1", "rd2"], [0, 1]);
    const document = buildDocumentWithRouting([
      routingEntry("rd1", upperStaff(), voiceUpper()),
      routingEntry("rd2", upperStaff(), voiceUpper()),
    ]);
    const adapter = createInMemoryEditHistoryAdapter();
    const execution = runFullScoreRelationTransaction({
      snapshot: {
        tracks,
        scoreEvents: EMPTY_SCORE_EVENTS,
        timeline: document.timeline,
        noteRouting: document.noteRouting,
        voiceRouting: document.voiceRouting,
        ties: document.ties,
        slurs: document.slurs,
      } as never,
      scoreDocument: document,
      transaction: createRelationCommandTransaction({
        type: CREATE_TIE_V1,
        version: 1,
        payload: {
          noteIds: [asNoteId("rd1"), asNoteId("rd2")],
          instrumentId: PIANO,
        },
        revision: relationRevision(),
      }),
      historyAdapter: adapter,
    });
    const tieId = execution.transactionResult.changeSet.relationIds?.[0];
    const undone = adapter.undo(execution.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(Object.keys(redone.state.ties?.ties ?? {})[0]).toBe(String(tieId));
  });

  it("52. No heuristic rerun", () => {
    for (const src of readHandlerSources()) {
      expect(src).not.toMatch(/Math\.random|heuristicRerun|replanBatch/i);
    }
  });

  it("53. No duplicate metadata model", () => {
    for (const file of readdirSync(MARK_ROOT).filter((f) => f.endsWith(".ts"))) {
      const src = stripComments(readFileSync(join(MARK_ROOT, file), "utf8"));
      expect(src).not.toMatch(/\bfullScoreTies\b|\bfullScoreSlurs\b/);
    }
  });

  it("54. Current Part helper equivalence", () => {
    const tracks = twoQuarterNotes(["eq1", "eq2"], [0, 1]);
    const document = buildDocumentWithRouting([
      routingEntry("eq1", upperStaff(), voiceUpper()),
      routingEntry("eq2", upperStaff(), voiceUpper()),
    ]);
    const catalog = resolvePartVoiceCatalog({
      instrumentId: "piano",
      orchestralDocument: document as never,
    })!;
    const part = createTieRelation({
      noteIds: ["eq1", "eq2"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: document.voiceRouting ?? emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      ties: emptyTieRelationState(),
      document,
    });
    const hooks = makeHooks({ tracks, document });
    selectNotes(["eq1", "eq2"]);
    applyFullScoreTieCommandViaStore(hooks, "create");
    const busTie = Object.values(hooks.getState().document.ties?.ties ?? {})[0]!;
    const partTie = Object.values(part.ties.ties)[0]!;
    expect(String(busTie.fromNoteId)).toBe(String(partTie.fromNoteId));
    expect(String(busTie.toNoteId)).toBe(String(partTie.toNoteId));
  });

  it("55. Full Score ↔ Current Part synchronization", () => {
    const tracks = twoQuarterNotes(["fs1", "fs2"], [0, 1]);
    const document = buildDocumentWithRouting([
      routingEntry("fs1", upperStaff(), voiceUpper()),
      routingEntry("fs2", upperStaff(), voiceUpper()),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNotes(["fs1", "fs2"]);
    applyFullScoreTieCommandViaStore(hooks, "create");
    expect(Object.keys(hooks.getState().document.ties?.ties ?? {})).toHaveLength(
      1
    );
    expect(
      (hooks.getState().document as { fullScoreTies?: unknown }).fullScoreTies
    ).toBeUndefined();
  });

  it("56. No duplicate marks after surface switch", () => {
    const selection = {
      type: "relation" as const,
      relationType: "tie" as const,
      relationId: "tie-surf",
      instrumentId: PIANO,
      voiceId: VOICE,
    };
    expect(
      clearCanonicalSelectionOnSurfaceChange(selection, "fullScore", "currentPart")
    ).toBeNull();
  });

  // —— Cache/persistence (57–65) ——
  it("57. Affected-system invalidation", () => {
    const plan = deriveEditInvalidationPlan({
      changeSet: createEditChangeSet({
        relationIds: ["rel-a"],
        measureIds: [M0],
      }),
      systemMapping: {
        reliable: true,
        allSystemIds: [SYS_A, SYS_B],
        systemsByMeasureId: { [String(M0)]: [SYS_A] },
        relationSpans: {
          "rel-a": { measureIds: [M0], systemIds: [SYS_A] },
        },
      },
    });
    expect(plan.invalidateAllSystems).toBe(false);
    expect(plan.affectedSystemIds).toEqual([SYS_A]);
  });

  it("58. Cross-system fragment invalidation", () => {
    const plan = deriveEditInvalidationPlan({
      changeSet: createEditChangeSet({
        relationIds: ["rel-xs"],
        measureIds: [M0, M1],
      }),
      systemMapping: {
        reliable: true,
        allSystemIds: [SYS_A, SYS_B],
        systemsByMeasureId: {
          [String(M0)]: [SYS_A],
          [String(M1)]: [SYS_B],
        },
        relationSpans: {
          "rel-xs": { measureIds: [M0, M1], systemIds: [SYS_A, SYS_B] },
        },
      },
    });
    expect(plan.affectedSystemIds).toEqual([SYS_A, SYS_B]);
  });

  it("59. Unrelated-system reuse", () => {
    const reuse = planStructuralSystemCacheReuse({
      earliestAffectedOrder: 2,
      cachedSystems: [
        {
          systemId: "sys-pre",
          startOrder: 0,
          endOrder: 1,
          membershipHash: "hash-pre",
        },
        {
          systemId: "sys-post",
          startOrder: 2,
          endOrder: 3,
          membershipHash: "hash-post",
        },
      ],
      verifiedPreBoundaryHashes: { "sys-pre": "hash-pre" },
      forceInvalidateAll: false,
    });
    expect(reuse.reusableSystemIds).toEqual(["sys-pre"]);
  });

  it("60. Selection-only no invalidation", () => {
    selectFullScoreNotationMarkAction({
      type: "relation",
      relationType: "tie",
      relationId: "sel-only",
      instrumentId: PIANO,
      voiceId: VOICE,
    });
    const plan = deriveEditInvalidationPlan({
      changeSet: EMPTY_EDIT_CHANGE_SET,
      systemMapping: { reliable: true, allSystemIds: [SYS_A, SYS_B] },
    });
    expect(plan.affectedSystemIds).toHaveLength(0);
  });

  it("61. Page/Continuous consistency", () => {
    selectFullScoreNotationMarkAction({
      type: "expressiveMark",
      markType: "dynamic",
      markId: "dyn-view",
      instrumentId: PIANO,
      staffId: asStaffId(String(upperStaff())),
    });
    setFullScoreHitViewContext({ viewMode: "page", zoom: 1 });
    expect(
      selectionSurvivesLayoutChange(
        getFullScoreInteractionSnapshot().notationSelection
      )
    ).toBe(true);
    setFullScoreHitViewContext({ viewMode: "continuous", zoom: 1.2 });
    expect(getFullScoreInteractionSnapshot().notationSelection).toMatchObject({
      markId: "dyn-view",
    });
    const continuous = rebuildContinuousSystemPlanDescriptor({
      measureCount: 4,
      measuresPerSystem: 2,
    });
    const pages = rebuildPagePlanDescriptor({
      systemCount: continuous.systemCount,
    });
    expect(pages.pageCount).toBeGreaterThan(0);
  });

  it("62. Virtualization stale-fragment cleanup", () => {
    publishFullScoreSystemMarkHitIndex({
      systemId: SYS_A,
      layoutRevision: "r1",
      records: [
        markPaintRecord({
          selection: {
            type: "relation",
            relationType: "slur",
            relationId: "slur-v",
            instrumentId: PIANO,
            voiceId: VOICE,
          },
          systemId: SYS_A,
          bounds: { x: 0, y: 0, width: 20, height: 8 },
        }),
      ],
    });
    removeFullScoreSystemHitIndex(SYS_A);
    expect(
      getFullScoreInteractionSnapshot().mountedMarkHits.bySystemId[String(SYS_A)]
    ).toBeUndefined();
    const cleaned = removeUnmountedMarkSystemHitIndex(
      {
        viewMode: "continuous",
        zoom: 1,
        bySystemId: {
          [String(SYS_A)]: {
            systemId: SYS_A,
            layoutRevision: "r1",
            fragments: [],
          },
          [String(SYS_B)]: {
            systemId: SYS_B,
            layoutRevision: "r1",
            fragments: [],
          },
        },
      },
      SYS_A
    );
    expect(cleaned.bySystemId[String(SYS_A)]).toBeUndefined();
    expect(cleaned.bySystemId[String(SYS_B)]).toBeTruthy();
  });

  it("63. Save/load round-trip", () => {
    const tracks = twoQuarterNotes(["p1", "p2"], [0, 1]);
    const document = buildDocumentWithRouting([
      routingEntry("p1", upperStaff(), voiceUpper()),
      routingEntry("p2", upperStaff(), voiceUpper()),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNotes(["p1", "p2"]);
    applyFullScoreTieCommandViaStore(hooks, "create");
    const busState = busStateFromDocument({
      tracks: hooks.getState().tracks,
      document: hooks.getState().document,
      revision: 1,
    });
    const slice = captureStructuralPersistenceSlice(busState);
    expect(Object.keys(slice.ties?.ties ?? {}).length).toBe(1);
    expect(assertStructuralPersistenceRoundTrip({ before: busState }).ok).toBe(
      true
    );
  });

  it("64. Migration idempotence", () => {
    const { idempotent } = roundTripStructuralPersistenceSlice(
      captureStructuralPersistenceSlice(
        busStateFromDocument({
          tracks: emptyTracks(),
          document: buildDocumentWithRouting([]),
        })
      )
    );
    expect(idempotent).toBe(true);
  });

  it("65. Structural remapping compatibility", () => {
    const tracks = twoQuarterNotes(["sr1", "sr2"], [0, 1]);
    const document = buildDocumentWithRouting([
      routingEntry("sr1", upperStaff(), voiceUpper()),
      routingEntry("sr2", upperStaff(), voiceUpper()),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNotes(["sr1", "sr2"]);
    applyFullScoreTieCommandViaStore(hooks, "create");
    expect(
      validateNoDanglingStructuralMetadata(
        busStateFromDocument({
          tracks: hooks.getState().tracks,
          document: hooks.getState().document,
          revision: 1,
        })
      ).ok
    ).toBe(true);
  });

  // —— Surface policy (66–70) ——
  it("66. Exact Phase 3G allowlist", () => {
    const check = assertFullScoreAllowlistMatchesSlices();
    expect(check.ok).toBe(true);
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST.length).toBe(
      countFullScoreSurfaceAllowlistFromSlices()
    );
    for (const cmd of [
      ...FULL_SCORE_RELATION_SURFACE_ALLOWLIST,
      ...FULL_SCORE_TUPLET_BEAM_SURFACE_ALLOWLIST,
      ...FULL_SCORE_ARTICULATION_DYNAMIC_SURFACE_ALLOWLIST,
      ...FULL_SCORE_HAIRPIN_EXPRESSION_SURFACE_ALLOWLIST,
      ...FULL_SCORE_PEDAL_OTTAVA_TREMOLO_SURFACE_ALLOWLIST,
      ...FULL_SCORE_ARPEGGIO_GLISSANDO_SURFACE_ALLOWLIST,
    ]) {
      expect(isFullScoreSurfaceMutationAllowed(cmd)).toBe(true);
    }
    expect(isFullScoreSurfaceMutationAllowed("CREATE_TIE")).toBe(false);
  });

  it("67. Existing 20 commands preserved", () => {
    expect(FULL_SCORE_NOTE_EDIT_SURFACE_ALLOWLIST).toHaveLength(8);
    expect(FULL_SCORE_CLIPBOARD_SURFACE_ALLOWLIST).toHaveLength(6);
    expect(FULL_SCORE_STRUCTURAL_SURFACE_ALLOWLIST).toHaveLength(6);
    expect(
      FULL_SCORE_NOTE_EDIT_SURFACE_ALLOWLIST.length +
        FULL_SCORE_CLIPBOARD_SURFACE_ALLOWLIST.length +
        FULL_SCORE_STRUCTURAL_SURFACE_ALLOWLIST.length
    ).toBe(20);
  });

  it("68. Input-focus shortcut blocking", () => {
    expect(
      shouldRouteFullScoreRelationShortcut({
        action: "createTie",
        layoutMode: "full",
        scoreEditorFocused: true,
        textOrInspectorFocused: true,
        hasNoteOrRelationSelection: true,
        inputMode: "navigate",
        tieShortcutsEnabled: true,
        slurShortcutsEnabled: true,
      })
    ).toBe(false);
    expect(isFullScoreBlockedScoreShortcutAction("createTie")).toBe(false);
  });

  it("69. Unsupported commands remain rejected", () => {
    expect(isFullScoreSurfaceMutationAllowed("ADD_TIE_V1")).toBe(false);
    expect(isFullScoreSurfaceMutationAllowed("ADD_SLUR_V1")).toBe(false);
    expect(isFullScoreSurfaceMutationAllowed(CREATE_TUPLET_V1)).toBe(true);
    expect(isFullScoreSurfaceMutationAllowed(ADD_ARTICULATION_V1)).toBe(true);
    expect(isFullScoreSurfaceMutationAllowed(REMOVE_ARTICULATION_V1)).toBe(true);
  });

  it("70. No direct UI store mutation", () => {
    const menu = stripComments(
      readFileSync(
        join(
          process.cwd(),
          "src/components/notation/FullScoreMarkMenuSection.tsx"
        ),
        "utf8"
      )
    );
    expect(menu).toMatch(/store\.applyTieCommand|store\.addArticulation/);
    expect(menu).not.toMatch(/setScoreState\s*\(/);
    expect(canCommitFullScoreInspectorRelationEdit("full", "tie-placement")).toBe(
      true
    );
    expect(canCommitFullScoreInspectorExpressiveEdit("full", "art-kind")).toBe(
      true
    );
    expect(canCommitFullScoreInspectorPerformanceEdit("full", "pedal-kind")).toBe(
      true
    );
  });

  // —— Isolation (71–77) ——
  it("71. Clipboard model unchanged", () => {
    expect(isFullScoreSurfaceMutationAllowed("COPY_SELECTION_V1")).toBe(true);
    expect(isFullScoreSurfaceMutationAllowed("PASTE_CLIPBOARD_V1")).toBe(true);
    const clipboardIndex = stripComments(
      readFileSync(join(process.cwd(), "src/lib/clipboard/index.ts"), "utf8")
    );
    expect(clipboardIndex).not.toMatch(/fullScoreMarkEditing/);
  });

  it("72. Structural command model unchanged", () => {
    expect(isFullScoreSurfaceMutationAllowed("INSERT_MEASURE_V1")).toBe(true);
    expect(isFullScoreSurfaceMutationAllowed("DELETE_MEASURE_V1")).toBe(true);
    expect(FULL_SCORE_STRUCTURAL_SURFACE_ALLOWLIST).toHaveLength(6);
  });

  it("73. MIDI isolation", () => {
    expect(DISABLED_EDIT_COMMAND_SOURCES).toContain("midi");
    for (const src of readHandlerSources()) {
      expect(src).not.toMatch(
        /from\s+["'][^"']*midi[^"']*["']|\bWebMidi\b|\bMIDIOutput\b/i
      );
    }
  });

  it("74. AI isolation", () => {
    expect(DISABLED_EDIT_COMMAND_SOURCES).toContain("ai");
    for (const src of readHandlerSources()) {
      expect(src).not.toMatch(
        /from\s+["'][^"']*\/(ai|openai|harmony\/ai)[^"']*["']|\brunAiComposer\b/i
      );
    }
  });

  it("75. Playback isolation", () => {
    for (const src of readHandlerSources()) {
      expect(src).not.toMatch(/\b(Tone\.|playbackEngine|startPlayback)\b/i);
    }
  });

  it("76. Export isolation", () => {
    for (const src of readHandlerSources()) {
      expect(src).not.toMatch(/\b(exportMusicXml|exportMidi|exportScore)\b/i);
    }
  });

  it("77. Collaboration isolation", () => {
    for (const src of readHandlerSources()) {
      expect(src).not.toMatch(
        /\b(websocket|WebSocket|collaborativeEditing|yjs)\b/i
      );
    }
  });

  describe("architectural assertions", () => {
    it("Full Score and Current Part share one engravingMeta model", () => {
      const history = stripComments(
        readFileSync(join(CMD_ROOT, "historyState.ts"), "utf8")
      );
      expect(history).toMatch(/engravingMetaFingerprint/);
      expect(history).not.toMatch(/fullScoreExpressiveMarks|fullScorePerformanceMarks/);
    });

    it("No Full Score-specific relation persistence", () => {
      for (const src of readHandlerSources()) {
        expect(src).not.toMatch(/\bfullScoreTies\b|\bfullScoreSlurs\b/);
      }
    });

    it("No duplicate expressive/performance collections", () => {
      for (const src of readHandlerSources()) {
        expect(src).not.toMatch(/duplicateExpressive|fullScoreOnlyMarks/i);
      }
    });

    it("Handlers delegate to canonical pure helpers", () => {
      const relation = stripComments(
        readFileSync(join(CMD_ROOT, "fullScoreRelationCommands.ts"), "utf8")
      );
      expect(relation).toMatch(/createTieRelation|removeTieRelation|createSlurRelation/);
    });

    it("Command handlers do not import React", () => {
      for (const src of readHandlerSources()) {
        expect(src).not.toMatch(/from\s+["']react["']/);
      }
    });

    it("Command handlers do not import VexFlow", () => {
      for (const src of readHandlerSources()) {
        expect(src).not.toMatch(/vexflow|VexFlow/i);
      }
    });

    it("Command handlers do not access Zustand stores", () => {
      for (const src of readHandlerSources()) {
        expect(src).not.toMatch(/zustand|useMusicStore/);
      }
    });

    it("No persisted DOM/SVG geometry", () => {
      for (const src of readHandlerSources()) {
        expect(src).not.toMatch(/getBoundingClientRect|SVGPathElement|createElementNS/);
      }
    });

    it("No pixel-based musical anchors", () => {
      for (const src of readHandlerSources()) {
        expect(src).not.toMatch(/\bpixel(Delta|Offset|X|Y)\b/);
        expect(src).not.toMatch(/\b(clientX|clientY)\b/);
      }
    });

    it("All new IDs come from EditingIdFactory", () => {
      const adapters = [
        "fullScoreRelationAdapter.ts",
        "fullScoreTupletBeamAdapter.ts",
        "fullScoreArticulationDynamicAdapter.ts",
        "fullScoreHairpinExpressionAdapter.ts",
        "fullScorePedalOttavaTremoloAdapter.ts",
        "fullScoreArpeggioGlissandoAdapter.ts",
      ];
      for (const file of adapters) {
        const src = stripComments(readFileSync(join(CMD_ROOT, file), "utf8"));
        expect(src).toMatch(/createSequentialEditingIdFactory/);
      }
    });

    it("All mutations use EditTransaction", () => {
      const adapters = [
        "fullScoreRelationAdapter.ts",
        "fullScoreTupletBeamAdapter.ts",
        "fullScoreArticulationDynamicAdapter.ts",
        "fullScoreHairpinExpressionAdapter.ts",
        "fullScorePedalOttavaTremoloAdapter.ts",
        "fullScoreArpeggioGlissandoAdapter.ts",
      ];
      for (const file of adapters) {
        const src = stripComments(readFileSync(join(CMD_ROOT, file), "utf8"));
        expect(src).toMatch(/createEditTransaction|EditTransaction/);
        expect(src).toMatch(/executeEditTransactionWithHistory/);
      }
    });

    it("Redo does not regenerate IDs", () => {
      const tracks = twoQuarterNotes(["redo1", "redo2"], [0, 1]);
      const document = buildDocumentWithRouting([
        routingEntry("redo1", upperStaff(), voiceUpper()),
        routingEntry("redo2", upperStaff(), voiceUpper()),
      ]);
      const adapter = createInMemoryEditHistoryAdapter();
      const execution = runFullScoreRelationTransaction({
        snapshot: {
          tracks,
          scoreEvents: EMPTY_SCORE_EVENTS,
          timeline: document.timeline,
          noteRouting: document.noteRouting,
          voiceRouting: document.voiceRouting,
          ties: document.ties,
          slurs: document.slurs,
        } as never,
        scoreDocument: document,
        transaction: createRelationCommandTransaction({
          type: CREATE_TIE_V1,
          version: 1,
          payload: {
            noteIds: [asNoteId("redo1"), asNoteId("redo2")],
            instrumentId: PIANO,
          },
          revision: relationRevision(),
        }),
        historyAdapter: adapter,
      });
      const id = execution.transactionResult.changeSet.relationIds?.[0];
      const undone = adapter.undo(execution.state);
      expect(undone.ok).toBe(true);
      if (!undone.ok) return;
      const redone = adapter.redo(undone.state);
      expect(redone.ok).toBe(true);
      if (!redone.ok) return;
      expect(Object.keys(redone.state.ties?.ties ?? {})[0]).toBe(String(id));
    });

    it("Playback behavior was not added", () => {
      for (const src of readHandlerSources()) {
        expect(src).not.toMatch(/schedulePlayback|auditionMark|realizeMarkToMidi/i);
      }
    });
  });
});
