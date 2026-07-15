/**
 * Phase 3B.5 — Full Score read-only caret and keyboard navigation.
 */
import { readFileSync } from "node:fs";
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
  asEditCommandId,
  asEditRevision,
  createEditCommandContext,
  createSequentialEditingIdFactory,
  EDIT_COMMAND_DIAGNOSTIC_CODES,
  validateCommandSurfacePolicy,
  type EditCommandHandlerCapabilities,
} from "@/lib/editing/commandBus";
import { buildSystemRenderCacheKey } from "@/lib/engraving/systemRenderCacheKey";
import {
  applyFullScorePointerSelect,
  applyFullScoreEscapeAction,
  createVisibleFullScoreCaret,
  formatFullScoreCaretStatus,
  getFullScoreInteractionSnapshot,
  matchFullScoreCaretNavKey,
  navigateFullScoreCaret,
  navigateFullScoreCaretAction,
  publishFullScoreSystemHitIndex,
  reconcileFullScoreCaret,
  resetFullScoreInteractionForTests,
  selectFullScoreEntityAction,
  setFullScoreCaretAction,
  setFullScoreHitViewContext,
  setFullScoreRangeUniverse,
  setFullScoreScoreDocumentKey,
  type FullScoreRangeUniverse,
} from "@/lib/fullScoreInteraction";
import { useMusicStore } from "@/store/useMusicStore";

const FLUTE = asInstrumentId("flute");
const PIANO = asInstrumentId("piano");
const HIDDEN = asInstrumentId("hidden-harp");
const STAFF_FLUTE = asStaffId("staff-flute");
const STAFF_PIANO_U = asStaffId("staff-piano-upper");
const STAFF_PIANO_L = asStaffId("staff-piano-lower");
const STAFF_HIDDEN = asStaffId("staff-hidden");
const M1 = asMeasureId("m1");
const M2 = asMeasureId("m2");
const M3 = asMeasureId("m3");
const SYS1 = asSystemId("sys-m0-1");
const SYS2 = asSystemId("sys-m2-3");

function universe(): FullScoreRangeUniverse {
  return {
    staffTopology: [
      {
        staffId: STAFF_FLUTE,
        instrumentId: FLUTE,
        scoreOrder: 0,
        visible: true,
        displayName: "Flute",
        role: "main",
      },
      {
        staffId: STAFF_PIANO_U,
        instrumentId: PIANO,
        scoreOrder: 1,
        visible: true,
        displayName: "Piano",
        role: "upper",
      },
      {
        staffId: STAFF_PIANO_L,
        instrumentId: PIANO,
        scoreOrder: 2,
        visible: true,
        displayName: "Piano",
        role: "lower",
      },
      {
        staffId: STAFF_HIDDEN,
        instrumentId: HIDDEN,
        scoreOrder: 3,
        visible: false,
        displayName: "Harp",
        role: "main",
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
        noteId: asNoteId("n-flute-m1"),
        instrumentId: FLUTE,
        staffId: STAFF_FLUTE,
        measureId: M1,
        systemId: SYS1,
        position: { numerator: 0, denominator: 1 },
      },
      {
        noteId: asNoteId("n-flute-m1b"),
        instrumentId: FLUTE,
        staffId: STAFF_FLUTE,
        measureId: M1,
        systemId: SYS1,
        position: { numerator: 1, denominator: 2 },
      },
      {
        noteId: asNoteId("n-flute-m2"),
        instrumentId: FLUTE,
        staffId: STAFF_FLUTE,
        measureId: M2,
        systemId: SYS1,
        position: { numerator: 0, denominator: 1 },
      },
      {
        noteId: asNoteId("n-piano-u-m1"),
        instrumentId: PIANO,
        staffId: STAFF_PIANO_U,
        measureId: M1,
        systemId: SYS1,
        position: { numerator: 0, denominator: 1 },
      },
      {
        noteId: asNoteId("n-piano-l-m1"),
        instrumentId: PIANO,
        staffId: STAFF_PIANO_L,
        measureId: M1,
        systemId: SYS1,
        position: { numerator: 0, denominator: 1 },
      },
      {
        noteId: asNoteId("n-piano-u-m3"),
        instrumentId: PIANO,
        staffId: STAFF_PIANO_U,
        measureId: M3,
        systemId: SYS2,
        position: { numerator: 0, denominator: 1 },
      },
      {
        noteId: asNoteId("n-hidden"),
        instrumentId: HIDDEN,
        staffId: STAFF_HIDDEN,
        measureId: M1,
        systemId: SYS1,
        position: { numerator: 0, denominator: 1 },
      },
    ],
  };
}

