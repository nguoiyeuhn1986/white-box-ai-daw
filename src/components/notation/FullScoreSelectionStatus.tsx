"use client";

import { useSyncExternalStore } from "react";
import {
  formatFullScoreCaretStatus,
  formatFullScoreSelectionStatus,
  getFullScoreInteractionServerSnapshot,
  getFullScoreInteractionSnapshot,
  subscribeFullScoreInteraction,
} from "@/lib/fullScoreInteraction";

/**
 * Accessible read-only Full Score selection / caret status.
 */
export function FullScoreSelectionStatus() {
  const snapshot = useSyncExternalStore(
    subscribeFullScoreInteraction,
    getFullScoreInteractionSnapshot,
    getFullScoreInteractionServerSnapshot
  );
  const selectionStatus = formatFullScoreSelectionStatus(snapshot.selection);
  const caretStatus = formatFullScoreCaretStatus(
    snapshot.caret,
    snapshot.rangeUniverse
  );
  const status = selectionStatus ?? caretStatus;
  if (!status) return null;

  return (
    <p
      className="truncate text-[10px] font-medium text-[#5a554c]"
      data-full-score-selection-status="true"
      data-full-score-caret-status={caretStatus ? "true" : undefined}
      role="status"
      aria-live="polite"
    >
      {status}
    </p>
  );
}
