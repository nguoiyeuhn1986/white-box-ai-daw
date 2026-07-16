/**
 * Phase 3B.8 — Full Score Selection and Caret Integration Gate.
 *
 * Validates hit testing, selection, ranges, caret, overlays, virtualization,
 * and read-only command policy. No Full Score mutation. No Phase 3C.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asStaffId,
  asSystemId,
} from "@/types/orchestralScore";
import {
  EDIT_COMMAND_DIAGNOSTIC_CODES,
  EMPTY_EDIT_CHANGE_SET,
  EMPTY_EDIT_INVALIDATION_PLAN,
  asEditCommandId,
  asEditRevision,
  asEditTransactionId,
  createEditCommandContext,
  createEditCommandEnvelope,
  createEditCommandRegistry,
  createEditTransaction,
  createEmptyCommandBusHistoryState,
  createEmptyFoundationTestState,
  createInMemoryEditHistoryAdapter,
  createSequentialEditingIdFactory,
  dispatchEditCommand,
  executeEditTransactionWithHistory,
  registerEditCommandHandler,
  registerHistoryTestHandlers,
  type CommandBusHistoryState,
  type EditCommandHandler,
  type EditCommandHandlerCapabilities,
  type FoundationTestState,
} from "@/lib/editing/commandBus";
import { buildSystemRenderCacheKey } from "@/lib/engraving/systemRenderCacheKey";
import {
  FULL_SCORE_HIT_PRIORITY,
  FULL_SCORE_READ_ONLY_STATUS_SUFFIX,
  applyFullScorePointerHit,
  assertFullScoreCommandTargetIsSemantic,
  buildFullScoreLayoutRevision,
  buildFullScoreSystemHitIndex,
  clearFullScoreSelection,
  countOffscreenSelectedNotes,
  createEmptyFullScoreSelection,
  createEmptyMountedHitIndexes,
  createVisibleFullScoreCaret,
  deriveFullScoreCommandTarget,
  evaluateFullScoreMutationAttempt,
  extendFullScoreSelectionFromAnchor,
  getFullScoreInteractionSnapshot,
  hitTestFullScorePoint,
  isFullScoreBlockedMutationKey,
  isFullScoreBlockedScoreShortcutAction,
  mergeMountedSystemHitIndexes,
  navigateFullScoreCaret,
  normalizeFullScoreEntityRef,
  normalizeFullScoreRangeSelection,
  normalizeFullScoreSelectionRange,
  pruneMissingFullScoreSelection,
  publishFullScoreSystemHitIndex,
  removeFullScoreSystemHitIndex,
  resetFullScoreInteractionForTests,
  resolveFullScoreSelectionOverlay,
  selectFullScoreChord,
  selectFullScoreEntity,
  selectFullScoreEntityAction,
  setFullScoreCaretAction,
  setFullScoreHitViewContext,
  setFullScoreRangeUniverse,
  setFullScoreScoreDocumentKey,
  toggleFullScoreEntity,
  type FullScorePaintGeometryRecord,
  type FullScoreRangeUniverse,
} from "@/lib/fullScoreInteraction";
import { useMusicStore } from "@/store/useMusicStore";

const MODULE_ROOT = join(process.cwd(), "src/lib/fullScoreInteraction");
const BUS_ROOT = join(process.cwd(), "src/lib/editing/commandBus");

const PIANO = asInstrumentId("piano");
const FLUTE = asInstrumentId("flute");
const STAFF_U = asStaffId("staff-piano-upper");
const STAFF_L = asStaffId("staff-piano-lower");
const STAFF_FL = asStaffId("staff-flute");
const M1 = asMeasureId("m1");
const M2 = asMeasureId("m2");
const M3 = asMeasureId("m3");
const SYS1 = asSystemId("sys-page0");
const SYS2 = asSystemId("sys-page1");

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function noteEntity(
  id: string,
  opts: {
    staffId?: typeof STAFF_U;
    instrumentId?: typeof PIANO;
    measureId?: typeof M1;
    systemId?: typeof SYS1;
  } = {}
) {
  return {
    type: "note" as const,
    noteId: asNoteId(id),
    instrumentId: opts.instrumentId ?? PIANO,
    staffId: opts.staffId ?? STAFF_U,
    measureId: opts.measureId ?? M1,
    systemId: opts.systemId ?? SYS1,
  };
}

function universe(): FullScoreRangeUniverse {
  return {
    staffTopology: [
      {
        staffId: STAFF_FL,
        instrumentId: FLUTE,
        scoreOrder: 0,
        visible: true,
        displayName: "Flute",
        role: "main",
      },
      {
        staffId: STAFF_U,
        instrumentId: PIANO,
        scoreOrder: 1,
        visible: true,
        displayName: "Piano",
        role: "upper",
      },
      {
        staffId: STAFF_L,
        instrumentId: PIANO,
        scoreOrder: 2,
        visible: true,
        displayName: "Piano",
        role: "lower",
      },
    ],
    visibleInstrumentIds: [String(FLUTE), String(PIANO)],
    measureOrderById: new Map([
      [String(M1), 0],
      [String(M2), 1],
      [String(M3), 2],
    ]),
    measures: [
      { measureId: M1, systemId: SYS1, order: 0 },
      { measureId: M2, systemId: SYS1, order: 1 },
      { measureId: M3, systemId: SYS2, order: 2 },
    ],
    pageIndexBySystemId: new Map([
      [String(SYS1), 0],
      [String(SYS2), 1],
    ]),
    measureBeats: 4,
    notes: [
      {
        noteId: asNoteId("n-fl"),
        instrumentId: FLUTE,
        staffId: STAFF_FL,
        measureId: M1,
        systemId: SYS1,
        position: { numerator: 0, denominator: 1 },
      },
      {
        noteId: asNoteId("n-u1"),
        instrumentId: PIANO,
        staffId: STAFF_U,
        measureId: M1,
        systemId: SYS1,
        position: { numerator: 0, denominator: 1 },
      },
      {
        noteId: asNoteId("n-u2"),
        instrumentId: PIANO,
        staffId: STAFF_U,
        measureId: M1,
        systemId: SYS1,
        position: { numerator: 0, denominator: 1 },
      },
      {
        noteId: asNoteId("n-l1"),
        instrumentId: PIANO,
        staffId: STAFF_L,
        measureId: M1,
        systemId: SYS1,
        position: { numerator: 0, denominator: 1 },
      },
      {
        noteId: asNoteId("n-u-m2"),
        instrumentId: PIANO,
        staffId: STAFF_U,
        measureId: M2,
        systemId: SYS1,
        position: { numerator: 1, denominator: 2 },
      },
      {
        noteId: asNoteId("n-u-m3"),
        instrumentId: PIANO,
        staffId: STAFF_U,
        measureId: M3,
        systemId: SYS2,
        position: { numerator: 0, denominator: 1 },
      },
    ],
  };
}

function systemRecords(
  systemId: typeof SYS1 | typeof SYS2,
  yBase = 0
): FullScorePaintGeometryRecord[] {
  const onSys2 = systemId === SYS2;
  return [
    {
      entityType: "system",
      entityId: String(systemId),
      systemId,
      bounds: { x: 0, y: yBase, width: 400, height: 220 },
    },
    {
      entityType: "staff",
      entityId: String(STAFF_FL),
      instrumentId: FLUTE,
      staffId: STAFF_FL,
      systemId,
      bounds: { x: 40, y: yBase + 10, width: 320, height: 40 },
    },
    {
      entityType: "staff",
      entityId: String(STAFF_U),
      instrumentId: PIANO,
      staffId: STAFF_U,
      systemId,
      bounds: { x: 40, y: yBase + 60, width: 320, height: 50 },
    },
    {
      entityType: "staff",
      entityId: String(STAFF_L),
      instrumentId: PIANO,
      staffId: STAFF_L,
      systemId,
      bounds: { x: 40, y: yBase + 130, width: 320, height: 50 },
    },
    {
      entityType: "measure",
      entityId: onSys2 ? String(M3) : String(M1),
      measureId: onSys2 ? M3 : M1,
      systemId,
      bounds: { x: 40, y: yBase, width: 160, height: 220 },
    },
    {
      entityType: "note",
      entityId: onSys2 ? "n-u-m3" : "n-u1",
      noteIds: [asNoteId(onSys2 ? "n-u-m3" : "n-u1")],
      instrumentId: PIANO,
      staffId: STAFF_U,
      measureId: onSys2 ? M3 : M1,
      systemId,
      bounds: { x: 80, y: yBase + 70, width: 14, height: 12 },
    },
    {
      entityType: "note",
      entityId: "n-u2",
      noteIds: [asNoteId("n-u2")],
      instrumentId: PIANO,
      staffId: STAFF_U,
      measureId: M1,
      systemId,
      bounds: { x: 80, y: yBase + 84, width: 14, height: 12 },
    },
    {
      entityType: "chord",
      entityId: "chord:n-u1+n-u2",
      noteIds: [asNoteId("n-u1"), asNoteId("n-u2")],
      instrumentId: PIANO,
      staffId: STAFF_U,
      measureId: M1,
      systemId,
      bounds: { x: 78, y: yBase + 68, width: 18, height: 30 },
    },
    {
      entityType: "note",
      entityId: "n-l1",
      noteIds: [asNoteId("n-l1")],
      instrumentId: PIANO,
      staffId: STAFF_L,
      measureId: M1,
      systemId,
      bounds: { x: 80, y: yBase + 145, width: 14, height: 12 },
    },
    {
      entityType: "note",
      entityId: "n-fl",
      noteIds: [asNoteId("n-fl")],
      instrumentId: FLUTE,
      staffId: STAFF_FL,
      measureId: M1,
      systemId,
      bounds: { x: 80, y: yBase + 20, width: 14, height: 12 },
    },
  ].filter((r) => {
    if (onSys2) {
      return (
        r.entityType === "system" ||
        r.entityType === "staff" ||
        r.entityType === "measure" ||
        r.entityId === "n-u-m3"
      );
    }
    return r.entityId !== "n-u-m3";
  }) as FullScorePaintGeometryRecord[];
}

function mountHits(
  zoom = 1,
  viewMode: "page" | "continuous" = "continuous"
) {
  setFullScoreHitViewContext({ viewMode, zoom });
  const rev1 = buildFullScoreLayoutRevision({
    systemId: String(SYS1),
    contentHash: "c",
    layoutHash: "l",
    width: 400,
    zoom,
    viewMode,
  });
  const rev2 = buildFullScoreLayoutRevision({
    systemId: String(SYS2),
    contentHash: "c",
    layoutHash: "l",
    width: 400,
    zoom,
    viewMode,
  });
  publishFullScoreSystemHitIndex({
    systemId: SYS1,
    layoutRevision: rev1,
    records: systemRecords(SYS1, 0),
  });
  publishFullScoreSystemHitIndex({
    systemId: SYS2,
    layoutRevision: rev2,
    records: systemRecords(SYS2, 240),
  });
}

function cacheKeyParts() {
  return {
    systemId: "sys-page0",
    contentHash: "content-stable",
    layoutHash: "layout-stable",
    scoreEventState: "events-stable",
    width: 1100,
    pitchMode: "concert" as const,
  };
}

function probeHandler(): EditCommandHandler<FoundationTestState> {
  const capabilities: EditCommandHandlerCapabilities = {
    allowedSurfaces: ["currentPart", "headless"],
    allowedSources: ["currentPart", "system"],
    requiresActiveInstrument: false,
    headlessSafe: true,
  };
  let validateCount = 0;
  const handler: EditCommandHandler<FoundationTestState> & {
    getValidateCount: () => number;
  } = {
    type: "PHASE3B8_PROBE",
    version: 1,
    capabilities,
    validate() {
      validateCount += 1;
      return [];
    },
    execute(state) {
      return {
        status: "applied",
        state: { value: state.value + 1, applied: [...state.applied, "ok"] },
        changeSet: {
          ...EMPTY_EDIT_CHANGE_SET,
          noteIds: [asNoteId("probe")],
          structuralChange: false,
        },
        diagnostics: [],
      };
    },
    getValidateCount: () => validateCount,
  };
  return handler;
}

describe("Phase 3B.8 Full Score Selection and Caret Integration Gate", () => {
  beforeEach(() => {
    resetFullScoreInteractionForTests();
    setFullScoreRangeUniverse(universe());
    setFullScoreScoreDocumentKey("doc-3b8");
  });

  it("1. Canonical selection contracts", () => {
    const empty = createEmptyFullScoreSelection();
    expect(empty.mode).toBe("none");
    expect(empty.revision).toBe(0);
    const chord = normalizeFullScoreEntityRef({
      type: "chord",
      noteIds: [asNoteId("b"), asNoteId("a"), asNoteId("a")],
      instrumentId: PIANO,
      staffId: STAFF_U,
      measureId: M1,
      systemId: SYS1,
    });
    expect(chord.type).toBe("chord");
    if (chord.type === "chord") {
      expect([...chord.noteIds]).toEqual(["a", "b"]);
    }
  });

  it("2. Canonical caret contracts", () => {
    const caret = createVisibleFullScoreCaret({
      instrumentId: PIANO,
      staffId: STAFF_U,
      measureId: M1,
      systemId: SYS1,
      position: { numerator: 1, denominator: 4 },
    });
    expect(caret.visible).toBe(true);
    expect(caret.affinity).toBe("nearest");
    expect(caret.systemId).toBe(SYS1);
  });

  it("3. System-local hit index creation", () => {
    const index = buildFullScoreSystemHitIndex({
      systemId: SYS1,
      layoutRevision: "rev",
      records: systemRecords(SYS1),
    });
    expect(index.systemId).toBe(SYS1);
    expect(index.boxes.length).toBeGreaterThan(0);
    expect(index.boxes.every((b) => b.bounds && typeof b.bounds.x === "number")).toBe(
      true
    );
  });

  it("4. Note hit priority", () => {
    const index = buildFullScoreSystemHitIndex({
      systemId: SYS1,
      layoutRevision: "rev",
      records: systemRecords(SYS1),
    });
    const hit = hitTestFullScorePoint(index, 87, 76);
    expect(hit?.box.entityType).toBe("note");
    expect(hit?.candidates[0]?.priority).toBe(FULL_SCORE_HIT_PRIORITY.note);
  });

  it("5. Piano upper/lower staff hit separation", () => {
    const index = buildFullScoreSystemHitIndex({
      systemId: SYS1,
      layoutRevision: "rev",
      records: systemRecords(SYS1),
    });
    expect(hitTestFullScorePoint(index, 200, 80)?.box.staffId).toBe(STAFF_U);
    expect(hitTestFullScorePoint(index, 200, 155)?.box.staffId).toBe(STAFF_L);
  });

  it("6. Single note selection", () => {
    mountHits();
    const index = buildFullScoreSystemHitIndex({
      systemId: SYS1,
      layoutRevision: "rev",
      records: systemRecords(SYS1),
    });
    const hit = hitTestFullScorePoint(index, 87, 76);
    const next = applyFullScorePointerHit(createEmptyFullScoreSelection(), hit, {
      additive: false,
      detail: 1,
    });
    expect(next.mode).toBe("note");
    expect(next.selectedEntities[0]).toMatchObject({ noteId: asNoteId("n-u1") });
  });

  it("7. Chord selection", () => {
    const selection = selectFullScoreChord(createEmptyFullScoreSelection(), {
      type: "chord",
      noteIds: [asNoteId("n-u2"), asNoteId("n-u1")],
      instrumentId: PIANO,
      staffId: STAFF_U,
      measureId: M1,
      systemId: SYS1,
    });
    expect(selection.mode).toBe("chord");
    expect(selection.selectedEntities[0]?.type).toBe("chord");
  });

  it("8. Ctrl/Cmd toggle selection", () => {
    let state = selectFullScoreEntity(
      createEmptyFullScoreSelection(),
      noteEntity("n-u1")
    );
    state = toggleFullScoreEntity(state, noteEntity("n-l1", { staffId: STAFF_L }));
    expect(state.selectedEntities).toHaveLength(2);
    state = toggleFullScoreEntity(state, noteEntity("n-u1"));
    expect(state.selectedEntities).toHaveLength(1);
  });

  it("9. Shift range selection", () => {
    const anchor = selectFullScoreEntity(
      createEmptyFullScoreSelection(),
      noteEntity("n-u1")
    );
    const next = extendFullScoreSelectionFromAnchor(
      anchor,
      {
        instrumentId: PIANO,
        staffId: STAFF_U,
        measureId: M2,
        systemId: SYS1,
        position: { numerator: 1, denominator: 2 },
      },
      universe()
    )!;
    expect(next.mode).toBe("range");
    expect(next.range).toBeDefined();
  });

  it("10. Multi-instrument vertical range", () => {
    const state = normalizeFullScoreRangeSelection(
      createEmptyFullScoreSelection(),
      {
        start: {
          instrumentId: FLUTE,
          staffId: STAFF_FL,
          measureId: M1,
          systemId: SYS1,
          position: { numerator: 0, denominator: 1 },
        },
        end: {
          instrumentId: PIANO,
          staffId: STAFF_L,
          measureId: M1,
          systemId: SYS1,
          position: { numerator: 1, denominator: 1 },
        },
        instrumentIds: [FLUTE, PIANO],
        staffIds: [STAFF_FL, STAFF_U, STAFF_L],
      },
      universe()
    );
    expect(state.range?.instrumentIds).toEqual(
      expect.arrayContaining([FLUTE, PIANO])
    );
    expect(state.selectedEntities.length).toBeGreaterThan(1);
  });

  it("11. Range across systems", () => {
    const range = normalizeFullScoreSelectionRange({
      start: {
        instrumentId: PIANO,
        staffId: STAFF_U,
        measureId: M1,
        systemId: SYS1,
        position: { numerator: 0, denominator: 1 },
      },
      end: {
        instrumentId: PIANO,
        staffId: STAFF_U,
        measureId: M3,
        systemId: SYS2,
        position: { numerator: 1, denominator: 1 },
      },
      instrumentIds: [PIANO],
      staffIds: [STAFF_U],
    });
    expect(range.start.systemId).toBe(SYS1);
    expect(range.end.systemId).toBe(SYS2);
  });

  it("12. Range across pages", () => {
    const u = universe();
    const pages = u.pageIndexBySystemId as Map<string, number>;
    expect(pages.get(String(SYS1))).toBe(0);
    expect(pages.get(String(SYS2))).toBe(1);
    const state = normalizeFullScoreRangeSelection(
      createEmptyFullScoreSelection(),
      {
        start: {
          instrumentId: PIANO,
          staffId: STAFF_U,
          measureId: M1,
          systemId: SYS1,
          position: { numerator: 0, denominator: 1 },
        },
        end: {
          instrumentId: PIANO,
          staffId: STAFF_U,
          measureId: M3,
          systemId: SYS2,
          position: { numerator: 0, denominator: 1 },
        },
        instrumentIds: [PIANO],
        staffIds: [STAFF_U],
      },
      u
    );
    expect(state.mode).toBe("range");
    expect(
      state.selectedEntities.some(
        (e) => e.type === "note" && String(e.noteId) === "n-u-m3"
      )
    ).toBe(true);
  });

  it("13. Selection survives virtualization", () => {
    mountHits();
    selectFullScoreEntityAction(noteEntity("n-u1"));
    const before = getFullScoreInteractionSnapshot().selection;
    removeFullScoreSystemHitIndex(SYS1);
    expect(getFullScoreInteractionSnapshot().selection).toEqual(before);
    expect(
      countOffscreenSelectedNotes(
        before,
        createEmptyMountedHitIndexes({ viewMode: "continuous", zoom: 1 })
      )
    ).toBe(1);
  });

  it("14. Selection survives system rerender", () => {
    mountHits();
    selectFullScoreEntityAction(noteEntity("n-u1"));
    const selected = getFullScoreInteractionSnapshot().selection.selectedEntities;
    publishFullScoreSystemHitIndex({
      systemId: SYS1,
      layoutRevision: "rerender-rev",
      records: systemRecords(SYS1),
    });
    expect(getFullScoreInteractionSnapshot().selection.selectedEntities).toEqual(
      selected
    );
  });

  it("15. Missing note pruning", () => {
    const state = selectFullScoreEntity(
      createEmptyFullScoreSelection(),
      noteEntity("n-u1")
    );
    const pruned = pruneMissingFullScoreSelection(state, {
      noteIds: new Set(["n-other"]),
    });
    expect(pruned.selectedEntities).toEqual([]);
    expect(pruned.mode).toBe("none");
  });

  it("16. Empty-staff caret creation", () => {
    const caret = createVisibleFullScoreCaret({
      instrumentId: PIANO,
      staffId: STAFF_L,
      measureId: M1,
      systemId: SYS1,
      position: { numerator: 0, denominator: 1 },
    });
    setFullScoreCaretAction(caret);
    expect(getFullScoreInteractionSnapshot().caret?.staffId).toBe(STAFF_L);
    expect(getFullScoreInteractionSnapshot().selection.mode).toBe("none");
  });

  it("17. Horizontal caret navigation", () => {
    const caret = createVisibleFullScoreCaret({
      instrumentId: PIANO,
      staffId: STAFF_U,
      measureId: M1,
      systemId: SYS1,
      position: { numerator: 0, denominator: 1 },
    });
    const right = navigateFullScoreCaret(caret, "right", universe());
    expect(right.caret.position.numerator).toBeGreaterThanOrEqual(0);
    const left = navigateFullScoreCaret(right.caret, "left", universe());
    expect(left.caret.staffId).toBe(STAFF_U);
  });

  it("18. Vertical staff navigation", () => {
    const caret = createVisibleFullScoreCaret({
      instrumentId: FLUTE,
      staffId: STAFF_FL,
      measureId: M1,
      systemId: SYS1,
      position: { numerator: 0, denominator: 1 },
    });
    const down = navigateFullScoreCaret(caret, "down", universe());
    expect(down.caret.staffId).toBe(STAFF_U);
  });

  it("19. Piano upper/lower caret navigation", () => {
    const upper = createVisibleFullScoreCaret({
      instrumentId: PIANO,
      staffId: STAFF_U,
      measureId: M1,
      systemId: SYS1,
      position: { numerator: 0, denominator: 1 },
    });
    const lower = navigateFullScoreCaret(upper, "down", universe());
    expect(lower.caret.staffId).toBe(STAFF_L);
    const back = navigateFullScoreCaret(lower.caret, "up", universe());
    expect(back.caret.staffId).toBe(STAFF_U);
  });

  it("20. Page/Continuous anchor preservation", () => {
    const sel = selectFullScoreEntity(
      createEmptyFullScoreSelection(),
      noteEntity("n-u1")
    );
    mountHits(1, "continuous");
    const cont = resolveFullScoreSelectionOverlay({
      selection: sel,
      mountedHits: getFullScoreInteractionSnapshot().mountedHits,
      expectedZoom: 1,
      expectedViewMode: "continuous",
    });
    expect(cont.items.some((i) => i.kind === "note")).toBe(true);

    // Mismatched page context discards geometry but semantic selection stays.
    const stale = resolveFullScoreSelectionOverlay({
      selection: sel,
      mountedHits: getFullScoreInteractionSnapshot().mountedHits,
      expectedZoom: 1,
      expectedViewMode: "page",
    });
    expect(stale.discardedStale).toBe(true);
    expect(sel.selectedEntities).toHaveLength(1);

    mountHits(1, "page");
    const page = resolveFullScoreSelectionOverlay({
      selection: sel,
      mountedHits: getFullScoreInteractionSnapshot().mountedHits,
      expectedZoom: 1,
      expectedViewMode: "page",
    });
    expect(page.discardedStale).toBe(false);
    expect(page.items.some((i) => i.kind === "note")).toBe(true);
  });

  it("21. Zoom/Fit Width overlay refresh", () => {
    const sel = selectFullScoreEntity(
      createEmptyFullScoreSelection(),
      noteEntity("n-u1")
    );
    mountHits(1, "continuous");
    const stale = resolveFullScoreSelectionOverlay({
      selection: sel,
      mountedHits: getFullScoreInteractionSnapshot().mountedHits,
      expectedZoom: 0.82,
      expectedViewMode: "continuous",
    });
    expect(stale.discardedStale).toBe(true);

    mountHits(0.82, "continuous");
    const fit = resolveFullScoreSelectionOverlay({
      selection: sel,
      mountedHits: getFullScoreInteractionSnapshot().mountedHits,
      expectedZoom: 0.82,
      expectedViewMode: "continuous",
    });
    expect(fit.discardedStale).toBe(false);
    expect(fit.items[0]?.layoutRevision).toContain("0.82");
  });

  it("22. Selection overlay is cache-independent", () => {
    const key = buildSystemRenderCacheKey(cacheKeyParts());
    const sel = selectFullScoreEntity(
      createEmptyFullScoreSelection(),
      noteEntity("n-u1")
    );
    mountHits();
    resolveFullScoreSelectionOverlay({
      selection: sel,
      mountedHits: getFullScoreInteractionSnapshot().mountedHits,
    });
    expect(buildSystemRenderCacheKey(cacheKeyParts())).toBe(key);

    const overlaySrc = readFileSync(
      join(MODULE_ROOT, "overlayGeometry.ts"),
      "utf8"
    );
    expect(overlaySrc).not.toMatch(
      /buildSystemContentHash|renderOrchestralSystemArtifact/
    );
  });

  it("23. Overlay is pointer-transparent", () => {
    const ui = readFileSync(
      join(
        process.cwd(),
        "src/components/notation/FullScoreSelectionOverlay.tsx"
      ),
      "utf8"
    );
    expect(ui).toMatch(/pointer-events-none/);
    expect(ui).toMatch(/pointerEvents=\"none\"/);
  });

  it("24. No duplicate overlay after remount", () => {
    const sel = selectFullScoreEntity(
      createEmptyFullScoreSelection(),
      noteEntity("n-u1")
    );
    mountHits();
    removeFullScoreSystemHitIndex(SYS1);
    publishFullScoreSystemHitIndex({
      systemId: SYS1,
      layoutRevision: "remount",
      records: systemRecords(SYS1),
    });
    const result = resolveFullScoreSelectionOverlay({
      selection: sel,
      mountedHits: getFullScoreInteractionSnapshot().mountedHits,
    });
    const notes = result.items.filter(
      (i) => i.kind === "note" && i.entityId === "n-u1"
    );
    expect(notes).toHaveLength(1);
  });

  it("25. Full Score command-target projection", () => {
    const sel = selectFullScoreEntity(
      createEmptyFullScoreSelection(),
      noteEntity("n-u1")
    );
    const caret = createVisibleFullScoreCaret({
      instrumentId: PIANO,
      staffId: STAFF_U,
      measureId: M1,
      systemId: SYS1,
      position: { numerator: 0, denominator: 1 },
    });
    const target = deriveFullScoreCommandTarget(sel, caret);
    expect(target.noteIds).toEqual([asNoteId("n-u1")]);
    expect(assertFullScoreCommandTargetIsSemantic(target)).toBe(true);
  });

  it("26. Full Score mutation rejection", () => {
    expect(evaluateFullScoreMutationAttempt("delete").code).toBe(
      EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_SURFACE_READ_ONLY
    );
    expect(isFullScoreBlockedMutationKey({ key: "Delete" })).toBe(false);
    expect(isFullScoreBlockedScoreShortcutAction("noteInputMode")).toBe(true);
    expect(isFullScoreBlockedScoreShortcutAction("paste")).toBe(false);
    expect(isFullScoreBlockedScoreShortcutAction("repitchMode")).toBe(true);
  });

  it("27. Rejection preserves selection/caret", () => {
    selectFullScoreEntityAction(noteEntity("n-u1"));
    const caret = createVisibleFullScoreCaret({
      instrumentId: PIANO,
      staffId: STAFF_U,
      measureId: M1,
      systemId: SYS1,
      position: { numerator: 0, denominator: 1 },
    });
    setFullScoreCaretAction(caret);
    const before = getFullScoreInteractionSnapshot();
    evaluateFullScoreMutationAttempt("delete");
    evaluateFullScoreMutationAttempt("paste");
    const after = getFullScoreInteractionSnapshot();
    expect(after.selection).toEqual(before.selection);
    expect(after.caret).toEqual(before.caret);
  });

  it("28. No history entry from interaction", () => {
    const registry = createEditCommandRegistry<CommandBusHistoryState>();
    registerHistoryTestHandlers(registry);
    const adapter = createInMemoryEditHistoryAdapter();
    const state = createEmptyCommandBusHistoryState(asEditRevision(2));
    selectFullScoreEntityAction(noteEntity("n-u1"));
    const result = executeEditTransactionWithHistory({
      currentState: state,
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-3b8"),
        commands: [
          createEditCommandEnvelope({
            id: asEditCommandId("cmd-3b8"),
            type: "HISTORY_TEST_APPLY",
            version: 1,
            payload: { noteId: "n" },
            source: "currentPart",
          }),
        ],
      }),
      context: createEditCommandContext({
        surface: "fullScore",
        currentRevision: asEditRevision(2),
        readOnly: false,
        idFactory: createSequentialEditingIdFactory({ prefix: "3b8" }),
      }),
      registry,
      historyAdapter: adapter,
    });
    expect(result.historyEntryCreated).toBe(false);
    expect(adapter.getPastLength()).toBe(0);
  });

  it("29. No EditRevision increment", () => {
    const registry = createEditCommandRegistry<CommandBusHistoryState>();
    registerHistoryTestHandlers(registry);
    const state = createEmptyCommandBusHistoryState(asEditRevision(9));
    const result = executeEditTransactionWithHistory({
      currentState: state,
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-3b8-rev"),
        commands: [
          createEditCommandEnvelope({
            id: asEditCommandId("cmd-3b8-rev"),
            type: "HISTORY_TEST_APPLY",
            version: 1,
            payload: { noteId: "n" },
            source: "currentPart",
          }),
        ],
      }),
      context: createEditCommandContext({
        surface: "fullScore",
        currentRevision: asEditRevision(9),
        readOnly: true,
        idFactory: createSequentialEditingIdFactory({ prefix: "3b8r" }),
      }),
      registry,
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(result.revisionIncremented).toBe(false);
    expect(result.state).toBe(state);
  });

  it("30. No EditChangeSet or cache invalidation", () => {
    const key = buildSystemRenderCacheKey(cacheKeyParts());
    const registry = createEditCommandRegistry<FoundationTestState>();
    const handler = probeHandler() as EditCommandHandler<FoundationTestState> & {
      getValidateCount: () => number;
    };
    registerEditCommandHandler(registry, handler);
    const result = dispatchEditCommand({
      state: createEmptyFoundationTestState(),
      command: createEditCommandEnvelope({
        id: asEditCommandId("cmd-3b8-cs"),
        type: "PHASE3B8_PROBE",
        version: 1,
        payload: {},
        source: "currentPart",
      }),
      context: createEditCommandContext({
        surface: "fullScore",
        currentRevision: asEditRevision(1),
        readOnly: true,
        idFactory: createSequentialEditingIdFactory({ prefix: "3b8c" }),
      }),
      registry,
    });
    expect(result.status).toBe("rejected");
    expect(result.changeSet).toBe(EMPTY_EDIT_CHANGE_SET);
    expect(handler.getValidateCount()).toBe(0);
    expect(buildSystemRenderCacheKey(cacheKeyParts())).toBe(key);

    selectFullScoreEntityAction(noteEntity("n-u1"));
    clearFullScoreSelection(getFullScoreInteractionSnapshot().selection);
    expect(buildSystemRenderCacheKey(cacheKeyParts())).toBe(key);
  });

  it("31. Current Part selection remains independent", () => {
    const before = useMusicStore.getState().selectedNoteIds;
    useMusicStore.setState({ selectedNoteIds: ["part-note-1"] });
    selectFullScoreEntityAction(noteEntity("n-u1"));
    expect(useMusicStore.getState().selectedNoteIds).toEqual(["part-note-1"]);
    useMusicStore.setState({ selectedNoteIds: before });
  });

  it("32. Current Part editing remains functional", () => {
    const registry = createEditCommandRegistry<FoundationTestState>();
    registerEditCommandHandler(registry, probeHandler());
    const result = dispatchEditCommand({
      state: createEmptyFoundationTestState(),
      command: createEditCommandEnvelope({
        id: asEditCommandId("cmd-part"),
        type: "PHASE3B8_PROBE",
        version: 1,
        payload: {},
        source: "currentPart",
      }),
      context: createEditCommandContext({
        surface: "currentPart",
        currentRevision: asEditRevision(1),
        readOnly: false,
        idFactory: createSequentialEditingIdFactory({ prefix: "part" }),
      }),
      registry,
    });
    expect(result.status).toBe("applied");
    expect(result.changeSet.noteIds).toEqual([asNoteId("probe")]);
  });

  it("33. Large 35+ staff fixture remains responsive", () => {
    const records: FullScorePaintGeometryRecord[] = [];
    const entities = [];
    for (let s = 0; s < 36; s++) {
      const staffId = asStaffId(`staff-${s}`);
      const noteId = asNoteId(`ln-${s}`);
      records.push({
        entityType: "staff",
        entityId: String(staffId),
        instrumentId: asInstrumentId(`inst-${s}`),
        staffId,
        systemId: SYS1,
        bounds: { x: 40, y: s * 36, width: 800, height: 32 },
      });
      records.push({
        entityType: "note",
        entityId: String(noteId),
        noteIds: [noteId],
        instrumentId: asInstrumentId(`inst-${s}`),
        staffId,
        measureId: M1,
        systemId: SYS1,
        bounds: { x: 100, y: s * 36 + 8, width: 12, height: 10 },
      });
      if (s % 4 === 0) {
        entities.push({
          type: "note" as const,
          noteId,
          instrumentId: asInstrumentId(`inst-${s}`),
          staffId,
          measureId: M1,
          systemId: SYS1,
        });
      }
    }
    const started = performance.now();
    const index = buildFullScoreSystemHitIndex({
      systemId: SYS1,
      layoutRevision: "large",
      records,
    });
    const hit = hitTestFullScorePoint(index, 106, 8);
    const overlay = resolveFullScoreSelectionOverlay({
      selection: {
        ...createEmptyFullScoreSelection(),
        mode: "note",
        selectedEntities: entities,
        revision: 1,
      },
      mountedHits: mergeMountedSystemHitIndexes(
        createEmptyMountedHitIndexes({ viewMode: "continuous", zoom: 1 }),
        index
      ),
    });
    const elapsed = performance.now() - started;
    expect(hit?.box.entityType).toBe("note");
    expect(overlay.items.length).toBe(entities.length);
    expect(elapsed).toBeLessThan(250);
  });

  it("34. Full Score remains limited (not fully editable)", () => {
    expect(FULL_SCORE_READ_ONLY_STATUS_SUFFIX).toMatch(/read-only/i);
    const chrome = readFileSync(
      join(process.cwd(), "src/components/notation/OrchestralScoreRenderer.tsx"),
      "utf8"
    );
    expect(chrome).toMatch(/read-only/);
    expect(chrome).not.toMatch(/enableFullScoreEdit/);
    expect(
      evaluateFullScoreMutationAttempt("delete").allowed
    ).toBe(false);
    expect(
      evaluateFullScoreMutationAttempt("paste").allowed
    ).toBe(false);
  });

  it("35. Phase 3A command bus contracts remain unchanged", () => {
    const policy = readFileSync(join(BUS_ROOT, "policy.ts"), "utf8");
    expect(policy).toMatch(/EDIT_SURFACE_READ_ONLY/);
    expect(policy).toMatch(/fullScore/);

    const types = readFileSync(join(BUS_ROOT, "types.ts"), "utf8");
    expect(types).toMatch(/"currentPart" \| "fullScore" \| "headless"/);

    // No Full Score mutation handlers registered in pilot commands.
    const pilot = readFileSync(
      join(BUS_ROOT, "currentPartPilotCommands.ts"),
      "utf8"
    );
    expect(pilot).not.toMatch(/allowedSurfaces:\s*\[[^\]]*fullScore/);
  });

  describe("architectural assertions", () => {
    it("selection contracts import no React", () => {
      for (const name of [
        "types.ts",
        "selection.ts",
        "selectionActions.ts",
        "commandTarget.ts",
        "overlayGeometry.ts",
        "hitIndex.ts",
        "caretNavigation.ts",
        "rangeSelection.ts",
        "readOnlyMutationPolicy.ts",
      ]) {
        const src = stripComments(readFileSync(join(MODULE_ROOT, name), "utf8"));
        expect(src, name).not.toMatch(/from ["']react["']/);
        expect(src, name).not.toMatch(/from ["']react\//);
      }
    });

    it("hit index stores no DOM nodes or VexFlow objects", () => {
      const src = stripComments(
        readFileSync(join(MODULE_ROOT, "hitIndex.ts"), "utf8")
      );
      expect(src).not.toMatch(/\b(HTMLElement|SVGElement|NodeList|Vex\.|vexflow)\b/);
      const types = stripComments(
        readFileSync(join(MODULE_ROOT, "hitTestTypes.ts"), "utf8")
      );
      expect(types).not.toMatch(/\b(HTMLElement|SVGElement|Element|Node)\b/);
    });

    it("selection/caret are not persisted to score document", () => {
      const store = readFileSync(
        join(process.cwd(), "src/store/useMusicStore.ts"),
        "utf8"
      );
      expect(store).not.toMatch(
        /fullScoreSelection|fullScoreCaret|persistFullScoreInteraction/
      );
      const interactionStore = readFileSync(
        join(MODULE_ROOT, "fullScoreInteractionStore.ts"),
        "utf8"
      );
      expect(interactionStore).not.toMatch(
        /\blocalStorage\b|\bindexedDB\b|\bpersist\(/
      );
    });

    it("overlays separate from cached engraving SVG; hashes unchanged", () => {
      const artifact = readFileSync(
        join(
          process.cwd(),
          "src/lib/engraving/vexflow/orchestralSystemArtifact.ts"
        ),
        "utf8"
      );
      expect(artifact).not.toMatch(/FullScoreSelection|selectionOverlay/);
      const key = buildSystemRenderCacheKey(cacheKeyParts());
      selectFullScoreEntityAction(noteEntity("n-u1"));
      setFullScoreCaretAction(
        createVisibleFullScoreCaret({
          instrumentId: PIANO,
          staffId: STAFF_U,
          measureId: M1,
          systemId: SYS1,
          position: { numerator: 0, denominator: 1 },
        })
      );
      expect(buildSystemRenderCacheKey(cacheKeyParts())).toBe(key);
    });

    it("virtualized unmount keeps semantic selection", () => {
      mountHits();
      selectFullScoreEntityAction(noteEntity("n-u1"));
      removeFullScoreSystemHitIndex(SYS1);
      removeFullScoreSystemHitIndex(SYS2);
      expect(
        getFullScoreInteractionSnapshot().selection.selectedEntities
      ).toHaveLength(1);
      expect(
        Object.keys(getFullScoreInteractionSnapshot().mountedHits.bySystemId)
      ).toHaveLength(0);
    });

    it("read-only rejection happens before command handler execution", () => {
      const registry = createEditCommandRegistry<FoundationTestState>();
      const handler = probeHandler() as EditCommandHandler<FoundationTestState> & {
        getValidateCount: () => number;
      };
      registerEditCommandHandler(registry, handler);
      const result = dispatchEditCommand({
        state: createEmptyFoundationTestState(),
        command: createEditCommandEnvelope({
          id: asEditCommandId("pre-handler"),
          type: "PHASE3B8_PROBE",
          version: 1,
          payload: {},
          source: "currentPart",
        }),
        context: createEditCommandContext({
          surface: "fullScore",
          currentRevision: asEditRevision(1),
          readOnly: false,
          idFactory: createSequentialEditingIdFactory({ prefix: "preh" }),
        }),
        registry,
      });
      expect(result.status).toBe("rejected");
      expect(handler.getValidateCount()).toBe(0);
      expect(
        result.diagnostics.some(
          (d) => d.code === EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_SURFACE_READ_ONLY
        )
      ).toBe(true);
    });

    it("no Full Score note input / delete / repitch / paste paths", () => {
      const files = readdirSync(MODULE_ROOT).filter((f) => f.endsWith(".ts"));
      for (const name of files) {
        if (name.includes("test")) continue;
        const src = stripComments(readFileSync(join(MODULE_ROOT, name), "utf8"));
        expect(src, name).not.toMatch(
          /\b(insertAtInputCaret|deleteSelectedMaterial|repitchNote|pasteClipboard)\b/
        );
      }
      expect(isFullScoreBlockedScoreShortcutAction("delete")).toBe(false);
      expect(isFullScoreBlockedScoreShortcutAction("paste")).toBe(false);
      expect(isFullScoreBlockedScoreShortcutAction("repitchMode")).toBe(true);
      expect(isFullScoreBlockedScoreShortcutAction("insertAtCaret")).toBe(true);
    });

    it("selection/caret ops create no history, revision, or invalidation", () => {
      const tracksBefore = useMusicStore.getState().tracks;
      const historyLen = useMusicStore.getState().historyPast.length;
      selectFullScoreEntityAction(noteEntity("n-u1"));
      setFullScoreCaretAction(
        createVisibleFullScoreCaret({
          instrumentId: PIANO,
          staffId: STAFF_L,
          measureId: M1,
          systemId: SYS1,
          position: { numerator: 0, denominator: 1 },
        })
      );
      navigateFullScoreCaret(
        getFullScoreInteractionSnapshot().caret!,
        "right",
        universe()
      );
      expect(useMusicStore.getState().tracks).toBe(tracksBefore);
      expect(useMusicStore.getState().historyPast.length).toBe(historyLen);

      const withHistory = executeEditTransactionWithHistory({
        currentState: createEmptyCommandBusHistoryState(asEditRevision(1)),
        transaction: createEditTransaction({
          id: asEditTransactionId("tx-noop-sel"),
          commands: [
            createEditCommandEnvelope({
              id: asEditCommandId("cmd-noop-sel"),
              type: "HISTORY_TEST_APPLY",
              version: 1,
              payload: { noteId: "n" },
              source: "currentPart",
            }),
          ],
        }),
        context: createEditCommandContext({
          surface: "fullScore",
          currentRevision: asEditRevision(1),
          readOnly: true,
          idFactory: createSequentialEditingIdFactory({ prefix: "noop" }),
        }),
        registry: (() => {
          const r = createEditCommandRegistry<CommandBusHistoryState>();
          registerHistoryTestHandlers(r);
          return r;
        })(),
        historyAdapter: createInMemoryEditHistoryAdapter(),
      });
      expect(withHistory.invalidationPlan).toBe(EMPTY_EDIT_INVALIDATION_PLAN);
      expect(withHistory.historyEntryCreated).toBe(false);
      expect(withHistory.revisionIncremented).toBe(false);
    });
  });
});
