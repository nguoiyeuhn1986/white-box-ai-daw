/**
 * Phase 7.9 — Semantic export job progress helpers.
 */

import type { ExportJobProgress, ExportJobStatus } from "./types";

export function exportJobProgress(input: {
  stage: ExportJobStatus;
  message: string;
  completedUnits?: number;
  totalUnits?: number;
  unitLabel?: string;
  bytesWritten?: number;
}): ExportJobProgress {
  return Object.freeze({
    stage: input.stage,
    message: input.message,
    ...(input.completedUnits !== undefined
      ? { completedUnits: input.completedUnits }
      : {}),
    ...(input.totalUnits !== undefined ? { totalUnits: input.totalUnits } : {}),
    ...(input.unitLabel ? { unitLabel: input.unitLabel } : {}),
    ...(input.bytesWritten !== undefined
      ? { bytesWritten: input.bytesWritten }
      : {}),
  });
}

export function batchProgressMessage(input: {
  verb: string;
  completed: number;
  total: number;
  unitLabel: string;
}): string {
  return `${input.completed}/${input.total} ${input.unitLabel} ${input.verb}`;
}
