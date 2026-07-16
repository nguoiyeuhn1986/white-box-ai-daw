/**
 * Phase 3F.8 — General structural caret remapping (pure, ephemeral).
 * Extends Phase 3F.6 range-deletion focus for insert/delete/split/join.
 */

import type { MeasureId, NoteId } from "@/types/orchestralScore";
import {
  resolveCaretAfterMeasureRangeDeletion,
  resolveSelectionAfterMeasureRangeDeletion,
  type StructuralEphemeralSelection,
  type StructuralEphemeralUiFocus,
} from "./structuralUiFocus";

export type StructuralCaretRemapKind =
  | "insert"
  | "delete"
  | "split"
  | "join"
  | "insertRange"
  | "deleteRange";

/**
 * Remap caret/selection after any structural topology edit.
 * Never creates a history entry.
 */
export function remapStructuralCaretAfterEdit(input: {
  kind: StructuralCaretRemapKind;
  caretMeasureId: MeasureId | null | undefined;
  selection?: StructuralEphemeralSelection | null;
  previousOrderedMeasureIds: readonly MeasureId[];
  survivingOrderedMeasureIds: readonly MeasureId[];
  removedMeasureIds?: readonly MeasureId[];
  deletedNoteIds?: readonly NoteId[];
  /** For delete / deleteRange: inclusive removed order bounds. */
  removedStartOrder?: number;
  removedEndOrder?: number;
  /** For insert: caret stays on same measureId when surviving. */
  preferredCaretMeasureId?: MeasureId | null;
}): StructuralEphemeralUiFocus {
  const removed = input.removedMeasureIds ?? [];
  const selection = resolveSelectionAfterMeasureRangeDeletion({
    selection: input.selection,
    removedMeasureIds: removed,
    deletedNoteIds: input.deletedNoteIds ?? [],
  });

  if (
    input.kind === "delete" ||
    input.kind === "deleteRange" ||
    input.kind === "join"
  ) {
    const start =
      input.removedStartOrder ??
      input.previousOrderedMeasureIds.findIndex(
        (id) => String(id) === String(removed[0])
      );
    const end =
      input.removedEndOrder ??
      input.previousOrderedMeasureIds.findIndex(
        (id) => String(id) === String(removed[removed.length - 1])
      );
    return {
      caretMeasureId: resolveCaretAfterMeasureRangeDeletion({
        caretMeasureId: input.caretMeasureId,
        removedMeasureIds: removed,
        survivingMeasureIds: input.survivingOrderedMeasureIds,
        previousOrderedMeasureIds: input.previousOrderedMeasureIds,
        startOrder: Math.max(0, start),
        endOrder: Math.max(0, end),
      }),
      selection,
    };
  }

  // Insert / split / insertRange: prefer explicit preferred, else keep caret
  // when it still survives, else first survivor.
  const preferred = input.preferredCaretMeasureId ?? input.caretMeasureId ?? null;
  if (
    preferred &&
    input.survivingOrderedMeasureIds.some(
      (id) => String(id) === String(preferred)
    )
  ) {
    return { caretMeasureId: preferred, selection };
  }

  return {
    caretMeasureId: input.survivingOrderedMeasureIds[0] ?? null,
    selection,
  };
}
