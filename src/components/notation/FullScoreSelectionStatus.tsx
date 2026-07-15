"use client";

import { useSyncExternalStore } from "react";
import {
  formatFullScoreSelectionStatus,
  getFullScoreInteractionServerSnapshot,
  getFullScoreInteractionSnapshot,
  subscribeFullScoreInteraction,
} from "@/lib/fullScoreInteraction";

/**
 * Accessible read-only Full Score selection status.
 * Hidden when nothing is selected.
 */
export function FullScoreSelectionStatus() {
  const snapshot = useSyncExternalStore(
    subscribeFullScoreInteraction,
    getFullScoreInteractionSnapshot,
    getFullScoreInteractionServerSnapshot
  );
  const status = formatFullScoreSelectionStatus(snapshot.selection);
  if (!status) return null;

  return (
    <p
      className="truncate text-[10px] font-medium text-[#5a554c]"
      data-full-score-selection-status="true"
      role="status"
      aria-live="polite"
    >
      {status}
    </p>
  );
}
