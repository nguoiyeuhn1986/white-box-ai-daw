/**
 * Phase 3B.1 — Full Score selection / caret contract tests.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asStaffId,
  asSystemId,
  asVoiceId,
} from "@/types/orchestralScore";
import { asEditRevision } from "@/lib/editing/commandBus";
import {
  bumpFullScoreSelectionRevision,
  compareFullScoreMusicalPositions,
  createEmptyFullScoreSelection,
  normalizeFullScoreEntityRef,
  normalizeFullScoreSelectionRange,
  pruneMissingFullScoreSelection,
  type FullScoreEntityRef,
  type FullScoreMusicalPosition,
  type FullScoreSelectionState,
} from "@/lib/fullScoreInteraction";

const INST = asInstrumentId("piano");
const STAFF_U = asStaffId("staff-upper");
const STAFF_L = asStaffId("staff-lower");
const MEASURE_1 = asMeasureId("m1");
const MEASURE_2 = asMeasureId("m2");
const SYS_A = asSystemId("sys-a");
const SYS_B = asSystemId("sys-b");

function noteRef(
  noteId: string,
  overrides: Partial<Extract<FullScoreEntityRef, { type: "note" }>> = {}
): FullScoreEntityRef {
  return {
    type: "note",
    noteId: asNoteId(noteId),
    instrumentId: INST,
    staffId: STAFF_U,
    measureId: MEASURE_1,
    systemId: SYS_A,
    ...overrides,
  };
}

function position(
  overrides: Partial<FullScoreMusicalPosition> = {}
): FullScoreMusicalPosition {
  return {
    instrumentId: INST,
    staffId: STAFF_U,
    measureId: MEASURE_1,
    systemId: SYS_A,
    position: { numerator: 0, denominator: 1 },
    ...overrides,
  };
}

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

describe("Phase 3B.1 Full Score selection contracts", () => {
  it("1. Empty selection", () => {
    const empty = createEmptyFullScoreSelection();
    expect(empty.mode).toBe("none");
    expect(empty.selectedEntities).toEqual([]);
    expect(empty.anchor).toBeUndefined();
    expect(empty.focus).toBeUndefined();
    expect(empty.range).toBeUndefined();
    expect(empty.revision).toBe(0);
  });

  it("2. Stable note entity reference", () => {
    const ref = normalizeFullScoreEntityRef(
      noteRef("n1", { voiceId: asVoiceId("v1") })
    );
    expect(ref).toEqual({
      type: "note",
      noteId: asNoteId("n1"),
      instrumentId: INST,
      staffId: STAFF_U,
      voiceId: asVoiceId("v1"),
      measureId: MEASURE_1,
      systemId: SYS_A,
    });
  });

  it("3. Deterministic chord note ordering", () => {
    const chord = normalizeFullScoreEntityRef({
      type: "chord",
      noteIds: [asNoteId("c"), asNoteId("a"), asNoteId("a"), asNoteId("b")],
      instrumentId: INST,
      staffId: STAFF_U,
      measureId: MEASURE_1,
      systemId: SYS_A,
    });
    expect(chord.type).toBe("chord");
    if (chord.type === "chord") {
      expect([...chord.noteIds]).toEqual(["a", "b", "c"]);
    }
  });

  it("4. Range start/end normalization", () => {
    const range = normalizeFullScoreSelectionRange({
      start: position({
        measureId: MEASURE_2,
        position: { numerator: 1, denominator: 4 },
      }),
      end: position({
        measureId: MEASURE_1,
        position: { numerator: 0, denominator: 1 },
      }),
      instrumentIds: [INST],
      staffIds: [STAFF_U],
    });
    expect(range.start.measureId).toBe(MEASURE_1);
    expect(range.end.measureId).toBe(MEASURE_2);
  });

  it("5. Multi-staff range normalization", () => {
    const range = normalizeFullScoreSelectionRange({
      start: position({ staffId: STAFF_L }),
      end: position({
        staffId: STAFF_U,
        position: { numerator: 1, denominator: 2 },
      }),
      instrumentIds: [asInstrumentId("harp"), INST, INST],
      staffIds: [STAFF_L, STAFF_U, STAFF_L],
    });
    expect([...range.instrumentIds]).toEqual(["harp", "piano"]);
    expect([...range.staffIds]).toEqual(["staff-lower", "staff-upper"]);
    expect(compareFullScoreMusicalPositions(range.start, range.end)).toBeLessThanOrEqual(
      0
    );
  });

  it("6. Missing-note pruning", () => {
    const state: FullScoreSelectionState = {
      mode: "chord",
      selectedEntities: [
        normalizeFullScoreEntityRef({
          type: "chord",
          noteIds: [asNoteId("keep"), asNoteId("gone")],
          instrumentId: INST,
          staffId: STAFF_U,
          measureId: MEASURE_1,
          systemId: SYS_A,
        }),
        noteRef("also-gone"),
      ],
      revision: 2,
    };
    const pruned = pruneMissingFullScoreSelection(state, {
      noteIds: ["keep"],
      staffIds: [STAFF_U],
    });
    expect(pruned.selectedEntities).toHaveLength(1);
    expect(pruned.selectedEntities[0]).toMatchObject({
      type: "chord",
      noteIds: [asNoteId("keep")],
    });
    expect(pruned.revision).toBe(3);
    expect(state.selectedEntities).toHaveLength(2);
  });

  it("7. Missing-staff pruning", () => {
    const state: FullScoreSelectionState = {
      mode: "note",
      selectedEntities: [
        noteRef("n1", { staffId: STAFF_U }),
        noteRef("n2", { staffId: STAFF_L, noteId: asNoteId("n2") }),
      ],
      revision: 1,
    };
    const pruned = pruneMissingFullScoreSelection(state, {
      staffIds: [STAFF_U],
      noteIds: ["n1", "n2"],
    });
    expect(pruned.selectedEntities).toHaveLength(1);
    expect(pruned.selectedEntities[0]).toMatchObject({ noteId: asNoteId("n1") });
    expect(pruned.revision).toBe(2);
  });

  it("8. Anchor/focus independence", () => {
    const anchor = noteRef("anchor");
    const focus = noteRef("focus", { noteId: asNoteId("focus") });
    const state: FullScoreSelectionState = {
      mode: "note",
      anchor,
      focus,
      selectedEntities: [anchor, focus],
      revision: 0,
    };
    expect(state.anchor).not.toEqual(state.focus);
    const pruned = pruneMissingFullScoreSelection(state, {
      noteIds: ["anchor", "focus"],
      staffIds: [STAFF_U],
    });
    expect(pruned.anchor).toMatchObject({ noteId: asNoteId("anchor") });
    expect(pruned.focus).toMatchObject({ noteId: asNoteId("focus") });
  });

  it("9. Selection revision increments locally", () => {
    const empty = createEmptyFullScoreSelection();
    const bumped = bumpFullScoreSelectionRevision(empty);
    expect(bumped.revision).toBe(1);
    expect(empty.revision).toBe(0);

    const withEntity: FullScoreSelectionState = {
      ...empty,
      mode: "note",
      selectedEntities: [noteRef("gone")],
      revision: 4,
    };
    const pruned = pruneMissingFullScoreSelection(withEntity, {
      noteIds: [],
      staffIds: [STAFF_U],
    });
    expect(pruned.revision).toBe(5);
    expect(pruned.mode).toBe("none");
  });

  it("10. No EditRevision coupling", () => {
    const empty = createEmptyFullScoreSelection();
    const editRevision = asEditRevision(99);
    const bumped = bumpFullScoreSelectionRevision(empty);
    expect(bumped.revision).toBe(1);
    expect(bumped.revision).not.toBe(Number(editRevision));
    expect(Object.keys(bumped)).not.toContain("editRevision");
  });

  it("11. No score-document persistence", () => {
    const dir = join(process.cwd(), "src/lib/fullScoreInteraction");
    for (const name of readdirSync(dir).filter((n) => n.endsWith(".ts"))) {
      const src = stripComments(readFileSync(join(dir, name), "utf8"));
      expect(src, name).not.toMatch(/schemaVersion|quickSaveScore|orchestralDocument/);
      expect(src, name).not.toMatch(/pushHistory|EditRevision|asEditRevision/);
    }
  });

  it("12. No DOM/VexFlow/store references", () => {
    const dir = join(process.cwd(), "src/lib/fullScoreInteraction");
    const forbidden =
      /\b(document|window|HTMLElement|VexFlow|vexflow|useMusicStore|zustand|localStorage|fetch\()\b/;
    for (const name of readdirSync(dir).filter(
      (n) =>
        n.endsWith(".ts") &&
        !n.includes(".test.") &&
        // Phase 3B.2 optional post-apply hit-layer stamp (DOM boundary only).
        n !== "hitLayerDom.ts"
    )) {
      const src = stripComments(readFileSync(join(dir, name), "utf8"));
      expect(src, name).not.toMatch(forbidden);
      expect(src, name).not.toMatch(/from ["']react["']/);
      expect(src, name).not.toMatch(/from ["']@\/store\//);
      expect(src, name).not.toMatch(/from ["']@\/components\//);
    }
  });

  it("13. Input immutability", () => {
    const originalChord: FullScoreEntityRef = {
      type: "chord",
      noteIds: [asNoteId("b"), asNoteId("a")],
      instrumentId: INST,
      staffId: STAFF_U,
      measureId: MEASURE_1,
      systemId: SYS_A,
    };
    const frozenIds = originalChord.type === "chord" ? originalChord.noteIds : [];
    normalizeFullScoreEntityRef(originalChord);
    expect(originalChord.type === "chord" && originalChord.noteIds).toBe(frozenIds);

    const state: FullScoreSelectionState = {
      mode: "note",
      selectedEntities: [noteRef("missing")],
      revision: 0,
    };
    const before = [...state.selectedEntities];
    pruneMissingFullScoreSelection(state, { noteIds: [] });
    expect(state.selectedEntities).toEqual(before);
    expect(state.revision).toBe(0);
  });

  it("14. Deterministic musical-position comparison", () => {
    const a = position({
      systemId: SYS_A,
      measureId: MEASURE_1,
      position: { numerator: 1, denominator: 4 },
      staffId: STAFF_U,
    });
    const b = position({
      systemId: SYS_A,
      measureId: MEASURE_1,
      position: { numerator: 1, denominator: 2 },
      staffId: STAFF_U,
    });
    const c = position({
      systemId: SYS_B,
      measureId: MEASURE_1,
      position: { numerator: 0, denominator: 1 },
    });
    expect(compareFullScoreMusicalPositions(a, b)).toBe(-1);
    expect(compareFullScoreMusicalPositions(b, a)).toBe(1);
    expect(compareFullScoreMusicalPositions(a, a)).toBe(0);
    expect(compareFullScoreMusicalPositions(a, c)).toBe(-1);
  });
});