function publishFixtureHits() {
  setFullScoreHitViewContext({ viewMode: "continuous", zoom: 1 });
  publishFullScoreSystemHitIndex({
    systemId: SYS1,
    layoutRevision: "rev-caret",
    records: [
      {
        entityType: "system",
        entityId: String(SYS1),
        systemId: SYS1,
        bounds: { x: 0, y: 0, width: 400, height: 200 },
      },
      {
        entityType: "staff",
        entityId: String(STAFF_FLUTE),
        instrumentId: FLUTE,
        staffId: STAFF_FLUTE,
        systemId: SYS1,
        bounds: { x: 40, y: 20, width: 320, height: 40 },
      },
      {
        entityType: "measure",
        entityId: String(M1),
        measureId: M1,
        systemId: SYS1,
        bounds: { x: 40, y: 0, width: 160, height: 200 },
      },
      {
        entityType: "note",
        entityId: "n-flute-m1b",
        noteIds: [asNoteId("n-flute-m1b")],
        instrumentId: FLUTE,
        staffId: STAFF_FLUTE,
        measureId: M1,
        systemId: SYS1,
        bounds: { x: 100, y: 28, width: 18, height: 14 },
      },
    ],
  });
}

describe("Phase 3B.5 Full Score caret and keyboard navigation", () => {
  beforeEach(() => {
    resetFullScoreInteractionForTests();
    setFullScoreRangeUniverse(universe());
  });

  it("1. Empty-staff click creates caret", () => {
    publishFixtureHits();
    // Staff empty space (not on note): staff+measure overlap at (50, 30)
    applyFullScorePointerSelect({
      x: 50,
      y: 30,
      additive: false,
      detail: 1,
    });
    const caret = getFullScoreInteractionSnapshot().caret;
    expect(caret?.visible).toBe(true);
    expect(caret?.staffId).toBe(STAFF_FLUTE);
    expect(caret?.measureId).toBe(M1);
    expect(getFullScoreInteractionSnapshot().selection.mode).toBe("none");
  });

  it("2. Note click creates matching caret", () => {
    publishFixtureHits();
    applyFullScorePointerSelect({
      x: 108,
      y: 32,
      additive: false,
      detail: 1,
    });
    const snap = getFullScoreInteractionSnapshot();
    expect(snap.selection.mode).toBe("note");
    expect(snap.caret?.visible).toBe(true);
    expect(snap.caret?.staffId).toBe(STAFF_FLUTE);
    expect(snap.caret?.measureId).toBe(M1);
    expect(snap.caret?.position).toEqual({ numerator: 1, denominator: 2 });
  });

  it("3. Left/Right navigation", () => {
    const caret = createVisibleFullScoreCaret({
      instrumentId: FLUTE,
      staffId: STAFF_FLUTE,
      measureId: M1,
      systemId: SYS1,
      position: { numerator: 0, denominator: 1 },
    });
    const right = navigateFullScoreCaret(caret, "right", universe());
    expect(right.caret.position).toEqual({ numerator: 1, denominator: 2 });
    const left = navigateFullScoreCaret(right.caret, "left", universe());
    expect(left.caret.position).toEqual({ numerator: 0, denominator: 1 });
  });

  it("4. Measure navigation", () => {
    const caret = createVisibleFullScoreCaret({
      instrumentId: FLUTE,
      staffId: STAFF_FLUTE,
      measureId: M1,
      systemId: SYS1,
      position: { numerator: 1, denominator: 4 },
    });
    const next = navigateFullScoreCaret(caret, "nextMeasure", universe());
    expect(next.caret.measureId).toBe(M2);
    expect(next.caret.position).toEqual({ numerator: 1, denominator: 4 });
    expect(matchFullScoreCaretNavKey({
      key: "ArrowRight",
      ctrlKey: true,
      metaKey: false,
      shiftKey: false,
    })).toBe("nextMeasure");
    expect(matchFullScoreCaretNavKey({
      key: "Home",
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
    })).toBe("measureStart");
  });

  it("5. Vertical staff navigation", () => {
    const caret = createVisibleFullScoreCaret({
      instrumentId: FLUTE,
      staffId: STAFF_FLUTE,
      measureId: M1,
      systemId: SYS1,
      position: { numerator: 0, denominator: 1 },
    });
    const down = navigateFullScoreCaret(caret, "down", universe());
    expect(down.caret.staffId).toBe(STAFF_PIANO_U);
    expect(down.caret.measureId).toBe(M1);
    expect(down.caret.position).toEqual({ numerator: 0, denominator: 1 });
  });

  it("6. Piano upper/lower navigation", () => {
    const upper = createVisibleFullScoreCaret({
      instrumentId: PIANO,
      staffId: STAFF_PIANO_U,
      measureId: M1,
      systemId: SYS1,
      position: { numerator: 0, denominator: 1 },
    });
    const lower = navigateFullScoreCaret(upper, "down", universe());
    expect(lower.caret.staffId).toBe(STAFF_PIANO_L);
    expect(lower.caret.instrumentId).toBe(PIANO);
    const back = navigateFullScoreCaret(lower.caret, "up", universe());
    expect(back.caret.staffId).toBe(STAFF_PIANO_U);
  });

  it("7. Hidden staff skipped", () => {
    const lower = createVisibleFullScoreCaret({
      instrumentId: PIANO,
      staffId: STAFF_PIANO_L,
      measureId: M1,
      systemId: SYS1,
      position: { numerator: 0, denominator: 1 },
    });
    const down = navigateFullScoreCaret(lower, "down", universe());
    expect(down.caret.staffId).toBe(STAFF_PIANO_L);
    expect(String(down.caret.staffId)).not.toBe(String(STAFF_HIDDEN));
  });

  it("8. System boundary navigation", () => {
    const caret = createVisibleFullScoreCaret({
      instrumentId: FLUTE,
      staffId: STAFF_FLUTE,
      measureId: M2,
      systemId: SYS1,
      position: { numerator: 0, denominator: 1 },
    });
    const next = navigateFullScoreCaret(caret, "nextMeasure", universe());
    expect(next.caret.measureId).toBe(M3);
    expect(next.caret.systemId).toBe(SYS2);
    expect(next.caret.staffId).toBe(STAFF_FLUTE);
    expect(next.scrollRequest?.systemId).toBe(SYS2);
  });

  it("9. Page boundary navigation", () => {
    const caret = createVisibleFullScoreCaret({
      instrumentId: FLUTE,
      staffId: STAFF_FLUTE,
      measureId: M1,
      systemId: SYS1,
      position: { numerator: 1, denominator: 4 },
    });
    const next = navigateFullScoreCaret(caret, "nextPageOrSystem", universe());
    expect(next.caret.systemId).toBe(SYS2);
    expect(next.caret.position).toEqual({ numerator: 1, denominator: 4 });
    expect(next.scrollRequest?.reason).toBe("caret-navigation");
  });

  it("10. Page/Continuous anchor preservation", () => {
    setFullScoreCaretAction(
      createVisibleFullScoreCaret({
        instrumentId: PIANO,
        staffId: STAFF_PIANO_L,
        measureId: M2,
        systemId: SYS1,
        position: { numerator: 1, denominator: 2 },
      })
    );
    setFullScoreHitViewContext({ viewMode: "page", zoom: 1 });
    setFullScoreHitViewContext({ viewMode: "continuous", zoom: 1.25 });
    const caret = getFullScoreInteractionSnapshot().caret;
    expect(caret?.staffId).toBe(STAFF_PIANO_L);
    expect(caret?.measureId).toBe(M2);
    expect(caret?.position).toEqual({ numerator: 1, denominator: 2 });
  });

  it("11. Virtualized target scroll request", () => {
    setFullScoreCaretAction(
      createVisibleFullScoreCaret({
        instrumentId: FLUTE,
        staffId: STAFF_FLUTE,
        measureId: M1,
        systemId: SYS1,
        position: { numerator: 0, denominator: 1 },
      })
    );
    navigateFullScoreCaretAction("nextPageOrSystem");
    const snap = getFullScoreInteractionSnapshot();
    expect(snap.scrollRequest).toEqual(
      expect.objectContaining({
        systemId: SYS2,
        reason: "caret-navigation",
      })
    );
    expect(typeof snap.scrollRequest?.revision).toBe("number");
  });

  it("12. Shift-navigation extends range", () => {
    selectFullScoreEntityAction({
      type: "note",
      noteId: asNoteId("n-flute-m1"),
      instrumentId: FLUTE,
      staffId: STAFF_FLUTE,
      measureId: M1,
      systemId: SYS1,
    });
    navigateFullScoreCaretAction("right", { shiftKey: true });
    const snap = getFullScoreInteractionSnapshot();
    expect(snap.selection.mode).toBe("range");
    expect(snap.selection.range).toBeDefined();
    expect(snap.caret?.visible).toBe(true);
  });

  it("13. New document resets caret", () => {
    setFullScoreScoreDocumentKey("doc-a");
    setFullScoreCaretAction(
      createVisibleFullScoreCaret({
        instrumentId: FLUTE,
        staffId: STAFF_FLUTE,
        measureId: M1,
        systemId: SYS1,
        position: { numerator: 0, denominator: 1 },
      })
    );
    expect(getFullScoreInteractionSnapshot().caret).not.toBeNull();
    setFullScoreScoreDocumentKey("doc-b");
    expect(getFullScoreInteractionSnapshot().caret).toBeNull();
  });

  it("14. Missing measure reconciles safely", () => {
    const caret = createVisibleFullScoreCaret({
      instrumentId: FLUTE,
      staffId: STAFF_FLUTE,
      measureId: asMeasureId("m-missing"),
      systemId: SYS1,
      position: { numerator: 3, denominator: 4 },
    });
    const reconciled = reconcileFullScoreCaret(caret, universe());
    expect(reconciled?.visible).toBe(true);
    expect([String(M1), String(M2), String(M3)]).toContain(
      String(reconciled?.measureId)
    );
    expect(reconciled?.staffId).toBe(STAFF_FLUTE);
  });

  it("15. No score mutation", () => {
    const before = useMusicStore.getState().tracks;
    setFullScoreCaretAction(
      createVisibleFullScoreCaret({
        instrumentId: FLUTE,
        staffId: STAFF_FLUTE,
        measureId: M1,
        systemId: SYS1,
        position: { numerator: 0, denominator: 1 },
      })
    );
    navigateFullScoreCaretAction("right");
    navigateFullScoreCaretAction("down");
    applyFullScoreEscapeAction();
    expect(useMusicStore.getState().tracks).toBe(before);
  });

  it("16. No history/revision/cache invalidation", () => {
    const navSource = readFileSync(
      join(process.cwd(), "src/lib/fullScoreInteraction/caretNavigation.ts"),
      "utf8"
    );
    expect(navSource).not.toMatch(/nextEditRevision|pushHistory|SystemRenderCache/);
    const key = buildSystemRenderCacheKey({
      systemId: "sys-a",
      contentHash: "c",
      layoutHash: "l",
      scoreEventState: "e",
      width: 1100,
      pitchMode: "concert",
    });
    navigateFullScoreCaret(
      createVisibleFullScoreCaret({
        instrumentId: FLUTE,
        staffId: STAFF_FLUTE,
        measureId: M1,
        systemId: SYS1,
        position: { numerator: 0, denominator: 1 },
      }),
      "right",
      universe()
    );
    expect(
      buildSystemRenderCacheKey({
        systemId: "sys-a",
        contentHash: "c",
        layoutHash: "l",
        scoreEventState: "e",
        width: 1100,
        pitchMode: "concert",
      })
    ).toBe(key);

    const capabilities: EditCommandHandlerCapabilities = {
      allowedSurfaces: ["currentPart"],
      allowedSources: ["currentPart", "system"],
      requiresActiveInstrument: false,
      headlessSafe: false,
    };
    const decision = validateCommandSurfacePolicy(
      {
        id: asEditCommandId("cmd-fs-caret"),
        type: "TEST_NOOP",
        version: 1,
        payload: {},
        source: "currentPart",
      },
      createEditCommandContext({
        surface: "fullScore",
        currentRevision: asEditRevision(1),
        readOnly: true,
        idFactory: createSequentialEditingIdFactory({ prefix: "3b5" }),
      }),
      capabilities
    );
    expect(decision.allowed).toBe(false);
    expect(
      decision.diagnostics.some(
        (d) => d.code === EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_SURFACE_READ_ONLY
      )
    ).toBe(true);
  });

  it("17. Accessible status output", () => {
    const caret = createVisibleFullScoreCaret({
      instrumentId: PIANO,
      staffId: STAFF_PIANO_L,
      measureId: M2,
      systemId: SYS1,
      position: { numerator: 1, denominator: 2 },
    });
    const status = formatFullScoreCaretStatus(caret, universe());
    expect(status).toBe("Piano, lower staff, measure 2, beat 3");
    expect(status).not.toMatch(/staff-piano|m2|sys-/i);
  });
});
