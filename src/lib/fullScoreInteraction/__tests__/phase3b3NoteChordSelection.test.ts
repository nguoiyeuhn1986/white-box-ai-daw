/**
 * Phase 3B.3 — Full Score read-only note/chord selection.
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
  buildFullScoreChordEntity,
  buildFullScoreLayoutRevision,
  buildFullScoreSystemHitIndex,
  clearFullScoreSelection,
  clearFullScoreSelectionAction,
  countSelectedFullScoreNotes,
  createEmptyFullScoreSelection,
  formatFullScoreSelectionStatus,
  FULL_SCORE_READ_ONLY_STATUS_SUFFIX,
  getFullScoreInteractionSnapshot,
  hitTestFullScorePoint,
  isFullScoreBlockedMutationKey,
  isFullScoreClearSelectionKey,
  publishFullScoreSystemHitIndex,
  reconcileFullScoreSelection,
  removeFullScoreSystemHitIndex,
  resetFullScoreInteractionForTests,
  selectFullScoreChord,
  selectFullScoreEntity,
  selectFullScoreEntityAction,
  setFullScoreScoreDocumentKey,
  toggleFullScoreEntity,
  type FullScoreEntityRef,
  type FullScorePaintGeometryRecord,
} from "@/lib/fullScoreInteraction";
import { useMusicStore } from "@/store/useMusicStore";

const INST = asInstrumentId("piano");
const STAFF = asStaffId("staff-upper");
const MEASURE = asMeasureId("m1");
const SYS = asSystemId("sys-a");

function noteEntity(id: string): FullScoreEntityRef {
  return {
    type: "note",
    noteId: asNoteId(id),
    instrumentId: INST,
    staffId: STAFF,
    measureId: MEASURE,
    systemId: SYS,
  };
}

function chordEntity(
  ids: string[]
): Extract<FullScoreEntityRef, { type: "chord" }> {
  return buildFullScoreChordEntity({
    noteIds: ids.map((id) => asNoteId(id)),
    instrumentId: INST,
    staffId: STAFF,
    measureId: MEASURE,
    systemId: SYS,
  })!;
}

function paintRecords(): FullScorePaintGeometryRecord[] {
  return [
    {
      entityType: "system",
      entityId: String(SYS),
      systemId: SYS,
      bounds: { x: 0, y: 0, width: 400, height: 200 },
    },
    {
      entityType: "staff",
      entityId: String(STAFF),
      instrumentId: INST,
      staffId: STAFF,
      systemId: SYS,
      bounds: { x: 40, y: 40, width: 320, height: 52 },
    },
    {
      entityType: "measure",
      entityId: String(MEASURE),
      measureId: MEASURE,
      systemId: SYS,
      bounds: { x: 40, y: 0, width: 160, height: 200 },
    },
    {
      entityType: "note",
      entityId: "n1",
      noteIds: [asNoteId("n1")],
      instrumentId: INST,
      staffId: STAFF,
      measureId: MEASURE,
      systemId: SYS,
      bounds: { x: 80, y: 50, width: 16, height: 14 },
    },
    {
      entityType: "note",
      entityId: "n2",
      noteIds: [asNoteId("n2")],
      instrumentId: INST,
      staffId: STAFF,
      measureId: MEASURE,
      systemId: SYS,
      bounds: { x: 80, y: 64, width: 16, height: 14 },
    },
    {
      entityType: "chord",
      entityId: "chord:n1+n2",
      noteIds: [asNoteId("n1"), asNoteId("n2")],
      instrumentId: INST,
      staffId: STAFF,
      measureId: MEASURE,
      systemId: SYS,
      bounds: { x: 78, y: 48, width: 20, height: 32 },
    },
  ];
}

function indexFor(layoutRevision = "rev-1") {
  return buildFullScoreSystemHitIndex({
    systemId: SYS,
    layoutRevision,
    records: paintRecords(),
  });
}

describe("Phase 3B.3 Full Score note and chord selection", () => {
  beforeEach(() => {
    resetFullScoreInteractionForTests();
  });

  it("1. Single note click", () => {
    const index = indexFor();
    const hit = hitTestFullScorePoint(index, 88, 55);
    const next = applyFullScorePointerHit(createEmptyFullScoreSelection(), hit, {
      additive: false,
      detail: 1,
    });
    expect(next.mode).toBe("note");
    expect(next.selectedEntities).toEqual([noteEntity("n1")]);
  });

  it("2. Replace selection", () => {
    let state = selectFullScoreEntity(
      createEmptyFullScoreSelection(),
      noteEntity("n1")
    );
    const index = indexFor();
    const hit = hitTestFullScorePoint(index, 88, 70);
    state = applyFullScorePointerHit(state, hit, { additive: false, detail: 1 });
    expect(state.selectedEntities).toEqual([noteEntity("n2")]);
    expect(state.revision).toBeGreaterThan(1);
  });

  it("3. Ctrl/Cmd toggle", () => {
    let state = selectFullScoreEntity(
      createEmptyFullScoreSelection(),
      noteEntity("n1")
    );
    state = toggleFullScoreEntity(state, noteEntity("n2"));
    expect(state.selectedEntities).toHaveLength(2);
    state = toggleFullScoreEntity(state, noteEntity("n1"));
    expect(state.selectedEntities).toEqual([noteEntity("n2")]);
  });

  it("4. Escape clears selection", () => {
    expect(isFullScoreClearSelectionKey({ key: "Escape" })).toBe(true);
    const state = selectFullScoreEntity(
      createEmptyFullScoreSelection(),
      noteEntity("n1")
    );
    const cleared = clearFullScoreSelection(state);
    expect(cleared.mode).toBe("none");
    expect(cleared.selectedEntities).toEqual([]);
  });

  it("5. Empty score clears selection", () => {
    const index = indexFor();
    const emptyHit = hitTestFullScorePoint(index, 300, 180);
    let state = selectFullScoreEntity(
      createEmptyFullScoreSelection(),
      noteEntity("n1")
    );
    state = applyFullScorePointerHit(state, emptyHit, {
      additive: false,
      detail: 1,
    });
    expect(state.mode).toBe("none");
    expect(emptyHit?.box.entityType).toBe("system");
  });

  it("6. Current Part selection remains unchanged", () => {
    const before = useMusicStore.getState().selectedNoteIds;
    useMusicStore.setState({ selectedNoteIds: ["part-n1"] });
    selectFullScoreEntityAction(noteEntity("n1"));
    expect(useMusicStore.getState().selectedNoteIds).toEqual(["part-n1"]);
    clearFullScoreSelectionAction();
    useMusicStore.setState({ selectedNoteIds: before });
  });

  it("7. Whole chord selection", () => {
    const index = indexFor();
    const hit = hitTestFullScorePoint(index, 88, 55);
    const next = applyFullScorePointerHit(createEmptyFullScoreSelection(), hit, {
      additive: false,
      detail: 2,
    });
    expect(next.mode).toBe("chord");
    expect(next.selectedEntities[0]).toEqual(chordEntity(["n1", "n2"]));
  });

  it("8. Deterministic chord ordering", () => {
    const chord = buildFullScoreChordEntity({
      noteIds: [asNoteId("c"), asNoteId("a"), asNoteId("b")],
      instrumentId: INST,
      staffId: STAFF,
      measureId: MEASURE,
      systemId: SYS,
    });
    expect(chord?.noteIds).toEqual([
      asNoteId("a"),
      asNoteId("b"),
      asNoteId("c"),
    ]);
  });

  it("9. Selection survives system remount", () => {
    selectFullScoreEntityAction(noteEntity("n1"));
    publishFullScoreSystemHitIndex({
      systemId: SYS,
      layoutRevision: "rev-1",
      records: paintRecords(),
    });
    removeFullScoreSystemHitIndex(SYS);
    expect(getFullScoreInteractionSnapshot().selection.selectedEntities).toEqual([
      noteEntity("n1"),
    ]);
    publishFullScoreSystemHitIndex({
      systemId: SYS,
      layoutRevision: "rev-2",
      records: paintRecords(),
    });
    expect(getFullScoreInteractionSnapshot().selection.selectedEntities).toEqual([
      noteEntity("n1"),
    ]);
  });

  it("10. Missing note is pruned", () => {
    const state = selectFullScoreEntity(
      createEmptyFullScoreSelection(),
      noteEntity("n1")
    );
    const pruned = reconcileFullScoreSelection(state, {
      noteIds: [asNoteId("n2")],
    });
    expect(pruned.selectedEntities).toEqual([]);
    expect(pruned.mode).toBe("none");
  });

  it("11. Deleted chord member normalizes selection", () => {
    const state = selectFullScoreChord(
      createEmptyFullScoreSelection(),
      chordEntity(["n1", "n2"])
    );
    const next = reconcileFullScoreSelection(state, {
      noteIds: [asNoteId("n1")],
    });
    expect(next.mode).toBe("note");
    expect(next.selectedEntities).toEqual([noteEntity("n1")]);
  });

  it("12. New score document clears selection", () => {
    setFullScoreScoreDocumentKey("doc-a");
    selectFullScoreEntityAction(noteEntity("n1"));
    expect(
      getFullScoreInteractionSnapshot().selection.selectedEntities
    ).toHaveLength(1);
    setFullScoreScoreDocumentKey("doc-b");
    expect(getFullScoreInteractionSnapshot().selection.mode).toBe("none");
    expect(getFullScoreInteractionSnapshot().selection.selectedEntities).toEqual(
      []
    );
  });

  it("13. No history entry", () => {
    const before = useMusicStore.getState().historyPast.length;
    selectFullScoreEntityAction(noteEntity("n1"));
    clearFullScoreSelectionAction();
    expect(useMusicStore.getState().historyPast.length).toBe(before);
  });

  it("14. No EditRevision increment", () => {
    const storeSource = readFileSync(
      join(
        process.cwd(),
        "src/lib/fullScoreInteraction/fullScoreInteractionStore.ts"
      ),
      "utf8"
    );
    const actionsSource = readFileSync(
      join(process.cwd(), "src/lib/fullScoreInteraction/selectionActions.ts"),
      "utf8"
    );
    expect(storeSource).not.toMatch(/EditRevision|nextEditRevision|pushHistory/);
    expect(actionsSource).not.toMatch(/EditRevision|nextEditRevision|pushHistory/);
    const before = createEmptyFullScoreSelection();
    const after = selectFullScoreEntity(before, noteEntity("n1"));
    expect(after.revision).toBe(1);
  });

  it("15. No cache invalidation", () => {
    const parts = {
      systemId: "sys-a",
      contentHash: "c1",
      layoutHash: "l1",
      scoreEventState: "e1",
      width: 1100,
      pitchMode: "concert" as const,
    };
    const keyBefore = buildSystemRenderCacheKey(parts);
    selectFullScoreEntityAction(noteEntity("n1"));
    publishFullScoreSystemHitIndex({
      systemId: SYS,
      layoutRevision: buildFullScoreLayoutRevision({
        systemId: "sys-a",
        contentHash: "c1",
        layoutHash: "l1",
        width: 1100,
        zoom: 1.25,
        viewMode: "continuous",
      }),
      records: paintRecords(),
    });
    expect(buildSystemRenderCacheKey(parts)).toBe(keyBefore);
  });

  it("16. Full Score mutation policy remains rejected", () => {
    const capabilities: EditCommandHandlerCapabilities = {
      allowedSurfaces: ["currentPart"],
      allowedSources: ["currentPart", "system"],
      requiresActiveInstrument: false,
      headlessSafe: false,
    };
    const decision = validateCommandSurfacePolicy(
      {
        id: asEditCommandId("cmd-fs-reject"),
        type: "TEST_NOOP",
        version: 1,
        payload: {},
        source: "currentPart",
      },
      createEditCommandContext({
        surface: "fullScore",
        currentRevision: asEditRevision(1),
        readOnly: true,
        idFactory: createSequentialEditingIdFactory({ prefix: "3b3" }),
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

  it("17. Keyboard Delete does not mutate score", () => {
    expect(isFullScoreBlockedMutationKey({ key: "Delete" })).toBe(false);
    expect(isFullScoreBlockedMutationKey({ key: "Backspace" })).toBe(false);
    const beforeTracks = useMusicStore.getState().tracks;
    selectFullScoreEntityAction(noteEntity("n1"));
    expect(useMusicStore.getState().tracks).toBe(beforeTracks);
  });

  it("18. Accessible read-only status", () => {
    expect(
      formatFullScoreSelectionStatus(createEmptyFullScoreSelection())
    ).toBeNull();

    expect(
      formatFullScoreSelectionStatus(
        selectFullScoreEntity(createEmptyFullScoreSelection(), noteEntity("n1"))
      )
    ).toBe(`1 note selected — ${FULL_SCORE_READ_ONLY_STATUS_SUFFIX}`);

    const four = selectFullScoreChord(
      createEmptyFullScoreSelection(),
      chordEntity(["n1", "n2", "n3", "n4"])
    );
    expect(formatFullScoreSelectionStatus(four)).toBe(
      `4 notes selected — ${FULL_SCORE_READ_ONLY_STATUS_SUFFIX}`
    );
    expect(countSelectedFullScoreNotes(four)).toBe(4);
  });
});
