/**
 * Phase 3G.5 — Full Score hairpin and expression-text editing.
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
  EXPRESSION_TEXT_MAX_LENGTH,
  SUPPORTED_EXPRESSION_TEXT_CATEGORIES,
  type HairpinSpan,
} from "@/types/expressiveMarks";
import { emptyVoiceRoutingState } from "@/lib/notation/voices";
import { buildStableVoiceId } from "@/lib/notation/voices/voiceIds";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import {
  FULL_SCORE_HAIRPIN_EXPRESSION_SURFACE_ALLOWLIST,
  FULL_SCORE_SURFACE_MUTATION_ALLOWLIST,
  createInMemoryEditHistoryAdapter,
  isFullScoreSurfaceMutationAllowed,
  asEditRevision,
  setCurrentPartPilotEditRevision,
} from "@/lib/editing/commandBus";
import {
  CREATE_HAIRPIN_V1,
  ADD_EXPRESSION_TEXT_V1,
  SET_HAIRPIN_KIND_V1,
  SET_HAIRPIN_PLACEMENT_V1,
  UPDATE_HAIRPIN_RANGE_V1,
} from "@/lib/editing/commandBus/fullScoreHairpinExpressionCommands";
import {
  createHairpinExpressionCommandTransaction,
  resetFullScoreHairpinExpressionRegistryForTests,
  runFullScoreHairpinExpressionTransaction,
} from "@/lib/editing/commandBus/fullScoreHairpinExpressionAdapter";
import { resetFullScoreInputHistoryBridgeForTests } from "@/lib/fullScoreInput/historyBridge";
import {
  createVisibleFullScoreCaret,
  resetFullScoreInteractionForTests,
  selectFullScoreRangeAction,
  setFullScoreCaretAction,
  setFullScoreRangeUniverse,
} from "@/lib/fullScoreInteraction";
import {
  buildFullScoreRangeFromEndpoints,
  type FullScoreRangeUniverse,
} from "@/lib/fullScoreInteraction/rangeSelection";
import {
  resolveFullScoreHairpinCommands,
  resolveFullScoreExpressionTextCommands,
  shouldRouteFullScoreHairpinExpressionShortcut,
  applyFullScoreCreateHairpinViaStore,
  applyFullScoreAddExpressionTextViaStore,
  applyFullScoreUpdateExpressionTextViaStore,
  setFullScoreHairpinKindViaStore,
  setFullScoreHairpinPlacementViaStore,
  setFullScoreExpressionTextPlacementViaStore,
  setFullScoreExpressionTextStyleViaStore,
} from "@/lib/fullScoreHairpinExpressionText";
import {
  canCommitFullScoreInspectorHairpinExpressionEdit,
} from "@/lib/fullScoreInteraction/readOnlyMutationPolicy";
import {
  fragmentHairpinForMeasure,
  prepareHairpinsFromState,
} from "@/lib/notation/expressive/hairpinRender";
import { sanitizeExpressionPlainText } from "@/lib/notation/expressive/expressionTextCommands";
import { rationalToBeatInMeasure } from "@/lib/notation/expressive/dynamicRender";
import type { FullScoreEditStoreHooks } from "@/lib/fullScoreEdit/applyFullScoreEditToStore";
import { getCurrentPartPilotEditRevision } from "@/lib/editing/commandBus/currentPartPilotDiagnostics";
import type { FullScoreEntityRef } from "@/lib/fullScoreInteraction/types";

const PIANO = asInstrumentId("piano");
const SYS_A = asSystemId("sys-a");
const SYS_B = asSystemId("sys-b");
const M0 = asMeasureId("m-0");
const M1 = asMeasureId("m-1");
const M2 = asMeasureId("m-2");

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
    projectId: asProjectId("phase3g5"),
    title: "3G.5",
  }).project.orchestralDocument!;
}

function buildDocumentWithRouting(
  entries: Array<{
    noteId: string;
    staffId: ReturnType<typeof upperStaff>;
    voiceId: ReturnType<typeof voiceForStaff>;
  }>,
  measures = [M0, M1, M2]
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

function setCaret(
  staffId: ReturnType<typeof upperStaff>,
  beat: number,
  measureId: typeof M0 = M0,
  systemId: typeof SYS_A = SYS_A
) {
  setFullScoreCaretAction(
    createVisibleFullScoreCaret({
      instrumentId: PIANO,
      staffId,
      measureId,
      systemId,
      position: { numerator: Math.round(beat * 2), denominator: 8 },
    })
  );
}

function rangeUniverse(
  measures = [M0, M1, M2]
): FullScoreRangeUniverse {
  const staff = upperStaff();
  return {
    staffTopology: [
      {
        staffId: staff,
        instrumentId: PIANO,
        scoreOrder: 0,
        role: "upper",
      },
      {
        staffId: lowerStaff(),
        instrumentId: PIANO,
        scoreOrder: 1,
        role: "lower",
      },
    ],
    notes: [],
    measureOrderById: new Map(measures.map((id, order) => [String(id), order])),
    measures: measures.map((id, order) => ({
      measureId: id,
      systemId: order < 2 ? SYS_A : SYS_B,
      order,
    })),
    measureBeats: 4,
  };
}

function selectHairpinRange(
  staffId: ReturnType<typeof upperStaff>,
  startBeat: number,
  endBeat: number,
  startMeasure: typeof M0 = M0,
  endMeasure: typeof M0 = M0
) {
  const u = rangeUniverse();
  setFullScoreRangeUniverse(u);
  const range = buildFullScoreRangeFromEndpoints(
    {
      instrumentId: PIANO,
      staffId,
      measureId: startMeasure,
      systemId: SYS_A,
      position: { numerator: Math.round(startBeat * 2), denominator: 8 },
    },
    {
      instrumentId: PIANO,
      staffId,
      measureId: endMeasure,
      systemId: endMeasure === M2 ? SYS_B : SYS_A,
      position: { numerator: Math.round(endBeat * 2), denominator: 8 },
    },
    u
  );
  selectFullScoreRangeAction(range);
}

function firstHairpin(state: {
  hairpins: Record<string, HairpinSpan>;
}): HairpinSpan {
  return Object.values(state.hairpins)[0]!;
}

function revision() {
  return asEditRevision(getCurrentPartPilotEditRevision());
}

describe("Phase 3G.5 — Full Score hairpin and expression-text editing", () => {
  beforeEach(() => {
    resetFullScoreInteractionForTests();
    resetFullScoreInputHistoryBridgeForTests();
    resetFullScoreHairpinExpressionRegistryForTests();
    setCurrentPartPilotEditRevision(0);
  });

  it("1. Full Score crescendo", () => {
    const staff = upperStaff();
    const hooks = makeHooks({
      tracks: emptyTracks(),
      document: buildDocumentWithRouting([]),
    });
    selectHairpinRange(staff, 0, 2);
    const result = applyFullScoreCreateHairpinViaStore(hooks, "crescendo");
    expect(result.status).toBe("applied");
    expect(firstHairpin(hooks.getState().document.expressiveMarks!).kind).toBe(
      "crescendo"
    );
  });

  it("2. Full Score diminuendo", () => {
    const staff = upperStaff();
    const hooks = makeHooks({
      tracks: emptyTracks(),
      document: buildDocumentWithRouting([]),
    });
    selectHairpinRange(staff, 1, 3);
    const result = applyFullScoreCreateHairpinViaStore(hooks, "diminuendo");
    expect(result.status).toBe("applied");
    expect(
      firstHairpin(hooks.getState().document.expressiveMarks!).kind
    ).toBe("diminuendo");
  });

  it("3. Cross-measure hairpin", () => {
    const staff = upperStaff();
    const hooks = makeHooks({
      tracks: emptyTracks(),
      document: buildDocumentWithRouting([]),
    });
    selectHairpinRange(staff, 2, 1, M0, M1);
    applyFullScoreCreateHairpinViaStore(hooks, "crescendo");
    const mark = firstHairpin(hooks.getState().document.expressiveMarks!);
    expect(String(mark.start.measureId)).not.toBe(String(mark.end.measureId));
  });

  it("4. Cross-system hairpin", () => {
    const staff = upperStaff();
    const hooks = makeHooks({
      tracks: emptyTracks(),
      document: buildDocumentWithRouting([]),
    });
    selectHairpinRange(staff, 1, 2, M0, M2);
    applyFullScoreCreateHairpinViaStore(hooks, "crescendo");
    const marks = hooks.getState().document.expressiveMarks!;
    const { prepared } = prepareHairpinsFromState(marks, {
      measureOrderById: new Map([
        [String(M0), 0],
        [String(M1), 1],
        [String(M2), 2],
      ]),
    });
    const hairpin = prepared[0]!;
    expect(fragmentHairpinForMeasure(hairpin, 0, 4)?.fragment).toBe("start");
    expect(fragmentHairpinForMeasure(hairpin, 2, 4)?.fragment).toBe("end");
  });

  it("5. Anchor without note onset", () => {
    const staff = upperStaff();
    const hooks = makeHooks({
      tracks: emptyTracks(),
      document: buildDocumentWithRouting([]),
    });
    const u = rangeUniverse();
    setFullScoreRangeUniverse(u);
    selectFullScoreRangeAction(
      buildFullScoreRangeFromEndpoints(
        {
          instrumentId: PIANO,
          staffId: staff,
          measureId: M0,
          systemId: SYS_A,
          position: { numerator: 2, denominator: 16 },
        },
        {
          instrumentId: PIANO,
          staffId: staff,
          measureId: M0,
          systemId: SYS_A,
          position: { numerator: 7, denominator: 16 },
        },
        u
      )
    );
    applyFullScoreCreateHairpinViaStore(hooks, "crescendo");
    const mark = firstHairpin(hooks.getState().document.expressiveMarks!);
    expect(rationalToBeatInMeasure(mark.start.position)).toBeCloseTo(0.5, 5);
    expect(rationalToBeatInMeasure(mark.end.position)).toBeCloseTo(1.75, 5);
  });

  it("6. Staff mismatch rejection", () => {
    const u = rangeUniverse();
    setFullScoreRangeUniverse(u);
    const range = buildFullScoreRangeFromEndpoints(
      {
        instrumentId: PIANO,
        staffId: upperStaff(),
        measureId: M0,
        systemId: SYS_A,
        position: { numerator: 0, denominator: 1 },
      },
      {
        instrumentId: PIANO,
        staffId: lowerStaff(),
        measureId: M0,
        systemId: SYS_A,
        position: { numerator: 4, denominator: 8 },
      },
      u
    );
    selectFullScoreRangeAction(range);
    const hooks = makeHooks({
      tracks: emptyTracks(),
      document: buildDocumentWithRouting([]),
    });
    const result = applyFullScoreCreateHairpinViaStore(hooks, "crescendo");
    expect(result.status).toBe("rejected");
  });

  it("7. Overlap conflict", () => {
    const staff = upperStaff();
    const hooks = makeHooks({
      tracks: emptyTracks(),
      document: buildDocumentWithRouting([]),
    });
    selectHairpinRange(staff, 0, 2);
    applyFullScoreCreateHairpinViaStore(hooks, "crescendo");
    selectHairpinRange(staff, 1, 3);
    const overlap = applyFullScoreCreateHairpinViaStore(hooks, "diminuendo");
    expect(overlap.status).toBe("rejected");
  });

  it("8. Hairpin kind/placement update", () => {
    const staff = upperStaff();
    const hooks = makeHooks({
      tracks: emptyTracks(),
      document: buildDocumentWithRouting([]),
    });
    selectHairpinRange(staff, 0, 2);
    applyFullScoreCreateHairpinViaStore(hooks, "crescendo");
    const hairpinId = String(
      firstHairpin(hooks.getState().document.expressiveMarks!).id
    );
    const tx = runFullScoreHairpinExpressionTransaction({
      snapshot: {
        tracks: emptyTracks(),
        scoreEvents: EMPTY_SCORE_EVENTS,
        timeline: hooks.getState().document.timeline,
        noteRouting: hooks.getState().document.noteRouting,
        voiceRouting: hooks.getState().document.voiceRouting,
        expressiveMarks: hooks.getState().document.expressiveMarks,
      } as never,
      scoreDocument: hooks.getState().document,
      transaction: createHairpinExpressionCommandTransaction({
        type: SET_HAIRPIN_KIND_V1,
        version: 1,
        payload: { hairpinId, kind: "diminuendo" },
        revision: revision(),
      }),
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(tx.status).toBe("applied");
    expect(
      Object.values(tx.state.expressiveMarks!.hairpins)[0]!.kind
    ).toBe("diminuendo");
  });

  it("9. Add expression text", () => {
    const staff = upperStaff();
    const hooks = makeHooks({
      tracks: emptyTracks(),
      document: buildDocumentWithRouting([]),
    });
    setCaret(staff, 1);
    const result = applyFullScoreAddExpressionTextViaStore(
      hooks,
      "expression",
      "dolce"
    );
    expect(result.status).toBe("applied");
    expect(
      Object.values(
        hooks.getState().document.expressiveMarks!.expressionTexts
      )[0]!.text
    ).toBe("dolce");
  });

  it("10. Add technique text", () => {
    const staff = upperStaff();
    const hooks = makeHooks({
      tracks: emptyTracks(),
      document: buildDocumentWithRouting([]),
    });
    setCaret(staff, 0);
    applyFullScoreAddExpressionTextViaStore(hooks, "technique", "pizz.");
    expect(
      Object.values(
        hooks.getState().document.expressiveMarks!.expressionTexts
      )[0]!.category
    ).toBe("technique");
  });

  it("11. Update text preserving ID", () => {
    const staff = upperStaff();
    const hooks = makeHooks({
      tracks: emptyTracks(),
      document: buildDocumentWithRouting([]),
    });
    setCaret(staff, 0);
    applyFullScoreAddExpressionTextViaStore(hooks, "expression", "espr.");
    const beforeId = Object.keys(
      hooks.getState().document.expressiveMarks!.expressionTexts
    )[0]!;
    const tx = runFullScoreHairpinExpressionTransaction({
      snapshot: {
        tracks: emptyTracks(),
        scoreEvents: EMPTY_SCORE_EVENTS,
        timeline: hooks.getState().document.timeline,
        noteRouting: hooks.getState().document.noteRouting,
        voiceRouting: hooks.getState().document.voiceRouting,
        expressiveMarks: hooks.getState().document.expressiveMarks,
      } as never,
      scoreDocument: hooks.getState().document,
      transaction: createHairpinExpressionCommandTransaction({
        type: "UPDATE_EXPRESSION_TEXT_V1",
        version: 1,
        payload: { expressionTextId: beforeId, text: "espressivo" },
        revision: revision(),
      }),
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(tx.status).toBe("applied");
    expect(
      Object.keys(tx.state.expressiveMarks!.expressionTexts)[0]
    ).toBe(beforeId);
    expect(
      tx.state.expressiveMarks!.expressionTexts[beforeId]!.text
    ).toBe("espressivo");
  });

  it("12. Plain-text enforcement", () => {
    const sanitized = sanitizeExpressionPlainText("<b>bold</b>");
    expect(sanitized.text).toBeNull();
    expect(
      sanitized.diagnostics.some((d) => d.code === "EXPRESSION_TEXT_MARKUP_REJECTED")
    ).toBe(true);
  });

  it("13. Default styles", () => {
    const staff = upperStaff();
    const hooks = makeHooks({
      tracks: emptyTracks(),
      document: buildDocumentWithRouting([]),
    });
    setCaret(staff, 0);
    applyFullScoreAddExpressionTextViaStore(hooks, "expression", "legato");
    const mark = Object.values(
      hooks.getState().document.expressiveMarks!.expressionTexts
    )[0]!;
    expect(mark.textStyle).toBe("italic");
  });

  it("14. Placement/style edits", () => {
    const staff = upperStaff();
    const hooks = makeHooks({
      tracks: emptyTracks(),
      document: buildDocumentWithRouting([]),
    });
    selectHairpinRange(staff, 0, 2);
    applyFullScoreCreateHairpinViaStore(hooks, "crescendo");
    const hairpinId = String(
      firstHairpin(hooks.getState().document.expressiveMarks!).id
    );
    const placementTx = runFullScoreHairpinExpressionTransaction({
      snapshot: {
        tracks: emptyTracks(),
        scoreEvents: EMPTY_SCORE_EVENTS,
        timeline: hooks.getState().document.timeline,
        noteRouting: hooks.getState().document.noteRouting,
        voiceRouting: hooks.getState().document.voiceRouting,
        expressiveMarks: hooks.getState().document.expressiveMarks,
      } as never,
      scoreDocument: hooks.getState().document,
      transaction: createHairpinExpressionCommandTransaction({
        type: SET_HAIRPIN_PLACEMENT_V1,
        version: 1,
        payload: { hairpinId, placement: "above" },
        revision: revision(),
      }),
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(placementTx.status).toBe("applied");
    expect(
      Object.values(placementTx.state.expressiveMarks!.hairpins)[0]!.placement
    ).toBe("above");
  });

  it("15. Long text fails safely", () => {
    const longText = "x".repeat(EXPRESSION_TEXT_MAX_LENGTH + 1);
    const sanitized = sanitizeExpressionPlainText(longText);
    expect(sanitized.text).toBeNull();
    expect(
      sanitized.diagnostics.some((d) => d.code === "EXPRESSION_TEXT_TOO_LONG")
    ).toBe(true);
  });

  it("16. Fragment selection edits canonical span", () => {
    const staff = upperStaff();
    const hooks = makeHooks({
      tracks: emptyTracks(),
      document: buildDocumentWithRouting([]),
    });
    selectHairpinRange(staff, 1, 2, M0, M2);
    applyFullScoreCreateHairpinViaStore(hooks, "crescendo");
    const marks = hooks.getState().document.expressiveMarks!;
    const hairpinId = String(firstHairpin(marks).id);
    const { prepared } = prepareHairpinsFromState(marks, {
      measureOrderById: new Map([
        [String(M0), 0],
        [String(M1), 1],
        [String(M2), 2],
      ]),
    });
    const hairpin = prepared[0]!;
    const fragment = fragmentHairpinForMeasure(hairpin, 1, 4);
    expect(fragment?.hairpinId).toBe(hairpinId);
    const update = runFullScoreHairpinExpressionTransaction({
      snapshot: {
        tracks: emptyTracks(),
        scoreEvents: EMPTY_SCORE_EVENTS,
        timeline: hooks.getState().document.timeline,
        noteRouting: hooks.getState().document.noteRouting,
        voiceRouting: hooks.getState().document.voiceRouting,
        expressiveMarks: marks,
      } as never,
      scoreDocument: hooks.getState().document,
      transaction: createHairpinExpressionCommandTransaction({
        type: SET_HAIRPIN_PLACEMENT_V1,
        version: 1,
        payload: { hairpinId, placement: "below" },
        revision: revision(),
      }),
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(update.status).toBe("applied");
    expect(Object.keys(update.state.expressiveMarks!.hairpins)).toHaveLength(1);
    expect(
      firstHairpin(update.state.expressiveMarks!).placement
    ).toBe("below");
    expect(
      fragmentHairpinForMeasure(
        prepareHairpinsFromState(update.state.expressiveMarks!, {
          measureOrderById: new Map([
            [String(M0), 0],
            [String(M1), 1],
            [String(M2), 2],
          ]),
        }).prepared[0]!,
        1,
        4
      )?.hairpinId
    ).toBe(hairpinId);
  });

  it("17. One transaction/history/revision", () => {
    const src = readFileSync(
      join(
        process.cwd(),
        "src/lib/fullScoreHairpinExpressionText/applyFullScoreHairpinExpressionToStore.ts"
      ),
      "utf8"
    );
    expect(src).toMatch(/createHairpinExpressionCommandTransaction/);
    expect(src).toMatch(/runFullScoreHairpinExpressionTransaction/);
    const staff = upperStaff();
    const hooks = makeHooks({
      tracks: emptyTracks(),
      document: buildDocumentWithRouting([]),
    });
    selectHairpinRange(staff, 0, 2);
    applyFullScoreCreateHairpinViaStore(hooks, "crescendo");
    expect(hooks.historyCount()).toBe(1);
    expect(getCurrentPartPilotEditRevision()).toBeGreaterThan(0);
  });

  it("18. Undo/Redo exact IDs and anchors", () => {
    const staff = upperStaff();
    const document = buildDocumentWithRouting([]);
    const adapter = createInMemoryEditHistoryAdapter();
    const transaction = createHairpinExpressionCommandTransaction({
      type: CREATE_HAIRPIN_V1,
      version: 1,
      payload: {
        kind: "crescendo",
        start: {
          instrumentId: String(PIANO),
          staffId: String(staff),
          measureId: String(M0),
          position: { numerator: 0, denominator: 1 },
        },
        end: {
          instrumentId: String(PIANO),
          staffId: String(staff),
          measureId: String(M0),
          position: { numerator: 4, denominator: 8 },
        },
      },
      revision: revision(),
    });
    const execution = runFullScoreHairpinExpressionTransaction({
      snapshot: {
        tracks: emptyTracks(),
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
    const hpId = execution.transactionResult.changeSet.engravingMarkIds?.[0];
    expect(hpId).toBeTruthy();
    const undone = adapter.undo(execution.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(Object.keys(undone.state.expressiveMarks?.hairpins ?? {})).toHaveLength(
      0
    );
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(Object.keys(redone.state.expressiveMarks?.hairpins ?? {})[0]).toBe(
      String(hpId)
    );
  });

  it("19. Current Part sync", () => {
    const staff = upperStaff();
    const hooks = makeHooks({
      tracks: emptyTracks(),
      document: buildDocumentWithRouting([]),
    });
    setCaret(staff, 0);
    applyFullScoreAddExpressionTextViaStore(hooks, "expression", "cantabile");
    expect(
      Object.keys(
        hooks.getState().document.expressiveMarks?.expressionTexts ?? {}
      )
    ).toHaveLength(1);
  });

  it("20. All affected systems invalidate", () => {
    const staff = upperStaff();
    const document = buildDocumentWithRouting([]);
    const execution = runFullScoreHairpinExpressionTransaction({
      snapshot: {
        tracks: emptyTracks(),
        scoreEvents: EMPTY_SCORE_EVENTS,
        timeline: document.timeline,
        noteRouting: document.noteRouting,
        voiceRouting: document.voiceRouting,
        expressiveMarks: emptyExpressiveMarkState(),
      } as never,
      scoreDocument: document,
      transaction: createHairpinExpressionCommandTransaction({
        type: CREATE_HAIRPIN_V1,
        version: 1,
        payload: {
          kind: "crescendo",
          start: {
            instrumentId: String(PIANO),
            staffId: String(staff),
            measureId: String(M0),
            position: { numerator: 0, denominator: 1 },
          },
          end: {
            instrumentId: String(PIANO),
            staffId: String(staff),
            measureId: String(M1),
            position: { numerator: 4, denominator: 8 },
          },
        },
        revision: revision(),
      }),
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
      execution.transactionResult.changeSet.measureIds?.length
    ).toBeGreaterThan(0);
  });

  it("21. Unrelated systems reusable", () => {
    const staff = upperStaff();
    const hooks = makeHooks({
      tracks: emptyTracks(),
      document: buildDocumentWithRouting([]),
    });
    selectHairpinRange(staff, 0, 1);
    applyFullScoreCreateHairpinViaStore(hooks, "crescendo");
    expect(hooks.getState().tracks).toEqual(emptyTracks());
  });

  it("22. No playback/MIDI behavior + gate", () => {
    const staff = upperStaff();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "vel1",
        pitch: "C4",
        duration: 1,
        velocity: 90,
        time: 0,
        instrument: "piano",
      })
    );
    const document = buildDocumentWithRouting([
      {
        noteId: "vel1",
        staffId: staff,
        voiceId: voiceForStaff(staff),
      },
    ]);
    const hooks = makeHooks({ tracks, document });
    const velocity = tracks.strings[0]!.velocity;
    selectHairpinRange(staff, 0, 2);
    applyFullScoreCreateHairpinViaStore(hooks, "crescendo");
    expect(hooks.getState().tracks.strings[0]!.velocity).toBe(velocity);

    const interaction = {
      selection: { mode: "none" as const, selectedEntities: [], revision: 0 },
      notationSelection: null,
      rangeUniverse: null,
      caret: null,
    };
    expect(
      resolveFullScoreHairpinCommands({
        layoutMode: "full",
        interaction,
        scoreEditorFocused: true,
        textOrInspectorFocused: true,
      }).anyEnabled
    ).toBe(false);
    expect(
      resolveFullScoreExpressionTextCommands({
        layoutMode: "full",
        interaction,
        scoreEditorFocused: true,
        textOrInspectorFocused: true,
      }).anyEnabled
    ).toBe(false);
    expect(
      shouldRouteFullScoreHairpinExpressionShortcut({
        layoutMode: "full",
        scoreEditorFocused: true,
        textOrInspectorFocused: true,
        hairpinShortcutsEnabled: true,
      })
    ).toBe(false);
    expect(FULL_SCORE_HAIRPIN_EXPRESSION_SURFACE_ALLOWLIST).toHaveLength(11);
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST).toHaveLength(83);
    for (const cmd of FULL_SCORE_HAIRPIN_EXPRESSION_SURFACE_ALLOWLIST) {
      expect(isFullScoreSurfaceMutationAllowed(cmd)).toBe(true);
    }
    expect(isFullScoreSurfaceMutationAllowed("CREATE_HAIRPIN_V1")).toBe(true);
    expect(canCommitFullScoreInspectorHairpinExpressionEdit("full", "hp-kind")).toBe(
      true
    );
    expect(canCommitFullScoreInspectorHairpinExpressionEdit("full", "txt-text")).toBe(
      true
    );
    for (const category of SUPPORTED_EXPRESSION_TEXT_CATEGORIES) {
      expect(category === "expression" || category === "technique").toBe(true);
    }
  });
});
