/**
 * Phase 3E.4 — Selection after paste (ephemeral UI only).
 * No history, no EditRevision, no score-cache invalidation.
 */

import {
  createEmptyFullScoreSelection,
  bumpFullScoreSelectionRevision,
} from "@/lib/fullScoreInteraction/selection";
import type {
  FullScoreEntityRef,
  FullScoreSelectionState,
} from "@/lib/fullScoreInteraction/types";
import { asSystemId } from "@/types/orchestralScore";
import type { PlannedPasteNoteInsert } from "./pasteTypes";

export type SelectAfterClipboardPasteInput = {
  previousSelection?: FullScoreSelectionState | null;
  plannedInserts: readonly PlannedPasteNoteInsert[];
  /** System id attached to selection entities (layout-local). */
  systemId: string;
};

/**
 * Replace selection with newly pasted notes.
 * Selection-only — callers must not push history or invalidate engraving cache.
 */
export function selectAfterClipboardPaste(
  input: SelectAfterClipboardPasteInput
): FullScoreSelectionState {
  const prev = input.previousSelection ?? createEmptyFullScoreSelection();
  if (input.plannedInserts.length === 0) {
    return bumpFullScoreSelectionRevision(createEmptyFullScoreSelection());
  }

  const systemId = asSystemId(input.systemId);
  const entities: FullScoreEntityRef[] = input.plannedInserts.map((insert) =>
    Object.freeze({
      type: "note" as const,
      noteId: insert.payload.noteId,
      instrumentId: insert.payload.instrumentId,
      staffId: insert.payload.staffId,
      voiceId: insert.payload.voiceId,
      measureId: insert.payload.measureId,
      systemId,
    })
  );

  return bumpFullScoreSelectionRevision(
    Object.freeze({
      mode: entities.length === 1 ? ("note" as const) : ("range" as const),
      selectedEntities: Object.freeze(entities),
      anchor: entities[0],
      focus: entities[entities.length - 1],
      revision: prev.revision,
    })
  );
}
