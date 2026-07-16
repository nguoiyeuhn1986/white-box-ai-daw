/**
 * Phase 3F.6 — Pure caret / selection resolution after structural range deletion.
 * Ephemeral UI state only — never creates a second history entry.
 */

import type { MeasureId, NoteId } from "@/types/orchestralScore";

export type StructuralEphemeralSelection = {
  noteIds: readonly NoteId[];
  measureIds: readonly MeasureId[];
};

export type StructuralEphemeralUiFocus = {
  caretMeasureId: MeasureId | null;
  selection: StructuralEphemeralSelection;
};

/**
 * Move caret out of a deleted measure range to the nearest surviving measure.
 * Preference: measure immediately before the range, else immediately after,
 * else the first surviving measure, else null.
 */
export function resolveCaretAfterMeasureRangeDeletion(input: {
  caretMeasureId: MeasureId | null | undefined;
  removedMeasureIds: readonly MeasureId[];
  /** Ordered surviving measure IDs after deletion (ascending order). */
  survivingMeasureIds: readonly MeasureId[];
  /** Ordered measure IDs before deletion. */
  previousOrderedMeasureIds: readonly MeasureId[];
  startOrder: number;
  endOrder: number;
}): MeasureId | null {
  const caret = input.caretMeasureId ?? null;
  if (!caret) return null;

  const removed = new Set(input.removedMeasureIds.map(String));
  if (!removed.has(String(caret))) {
    return caret;
  }

  const before =
    input.startOrder > 0
      ? input.previousOrderedMeasureIds[input.startOrder - 1]
      : undefined;
  if (before && !removed.has(String(before))) {
    return before;
  }

  const after = input.previousOrderedMeasureIds[input.endOrder + 1];
  if (after && !removed.has(String(after))) {
    // After deletion this measure still exists (same opaque ID).
    return after;
  }

  return input.survivingMeasureIds[0] ?? null;
}

/**
 * Clear selection members that reference removed measures or deleted notes.
 */
export function resolveSelectionAfterMeasureRangeDeletion(input: {
  selection: StructuralEphemeralSelection | null | undefined;
  removedMeasureIds: readonly MeasureId[];
  deletedNoteIds: readonly NoteId[];
}): StructuralEphemeralSelection {
  const selection = input.selection ?? { noteIds: [], measureIds: [] };
  const removedMeasures = new Set(input.removedMeasureIds.map(String));
  const deletedNotes = new Set(input.deletedNoteIds.map(String));

  return {
    noteIds: selection.noteIds.filter((id) => !deletedNotes.has(String(id))),
    measureIds: selection.measureIds.filter(
      (id) => !removedMeasures.has(String(id))
    ),
  };
}

export function resolveUiFocusAfterMeasureRangeDeletion(input: {
  caretMeasureId: MeasureId | null | undefined;
  selection: StructuralEphemeralSelection | null | undefined;
  removedMeasureIds: readonly MeasureId[];
  deletedNoteIds: readonly NoteId[];
  survivingMeasureIds: readonly MeasureId[];
  previousOrderedMeasureIds: readonly MeasureId[];
  startOrder: number;
  endOrder: number;
}): StructuralEphemeralUiFocus {
  return {
    caretMeasureId: resolveCaretAfterMeasureRangeDeletion({
      caretMeasureId: input.caretMeasureId,
      removedMeasureIds: input.removedMeasureIds,
      survivingMeasureIds: input.survivingMeasureIds,
      previousOrderedMeasureIds: input.previousOrderedMeasureIds,
      startOrder: input.startOrder,
      endOrder: input.endOrder,
    }),
    selection: resolveSelectionAfterMeasureRangeDeletion({
      selection: input.selection,
      removedMeasureIds: input.removedMeasureIds,
      deletedNoteIds: input.deletedNoteIds,
    }),
  };
}
