/**
 * Phase 3B.3 — Accessible / development read-only selection status.
 */

import { countSelectedFullScoreNotes } from "./selectionActions";
import type { FullScoreSelectionState } from "./types";

export const FULL_SCORE_READ_ONLY_STATUS_SUFFIX = "Full Score read-only";

/**
 * Status like “1 note selected — Full Score read-only”.
 * Empty selection returns null (caller may hide the status).
 */
export function formatFullScoreSelectionStatus(
  state: Readonly<FullScoreSelectionState>
): string | null {
  if (state.mode === "range" && state.range) {
    const count = countSelectedFullScoreNotes(state);
    if (count <= 0) {
      return `Range selected — ${FULL_SCORE_READ_ONLY_STATUS_SUFFIX}`;
    }
    const unit = count === 1 ? "note" : "notes";
    return `${count} ${unit} in range — ${FULL_SCORE_READ_ONLY_STATUS_SUFFIX}`;
  }
  const count = countSelectedFullScoreNotes(state);
  if (count <= 0) return null;
  const unit = count === 1 ? "note" : "notes";
  return `${count} ${unit} selected — ${FULL_SCORE_READ_ONLY_STATUS_SUFFIX}`;
}
