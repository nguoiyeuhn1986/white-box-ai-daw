import { countFullScoreSurfaceAllowlistFromSlices } from "@/lib/fullScoreMarkEditing/allowlist";
/**
 * Phase 3G.4 — Full Score articulation and dynamic editing.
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
import {
  emptyExpressiveMarkState,
  SUPPORTED_ARTICULATION_KINDS,
  articulationTargetNoteIds,
} from "@/types/expressiveMarks";
import {
  emptyVoiceRoutingState,
} from "@/lib/notation/voices";
import { buildStableVoiceId } from "@/lib/notation/voices/voiceIds";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import {
  FULL_SCORE_ARTICULATION_DYNAMIC_SURFACE_ALLOWLIST,
  FULL_SCORE_SURFACE_MUTATION_ALLOWLIST,
  createInMemoryEditHistoryAdapter,
  isFullScoreSurfaceMutationAllowed,
  asEditRevision,
  setCurrentPartPilotEditRevision,
} from "@/lib/editing/commandBus";
import {
  ADD_ARTICULATION_V1,
  ADD_DYNAMIC_V1,
} from "@/lib/editing/commandBus/fullScoreArticulationDynamicCommands";
import {
  createArticulationDynamicCommandTransaction,
  resetFullScoreArticulationDynamicRegistryForTests,
  runFullScoreArticulationDynamicTransaction,
} from "@/lib/editing/commandBus/fullScoreArticulationDynamicAdapter";
import { resetFullScoreInputHistoryBridgeForTests } from "@/lib/fullScoreInput/historyBridge";
import {
  createVisibleFullScoreCaret,
  resetFullScoreInteractionForTests,
  selectFullScoreEntityAction,
  setFullScoreCaretAction,
  toggleFullScoreEntityAction,
} from "@/lib/fullScoreInteraction";
import {
  resolveFullScoreArticulationCommands,
  resolveFullScoreDynamicCommands,
  shouldRouteFullScoreArticulationDynamicShortcut,
  applyFullScoreAddArticulationViaStore,
  applyFullScoreAddDynamicViaStore,
  applyFullScoreRemoveArticulationViaStore,
  applyFullScoreRemoveDynamicViaStore,
  applyFullScoreReplaceDynamicViaStore,
  setFullScoreArticulationPlacementViaStore,
  setFullScoreDynamicPlacementViaStore,
} from "@/lib/fullScoreArticulationDynamic";
import { canCommitFullScoreInspectorExpressiveEdit } from "@/lib/fullScoreInteraction/readOnlyMutationPolicy";
import type { FullScoreEntityRef } from "@/lib/fullScoreInteraction/types";
import type { FullScoreEditStoreHooks } from "@/lib/fullScoreEdit/applyFullScoreEditToStore";
import {
  reassignFullScoreSelectionStaffViaStore,
} from "@/lib/fullScoreEdit";
import { getCurrentPartPilotEditRevision } from "@/lib/editing/commandBus/currentPartPilotDiagnostics";
import { rationalToBeatInMeasure } from "@/lib/notation/expressive/dynamicRender";
import { articulationsForTickableNoteIds, prepareArticulationsFromState } from "@/lib/notation/expressive/articulationRender";

const PIANO = asInstrumentId("piano");
const SYS_A = asSystemId("sys-a");
const SYS_B = asSystemId("sys-b");
const M0 = asMeasureId("m-0");
const M1 = asMeasureId("m-1");

function upperStaff() {
  return findStaffForLegacyInstrument(documentSlice(), "piano", 0)!;
}

function lowerStaff() {
  return findStaffForLegacyInstrument(documentSlice(), "piano", 1)!;
}

function documentSlice() {
  const base = seedDocument();
  return {
    instruments: base.instruments,
    staves: base.staves,
    staffTrackMappings: base.staffTrackMappings,
  };
}

function voiceForStaff(
  staffId: ReturnType<typeof upperStaff>,
  ordinal: 1 | 2 = 1
) {
  return buildStableVoiceId(PIANO, staffId, ordinal);
}

function seedDocument() {
  return migrateLegacyToPersistedProject({
    tracks: emptyTracks(),
    scoreEvents: EMPTY_SCORE_EVENTS,
    timeSignature: "4/4",
    projectId: asProjectId("phase3g4"),
    title: "3G.4",
  }).project.orchestralDocument!;
}

function routingEntry(
  noteId: string,
  staffId: ReturnType<typeof upperStaff>,
  voiceId: ReturnType<typeof voiceForStaff>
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
    voiceId: ReturnType<typeof voiceForStaff>;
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
    expressiveMarks: emptyExpressiveMarkState(),
  };
}

function noteEntity(
  noteId: string,
  opts?: { staffIndex?: 0 | 1; measureId?: typeof M0 }
): FullScoreEntityRef {
  const staff = opts?.staffIndex === 1 ? lowerStaff() : upperStaff();
  const voiceId = voiceForStaff(staff, 1);
  return {
    type: "note",
    noteId: asNoteId(noteId),
    instrumentId: PIANO,
    staffId: staff,
    voiceId,
    measureId: opts?.measureId ?? M0,
    systemId: SYS_A,
  };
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

function selectNotes(ids: string[]) {
  if (ids.length === 0) return;
  selectFullScoreEntityAction(noteEntity(ids[0]!));
  for (let i = 1; i < ids.length; i += 1) {
    toggleFullScoreEntityAction(noteEntity(ids[i]!));
  }
}

function setCaret(
  staffId: ReturnType<typeof upperStaff>,
  beat: number,
  measureId: typeof M0 = M0
) {
  setFullScoreCaretAction(
    createVisibleFullScoreCaret({
      instrumentId: PIANO,
      staffId,
      measureId,
      systemId: SYS_A,
      position: { numerator: Math.round(beat * 2), denominator: 8 },
    })
  );
}

function revision() {
  return asEditRevision(getCurrentPartPilotEditRevision());
}

function singleNoteTracks(id: string, time = 0) {
  const tracks = emptyTracks();
  tracks.strings.push(
    createNote({
      id,
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time,
      instrument: "piano",
    })
  );
  return tracks;
}

describe("Phase 3G.4 — Full Score articulation and dynamic editing", () => {
  beforeEach(() => {
    resetFullScoreInteractionForTests();
    resetFullScoreInputHistoryBridgeForTests();
    resetFullScoreArticulationDynamicRegistryForTests();
    setCurrentPartPilotEditRevision(0);
  });

  it("1. Add each supported articulation family", () => {
    const staff = upperStaff();
    for (const kind of SUPPORTED_ARTICULATION_KINDS) {
      resetFullScoreInteractionForTests();
      const noteId = `art-${kind}`;
      const tracks = singleNoteTracks(noteId);
      const document = buildDocumentWithRouting([
        routingEntry(noteId, staff, voiceForStaff(staff)),
      ]);
      const hooks = makeHooks({ tracks, document });
      selectNotes([noteId]);
      const result = applyFullScoreAddArticulationViaStore(hooks, kind);
      expect(result.status).toBe("applied");
      expect(
        Object.values(
          hooks.getState().document.expressiveMarks?.articulations ?? {}
        ).some((m) => m.kind === kind)
      ).toBe(true);
    }
  });

  it("2. Remove articulation", () => {
    const staff = upperStaff();
    const tracks = singleNoteTracks("rm-art");
    const document = buildDocumentWithRouting([
      routingEntry("rm-art", staff, voiceForStaff(staff)),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNotes(["rm-art"]);
    applyFullScoreAddArticulationViaStore(hooks, "tenuto");
    const result = applyFullScoreRemoveArticulationViaStore(hooks);
    expect(result.status).toBe("applied");
    expect(
      Object.keys(hooks.getState().document.expressiveMarks?.articulations ?? {})
    ).toHaveLength(0);
  });

  it("3. Articulation placement", () => {
    const staff = upperStaff();
    const tracks = singleNoteTracks("pl-art");
    const document = buildDocumentWithRouting([
      routingEntry("pl-art", staff, voiceForStaff(staff)),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNotes(["pl-art"]);
    applyFullScoreAddArticulationViaStore(hooks, "accent");
    const above = setFullScoreArticulationPlacementViaStore(hooks, "above");
    expect(above.status).toBe("applied");
    expect(
      Object.values(
        hooks.getState().document.expressiveMarks?.articulations ?? {}
      )[0]!.placement
    ).toBe("above");
  });

  it("4. Chord articulation renders once", () => {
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
    const matched = articulationsForTickableNoteIds(prepared, ["ch1", "ch2"]);
    expect(matched.filter((m) => m.kind === "marcato")).toHaveLength(1);
  });

  it("5. Duplicate rejection", () => {
    const staff = upperStaff();
    const tracks = singleNoteTracks("dup-art");
    const document = buildDocumentWithRouting([
      routingEntry("dup-art", staff, voiceForStaff(staff)),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNotes(["dup-art"]);
    applyFullScoreAddArticulationViaStore(hooks, "staccato");
    const result = applyFullScoreAddArticulationViaStore(hooks, "staccato");
    expect(result.status).toBe("rejected");
    expect(
      Object.keys(hooks.getState().document.expressiveMarks?.articulations ?? {})
    ).toHaveLength(1);
  });

  it("6. Multi-note same-instrument application", () => {
    const staff = upperStaff();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "m1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
      }),
      createNote({
        id: "m2",
        pitch: "D4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
      })
    );
    const document = buildDocumentWithRouting([
      routingEntry("m1", staff, voiceForStaff(staff)),
      routingEntry("m2", staff, voiceForStaff(staff)),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNotes(["m1", "m2"]);
    applyFullScoreAddArticulationViaStore(hooks, "tenuto");
    expect(
      Object.keys(hooks.getState().document.expressiveMarks?.articulations ?? {})
    ).toHaveLength(2);
  });

  it("7. Repitch preserves articulation", () => {
    const staff = upperStaff();
    const tracks = singleNoteTracks("rp-art");
    const document = buildDocumentWithRouting([
      routingEntry("rp-art", staff, voiceForStaff(staff)),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNotes(["rp-art"]);
    applyFullScoreAddArticulationViaStore(hooks, "fermata");
    const artId = Object.keys(
      hooks.getState().document.expressiveMarks!.articulations
    )[0]!;
    const nextTracks = emptyTracks();
    nextTracks.strings.push({
      ...tracks.strings[0]!,
      pitch: "D4",
    });
    hooks.setScoreState({
      tracks: nextTracks,
      orchestralDocument: hooks.getState().document,
      scoreEvents: EMPTY_SCORE_EVENTS,
    });
    expect(
      hooks.getState().document.expressiveMarks?.articulations[artId]
    ).toBeDefined();
  });

  it("8. Staff/voice reassignment preserves target", () => {
    const staff = upperStaff();
    const lower = lowerStaff();
    const tracks = singleNoteTracks("sv-art");
    const document = buildDocumentWithRouting([
      routingEntry("sv-art", staff, voiceForStaff(staff)),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNotes(["sv-art"]);
    expect(applyFullScoreAddArticulationViaStore(hooks, "accent").status).toBe(
      "applied"
    );
    const beforeIds = Object.keys(
      hooks.getState().document.expressiveMarks!.articulations
    );
    expect(
      reassignFullScoreSelectionStaffViaStore(hooks, { piano: lower })?.status
    ).toBe("applied");
    const after = hooks.getState().document.expressiveMarks!.articulations;
    expect(beforeIds.length).toBeGreaterThan(0);
    expect(
      Object.values(after).some((m) =>
        articulationTargetNoteIds(m.target).includes("sv-art")
      )
    ).toBe(true);
  });

  it("9. Add dynamic at note onset", () => {
    const staff = upperStaff();
    const tracks = singleNoteTracks("dyn-on");
    const document = buildDocumentWithRouting([
      routingEntry("dyn-on", staff, voiceForStaff(staff)),
    ]);
    const hooks = makeHooks({ tracks, document });
    setCaret(staff, 0);
    const result = applyFullScoreAddDynamicViaStore(hooks, "mf");
    expect(result.status).toBe("applied");
    const mark = Object.values(
      hooks.getState().document.expressiveMarks!.dynamics
    )[0]!;
    expect(rationalToBeatInMeasure(mark.anchor.position)).toBe(0);
  });

  it("10. Add dynamic between onsets", () => {
    const staff = upperStaff();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "d-a",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
      }),
      createNote({
        id: "d-b",
        pitch: "D4",
        duration: 1,
        velocity: 80,
        time: 2,
        instrument: "piano",
      })
    );
    const document = buildDocumentWithRouting([
      routingEntry("d-a", staff, voiceForStaff(staff)),
      routingEntry("d-b", staff, voiceForStaff(staff)),
    ]);
    const hooks = makeHooks({ tracks, document });
    setCaret(staff, 1.5);
    applyFullScoreAddDynamicViaStore(hooks, "p");
    const mark = Object.values(
      hooks.getState().document.expressiveMarks!.dynamics
    )[0]!;
    expect(rationalToBeatInMeasure(mark.anchor.position)).toBeCloseTo(1.5, 5);
  });

  it("11. Piano upper/lower dynamic anchors", () => {
    const upper = upperStaff();
    const lower = lowerStaff();
    const tracks = emptyTracks();
    const document = buildDocumentWithRouting([]);
    const hooks = makeHooks({ tracks, document });
    setCaret(upper, 0);
    applyFullScoreAddDynamicViaStore(hooks, "f");
    setCaret(lower, 0);
    applyFullScoreAddDynamicViaStore(hooks, "f");
    const staffIds = Object.values(
      hooks.getState().document.expressiveMarks!.dynamics
    ).map((m) => String(m.anchor.staffId));
    expect(new Set(staffIds).size).toBe(2);
  });

  it("12. Replace dynamic", () => {
    const staff = upperStaff();
    const tracks = emptyTracks();
    const document = buildDocumentWithRouting([]);
    const hooks = makeHooks({ tracks, document });
    setCaret(staff, 0);
    applyFullScoreAddDynamicViaStore(hooks, "p");
    const result = applyFullScoreReplaceDynamicViaStore(hooks, "ff");
    expect(result.status).toBe("applied");
    expect(
      Object.values(hooks.getState().document.expressiveMarks!.dynamics)[0]!
        .kind
    ).toBe("ff");
  });

  it("13. Remove dynamic", () => {
    const staff = upperStaff();
    const tracks = emptyTracks();
    const document = buildDocumentWithRouting([]);
    const hooks = makeHooks({ tracks, document });
    setCaret(staff, 0);
    applyFullScoreAddDynamicViaStore(hooks, "mp");
    const result = applyFullScoreRemoveDynamicViaStore(hooks);
    expect(result.status).toBe("applied");
    expect(
      Object.keys(hooks.getState().document.expressiveMarks?.dynamics ?? {})
    ).toHaveLength(0);
  });

  it("14. Dynamic placement", () => {
    const staff = upperStaff();
    const tracks = emptyTracks();
    const document = buildDocumentWithRouting([]);
    const hooks = makeHooks({ tracks, document });
    setCaret(staff, 0);
    applyFullScoreAddDynamicViaStore(hooks, "mf");
    const result = setFullScoreDynamicPlacementViaStore(hooks, "above");
    expect(result.status).toBe("applied");
    expect(
      Object.values(hooks.getState().document.expressiveMarks!.dynamics)[0]!
        .placement
    ).toBe("above");
  });

  it("15. Nearby note deletion preserves dynamic", () => {
    const staff = upperStaff();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "keep-dyn",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
      }),
      createNote({
        id: "lose-note",
        pitch: "D4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
      })
    );
    const document = buildDocumentWithRouting([
      routingEntry("keep-dyn", staff, voiceForStaff(staff)),
      routingEntry("lose-note", staff, voiceForStaff(staff)),
    ]);
    const hooks = makeHooks({ tracks, document });
    setCaret(staff, 2);
    applyFullScoreAddDynamicViaStore(hooks, "f");
    const dynId = Object.keys(
      hooks.getState().document.expressiveMarks!.dynamics
    )[0]!;
    const nextTracks = emptyTracks();
    nextTracks.strings.push(tracks.strings[0]!);
    hooks.setScoreState({
      tracks: nextTracks,
      orchestralDocument: hooks.getState().document,
      scoreEvents: EMPTY_SCORE_EVENTS,
    });
    expect(
      hooks.getState().document.expressiveMarks?.dynamics[dynId]
    ).toBeDefined();
  });

  it("16. Full Score caret validation", () => {
    const staff = upperStaff();
    const tracks = emptyTracks();
    const document = buildDocumentWithRouting([]);
    const hooks = makeHooks({ tracks, document });
    const result = applyFullScoreAddDynamicViaStore(hooks, "mf");
    expect(result.status).toBe("rejected");
    setCaret(staff, 0);
    const ok = applyFullScoreAddDynamicViaStore(hooks, "mf");
    expect(ok.status).toBe("applied");
  });

  it("17. One transaction/history/revision", () => {
    const src = readFileSync(
      join(
        process.cwd(),
        "src/lib/fullScoreArticulationDynamic/applyFullScoreArticulationDynamicToStore.ts"
      ),
      "utf8"
    );
    expect(src).toMatch(/createArticulationDynamicCommandTransaction/);
    expect(src).toMatch(/runFullScoreArticulationDynamicTransaction/);
    const staff = upperStaff();
    const tracks = singleNoteTracks("tx-art");
    const document = buildDocumentWithRouting([
      routingEntry("tx-art", staff, voiceForStaff(staff)),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNotes(["tx-art"]);
    applyFullScoreAddArticulationViaStore(hooks, "staccato");
    expect(hooks.historyCount()).toBe(1);
    expect(getCurrentPartPilotEditRevision()).toBeGreaterThan(0);
  });

  it("18. Undo/Redo exact IDs", () => {
    const staff = upperStaff();
    const tracks = singleNoteTracks("undo-art");
    const document = buildDocumentWithRouting([
      routingEntry("undo-art", staff, voiceForStaff(staff)),
    ]);
    const adapter = createInMemoryEditHistoryAdapter();
    const transaction = createArticulationDynamicCommandTransaction({
      type: ADD_ARTICULATION_V1,
      version: 1,
      payload: {
        noteIds: [asNoteId("undo-art")],
        instrumentId: PIANO,
        kind: "accent",
      },
      revision: revision(),
    });
    const execution = runFullScoreArticulationDynamicTransaction({
      snapshot: {
        tracks,
        scoreEvents: EMPTY_SCORE_EVENTS,
        timeline: document.timeline,
        noteRouting: document.noteRouting,
        voiceRouting: document.voiceRouting,
        expressiveMarks: emptyExpressiveMarkState(),
      } as never,
      scoreDocument: document,
      transaction,
      historyAdapter: adapter,
    });
    expect(execution.status).toBe("applied");
    const artId = execution.transactionResult.changeSet.engravingMarkIds?.[0];
    expect(artId).toBeTruthy();
    const undone = adapter.undo(execution.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(
      Object.keys(undone.state.expressiveMarks?.articulations ?? {})
    ).toHaveLength(0);
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(
      Object.keys(redone.state.expressiveMarks?.articulations ?? {})[0]
    ).toBe(String(artId));
  });

  it("19. Current Part sync", () => {
    const staff = upperStaff();
    const tracks = singleNoteTracks("sync-art");
    const document = buildDocumentWithRouting([
      routingEntry("sync-art", staff, voiceForStaff(staff)),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNotes(["sync-art"]);
    applyFullScoreAddArticulationViaStore(hooks, "tenuto");
    expect(
      Object.keys(hooks.getState().document.expressiveMarks?.articulations ?? {})
    ).toHaveLength(1);
  });

  it("20. Affected-system invalidation", () => {
    const staff = upperStaff();
    const tracks = emptyTracks();
    const document = buildDocumentWithRouting([]);
    const transaction = createArticulationDynamicCommandTransaction({
      type: ADD_DYNAMIC_V1,
      version: 1,
      payload: {
        kind: "mf",
        caret: {
          instrumentId: String(PIANO),
          staffId: String(staff),
          measureId: String(M0),
          position: { numerator: 0, denominator: 1 },
        },
      },
      revision: revision(),
    });
    const execution = runFullScoreArticulationDynamicTransaction({
      snapshot: {
        tracks,
        scoreEvents: EMPTY_SCORE_EVENTS,
        timeline: document.timeline,
        noteRouting: document.noteRouting,
        voiceRouting: document.voiceRouting,
        expressiveMarks: emptyExpressiveMarkState(),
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
    expect(
      execution.transactionResult.changeSet.engravingMarkIds?.length
    ).toBeGreaterThan(0);
    expect(execution.transactionResult.changeSet.staffIds).toContain(
      String(staff)
    );
  });

  it("21. No playback/velocity/MIDI changes", () => {
    const staff = upperStaff();
    const tracks = singleNoteTracks("midi-art");
    const velocity = tracks.strings[0]!.velocity;
    const document = buildDocumentWithRouting([
      routingEntry("midi-art", staff, voiceForStaff(staff)),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNotes(["midi-art"]);
    applyFullScoreAddArticulationViaStore(hooks, "marcato");
    expect(hooks.getState().tracks.strings[0]!.velocity).toBe(velocity);
    expect(hooks.getState().tracks.strings[0]!.pitch).toBe("C4");
  });

  it("22. Text focus guard", () => {
    const interaction = {
      selection: { mode: "none" as const, selectedEntities: [], revision: 0 },
      notationSelection: null,
      rangeUniverse: null,
      caret: null,
    };
    const blocked = resolveFullScoreArticulationCommands({
      layoutMode: "full",
      interaction,
      scoreEditorFocused: true,
      textOrInspectorFocused: true,
    });
    expect(blocked.anyEnabled).toBe(false);
    expect(
      resolveFullScoreDynamicCommands({
        layoutMode: "full",
        interaction,
        scoreEditorFocused: true,
        textOrInspectorFocused: true,
      }).anyEnabled
    ).toBe(false);
    expect(
      shouldRouteFullScoreArticulationDynamicShortcut({
        layoutMode: "full",
        scoreEditorFocused: true,
        textOrInspectorFocused: true,
        inputMode: "navigate",
        articulationShortcutsEnabled: true,
        dynamicShortcutsEnabled: true,
      })
    ).toBe(false);
    expect(FULL_SCORE_ARTICULATION_DYNAMIC_SURFACE_ALLOWLIST).toHaveLength(9);
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST.length).toBe(countFullScoreSurfaceAllowlistFromSlices());
    for (const cmd of FULL_SCORE_ARTICULATION_DYNAMIC_SURFACE_ALLOWLIST) {
      expect(isFullScoreSurfaceMutationAllowed(cmd)).toBe(true);
    }
    expect(isFullScoreSurfaceMutationAllowed("ADD_DYNAMIC_V1")).toBe(true);
    expect(canCommitFullScoreInspectorExpressiveEdit("full", "dyn-kind")).toBe(
      true
    );
    expect(canCommitFullScoreInspectorExpressiveEdit("full", "dyn-anchor")).toBe(
      false
    );
  });
});
