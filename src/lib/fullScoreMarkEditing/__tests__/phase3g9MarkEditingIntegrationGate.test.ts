/**
 * Phase 3G.9 — Full Score notation mark history, cache, persistence, and
 * surface activation integration gate.
 *
 * Hardens Phase 3G ops. No new mark types. No Phase 3G.10.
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
} from "@/types/orchestralScore";
import { emptySlurRelationState } from "@/types/notationSlur";
import { asTieRelationId, emptyTieRelationState } from "@/types/notationTie";
import {
  asArticulationId,
  emptyExpressiveMarkState,
  pruneExpressiveMarksForNotes,
} from "@/types/expressiveMarks";
import {
  asArpeggioId,
  asGlissandoId,
  emptyPerformanceMarkState,
} from "@/types/performanceMarks";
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
  normalizeArpeggioMarksAfterNoteDeletion,
  normalizeGlissandosAfterNoteDeletion,
} from "@/lib/notation/performance";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import { pruneTieRelations } from "@/types/notationTie";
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
  DELETE_FULL_SCORE_NOTES_V1,
  FULL_SCORE_DELETE_COMMAND_VERSION,
  asEditCommandId,
  asEditRevision,
  createEditChangeSet,
  createEditCommandContext,
  createEditCommandEnvelope,
  createEditCommandRegistry,
  createEmptyCommandBusHistoryState,
  createInMemoryEditHistoryAdapter,
  createSequentialEditingIdFactory,
  deriveEditInvalidationPlan,
  dispatchEditCommand,
  isFullScoreSurfaceMutationAllowed,
  registerFullScoreDeleteHandlers,
  setCurrentPartPilotEditRevision,
  getCurrentPartPilotEditRevision,
  withCommandBusHistoryFields,
  type CommandBusHistoryState,
} from "@/lib/editing/commandBus";
import {
  CREATE_TIE_V1,
  CREATE_SLUR_V1,
} from "@/lib/editing/commandBus/fullScoreRelationCommands";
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
  canCommitFullScoreInspectorHairpinExpressionEdit,
  canCommitFullScoreInspectorPerformanceEdit,
  isFullScoreBlockedScoreShortcutAction,
} from "@/lib/fullScoreInteraction/readOnlyMutationPolicy";
import type { FullScoreEditStoreHooks } from "@/lib/fullScoreEdit/applyFullScoreEditToStore";
import {
  applyFullScoreTieCommandViaStore,
  shouldRouteFullScoreRelationShortcut,
} from "@/lib/fullScoreRelation";
import {
  assertFullScoreAllowlistMatchesSlices,
  countFullScoreSurfaceAllowlistFromSlices,
  BLOCKED_AMBIGUOUS_MULTI_INSTRUMENT_MARK_OPS,
} from "@/lib/fullScoreMarkEditing";
import {
  planMultiScopeNotationMutation,
  MULTI_SCOPE_MARK_DIAGNOSTIC_CODES,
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
  markPaintRecord,
  removeUnmountedMarkSystemHitIndex,
  selectionSurvivesLayoutChange,
} from "@/lib/notationSelection";
import { buildSymphonyStandardTemplate } from "@/lib/orchestralScore/templates/symphonyStandard";

const MODULE_ROOT = join(process.cwd(), "src/lib/fullScoreMarkEditing");
const PIANO = asInstrumentId("piano");
const SYS_A = asSystemId("sys-a");
const SYS_B = asSystemId("sys-b");
const M0 = asMeasureId("m-0");
const M1 = asMeasureId("m-1");
const projectId = asProjectId("phase3g9");
const template = buildSymphonyStandardTemplate(projectId);
const symphonySlice = {
  instruments: template.instruments,
  staves: template.staves,
  staffTrackMappings: template.mappings,
};

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function readMarkEditingSources(): string[] {
  const files = readdirSync(MODULE_ROOT)
    .filter((f) => f.endsWith(".ts") && !f.startsWith("__"))
    .map((f) => join(MODULE_ROOT, f));
  files.push(
    join(process.cwd(), "src/components/notation/FullScoreMarkMenuSection.tsx")
  );
  return files;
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
    title: "3G.9",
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

function noteEntity(
  noteId: string,
  opts?: { staffIndex?: 0 | 1; systemId?: typeof SYS_A; measureId?: typeof M0 }
): FullScoreEntityRef {
  const staff = opts?.staffIndex === 1 ? lowerStaff() : upperStaff();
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
    measureId: opts?.measureId ?? M0,
    systemId: opts?.systemId ?? SYS_A,
  };
}

function selectTwoNotes(ids: [string, string]) {
  selectFullScoreEntityAction(noteEntity(ids[0]));
  toggleFullScoreEntityAction(noteEntity(ids[1]));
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

function relationRevision() {
  return asEditRevision(getCurrentPartPilotEditRevision());
}

function busStateFromDocument(input: {
  tracks: Tracks;
  document: ReturnType<typeof buildDocumentWithRouting>;
  revision?: number;
}): CommandBusHistoryState {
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

function makeDeleteRegistry() {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  expect(registerFullScoreDeleteHandlers(registry).ok).toBe(true);
  return registry;
}

function deleteCtx() {
  return createEditCommandContext({
    surface: "fullScore",
    currentRevision: asEditRevision(0),
    readOnly: false,
    idFactory: createSequentialEditingIdFactory({ prefix: "g9" }),
    activeInstrumentId: PIANO,
    scoreDocument: symphonySlice,
    voiceDefinitions: resolvePartVoiceCatalog({
      instrumentId: "piano",
      orchestralDocument: {
        ...symphonySlice,
        noteRouting: emptyNoteRoutingState(),
      } as never,
    })!.voices,
    measures: [
      { id: M0, order: 0 },
      { id: M1, order: 1 },
    ],
    measureBeats: 4,
  });
}

function dispatchDelete(state: CommandBusHistoryState, noteIds: string[]) {
  return dispatchEditCommand({
    registry: makeDeleteRegistry(),
    state,
    command: createEditCommandEnvelope({
      id: asEditCommandId(`del-${noteIds.join("-")}`),
      type: DELETE_FULL_SCORE_NOTES_V1,
      version: FULL_SCORE_DELETE_COMMAND_VERSION,
      source: "fullScore",
      payload: {
        noteIds: noteIds.map((id) => asNoteId(id)),
        deletionMode: "selectedNotes",
      },
    }),
    context: deleteCtx(),
  });
}

function noteSelection(
  entries: Array<{ noteId: string; instrument: string; staffId: ReturnType<typeof upperStaff> }>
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

beforeEach(() => {
  resetFullScoreInteractionForTests();
  resetFullScoreInputHistoryBridgeForTests();
  resetFullScoreRelationRegistryForTests();
  setCurrentPartPilotEditRevision(0);
});

describe("Phase 3G.9 mark editing integration gate", () => {
  it("1. One history entry per mark operation", () => {
    const tracks = twoQuarterNotes(["h1", "h2"], [0, 1]);
    const document = buildDocumentWithRouting([
      routingEntry("h1", upperStaff(), voiceUpper()),
      routingEntry("h2", upperStaff(), voiceUpper()),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectTwoNotes(["h1", "h2"]);
    applyFullScoreTieCommandViaStore(hooks, "create");
    expect(hooks.historyCount()).toBe(1);
    expect(getFullScoreInputHistoryBridgePastLength()).toBe(1);
  });

  it("2. One revision per operation", () => {
    setCurrentPartPilotEditRevision(5);
    const tracks = twoQuarterNotes(["rev1", "rev2"], [0, 1]);
    const document = buildDocumentWithRouting([
      routingEntry("rev1", upperStaff(), voiceUpper()),
      routingEntry("rev2", upperStaff(), voiceUpper()),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectTwoNotes(["rev1", "rev2"]);
    applyFullScoreTieCommandViaStore(hooks, "create");
    expect(getCurrentPartPilotEditRevision()).toBe(6);
  });

  it("3. Stable IDs through Undo/Redo", () => {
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
    expect(tieId).toBeTruthy();
    const undone = adapter.undo(execution.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(Object.keys(undone.state.ties?.ties ?? {})).toHaveLength(0);
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(Object.keys(redone.state.ties?.ties ?? {})[0]).toBe(String(tieId));
  });

  it("4. Cross-system fragments restore", () => {
    const tracks = twoQuarterNotes(["xs1", "xs2"], [0, 8]);
    const document = buildDocumentWithRouting([
      routingEntry("xs1", upperStaff(), voiceUpper()),
      routingEntry("xs2", upperStaff(), voiceUpper()),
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
        type: CREATE_SLUR_V1,
        version: 1,
        payload: {
          noteIds: [asNoteId("xs1"), asNoteId("xs2")],
          instrumentId: PIANO,
        },
        revision: relationRevision(),
      }),
      historyAdapter: adapter,
      systemMapping: {
        reliable: true,
        allSystemIds: [SYS_A, SYS_B],
        systemsByMeasureId: {
          [String(M0)]: [SYS_A],
          [String(M1)]: [SYS_B],
        },
        relationSpans: {},
      },
    });
    expect(execution.status).toBe("applied");
    const slurId = execution.transactionResult.changeSet.relationIds?.[0];
    expect(slurId).toBeTruthy();
    const plan = deriveEditInvalidationPlan({
      changeSet: createEditChangeSet({
        relationIds: [String(slurId)],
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
          [String(slurId)]: {
            measureIds: [M0, M1],
            systemIds: [SYS_A, SYS_B],
          },
        },
      },
    });
    expect(plan.affectedSystemIds).toEqual([SYS_A, SYS_B]);
    const undone = adapter.undo(execution.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(Object.keys(redone.state.slurs?.slurs ?? {})[0]).toBe(String(slurId));
  });

  it("5. Dependency cleanup", () => {
    const staff = upperStaff();
    const voice = voiceUpper();
    const a = createNote({
      id: "dep1",
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      writtenDuration: "q",
    });
    const b = createNote({
      id: "dep2",
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time: 1,
      instrument: "piano",
      writtenDuration: "q",
    });
    const document = buildDocumentWithRouting([
      routingEntry("dep1", staff, voice),
      routingEntry("dep2", staff, voice),
    ]);
    const ties = emptyTieRelationState();
    ties.ties["tie-dep"] = {
      relation: "tie",
      id: asTieRelationId("tie-dep"),
      instrumentId: PIANO,
      voiceId: voice,
      fromNoteId: asNoteId("dep1"),
      toNoteId: asNoteId("dep2"),
      placement: "auto",
      origin: "explicit",
    };
    const expressive = emptyExpressiveMarkState();
    expressive.articulations["art-dep"] = {
      mark: "articulation",
      id: asArticulationId("art-dep"),
      instrumentId: PIANO,
      voiceId: voice,
      target: { type: "note", noteId: asNoteId("dep1") },
      kind: "staccato",
      placement: "auto",
      origin: "explicit",
    };
    const performance = emptyPerformanceMarkState();
    performance.glissandos["gl-dep"] = {
      mark: "glissando",
      id: asGlissandoId("gl-dep"),
      instrumentId: PIANO,
      voiceId: voice,
      fromNoteId: asNoteId("dep1"),
      toNoteId: asNoteId("dep2"),
      kind: "glissando",
      lineStyle: "wavy",
      text: "gliss.",
      origin: "explicit",
    };
    performance.arpeggios["arp-dep"] = {
      mark: "arpeggio",
      id: asArpeggioId("arp-dep"),
      instrumentId: PIANO,
      targetNoteIds: [asNoteId("dep1"), asNoteId("dep2")],
      direction: "up",
      style: "normal",
      spansStaves: false,
      origin: "explicit",
    };

    const before = busStateFromDocument({
      tracks: { ...emptyTracks(), strings: [a, b] },
      document: {
        ...document,
        ties,
        expressiveMarks: expressive,
        performanceMarks: performance,
      },
    });

    // Phase 2/3D cleanup helpers (same path as DELETE_FULL_SCORE_NOTES_V1).
    expect(pruneTieRelations(before.ties!, ["dep1"]).ties["tie-dep"]).toBeUndefined();
    expect(
      pruneExpressiveMarksForNotes(before.expressiveMarks!, ["dep1"]).articulations[
        "art-dep"
      ]
    ).toBeUndefined();
    expect(
      normalizeGlissandosAfterNoteDeletion(before.performanceMarks!, ["dep1"])
        .glissandos["gl-dep"]
    ).toBeUndefined();
    expect(
      normalizeArpeggioMarksAfterNoteDeletion(before.performanceMarks!, ["dep1"])
        .arpeggios["arp-dep"]
    ).toBeUndefined();

    const deleted = dispatchDelete(before, ["dep1"]);
    expect(deleted.status).toBe("applied");
    expect(deleted.state.ties?.ties["tie-dep"]).toBeUndefined();
    expect(deleted.state.expressiveMarks?.articulations["art-dep"]).toBeUndefined();
    expect(deleted.state.performanceMarks?.glissandos["gl-dep"]).toBeUndefined();

    // Undo via history restores exact dependencies when using the relation path.
    const adapter = createInMemoryEditHistoryAdapter();
    const createExec = runFullScoreRelationTransaction({
      snapshot: {
        tracks: twoQuarterNotes(["ud1", "ud2"], [0, 1]),
        scoreEvents: EMPTY_SCORE_EVENTS,
        timeline: document.timeline,
        noteRouting: buildDocumentWithRouting([
          routingEntry("ud1", staff, voice),
          routingEntry("ud2", staff, voice),
        ]).noteRouting,
        voiceRouting: buildDocumentWithRouting([
          routingEntry("ud1", staff, voice),
          routingEntry("ud2", staff, voice),
        ]).voiceRouting,
        ties: emptyTieRelationState(),
        slurs: emptySlurRelationState(),
      } as never,
      scoreDocument: document,
      transaction: createRelationCommandTransaction({
        type: CREATE_TIE_V1,
        version: 1,
        payload: {
          noteIds: [asNoteId("ud1"), asNoteId("ud2")],
          instrumentId: PIANO,
        },
        revision: relationRevision(),
      }),
      historyAdapter: adapter,
    });
    expect(createExec.status).toBe("applied");
    const undone = adapter.undo(createExec.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(Object.keys(undone.state.ties?.ties ?? {})).toHaveLength(0);
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(Object.keys(redone.state.ties?.ties ?? {})).toHaveLength(1);
  });

  it("6. Structural edit remapping compatibility", () => {
    const tracks = twoQuarterNotes(["sr1", "sr2"], [0, 1]);
    const document = buildDocumentWithRouting([
      routingEntry("sr1", upperStaff(), voiceUpper()),
      routingEntry("sr2", upperStaff(), voiceUpper()),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectTwoNotes(["sr1", "sr2"]);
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

  it("7. Save/load round-trip", () => {
    const tracks = twoQuarterNotes(["p1", "p2"], [0, 1]);
    const document = buildDocumentWithRouting([
      routingEntry("p1", upperStaff(), voiceUpper()),
      routingEntry("p2", upperStaff(), voiceUpper()),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectTwoNotes(["p1", "p2"]);
    applyFullScoreTieCommandViaStore(hooks, "create");
    const busState = busStateFromDocument({
      tracks: hooks.getState().tracks,
      document: hooks.getState().document,
      revision: 1,
    });
    const slice = captureStructuralPersistenceSlice(busState);
    expect(Object.keys(slice.ties?.ties ?? {}).length).toBe(1);
    const { loaded } = roundTripStructuralPersistenceSlice(slice);
    expect(Object.keys(loaded.ties?.ties ?? {})).toEqual(
      Object.keys(slice.ties?.ties ?? {})
    );
    expect(assertStructuralPersistenceRoundTrip({ before: busState }).ok).toBe(
      true
    );
  });

  it("8. Migration idempotence", () => {
    const slice = captureStructuralPersistenceSlice(
      busStateFromDocument({
        tracks: emptyTracks(),
        document: buildDocumentWithRouting([]),
      })
    );
    const { idempotent } = roundTripStructuralPersistenceSlice(slice);
    expect(idempotent).toBe(true);
  });

  it("9. Precise invalidation", () => {
    const plan = deriveEditInvalidationPlan({
      changeSet: createEditChangeSet({
        relationIds: ["slur-span"],
        measureIds: [M0, M1],
        engravingMarkIds: ["dyn-1"],
      }),
      systemMapping: {
        reliable: true,
        allSystemIds: [SYS_A, SYS_B],
        systemsByMeasureId: {
          [String(M0)]: [SYS_A],
          [String(M1)]: [SYS_B],
        },
        relationSpans: {
          "slur-span": { measureIds: [M0, M1], systemIds: [SYS_A, SYS_B] },
        },
      },
    });
    expect(plan.invalidateAllSystems).toBe(false);
    expect(plan.affectedSystemIds).toEqual([SYS_A, SYS_B]);
  });

  it("10. Unrelated cache reuse", () => {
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
    expect(reuse.invalidatedSystemIds).toEqual(["sys-post"]);
  });

  it("11. Selection-only no invalidation", () => {
    selectFullScoreNotationMarkAction({
      type: "relation",
      relationType: "tie",
      relationId: "tie-sel",
      instrumentId: PIANO,
      voiceId: voiceUpper(),
    });
    expect(getFullScoreInteractionSnapshot().notationSelection).toMatchObject({
      relationId: "tie-sel",
    });
    const plan = deriveEditInvalidationPlan({
      changeSet: EMPTY_EDIT_CHANGE_SET,
      systemMapping: { reliable: true, allSystemIds: [SYS_A, SYS_B] },
    });
    expect(plan.invalidateAllSystems).toBe(false);
    expect(plan.affectedSystemIds).toHaveLength(0);
  });

  it("12. Virtualized fragment cleanup", () => {
    publishFullScoreSystemMarkHitIndex({
      systemId: SYS_A,
      layoutRevision: "rev-1",
      records: [
        markPaintRecord({
          selection: {
            type: "relation",
            relationType: "slur",
            relationId: "slur-v",
            instrumentId: PIANO,
            voiceId: voiceUpper(),
          },
          systemId: SYS_A,
          bounds: { x: 0, y: 0, width: 40, height: 12 },
        }),
      ],
    });
    expect(
      getFullScoreInteractionSnapshot().mountedMarkHits.bySystemId[String(SYS_A)]
    ).toBeTruthy();
    removeFullScoreSystemHitIndex(SYS_A);
    expect(
      getFullScoreInteractionSnapshot().mountedMarkHits.bySystemId[String(SYS_A)]
    ).toBeUndefined();

    const mounted = {
      viewMode: "continuous" as const,
      zoom: 1,
      bySystemId: {
        [String(SYS_A)]: {
          systemId: SYS_A,
          layoutRevision: "rev-1",
          fragments: [],
        },
        [String(SYS_B)]: {
          systemId: SYS_B,
          layoutRevision: "rev-1",
          fragments: [],
        },
      },
    };
    const cleaned = removeUnmountedMarkSystemHitIndex(mounted, SYS_A);
    expect(cleaned.bySystemId[String(SYS_A)]).toBeUndefined();
    expect(cleaned.bySystemId[String(SYS_B)]).toBeTruthy();
  });

  it("13. Page/Continuous consistency", () => {
    selectFullScoreNotationMarkAction({
      type: "expressiveMark",
      markType: "dynamic",
      markId: "dyn-view",
      instrumentId: PIANO,
      staffId: asStaffId(String(upperStaff())),
    });
    setFullScoreHitViewContext({ viewMode: "page", zoom: 1 });
    expect(getFullScoreInteractionSnapshot().notationSelection).toMatchObject({
      markId: "dyn-view",
    });
    expect(
      selectionSurvivesLayoutChange(
        getFullScoreInteractionSnapshot().notationSelection
      )
    ).toBe(true);
    setFullScoreHitViewContext({ viewMode: "continuous", zoom: 1.25 });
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
    expect(continuous.systemCount).toBe(pages.pages.reduce((n, p) => n + p.systemCount, 0));
  });

  it("14. Full Score → Current Part synchronization", () => {
    const tracks = twoQuarterNotes(["fs1", "fs2"], [0, 1]);
    const document = buildDocumentWithRouting([
      routingEntry("fs1", upperStaff(), voiceUpper()),
      routingEntry("fs2", upperStaff(), voiceUpper()),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectTwoNotes(["fs1", "fs2"]);
    applyFullScoreTieCommandViaStore(hooks, "create");
    expect(Object.keys(hooks.getState().document.ties?.ties ?? {})).toHaveLength(
      1
    );
    expect(
      (hooks.getState().document as { fullScoreTies?: unknown }).fullScoreTies
    ).toBeUndefined();
  });

  it("15. Current Part → Full Score synchronization", () => {
    const tracks = twoQuarterNotes(["cp1", "cp2"], [0, 1]);
    const document = buildDocumentWithRouting([
      routingEntry("cp1", upperStaff(), voiceUpper()),
      routingEntry("cp2", upperStaff(), voiceUpper()),
    ]);
    const catalog = resolvePartVoiceCatalog({
      instrumentId: "piano",
      orchestralDocument: document as never,
    })!;
    const partResult = createTieRelation({
      noteIds: ["cp1", "cp2"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: document.voiceRouting ?? emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      ties: emptyTieRelationState(),
      document,
    });
    expect(Object.keys(partResult.ties.ties)).toHaveLength(1);
  });

  it("16. No duplicate canonical metadata", () => {
    for (const file of readMarkEditingSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/\bfullScoreTies\b/);
      expect(src).not.toMatch(/\bfullScoreSlurs\b/);
    }
  });

  it("17. Exact allowlist activation", () => {
    const check = assertFullScoreAllowlistMatchesSlices();
    expect(check.ok).toBe(true);
    expect(check.actual).toBe(countFullScoreSurfaceAllowlistFromSlices());
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST.length).toBe(check.actual);
    const slices = [
      ...FULL_SCORE_NOTE_EDIT_SURFACE_ALLOWLIST,
      ...FULL_SCORE_CLIPBOARD_SURFACE_ALLOWLIST,
      ...FULL_SCORE_STRUCTURAL_SURFACE_ALLOWLIST,
      ...FULL_SCORE_RELATION_SURFACE_ALLOWLIST,
      ...FULL_SCORE_TUPLET_BEAM_SURFACE_ALLOWLIST,
      ...FULL_SCORE_ARTICULATION_DYNAMIC_SURFACE_ALLOWLIST,
      ...FULL_SCORE_HAIRPIN_EXPRESSION_SURFACE_ALLOWLIST,
      ...FULL_SCORE_PEDAL_OTTAVA_TREMOLO_SURFACE_ALLOWLIST,
      ...FULL_SCORE_ARPEGGIO_GLISSANDO_SURFACE_ALLOWLIST,
    ];
    for (const cmd of slices) {
      expect(isFullScoreSurfaceMutationAllowed(cmd)).toBe(true);
    }
    expect(isFullScoreSurfaceMutationAllowed("CREATE_TIE")).toBe(false);
    expect(isFullScoreSurfaceMutationAllowed("ADD_DYNAMIC")).toBe(false);
    expect(isFullScoreSurfaceMutationAllowed("CREATE_HAIRPIN")).toBe(false);
    expect(canCommitFullScoreInspectorRelationEdit("full", "tie-placement")).toBe(
      true
    );
    expect(canCommitFullScoreInspectorExpressiveEdit("full", "art-kind")).toBe(
      true
    );
    expect(
      canCommitFullScoreInspectorHairpinExpressionEdit("full", "hp-kind")
    ).toBe(true);
    expect(canCommitFullScoreInspectorPerformanceEdit("full", "pedal-kind")).toBe(
      true
    );
  });

  it("18. Input-focus shortcut guards", () => {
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

  it("19. Unsupported commands remain blocked", () => {
    expect(isFullScoreSurfaceMutationAllowed("ADD_TIE_V1")).toBe(false);
    expect(isFullScoreSurfaceMutationAllowed("ADD_SLUR_V1")).toBe(false);
    const staff = findStaffForLegacyInstrument(symphonySlice, "violin1", 0)!;
    const violaStaff = findStaffForLegacyInstrument(symphonySlice, "viola", 0)!;
    for (const op of BLOCKED_AMBIGUOUS_MULTI_INSTRUMENT_MARK_OPS) {
      const plan = planMultiScopeNotationMutation({
        state: { tracks: emptyTracks() },
        normalizedSelection: noteSelection([
          { noteId: "a", instrument: "violin1", staffId: staff },
          { noteId: "b", instrument: "viola", staffId: violaStaff },
        ]),
        operation: { type: op } as never,
        context: {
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
          idFactory: createSequentialEditingIdFactory({ prefix: "g9b" }),
          requireExplicitMeasurePosition: true,
        },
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

  it("20. No direct store mutation", () => {
    const menu = stripComments(
      readFileSync(
        join(
          process.cwd(),
          "src/components/notation/FullScoreMarkMenuSection.tsx"
        ),
        "utf8"
      )
    );
    expect(menu).toMatch(/store\.applyTieCommand|store\.applySlurCommand/);
    expect(menu).toMatch(/store\.addArticulation|store\.addDynamicMark/);
    expect(menu).not.toMatch(/setScoreState\s*\(/);
    const applyFiles = [
      "src/lib/fullScoreRelation/applyFullScoreRelationToStore.ts",
      "src/lib/fullScoreArticulationDynamic/applyFullScoreArticulationDynamicToStore.ts",
      "src/lib/fullScoreHairpinExpressionText/applyFullScoreHairpinExpressionToStore.ts",
      "src/lib/fullScorePedalOttavaTremolo/applyFullScorePedalOttavaTremoloToStore.ts",
      "src/lib/fullScoreArpeggioGlissando/applyFullScoreArpeggioGlissandoToStore.ts",
    ];
    for (const rel of applyFiles) {
      const src = stripComments(readFileSync(join(process.cwd(), rel), "utf8"));
      expect(src).toMatch(/Transaction|transaction/);
    }
  });

  it("21. No playback/MIDI/export/AI changes", () => {
    expect(DISABLED_EDIT_COMMAND_SOURCES).toEqual(
      expect.arrayContaining(["midi", "ai"])
    );
    for (const file of readMarkEditingSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(
        /from\s+["'][^"']*midi[^"']*["']|\bWebMidi\b|\bMIDIOutput\b/i
      );
      expect(src).not.toMatch(
        /from\s+["'][^"']*\/(ai|openai|harmony\/ai)[^"']*["']|\brunAiComposer\b|\bopenai\b/i
      );
      expect(src).not.toMatch(/\b(Tone\.|playbackEngine|startPlayback)\b/i);
      expect(src).not.toMatch(/\b(exportMusicXml|exportMidi|exportScore)\b/i);
    }
  });
});
