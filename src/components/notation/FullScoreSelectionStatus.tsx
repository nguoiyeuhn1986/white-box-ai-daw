"use client";

import { useSyncExternalStore } from "react";
import {
  formatFullScoreCaretStatus,
  formatFullScoreSelectionStatus,
  getFullScoreInteractionServerSnapshot,
  getFullScoreInteractionSnapshot,
  getFullScoreReadOnlyFeedbackServerSnapshot,
  getFullScoreReadOnlyFeedbackSnapshot,
  subscribeFullScoreInteraction,
  subscribeFullScoreReadOnlyFeedback,
} from "@/lib/fullScoreInteraction";

/**
 * Accessible read-only Full Score selection / caret status.
 * Mutation rejections surface a restrained, non-spamming indication here.
 */
export function FullScoreSelectionStatus() {
  const snapshot = useSyncExternalStore(
    subscribeFullScoreInteraction,
    getFullScoreInteractionSnapshot,
    getFullScoreInteractionServerSnapshot
  );
  const feedback = useSyncExternalStore(
    subscribeFullScoreReadOnlyFeedback,
    getFullScoreReadOnlyFeedbackSnapshot,
    getFullScoreReadOnlyFeedbackServerSnapshot
  );
  const selectionStatus = formatFullScoreSelectionStatus(snapshot.selection);
  const caretStatus = formatFullScoreCaretStatus(
    snapshot.caret,
    snapshot.rangeUniverse
  );
  const status = feedback.message ?? selectionStatus ?? caretStatus;
  if (!status) return null;

  return (
    <p
      className="truncate text-[10px] font-medium text-[#5a554c]"
      data-full-score-selection-status="true"
      data-full-score-caret-status={caretStatus ? "true" : undefined}
      data-full-score-readonly-feedback={feedback.message ? "true" : undefined}
      role="status"
      aria-live="polite"
    >
      {status}
    </p>
  );
}
