/**
 * Phase 3B.4 — Full Score range and multi-instrument selection.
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
  applyFullScorePointerHit,
  beginFullScoreDragSelect,
  buildFullScoreRangeFromEndpoints,
  buildFullScoreWholeMeasureRange,
  commitFullScoreDragSelect,
  createEmptyFullScoreSelection,
  deriveFullScoreRangeSelection,
  extendFullScoreSelectionFromAnchor,
  getFullScoreInteractionSnapshot,
  hitTestFullScorePoint,
  normalizeFullScoreRangeSelection,
  publishFullScoreSystemHitIndex,
  reconcileRangeAfterScoreChange,
  removeFullScoreSystemHitIndex,
  resetFullScoreInteractionForTests,
  resolveNotesInFullScoreRange,
  resolveStaffsInVerticalRange,
  selectFullScoreEntity,
  selectFullScoreRangeAction,
  setFullScoreHitViewContext,
  setFullScoreRangeUniverse,
  shouldBlockFullScoreDragSelect,
  updateFullScoreDragSelect,
  buildFullScoreSystemHitIndex,
  type FullScoreMusicalPosition,
  type FullScoreRangeUniverse,
} from "@/lib/fullScoreInteraction";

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

function pos(
  overrides: Partial<FullScoreMusicalPosition> &
    Pick<FullScoreMusicalPosition, "staffId" | "instrumentId" | "measureId" | "systemId">
): FullScoreMusicalPosition {
  return {
    position: { numerator: 0, denominator: 1 },
    ...overrides,
  };
}

function universe(): FullScoreRangeUniverse {
  return {
    staffTopology: [
      { staffId: STAFF_FLUTE, instrumentId: FLUTE, scoreOrder: 0, visible: true },
      {
        staffId: STAFF_PIANO_U,
        instrumentId: PIANO,
        scoreOrder: 1,
        visible: true,
      },
      {
        staffId: STAFF_PIANO_L,
        instrumentId: PIANO,
        scoreOrder: 2,
        visible: true,
      },
      {
        staffId: STAFF_HIDDEN,
        instrumentId: HIDDEN,
        scoreOrder: 3,
        visible: false,
      },
    ],
    visibleInstrumentIds: [String(FLUTE), String(PIANO)],
    measureOrderById: new Map([
      [String(M1), 0],
      [String(M2), 1],
      [String(M3), 2],
    ]),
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
        noteId: asNoteId("n-flute-m2"),
        instrumentId: FLUTE,
        staffId: STAFF_FLUTE,
        measureId: M2,
        systemId: SYS1,
        position: { numerator: 1, denominator: 2 },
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

describe("Phase 3B.4 Full Score range and multi-instrument selection", () => {
  beforeEach(() => {
    resetFullScoreInteractionForTests();
  });

  it("1. Shift-click within one measure", () => {
    const u = universe();
    const state = selectFullScoreEntity(createEmptyFullScoreSelection(), {
      type: "note",
      noteId: asNoteId("n-flute-m1"),
      instrumentId: FLUTE,
      staffId: STAFF_FLUTE,
      measureId: M1,
      systemId: SYS1,
    });
    const focus = pos({
      instrumentId: FLUTE,
      staffId: STAFF_FLUTE,
      measureId: M1,
      systemId: SYS1,
      position: { numerator: 1, denominator: 1 },
    });
    const next = extendFullScoreSelectionFromAnchor(state, focus, u)!;
    expect(next.mode).toBe("range");
    expect(next.range?.start.measureId).toBe(M1);
    expect(next.range?.end.measureId).toBe(M1);
    expect(next.range?.staffIds).toEqual([STAFF_FLUTE]);
  });

  it("2. Shift-click across measures", () => {
    const u = universe();
    const state = selectFullScoreEntity(createEmptyFullScoreSelection(), {
      type: "note",
      noteId: asNoteId("n-flute-m1"),
      instrumentId: FLUTE,
      staffId: STAFF_FLUTE,
      measureId: M1,
      systemId: SYS1,
    });
    const focus = pos({
      instrumentId: FLUTE,
      staffId: STAFF_FLUTE,
      measureId: M2,
      systemId: SYS1,
      position: { numerator: 1, denominator: 2 },
    });
    const next = extendFullScoreSelectionFromAnchor(state, focus, u)!;
    expect(next.range?.start.measureId).toBe(M1);
    expect(next.range?.end.measureId).toBe(M2);
    const notes = resolveNotesInFullScoreRange(next.range!, u).map((n) =>
      String(n.noteId)
    );
    expect(notes).toContain("n-flute-m1");
    expect(notes).toContain("n-flute-m2");
  });

  it("3. Range across systems", () => {
    const u = universe();
    const range = buildFullScoreRangeFromEndpoints(
      pos({
        instrumentId: PIANO,
        staffId: STAFF_PIANO_U,
        measureId: M1,
        systemId: SYS1,
      }),
      pos({
        instrumentId: PIANO,
        staffId: STAFF_PIANO_U,
        measureId: M3,
        systemId: SYS2,
      }),
      u
    );
    expect(range.start.systemId).toBe(SYS1);
    expect(range.end.systemId).toBe(SYS2);
    const ids = resolveNotesInFullScoreRange(range, u).map((n) => String(n.noteId));
    expect(ids).toContain("n-piano-u-m1");
    expect(ids).toContain("n-piano-u-m3");
  });

  it("4. Range across pages", () => {
    // Page packing does not change semantic measure order — same as cross-system.
    const u = universe();
    const range = buildFullScoreRangeFromEndpoints(
      pos({
        instrumentId: FLUTE,
        staffId: STAFF_FLUTE,
        measureId: M1,
        systemId: SYS1,
      }),
      pos({
        instrumentId: PIANO,
        staffId: STAFF_PIANO_U,
        measureId: M3,
        systemId: SYS2,
      }),
      u
    );
    const derived = deriveFullScoreRangeSelection(range, u);
    expect(derived.measureIds).toEqual(
      expect.arrayContaining([M1, M2, M3])
    );
    expect(derived.instrumentIds).toEqual(
      expect.arrayContaining([FLUTE, PIANO])
    );
  });

  it("5. Vertical multi-instrument range", () => {
    const vertical = resolveStaffsInVerticalRange(
      universe().staffTopology,
      STAFF_FLUTE,
      STAFF_PIANO_L,
      { visibleInstrumentIds: universe().visibleInstrumentIds }
    );
    expect(vertical.staffIds).toEqual([
      STAFF_FLUTE,
      STAFF_PIANO_U,
      STAFF_PIANO_L,
    ]);
    expect(vertical.instrumentIds).toEqual([FLUTE, PIANO]);
  });

  it("6. Piano paired-staff range", () => {
    const u = universe();
    const range = buildFullScoreRangeFromEndpoints(
      pos({
        instrumentId: PIANO,
        staffId: STAFF_PIANO_U,
        measureId: M1,
        systemId: SYS1,
      }),
      pos({
        instrumentId: PIANO,
        staffId: STAFF_PIANO_L,
        measureId: M1,
        systemId: SYS1,
      }),
      u
    );
    expect(range.staffIds).toHaveLength(2);
    expect(range.staffIds).toEqual(
      expect.arrayContaining([STAFF_PIANO_U, STAFF_PIANO_L])
    );
    const ids = resolveNotesInFullScoreRange(range, u).map((n) => String(n.noteId));
    expect(ids).toContain("n-piano-u-m1");
    expect(ids).toContain("n-piano-l-m1");
    expect(ids).not.toContain("n-flute-m1");
  });

  it("7. Empty musical range", () => {
    const u = universe();
    const range = buildFullScoreWholeMeasureRange(
      { measureId: asMeasureId("m-empty"), systemId: SYS2 },
      u
    )!;
    // No notes in m-empty — semantic range still valid.
    const state = normalizeFullScoreRangeSelection(
      createEmptyFullScoreSelection(),
      {
        ...range,
        start: { ...range.start, measureId: asMeasureId("m-empty") },
        end: { ...range.end, measureId: asMeasureId("m-empty") },
      },
      {
        ...u,
        measureOrderById: new Map([["m-empty", 99]]),
        notes: [],
      }
    );
    expect(state.mode).toBe("range");
    expect(state.range).toBeDefined();
    expect(state.selectedEntities).toEqual([]);
  });

  it("8. Hidden instruments excluded", () => {
    const vertical = resolveStaffsInVerticalRange(
      universe().staffTopology,
      STAFF_FLUTE,
      STAFF_HIDDEN,
      { visibleInstrumentIds: universe().visibleInstrumentIds }
    );
    expect(vertical.staffIds).not.toContain(STAFF_HIDDEN);
    expect(vertical.instrumentIds).not.toContain(HIDDEN);

    const u = universe();
    const range = buildFullScoreRangeFromEndpoints(
      pos({
        instrumentId: FLUTE,
        staffId: STAFF_FLUTE,
        measureId: M1,
        systemId: SYS1,
      }),
      pos({
        instrumentId: PIANO,
        staffId: STAFF_PIANO_L,
        measureId: M1,
        systemId: SYS1,
      }),
      u
    );
    const ids = resolveNotesInFullScoreRange(range, u).map((n) => String(n.noteId));
    expect(ids).not.toContain("n-hidden");
  });

  it("9. Anchor created deterministically", () => {
    const u = universe();
    const empty = createEmptyFullScoreSelection();
    expect(
      extendFullScoreSelectionFromAnchor(
        empty,
        pos({
          instrumentId: FLUTE,
          staffId: STAFF_FLUTE,
          measureId: M1,
          systemId: SYS1,
        }),
        u
      )
    ).toBeNull();

    const index = buildFullScoreSystemHitIndex({
      systemId: SYS1,
      layoutRevision: "r1",
      records: [
        {
          entityType: "note",
          entityId: "n-flute-m1",
          noteIds: [asNoteId("n-flute-m1")],
          instrumentId: FLUTE,
          staffId: STAFF_FLUTE,
          measureId: M1,
          systemId: SYS1,
          bounds: { x: 10, y: 10, width: 12, height: 12 },
        },
      ],
    });
    const built = hitTestFullScorePoint(index, 12, 12);
    const next = applyFullScorePointerHit(
      empty,
      built,
      { additive: false, detail: 1, shiftKey: true },
      { universe: u }
    );
    expect(next.anchor).toBeDefined();
    expect(next.mode).toBe("note");
  });

  it("10. Reversed drag normalized", () => {
    const u = universe();
    const range = buildFullScoreRangeFromEndpoints(
      pos({
        instrumentId: PIANO,
        staffId: STAFF_PIANO_L,
        measureId: M3,
        systemId: SYS2,
        position: { numerator: 1, denominator: 1 },
      }),
      pos({
        instrumentId: FLUTE,
        staffId: STAFF_FLUTE,
        measureId: M1,
        systemId: SYS1,
        position: { numerator: 0, denominator: 1 },
      }),
      u
    );
    expect(range.start.measureId).toBe(M1);
    expect(range.end.measureId).toBe(M3);
  });

  it("11. Range survives virtualization", () => {
    const u = universe();
    const range = buildFullScoreRangeFromEndpoints(
      pos({
        instrumentId: FLUTE,
        staffId: STAFF_FLUTE,
        measureId: M1,
        systemId: SYS1,
      }),
      pos({
        instrumentId: FLUTE,
        staffId: STAFF_FLUTE,
        measureId: M2,
        systemId: SYS1,
      }),
      u
    );
    const state = normalizeFullScoreRangeSelection(
      createEmptyFullScoreSelection(),
      range,
      u
    );
    setFullScoreRangeUniverse(u);
    selectFullScoreRangeAction(range);
    publishFullScoreSystemHitIndex({
      systemId: SYS1,
      layoutRevision: "r1",
      records: [],
    });
    removeFullScoreSystemHitIndex(SYS1);
    expect(getFullScoreInteractionSnapshot().selection.mode).toBe("range");
    expect(getFullScoreInteractionSnapshot().selection.range).toEqual(state.range);
  });

  it("12. Range survives Page/Continuous switch", () => {
    const u = universe();
    const range = buildFullScoreRangeFromEndpoints(
      pos({
        instrumentId: FLUTE,
        staffId: STAFF_FLUTE,
        measureId: M1,
        systemId: SYS1,
      }),
      pos({
        instrumentId: FLUTE,
        staffId: STAFF_FLUTE,
        measureId: M2,
        systemId: SYS1,
      }),
      u
    );
    setFullScoreRangeUniverse(u);
    selectFullScoreRangeAction(range);
    setFullScoreHitViewContext({ viewMode: "page", zoom: 1 });
    setFullScoreHitViewContext({ viewMode: "continuous", zoom: 1.25 });
    expect(getFullScoreInteractionSnapshot().selection.mode).toBe("range");
    expect(getFullScoreInteractionSnapshot().selection.range?.start.measureId).toBe(
      M1
    );
  });

  it("13. Score change reconciles missing notes", () => {
    const u = universe();
    const range = buildFullScoreRangeFromEndpoints(
      pos({
        instrumentId: FLUTE,
        staffId: STAFF_FLUTE,
        measureId: M1,
        systemId: SYS1,
      }),
      pos({
        instrumentId: FLUTE,
        staffId: STAFF_FLUTE,
        measureId: M2,
        systemId: SYS1,
      }),
      u
    );
    const state = normalizeFullScoreRangeSelection(
      createEmptyFullScoreSelection(),
      range,
      u
    );
    expect(state.selectedEntities.length).toBeGreaterThan(0);
    const nextUniverse: FullScoreRangeUniverse = {
      ...u,
      notes: u.notes.filter((n) => String(n.noteId) !== "n-flute-m2"),
    };
    const reconciled = reconcileRangeAfterScoreChange(state, nextUniverse, {
      noteIds: nextUniverse.notes.map((n) => n.noteId),
    });
    expect(reconciled.mode).toBe("range");
    expect(
      reconciled.selectedEntities.map((e) =>
        e.type === "note" ? String(e.noteId) : ""
      )
    ).not.toContain("n-flute-m2");
    expect(reconciled.range).toBeDefined();
  });

  it("14. Pan does not trigger selection", () => {
    expect(
      shouldBlockFullScoreDragSelect({ button: 1, spaceHeld: false })
    ).toBe(true);
    expect(
      shouldBlockFullScoreDragSelect({ button: 0, spaceHeld: true })
    ).toBe(true);
    expect(
      shouldBlockFullScoreDragSelect({ button: 0, spaceHeld: false })
    ).toBe(false);

    let session = beginFullScoreDragSelect({
      pointerId: 1,
      x: 10,
      y: 10,
      clientX: 10,
      clientY: 10,
      hit: null,
    });
    session = updateFullScoreDragSelect(session, {
      x: 11,
      y: 11,
      clientX: 11,
      clientY: 11,
    });
    expect(session.pastThreshold).toBe(false);
    const committed = commitFullScoreDragSelect({
      state: createEmptyFullScoreSelection(),
      session,
      originHit: null,
      focusHit: null,
      universe: universe(),
    });
    expect(committed).toBeNull();
  });

  it("15. No history/revision/cache mutation", () => {
    const source = readFileSync(
      join(process.cwd(), "src/lib/fullScoreInteraction/rangeSelection.ts"),
      "utf8"
    );
    expect(source).not.toMatch(/nextEditRevision|pushHistory|SystemRenderCache/);
    const key = buildSystemRenderCacheKey({
      systemId: "sys-a",
      contentHash: "c",
      layoutHash: "l",
      scoreEventState: "e",
      width: 1100,
      pitchMode: "concert",
    });
    normalizeFullScoreRangeSelection(
      createEmptyFullScoreSelection(),
      buildFullScoreRangeFromEndpoints(
        pos({
          instrumentId: FLUTE,
          staffId: STAFF_FLUTE,
          measureId: M1,
          systemId: SYS1,
        }),
        pos({
          instrumentId: FLUTE,
          staffId: STAFF_FLUTE,
          measureId: M2,
          systemId: SYS1,
        }),
        universe()
      ),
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
  });

  it("16. Full Score remains read-only", () => {
    const capabilities: EditCommandHandlerCapabilities = {
      allowedSurfaces: ["currentPart"],
      allowedSources: ["currentPart", "system"],
      requiresActiveInstrument: false,
      headlessSafe: false,
    };
    const decision = validateCommandSurfacePolicy(
      {
        id: asEditCommandId("cmd-fs-range"),
        type: "TEST_NOOP",
        version: 1,
        payload: {},
        source: "currentPart",
      },
      createEditCommandContext({
        surface: "fullScore",
        currentRevision: asEditRevision(1),
        readOnly: true,
        idFactory: createSequentialEditingIdFactory({ prefix: "3b4" }),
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
});
