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
import { formatFullScoreLimitedInputStatus } from "@/lib/fullScoreInput/inputMode";
import {
  getFullScoreInputUiServerSnapshot,
  getFullScoreInputUiSnapshot,
  subscribeFullScoreInputUi,
} from "@/lib/fullScoreInput/inputSessionStore";

/**
 * Accessible Full Score selection / caret / limited-input status.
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
  const inputUi = useSyncExternalStore(
    subscribeFullScoreInputUi,
    getFullScoreInputUiSnapshot,
    getFullScoreInputUiServerSnapshot
  );
  const selectionStatus = formatFullScoreSelectionStatus(snapshot.selection);
  const caretStatus = formatFullScoreCaretStatus(
    snapshot.caret,
    snapshot.rangeUniverse
  );
  const inputStatus = formatFullScoreLimitedInputStatus(inputUi.interactionMode);
  const status =
    feedback.message ??
    inputUi.diagnosticMessage ??
    inputStatus ??
    selectionStatus ??
    caretStatus;
  if (!status) return null;

  return (
    <p
      className="truncate text-[10px] font-medium text-[#5a554c]"
      data-full-score-selection-status="true"
      data-full-score-caret-status={caretStatus ? "true" : undefined}
      data-full-score-readonly-feedback={feedback.message ? "true" : undefined}
      data-full-score-input-status={inputStatus ? "true" : undefined}
      role="status"
      aria-live="polite"
    >
      {status}
    </p>
  );
}
