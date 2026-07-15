/**
 * Phase 3D.1 — Full Score mutation-target diagnostic codes.
 */

import { asEditCommandId } from "@/lib/editing/commandBus/ids";
import type { EditCommandDiagnostic } from "@/lib/editing/commandBus/types";

export const FULL_SCORE_MUTATION_DIAGNOSTIC_COMMAND_ID = asEditCommandId(
  "full-score-mutation-plan"
);

export const FULL_SCORE_MUTATION_DIAGNOSTIC_CODES = {
  FULL_SCORE_MUTATION_SELECTION_STALE: "FULL_SCORE_MUTATION_SELECTION_STALE",
  FULL_SCORE_MUTATION_TARGET_EMPTY: "FULL_SCORE_MUTATION_TARGET_EMPTY",
  FULL_SCORE_MUTATION_NOTE_MISSING: "FULL_SCORE_MUTATION_NOTE_MISSING",
  FULL_SCORE_MUTATION_SCOPE_UNSUPPORTED: "FULL_SCORE_MUTATION_SCOPE_UNSUPPORTED",
  FULL_SCORE_MUTATION_DUPLICATE_NOTE: "FULL_SCORE_MUTATION_DUPLICATE_NOTE",
  FULL_SCORE_MUTATION_INSTRUMENT_MISMATCH:
    "FULL_SCORE_MUTATION_INSTRUMENT_MISMATCH",
} as const;

export type FullScoreMutationDiagnosticCode =
  (typeof FULL_SCORE_MUTATION_DIAGNOSTIC_CODES)[keyof typeof FULL_SCORE_MUTATION_DIAGNOSTIC_CODES];

export function fullScoreMutationDiagnostic(
  code: FullScoreMutationDiagnosticCode,
  severity: EditCommandDiagnostic["severity"],
  message: string,
  entityIds?: string[]
): EditCommandDiagnostic {
  return {
    code,
    severity,
    commandId: FULL_SCORE_MUTATION_DIAGNOSTIC_COMMAND_ID,
    message,
    ...(entityIds && entityIds.length > 0 ? { entityIds } : {}),
  };
}
