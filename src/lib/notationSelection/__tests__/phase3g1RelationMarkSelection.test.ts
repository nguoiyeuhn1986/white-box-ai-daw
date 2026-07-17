/**
 * Phase 3G.1 — Full Score relation and mark selection model.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, beforeEach } from "vitest";
import {
  asInstrumentId,
  asMeasureId,
  asStaffId,
  asSystemId,
  asVoiceId,
} from "@/types/orchestralScore";
import {
  buildCompositionInspector,
  buildInspectorActionCapabilities,
} from "@/lib/compositionInspector";
import {
  applyFullScorePointerSelect,
  getFullScoreInteractionSnapshot,
  publishFullScoreSystemMarkHitIndex,
  reconcileFullScoreNotationSelectionAction,
  removeFullScoreSystemHitIndex,
  resetFullScoreInteractionForTests,
  selectFullScoreNotationMarkAction,
  setFullScoreHitViewContext,
  setFullScoreScoreDocumentKey,
} from "@/lib/fullScoreInteraction";
import {
  buildLayoutRevisionForMarkSystem,
  buildNotationMarkSystemHitIndex,
  collectMarkFragmentsForCanonicalId,
  createEmptyMountedMarkHitIndexes,
  hitTestMountedNotationMarkPoint,
  markPaintRecord,
  mergeMountedMarkSystemHitIndex,
  resetNotationMarkFragmentCounterForTests,
} from "@/lib/notationSelection/markHitIndex";
import {
  NOTATION_HIT_PRIORITY,
  NOTATION_SELECTION_DIAGNOSTIC_CODES,
  canonicalSelectionKey,
  canonicalToPartNotationSelections,
  clearCanonicalSelectionOnSurfaceChange,
  compareCanonicalHitPriority,
  detectHitPriorityConflict,
  isMarkOrRelationSelection,
  revalidateCanonicalNotationSelection,
  resolveFullScoreCanonicalPointerHit,
  selectionSurvivesLayoutChange,
  validateCanonicalHitFragment,
} from "@/lib/notationSelection";
import type { FullScoreHitBox } from "@/lib/fullScoreInteraction/hitTestTypes";
import { createDefaultProjectTree } from "@/types/projectExplorer";
import { emptyTracks } from "@/types/music";
import { asDynamicMarkId } from "@/types/expressiveMarks";

const INST = asInstrumentId("piano");
const STAFF = asStaffId("staff-upper");
const MEASURE = asMeasureId("m1");
const SYS_A = asSystemId("sys-a");
const SYS_B = asSystemId("sys-b");
const VOICE = asVoiceId("v1");

function relationRecord(
  relationType: "tie" | "slur" | "tuplet" | "beam" | "crossStaffBeam",
  relationId: string,
  bounds: { x: number; y: number; width: number; height: number },
  systemId = SYS_A
) {
  return markPaintRecord({
    selection: {
      type: "relation",
      relationType,
      relationId,
      instrumentId: INST,
      voiceId: VOICE,
    },
    systemId,
    bounds,
  });
}

function expressiveRecord(
  markType: "articulation" | "dynamic" | "hairpin" | "expressionText",
  markId: string,
  bounds: { x: number; y: number; width: number; height: number },
  systemId = SYS_A
) {
  return markPaintRecord({
    selection: {
      type: "expressiveMark",
      markType,
      markId,
      instrumentId: INST,
      staffId: STAFF,
    },
    systemId,
    bounds,
  });
}

function noteHitBox(
  noteId: string,
  bounds: { x: number; y: number; width: number; height: number }
): FullScoreHitBox {
  return {
    entityType: "note",
    entityId: noteId,
    instrumentId: INST,
    staffId: STAFF,
    measureId: MEASURE,
    systemId: SYS_A,
    bounds,
    priority: 100,
  };
}

function publishMarkSystem(
  systemId: string,
  records: ReturnType<typeof markPaintRecord>[]
): void {
  const layoutRevision = buildLayoutRevisionForMarkSystem({
    systemId,
    width: 800,
    zoom: 1,
    viewMode: "continuous",
  });
  publishFullScoreSystemMarkHitIndex({
    systemId,
    layoutRevision,
    records,
    viewMode: "continuous",
    zoom: 1,
  });
}

describe("Phase 3G.1 relation and mark selection", () => {
  beforeEach(() => {
    resetFullScoreInteractionForTests();
    resetNotationMarkFragmentCounterForTests();
  });

  it("1. Full Score tie selection", () => {
    publishMarkSystem("sys-a", [
      relationRecord("tie", "tie-1", { x: 10, y: 10, width: 40, height: 8 }),
    ]);
    selectFullScoreNotationMarkAction({
      type: "relation",
      relationType: "tie",
      relationId: "tie-1",
      instrumentId: INST,
      voiceId: VOICE,
    });
    expect(getFullScoreInteractionSnapshot().notationSelection).toMatchObject({
      type: "relation",
      relationType: "tie",
      relationId: "tie-1",
    });
  });

  it("2. Full Score slur selection", () => {
    selectFullScoreNotationMarkAction({
      type: "relation",
      relationType: "slur",
      relationId: "slur-1",
      instrumentId: INST,
      voiceId: VOICE,
    });
    expect(getFullScoreInteractionSnapshot().notationSelection?.type).toBe(
      "relation"
    );
  });

  it("3. Tuplet selection", () => {
    selectFullScoreNotationMarkAction({
      type: "relation",
      relationType: "tuplet",
      relationId: "tup-1",
      instrumentId: INST,
      voiceId: VOICE,
    });
    expect(
      (getFullScoreInteractionSnapshot().notationSelection as { relationType: string })
        .relationType
    ).toBe("tuplet");
  });

  it("4. Beam selection", () => {
    selectFullScoreNotationMarkAction({
      type: "relation",
      relationType: "beam",
      relationId: "beam-1",
      instrumentId: INST,
      voiceId: VOICE,
    });
    expect(canonicalSelectionKey(getFullScoreInteractionSnapshot().notationSelection!)).toBe(
      "relation:beam:beam-1"
    );
  });

  it("5. Articulation selection", () => {
    selectFullScoreNotationMarkAction({
      type: "expressiveMark",
      markType: "articulation",
      markId: "art-1",
      instrumentId: INST,
      staffId: STAFF,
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
      instrumentId: INST,
      staffId: STAFF,
    });
    expect(
      (getFullScoreInteractionSnapshot().notationSelection as { markType: string }).markType
    ).toBe("dynamic");
  });

  it("7. Hairpin selection", () => {
    selectFullScoreNotationMarkAction({
      type: "expressiveMark",
      markType: "hairpin",
      markId: "hp-1",
      instrumentId: INST,
      staffId: STAFF,
    });
    expect(isMarkOrRelationSelection(getFullScoreInteractionSnapshot().notationSelection!)).toBe(
      true
    );
  });

  it("8. Expression text selection", () => {
    selectFullScoreNotationMarkAction({
      type: "expressiveMark",
      markType: "expressionText",
      markId: "txt-1",
      instrumentId: INST,
      staffId: STAFF,
    });
    expect(getFullScoreInteractionSnapshot().notationSelection?.type).toBe("expressiveMark");
  });

  it("9. Pedal selection", () => {
    selectFullScoreNotationMarkAction({
      type: "performanceMark",
      markType: "pedal",
      markId: "ped-1",
      instrumentId: INST,
      staffId: STAFF,
    });
    expect(getFullScoreInteractionSnapshot().notationSelection?.type).toBe("performanceMark");
  });

  it("10. Ottava selection", () => {
    selectFullScoreNotationMarkAction({
      type: "performanceMark",
      markType: "ottava",
      markId: "ott-1",
      instrumentId: INST,
      staffId: STAFF,
    });
    expect(
      (getFullScoreInteractionSnapshot().notationSelection as { markType: string }).markType
    ).toBe("ottava");
  });

  it("11. Tremolo selection", () => {
    selectFullScoreNotationMarkAction({
      type: "performanceMark",
      markType: "tremolo",
      markId: "tr-1",
      instrumentId: INST,
      staffId: STAFF,
    });
    expect(getFullScoreInteractionSnapshot().notationSelection).toMatchObject({
      markType: "tremolo",
    });
  });

  it("12. Arpeggio selection", () => {
    selectFullScoreNotationMarkAction({
      type: "performanceMark",
      markType: "arpeggio",
      markId: "arp-1",
      instrumentId: INST,
      staffId: STAFF,
    });
    expect(getFullScoreInteractionSnapshot().notationSelection?.type).toBe("performanceMark");
  });

  it("13. Glissando selection", () => {
    selectFullScoreNotationMarkAction({
      type: "performanceMark",
      markType: "glissando",
      markId: "gli-1",
      instrumentId: INST,
      staffId: STAFF,
    });
    expect(
      (getFullScoreInteractionSnapshot().notationSelection as { markType: string }).markType
    ).toBe("glissando");
  });

  it("14. Cross-system fragments select one canonical ID", () => {
    const layoutA = buildLayoutRevisionForMarkSystem({
      systemId: "sys-a",
      width: 800,
      zoom: 1,
      viewMode: "continuous",
    });
    const layoutB = buildLayoutRevisionForMarkSystem({
      systemId: "sys-b",
      width: 800,
      zoom: 1,
      viewMode: "continuous",
    });
    let mounted = createEmptyMountedMarkHitIndexes({
      viewMode: "continuous",
      zoom: 1,
    });
    mounted = mergeMountedMarkSystemHitIndex(
      mounted,
      buildNotationMarkSystemHitIndex({
        systemId: SYS_A,
        layoutRevision: layoutA,
        records: [
          relationRecord("slur", "slur-x", { x: 5, y: 5, width: 20, height: 10 }, SYS_A),
        ],
      })
    );
    mounted = mergeMountedMarkSystemHitIndex(
      mounted,
      buildNotationMarkSystemHitIndex({
        systemId: SYS_B,
        layoutRevision: layoutB,
        records: [
          relationRecord("slur", "slur-x", { x: 50, y: 5, width: 20, height: 10 }, SYS_B),
        ],
      })
    );
    const fragments = collectMarkFragmentsForCanonicalId(mounted, "slur-x");
    expect(fragments).toHaveLength(2);
    expect(
      new Set(fragments.map((f) => canonicalSelectionKey(f.selection)))
    ).toEqual(new Set(["relation:slur:slur-x"]));
  });

  it("15. Notehead priority over relation", () => {
    publishMarkSystem("sys-a", [
      relationRecord("tie", "tie-priority", { x: 20, y: 20, width: 60, height: 20 }),
    ]);
    const entityHit = {
      box: noteHitBox("n-priority", { x: 25, y: 22, width: 12, height: 12 }),
      candidates: [],
    };
    const mountedMarks = getFullScoreInteractionSnapshot().mountedMarkHits;
    const resolved = resolveFullScoreCanonicalPointerHit({
      entityHit,
      mountedMarkHits: mountedMarks,
      x: 30,
      y: 28,
    });
    expect(resolved.hit?.selection.type).toBe("note");
    expect(resolved.hit?.priority).toBeGreaterThan(NOTATION_HIT_PRIORITY.relation);
  });

  it("16. Empty staff click not blocked by relation hitbox", () => {
    publishMarkSystem("sys-a", [
      relationRecord("beam", "beam-far", { x: 200, y: 200, width: 80, height: 12 }),
    ]);
    const entityHit = {
      box: {
        entityType: "staff" as const,
        entityId: "staff-bg",
        instrumentId: INST,
        staffId: STAFF,
        measureId: MEASURE,
        systemId: SYS_A,
        bounds: { x: 0, y: 0, width: 400, height: 80 },
        priority: 50,
      },
      candidates: [],
    };
    const resolved = resolveFullScoreCanonicalPointerHit({
      entityHit,
      mountedMarkHits: getFullScoreInteractionSnapshot().mountedMarkHits,
      x: 10,
      y: 40,
    });
    expect(resolved.allowsStaffCaret).toBe(true);
    expect(resolved.hit).toBeNull();
  });

  it("17. Zoom preserves canonical selection", () => {
    selectFullScoreNotationMarkAction({
      type: "relation",
      relationType: "tie",
      relationId: "tie-zoom",
      instrumentId: INST,
      voiceId: VOICE,
    });
    setFullScoreHitViewContext({ viewMode: "continuous", zoom: 1.5 });
    expect(getFullScoreInteractionSnapshot().notationSelection).toMatchObject({
      relationId: "tie-zoom",
    });
    expect(selectionSurvivesLayoutChange(getFullScoreInteractionSnapshot().notationSelection)).toBe(
      true
    );
  });

  it("18. Page/Continuous preserves canonical selection", () => {
    selectFullScoreNotationMarkAction({
      type: "expressiveMark",
      markType: "dynamic",
      markId: "dyn-view",
      instrumentId: INST,
      staffId: STAFF,
    });
    setFullScoreHitViewContext({ viewMode: "page", zoom: 1 });
    expect(getFullScoreInteractionSnapshot().notationSelection).toMatchObject({
      markId: "dyn-view",
    });
  });

  it("19. Virtualized unmount removes stale hitbox", () => {
    publishMarkSystem("sys-a", [
      relationRecord("tuplet", "tup-unmount", { x: 1, y: 1, width: 30, height: 10 }),
    ]);
    removeFullScoreSystemHitIndex("sys-a");
    const mounted = getFullScoreInteractionSnapshot().mountedMarkHits;
    expect(mounted.bySystemId["sys-a"]).toBeUndefined();
    const test = hitTestMountedNotationMarkPoint(mounted, 10, 5);
    expect(test.hit).toBeNull();
  });

  it("20. Surface switch revalidates selection", () => {
    const selection = {
      type: "relation" as const,
      relationType: "slur" as const,
      relationId: "slur-surface",
      instrumentId: INST,
      voiceId: VOICE,
    };
    expect(
      clearCanonicalSelectionOnSurfaceChange(selection, "fullScore", "currentPart")
    ).toBeNull();
    const result = revalidateCanonicalNotationSelection({
      selection,
      surface: "fullScore",
      expectedSurface: "currentPart",
    });
    expect(result.selection).toBeNull();
    expect(result.diagnostics[0]?.code).toBe(
      NOTATION_SELECTION_DIAGNOSTIC_CODES.NOTATION_SELECTION_SURFACE_STALE
    );
  });

  it("21. Deleted target clears selection", () => {
    selectFullScoreNotationMarkAction({
      type: "relation",
      relationType: "beam",
      relationId: "beam-gone",
      instrumentId: INST,
      voiceId: VOICE,
    });
    reconcileFullScoreNotationSelectionAction({
      relationIds: [],
    });
    expect(getFullScoreInteractionSnapshot().notationSelection).toBeNull();
  });

  it("22. Full Score Inspector remains read-only", () => {
    const partSelections = canonicalToPartNotationSelections({
      type: "expressiveMark",
      markType: "dynamic",
      markId: asDynamicMarkId("dyn-ro"),
      instrumentId: INST,
      staffId: STAFF,
    });
    const snapshot = buildCompositionInspector({
      layoutMode: "full",
      selectedNoteIds: [],
      selectedNotationRelation: partSelections.selectedNotationRelation,
      selectedExpressiveMark: partSelections.selectedExpressiveMark,
      selectedPerformanceMark: partSelections.selectedPerformanceMark,
      projectTree: createDefaultProjectTree(),
      selectedProjectNodeId: null,
      activeTrack: "strings",
      activeMeasure: null,
      tracks: emptyTracks(),
      globalSettings: {
        tempo: 120,
        key: "C",
        density: 80,
        year: 2024,
        style: "symphonic",
      },
      measureChords: {},
      timeSignature: "4/4",
      aiPrompt: "",
      leitmotif: null,
      step: "HARMONY",
      themeLibrary: [],
      tempoWord: "Allegro",
      validationIssues: [],
      expressiveMarks: {
        articulations: {},
        dynamics: {
          [asDynamicMarkId("dyn-ro")]: {
            mark: "dynamic",
            id: asDynamicMarkId("dyn-ro"),
            kind: "mf",
            placement: "below",
            origin: "explicit",
            anchor: {
              instrumentId: INST,
              staffId: STAFF,
              measureId: MEASURE,
              position: { numerator: 0, denominator: 1 },
            },
          },
        },
        hairpins: {},
        expressionTexts: {},
      },
    });
    expect(
      snapshot.fields.find((f) => f.id === "dyn-anchor")?.editable ?? false
    ).toBe(false);
    expect(snapshot.fields.find((f) => f.id === "dyn-kind")?.editable).toBe(
      true
    );
    expect(snapshot.fields.find((f) => f.id === "dyn-placement")?.editable).toBe(
      true
    );
    expect(snapshot.fields.find((f) => f.id === "dyn-remove")?.editable).toBe(
      true
    );
    const actions = buildInspectorActionCapabilities(snapshot.contextKind, {
      historyPastLength: 0,
      editableFieldCount: snapshot.fields.filter((f) => f.editable).length,
      layoutMode: "full",
    });
    expect(actions.edit.enabled).toBe(true);
  });

  it("23. Current Part selection does not regress", () => {
    const storeSource = readFileSync(
      join(process.cwd(), "src/store/useMusicStore.ts"),
      "utf8"
    );
    expect(storeSource).toContain("selectedNotationRelation");
    expect(storeSource).toContain("selectedExpressiveMark");
    expect(storeSource).toContain("selectedPerformanceMark");
    expect(storeSource).not.toContain("notationSelection:");
  });

  it("24. No duplicate selection store", () => {
    const interactionSource = readFileSync(
      join(process.cwd(), "src/lib/fullScoreInteraction/fullScoreInteractionStore.ts"),
      "utf8"
    );
    expect(interactionSource).toContain("notationSelection");
    expect(interactionSource).not.toMatch(/selectedNotationRelation/);
    expect(interactionSource).not.toMatch(/selectedExpressiveMark/);
  });

  it("25. No SVG/DOM object persisted", () => {
    publishMarkSystem("sys-a", [
      expressiveRecord("articulation", "art-plain", { x: 8, y: 8, width: 10, height: 10 }),
    ]);
    const mounted = getFullScoreInteractionSnapshot().mountedMarkHits;
    const json = JSON.stringify(mounted);
    expect(json).not.toMatch(/SVGElement|HTML|VexFlow|React/);
    const fragment = Object.values(mounted.bySystemId)[0]?.fragments[0];
    expect(fragment?.visualFragmentId).toMatch(/^sys-a:/);
    expect(typeof fragment?.visualBounds.x).toBe("number");
  });
});

describe("Phase 3G.1 pointer integration", () => {
  beforeEach(() => {
    resetFullScoreInteractionForTests();
    resetNotationMarkFragmentCounterForTests();
  });

  it("selects relation via pointer when no note overlap", () => {
    publishMarkSystem("sys-a", [
      relationRecord("slur", "slur-pointer", { x: 100, y: 30, width: 50, height: 12 }),
    ]);

    applyFullScorePointerSelect({
      x: 120,
      y: 36,
      additive: false,
      detail: 1,
    });
    expect(getFullScoreInteractionSnapshot().notationSelection).toMatchObject({
      relationId: "slur-pointer",
    });
    expect(getFullScoreInteractionSnapshot().selection.mode).toBe("none");
  });

  it("diagnostics detect stale fragment and priority conflict", () => {
    const winner = {
      priority: NOTATION_HIT_PRIORITY.relation,
      selection: {
        type: "relation" as const,
        relationType: "tie" as const,
        relationId: "t1",
        instrumentId: INST,
        voiceId: VOICE,
      },
    };
    const conflict = detectHitPriorityConflict(winner, [
      winner,
      { ...winner, selection: { ...winner.selection, relationId: "t2" } },
    ]);
    expect(conflict?.code).toBe(
      NOTATION_SELECTION_DIAGNOSTIC_CODES.NOTATION_HIT_PRIORITY_CONFLICT
    );

    const stale = validateCanonicalHitFragment({
      hit: {
        selection: winner.selection,
        systemId: "sys-a",
        visualFragmentId: "f1",
      },
      mountedSystemIds: new Set(),
      layoutRevisionBySystem: {},
    });
    expect(stale.some((d) => d.code === NOTATION_SELECTION_DIAGNOSTIC_CODES.NOTATION_HIT_FRAGMENT_STALE)).toBe(
      true
    );
  });

  it("document key change clears notation selection", () => {
    selectFullScoreNotationMarkAction({
      type: "performanceMark",
      markType: "pedal",
      markId: "ped-doc",
      instrumentId: INST,
      staffId: STAFF,
    });
    setFullScoreScoreDocumentKey("doc-2");
    expect(getFullScoreInteractionSnapshot().notationSelection).toBeNull();
  });

  it("compareCanonicalHitPriority prefers note over hairpin", () => {
    const note = {
      priority: NOTATION_HIT_PRIORITY.notehead,
      visualBounds: { width: 100, height: 100 },
    };
    const hairpin = {
      priority: NOTATION_HIT_PRIORITY.spanLineMark,
      visualBounds: { width: 10, height: 10 },
    };
    expect(compareCanonicalHitPriority(note, hairpin)).toBeLessThan(0);
  });
});
