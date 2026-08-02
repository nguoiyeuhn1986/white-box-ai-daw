/**
 * Phase 3B.7 — Semantic Full Score command-target projection.
 *
 * Pure IDs/range/caret only. No SVG geometry, viewport coords,
 * React events, or selection-store references. Does not dispatch.
 */

import type {
  InstrumentId,
  MeasureId,
  NoteId,
  StaffId,
} from "@/types/orchestralScore";
import type {
  FullScoreCaretState,
  FullScoreEntityRef,
  FullScoreMusicalPosition,
  FullScoreSelectionRange,
  FullScoreSelectionState,
} from "./types";
import { musicalPositionFromCaret } from "./caretNavigation";

export type FullScoreCommandTarget = {
  instrumentIds: InstrumentId[];
  staffIds: StaffId[];
  measureIds: MeasureId[];
  noteIds: NoteId[];
  range?: FullScoreSelectionRange;
  caret?: FullScoreMusicalPosition;
};

function isValidId(id: unknown): id is string {
  return typeof id === "string" && id.length > 0 && id.trim() === id;
}

function sortedUniqueIds<T extends string>(ids: readonly T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const id of ids) {
    if (!isValidId(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return out;
}

function collectFromEntity(
  entity: FullScoreEntityRef,
  buckets: {
    instruments: InstrumentId[];
    staffs: StaffId[];
    measures: MeasureId[];
    notes: NoteId[];
  }
): void {
  buckets.instruments.push(entity.instrumentId);
  buckets.staffs.push(entity.staffId);
  buckets.measures.push(entity.measureId);
  if (entity.type === "note") {
    buckets.notes.push(entity.noteId);
  } else if (entity.type === "rest") {
    if (entity.noteId !== undefined) buckets.notes.push(entity.noteId);
  } else {
    for (const id of entity.noteIds) buckets.notes.push(id);
  }
}

function collectFromPosition(
  pos: FullScoreMusicalPosition,
  buckets: {
    instruments: InstrumentId[];
    staffs: StaffId[];
    measures: MeasureId[];
  }
): void {
  buckets.instruments.push(pos.instrumentId);
  buckets.staffs.push(pos.staffId);
  buckets.measures.push(pos.measureId);
}

/**
 * Project selection + caret into a Phase 3C-ready semantic command target.
 * Empty selection with a visible caret yields locus IDs and `caret` only.
 */
export function deriveFullScoreCommandTarget(
  selection: Readonly<FullScoreSelectionState>,
  caret?: Readonly<FullScoreCaretState> | null
): FullScoreCommandTarget {
  const instruments: InstrumentId[] = [];
  const staffs: StaffId[] = [];
  const measures: MeasureId[] = [];
  const notes: NoteId[] = [];

  for (const entity of selection.selectedEntities) {
    collectFromEntity(entity, {
      instruments,
      staffs,
      measures,
      notes,
    });
  }

  const range = selection.range
    ? (Object.freeze({
        start: selection.range.start,
        end: selection.range.end,
        instrumentIds: sortedUniqueIds([...selection.range.instrumentIds]),
        staffIds: sortedUniqueIds([...selection.range.staffIds]),
      }) as FullScoreSelectionRange)
    : undefined;

  if (range) {
    collectFromPosition(range.start, { instruments, staffs, measures });
    collectFromPosition(range.end, { instruments, staffs, measures });
    for (const id of range.instrumentIds) instruments.push(id);
    for (const id of range.staffIds) staffs.push(id);
  }

  let caretPosition: FullScoreMusicalPosition | undefined;
  if (caret?.visible) {
    caretPosition = musicalPositionFromCaret(caret);
    collectFromPosition(caretPosition, { instruments, staffs, measures });
  }

  return Object.freeze({
    instrumentIds: sortedUniqueIds(instruments),
    staffIds: sortedUniqueIds(staffs),
    measureIds: sortedUniqueIds(measures),
    noteIds: sortedUniqueIds(notes),
    ...(range ? { range } : {}),
    ...(caretPosition ? { caret: caretPosition } : {}),
  });
}

/**
 * Targets must stay free of geometry / UI / store coupling for Phase 3C.
 */
export function assertFullScoreCommandTargetIsSemantic(
  target: Readonly<FullScoreCommandTarget>
): boolean {
  const json = JSON.stringify(target);
  return (
    !/"x"\s*:/.test(json) &&
    !/"y"\s*:/.test(json) &&
    !/"width"\s*:/.test(json) &&
    !/"height"\s*:/.test(json) &&
    !/"bounds"\s*:/.test(json) &&
    !/"clientX"\s*:/.test(json) &&
    !/"offsetY"\s*:/.test(json) &&
    !/"svg"\s*:/i.test(json) &&
    !/"React"/.test(json) &&
    !/"mountedHits"/.test(json) &&
    !/"snapshot"/.test(json)
  );
}
