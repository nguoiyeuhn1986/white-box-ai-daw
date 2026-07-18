import { countFullScoreSurfaceAllowlistFromSlices } from "@/lib/fullScoreMarkEditing/allowlist";
/**
 * Phase 3G.2 — Full Score tie and slur editing.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { createNote, emptyTracks, type Tracks } from "@/types/music";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asProjectId,
  asSystemId,
} from "@/types/orchestralScore";
import { emptySlurRelationState } from "@/types/notationSlur";
import { emptyTieRelationState } from "@/types/notationTie";
import {
  emptyVoiceRoutingState,
  resolvePartVoiceCatalog,
} from "@/lib/notation/voices";
import { emptyCrossStaffPlacementState } from "@/types/crossStaffPlacement";
import { buildStableVoiceId } from "@/lib/notation/voices/voiceIds";
import { buildDefaultVoicesForPartLayout } from "@/lib/notation/voices/buildDefaultVoices";
import { createTieRelation } from "@/lib/notation/tieCommands";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import {
  FULL_SCORE_RELATION_SURFACE_ALLOWLIST,
  FULL_SCORE_SURFACE_MUTATION_ALLOWLIST,
  createInMemoryEditHistoryAdapter,
  isFullScoreSurfaceMutationAllowed,
  asEditRevision,
  setCurrentPartPilotEditRevision,
} from "@/lib/editing/commandBus";
import {
  CREATE_SLUR_V1,
  CREATE_TIE_V1,
  REMOVE_SLUR_V1,
  REMOVE_TIE_V1,
  SET_SLUR_PLACEMENT_V1,
  SET_TIE_PLACEMENT_V1,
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
} from "@/lib/fullScoreInteraction";
import {
  isFullScoreBlockedScoreShortcutAction,
  canCommitFullScoreInspectorRelationEdit,
} from "@/lib/fullScoreInteraction/readOnlyMutationPolicy";
import type { FullScoreEntityRef } from "@/lib/fullScoreInteraction/types";
import type { FullScoreEditStoreHooks } from "@/lib/fullScoreEdit/applyFullScoreEditToStore";
import {
  applyFullScoreSlurCommandViaStore,
  applyFullScoreTieCommandViaStore,
  setFullScoreSlurPlacementViaStore,
  setFullScoreTiePlacementViaStore,
  shouldRouteFullScoreRelationShortcut,
} from "@/lib/fullScoreRelation";
import { getCurrentPartPilotEditRevision } from "@/lib/editing/commandBus/currentPartPilotDiagnostics";

const PIANO = asInstrumentId("piano");
const SYS_A = asSystemId("sys-a");
const SYS_B = asSystemId("sys-b");
const M0 = asMeasureId("m-0");
const M1 = asMeasureId("m-1");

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

function catalogForDocument(
  document: ReturnType<typeof buildDocumentWithRouting>
) {
  return resolvePartVoiceCatalog({
    instrumentId: "piano",
    orchestralDocument: document as never,
  })!;
}

function catalogVoice(
  document: ReturnType<typeof buildDocumentWithRouting>,
  staffId: ReturnType<typeof upperStaff>,
  ordinal: 1 | 2
) {
  return catalogForDocument(document).voices.find(
    (v) => v.ordinal === ordinal && String(v.homeStaffId) === String(staffId)
  )!.id;
}

function relationRevision() {
  return asEditRevision(getCurrentPartPilotEditRevision());
}

function seedDocument() {
  return migrateLegacyToPersistedProject({
    tracks: emptyTracks(),
    scoreEvents: EMPTY_SCORE_EVENTS,
    timeSignature: "4/4",
    projectId: asProjectId("phase3g2"),
    title: "3G.2",
  }).project.orchestralDocument!;
}

function routingEntry(
  noteId: string,
  staffId: ReturnType<typeof upperStaff>,
  voiceId: ReturnType<typeof voiceUpper>
) {
  return {
    noteId: asNoteId(noteId),
    staffId,
    voiceId,
  };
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

function makeHooks(initial: {
  tracks: Tracks;
  document: ReturnType<typeof buildDocumentWithRouting>;
}): FullScoreEditStoreHooks & {
  getState: () => { tracks: Tracks; document: ReturnType<typeof buildDocumentWithRouting> };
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

function selectTwoNotes(ids: [string, string]) {
  selectFullScoreEntityAction(noteEntity(ids[0]));
  toggleFullScoreEntityAction(noteEntity(ids[1]));
}

describe("Phase 3G.2 — Full Score tie and slur editing", () => {
  beforeEach(() => {
    resetFullScoreInteractionForTests();
    resetFullScoreRelationRegistryForTests();
    resetFullScoreInputHistoryBridgeForTests();
    setCurrentPartPilotEditRevision(0);
  });

  it("1. Create Full Score tie", () => {
    const tracks = twoQuarterNotes(["t1", "t2"], [0, 1]);
    const document = buildDocumentWithRouting([
      routingEntry("t1", upperStaff(), voiceUpper()),
      routingEntry("t2", upperStaff(), voiceUpper()),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectTwoNotes(["t1", "t2"]);
    const result = applyFullScoreTieCommandViaStore(hooks, "create");
    expect(result.status).toBe("applied");
    expect(Object.keys(hooks.getState().document.ties?.ties ?? {})).toHaveLength(
      1
    );
  });

  it("2. Remove tie", () => {
    const tracks = twoQuarterNotes(["r1", "r2"], [0, 1]);
    const document = buildDocumentWithRouting([
      routingEntry("r1", upperStaff(), voiceUpper()),
      routingEntry("r2", upperStaff(), voiceUpper()),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectTwoNotes(["r1", "r2"]);
    applyFullScoreTieCommandViaStore(hooks, "create");
    const result = applyFullScoreTieCommandViaStore(hooks, "remove");
    expect(result.status).toBe("applied");
    expect(Object.keys(hooks.getState().document.ties?.ties ?? {})).toHaveLength(
      0
    );
  });

  it("3. Tie placement Auto/Above/Below", () => {
    const tracks = twoQuarterNotes(["p1", "p2"], [0, 1]);
    const document = buildDocumentWithRouting([
      routingEntry("p1", upperStaff(), voiceUpper()),
      routingEntry("p2", upperStaff(), voiceUpper()),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectTwoNotes(["p1", "p2"]);
    applyFullScoreTieCommandViaStore(hooks, "create");
    const above = setFullScoreTiePlacementViaStore(hooks, "above");
    expect(above.status).toBe("applied");
    expect(
      Object.values(hooks.getState().document.ties?.ties ?? {})[0]!.placement
    ).toBe("above");
    const below = setFullScoreTiePlacementViaStore(hooks, "below");
    expect(below.status).toBe("applied");
    expect(
      Object.values(hooks.getState().document.ties?.ties ?? {})[0]!.placement
    ).toBe("below");
  });

  it("4. Cross-bar tie", () => {
    const tracks = twoQuarterNotes(["xb1", "xb2"], [3, 4]);
    const document = buildDocumentWithRouting([
      routingEntry("xb1", upperStaff(), voiceUpper()),
      routingEntry("xb2", upperStaff(), voiceUpper()),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectTwoNotes(["xb1", "xb2"]);
    const result = applyFullScoreTieCommandViaStore(hooks, "create");
    expect(result.status).toBe("applied");
  });

  it("5. Cross-system tie", () => {
    const tracks = twoQuarterNotes(["xs1", "xs2"], [0, 1]);
    const document = buildDocumentWithRouting([
      routingEntry("xs1", upperStaff(), voiceUpper()),
      routingEntry("xs2", upperStaff(), voiceUpper()),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectFullScoreEntityAction(noteEntity("xs1", { systemId: SYS_A }));
    toggleFullScoreEntityAction(noteEntity("xs2", { systemId: SYS_B }));
    const result = applyFullScoreTieCommandViaStore(hooks, "create");
    expect(result.status).toBe("applied");
  });

  it("6. Cross-staff same-voice tie", () => {
    const tracks = twoQuarterNotes(["cs1", "cs2"], [0, 1]);
    const base = buildDocumentWithRouting([
      routingEntry("cs1", upperStaff(), voiceUpper()),
      routingEntry("cs2", upperStaff(), voiceUpper()),
    ]);
    const document = {
      ...base,
      crossStaffPlacements: {
        ...emptyCrossStaffPlacementState(),
        placements: {
          cs2: {
            noteId: asNoteId("cs2"),
            voiceId: voiceUpper(),
            homeStaffId: upperStaff(),
            displayStaffId: lowerStaff(),
            origin: "explicit" as const,
          },
        },
      },
    } as typeof base;
    const hooks = makeHooks({ tracks, document });
    selectFullScoreEntityAction(noteEntity("cs1", { staffIndex: 0 }));
    toggleFullScoreEntityAction(noteEntity("cs2", { staffIndex: 1 }));
    const result = applyFullScoreTieCommandViaStore(hooks, "create");
    expect(result.status).toBe("applied");
  });

  it("7. Pitch mismatch rejected", () => {
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "pm1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
      }),
      createNote({
        id: "pm2",
        pitch: "D4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
      })
    );
    const document = buildDocumentWithRouting([
      routingEntry("pm1", upperStaff(), voiceUpper()),
      routingEntry("pm2", upperStaff(), voiceUpper()),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectTwoNotes(["pm1", "pm2"]);
    const result = applyFullScoreTieCommandViaStore(hooks, "create");
    expect(result.status).toBe("rejected");
  });

  it("8. Voice mismatch rejected", () => {
    const tracks = twoQuarterNotes(["vm1", "vm2"], [0, 1]);
    const document = buildDocumentWithRouting([]);
    const staff = upperStaff();
    const withRouting = buildDocumentWithRouting([
      routingEntry("vm1", staff, catalogVoice(document, staff, 1)),
      routingEntry("vm2", staff, catalogVoice(document, staff, 2)),
    ]);
    const hooks = makeHooks({ tracks, document: withRouting });
    selectTwoNotes(["vm1", "vm2"]);
    const result = applyFullScoreTieCommandViaStore(hooks, "create");
    expect(result.status).toBe("rejected");
  });

  it("9. Non-contiguous tie rejected", () => {
    const tracks = twoQuarterNotes(["nc1", "nc2"], [0, 2]);
    const document = buildDocumentWithRouting([
      routingEntry("nc1", upperStaff(), voiceUpper()),
      routingEntry("nc2", upperStaff(), voiceUpper()),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectTwoNotes(["nc1", "nc2"]);
    const result = applyFullScoreTieCommandViaStore(hooks, "create");
    expect(result.status).toBe("rejected");
  });

  it("10. Create Full Score slur", () => {
    const tracks = twoQuarterNotes(["s1", "s2"], [0, 1]);
    const document = buildDocumentWithRouting([
      routingEntry("s1", upperStaff(), voiceUpper()),
      routingEntry("s2", upperStaff(), voiceUpper()),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectTwoNotes(["s1", "s2"]);
    const result = applyFullScoreSlurCommandViaStore(hooks, "create");
    expect(result.status).toBe("applied");
    expect(Object.keys(hooks.getState().document.slurs?.slurs ?? {})).toHaveLength(
      1
    );
  });

  it("11. Remove slur", () => {
    const tracks = twoQuarterNotes(["sr1", "sr2"], [0, 1]);
    const document = buildDocumentWithRouting([
      routingEntry("sr1", upperStaff(), voiceUpper()),
      routingEntry("sr2", upperStaff(), voiceUpper()),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectTwoNotes(["sr1", "sr2"]);
    applyFullScoreSlurCommandViaStore(hooks, "create");
    const result = applyFullScoreSlurCommandViaStore(hooks, "remove");
    expect(result.status).toBe("applied");
    expect(Object.keys(hooks.getState().document.slurs?.slurs ?? {})).toHaveLength(
      0
    );
  });

  it("12. Slur placement", () => {
    const tracks = twoQuarterNotes(["sp1", "sp2"], [0, 1]);
    const document = buildDocumentWithRouting([
      routingEntry("sp1", upperStaff(), voiceUpper()),
      routingEntry("sp2", upperStaff(), voiceUpper()),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectTwoNotes(["sp1", "sp2"]);
    applyFullScoreSlurCommandViaStore(hooks, "create");
    const result = setFullScoreSlurPlacementViaStore(hooks, "above");
    expect(result.status).toBe("applied");
    const slur = Object.values(hooks.getState().document.slurs?.slurs ?? {})[0]!;
    expect(slur.placement).toBe("above");
  });

  it("13. Multi-note phrase slur", () => {
    const tracks = emptyTracks();
    for (const [id, time] of [
      ["m1", 0],
      ["m2", 1],
      ["m3", 2],
    ] as const) {
      tracks.strings.push(
        createNote({
          id,
          pitch: "E4",
          duration: 1,
          velocity: 80,
          time,
          instrument: "piano",
        })
      );
    }
    const document = buildDocumentWithRouting([
      routingEntry("m1", upperStaff(), voiceUpper()),
      routingEntry("m2", upperStaff(), voiceUpper()),
      routingEntry("m3", upperStaff(), voiceUpper()),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectFullScoreEntityAction(noteEntity("m1"));
    toggleFullScoreEntityAction(noteEntity("m2"));
    toggleFullScoreEntityAction(noteEntity("m3"));
    const result = applyFullScoreSlurCommandViaStore(hooks, "create");
    expect(result.status).toBe("applied");
    const slur = Object.values(hooks.getState().document.slurs?.slurs ?? {})[0]!;
    expect(String(slur.startNoteId)).toBe("m1");
    expect(String(slur.endNoteId)).toBe("m3");
  });

  it("14. Cross-system slur", () => {
    const tracks = twoQuarterNotes(["xss1", "xss2"], [0, 1]);
    const document = buildDocumentWithRouting([
      routingEntry("xss1", upperStaff(), voiceUpper()),
      routingEntry("xss2", upperStaff(), voiceUpper()),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectFullScoreEntityAction(noteEntity("xss1", { systemId: SYS_A }));
    toggleFullScoreEntityAction(noteEntity("xss2", { systemId: SYS_B }));
    const result = applyFullScoreSlurCommandViaStore(hooks, "create");
    expect(result.status).toBe("applied");
  });

  it("15. Different pitch allowed for slur", () => {
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "dp1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
      }),
      createNote({
        id: "dp2",
        pitch: "G4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
      })
    );
    const document = buildDocumentWithRouting([
      routingEntry("dp1", upperStaff(), voiceUpper()),
      routingEntry("dp2", upperStaff(), voiceUpper()),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectTwoNotes(["dp1", "dp2"]);
    const result = applyFullScoreSlurCommandViaStore(hooks, "create");
    expect(result.status).toBe("applied");
  });

  it("16. Mixed voice slur rejected", () => {
    const tracks = twoQuarterNotes(["mv1", "mv2"], [0, 1]);
    const document = buildDocumentWithRouting([]);
    const staff = upperStaff();
    const withRouting = buildDocumentWithRouting([
      routingEntry("mv1", staff, catalogVoice(document, staff, 1)),
      routingEntry("mv2", staff, catalogVoice(document, staff, 2)),
    ]);
    const hooks = makeHooks({ tracks, document: withRouting });
    selectTwoNotes(["mv1", "mv2"]);
    const result = applyFullScoreSlurCommandViaStore(hooks, "create");
    expect(result.status).toBe("rejected");
  });

  it("17. One UI action creates one transaction", () => {
    const src = readFileSync(
      join(process.cwd(), "src/lib/fullScoreRelation/applyFullScoreRelationToStore.ts"),
      "utf8"
    );
    expect(src).toMatch(/createRelationCommandTransaction/);
    expect(src).toMatch(/runFullScoreRelationTransaction/);
    expect(src).not.toMatch(/createEditTransaction\(\{[\s\S]*commands:\s*\[[\s\S]*,/);
  });

  it("18. One history entry", () => {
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

  it("19. One revision increment", () => {
    setCurrentPartPilotEditRevision(3);
    const tracks = twoQuarterNotes(["rev1", "rev2"], [0, 1]);
    const document = buildDocumentWithRouting([
      routingEntry("rev1", upperStaff(), voiceUpper()),
      routingEntry("rev2", upperStaff(), voiceUpper()),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectTwoNotes(["rev1", "rev2"]);
    applyFullScoreTieCommandViaStore(hooks, "create");
    expect(getCurrentPartPilotEditRevision()).toBe(4);
  });

  it("20. Undo/Redo exact relation ID", () => {
    const tracks = twoQuarterNotes(["u1", "u2"], [0, 1]);
    const document = buildDocumentWithRouting([
      routingEntry("u1", upperStaff(), voiceUpper()),
      routingEntry("u2", upperStaff(), voiceUpper()),
    ]);
    const adapter = createInMemoryEditHistoryAdapter();
    const transaction = createRelationCommandTransaction({
      type: CREATE_TIE_V1,
      version: 1,
      payload: { noteIds: [asNoteId("u1"), asNoteId("u2")], instrumentId: PIANO },
      revision: relationRevision(),
    });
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
      transaction,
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
    expect(Object.keys(redone.state.ties?.ties ?? {})).toHaveLength(1);
    expect(Object.keys(redone.state.ties?.ties ?? {})[0]).toBe(String(tieId));
  });

  it("21. Affected-system invalidation", () => {
    const tracks = twoQuarterNotes(["inv1", "inv2"], [0, 1]);
    const document = buildDocumentWithRouting([
      routingEntry("inv1", upperStaff(), voiceUpper()),
      routingEntry("inv2", upperStaff(), voiceUpper()),
    ]);
    const transaction = createRelationCommandTransaction({
      type: CREATE_TIE_V1,
      version: 1,
      payload: { noteIds: [asNoteId("inv1"), asNoteId("inv2")], instrumentId: PIANO },
      revision: relationRevision(),
    });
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
      transaction,
      historyAdapter: createInMemoryEditHistoryAdapter(),
      systemMapping: {
        reliable: true,
        allSystemIds: [SYS_A, SYS_B],
        systemsByMeasureId: {},
        relationSpans: {},
      },
    });
    expect(execution.status).toBe("applied");
    expect(execution.transactionResult.changeSet.relationIds?.length).toBe(1);
    expect(execution.transactionResult.changeSet.instrumentIds).toContain(
      String(PIANO)
    );
  });

  it("22. Current Part sees Full Score relation immediately", () => {
    const tracks = twoQuarterNotes(["cp1", "cp2"], [0, 1]);
    const document = buildDocumentWithRouting([
      routingEntry("cp1", upperStaff(), voiceUpper()),
      routingEntry("cp2", upperStaff(), voiceUpper()),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectTwoNotes(["cp1", "cp2"]);
    applyFullScoreTieCommandViaStore(hooks, "create");
    expect(Object.keys(hooks.getState().document.ties?.ties ?? {})).toHaveLength(
      1
    );
  });

  it("23. Current Part helper equivalence", () => {
    const tracks = twoQuarterNotes(["eq1", "eq2"], [0, 1]);
    const document = buildDocumentWithRouting([
      routingEntry("eq1", upperStaff(), voiceUpper()),
      routingEntry("eq2", upperStaff(), voiceUpper()),
    ]);
    const catalog = pianoCatalog();
    const direct = createTieRelation({
      noteIds: ["eq1", "eq2"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: document.voiceRouting ?? emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      ties: emptyTieRelationState(),
      document,
    });
    const transaction = createRelationCommandTransaction({
      type: CREATE_TIE_V1,
      version: 1,
      payload: { noteIds: [asNoteId("eq1"), asNoteId("eq2")], instrumentId: PIANO },
      revision: relationRevision(),
    });
    const execution = runFullScoreRelationTransaction({
      snapshot: {
        tracks,
        scoreEvents: EMPTY_SCORE_EVENTS,
        timeline: document.timeline,
        noteRouting: document.noteRouting,
        voiceRouting: document.voiceRouting,
        ties: emptyTieRelationState(),
        slurs: emptySlurRelationState(),
      } as never,
      scoreDocument: document,
      transaction,
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(execution.status).toBe("applied");
    const busTie = Object.values(execution.state.ties?.ties ?? {})[0]!;
    const directTie = Object.values(direct.ties.ties)[0]!;
    expect(String(busTie.fromNoteId)).toBe(String(directTie.fromNoteId));
    expect(String(busTie.toNoteId)).toBe(String(directTie.toNoteId));
  });

  it("24. Full Score note data unchanged", () => {
    const tracks = twoQuarterNotes(["nd1", "nd2"], [0, 1]);
    const frozen = structuredClone(tracks);
    const document = buildDocumentWithRouting([
      routingEntry("nd1", upperStaff(), voiceUpper()),
      routingEntry("nd2", upperStaff(), voiceUpper()),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectTwoNotes(["nd1", "nd2"]);
    applyFullScoreTieCommandViaStore(hooks, "create");
    expect(hooks.getState().tracks).toEqual(frozen);
  });

  it("25. No playback/MIDI changes", () => {
    const tracks = twoQuarterNotes(["midi1", "midi2"], [0, 1]);
    const beforeVelocity = tracks.strings.map((n) => n.velocity);
    const document = buildDocumentWithRouting([
      routingEntry("midi1", upperStaff(), voiceUpper()),
      routingEntry("midi2", upperStaff(), voiceUpper()),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectTwoNotes(["midi1", "midi2"]);
    applyFullScoreTieCommandViaStore(hooks, "create");
    expect(hooks.getState().tracks.strings.map((n) => n.velocity)).toEqual(
      beforeVelocity
    );
  });

  it("26. Text focus blocks shortcuts", () => {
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
  });

  it("allowlist exposes six relation command types", () => {
    expect(FULL_SCORE_RELATION_SURFACE_ALLOWLIST).toEqual([
      CREATE_TIE_V1,
      REMOVE_TIE_V1,
      SET_TIE_PLACEMENT_V1,
      CREATE_SLUR_V1,
      REMOVE_SLUR_V1,
      SET_SLUR_PLACEMENT_V1,
    ]);
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST.length).toBe(countFullScoreSurfaceAllowlistFromSlices());
    expect(isFullScoreSurfaceMutationAllowed(CREATE_TIE_V1)).toBe(true);
    expect(isFullScoreSurfaceMutationAllowed(CREATE_SLUR_V1)).toBe(true);
    expect(isFullScoreBlockedScoreShortcutAction("createTie")).toBe(false);
    expect(isFullScoreBlockedScoreShortcutAction("createTriplet")).toBe(false);
    expect(canCommitFullScoreInspectorRelationEdit("full", "tie-placement")).toBe(
      true
    );
  });
});
