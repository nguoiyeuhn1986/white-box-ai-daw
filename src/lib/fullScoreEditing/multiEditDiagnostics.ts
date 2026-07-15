/**
 * Phase 3D.6 — Multi-instrument Full Score edit diagnostics.
 */

import { asEditCommandId } from "@/lib/editing/commandBus/ids";
import type { EditCommandDiagnostic } from "@/lib/editing/commandBus/types";

export const FULL_SCORE_MULTI_EDIT_DIAGNOSTIC_COMMAND_ID = asEditCommandId(
  "full-score-multi-edit-plan"
);

export const MULTI_EDIT_DIAGNOSTIC_CODES = {
  MULTI_EDIT_TARGET_EMPTY: "MULTI_EDIT_TARGET_EMPTY",
  MULTI_EDIT_DUPLICATE_NOTE: "MULTI_EDIT_DUPLICATE_NOTE",
  MULTI_EDIT_OPERATION_UNSUPPORTED: "MULTI_EDIT_OPERATION_UNSUPPORTED",
  MULTI_EDIT_INSTRUMENT_GROUP_INVALID: "MULTI_EDIT_INSTRUMENT_GROUP_INVALID",
  MULTI_EDIT_TARGET_MAPPING_AMBIGUOUS: "MULTI_EDIT_TARGET_MAPPING_AMBIGUOUS",
  MULTI_EDIT_STALE_SELECTION: "MULTI_EDIT_STALE_SELECTION",
  MULTI_EDIT_TRANSACTION_ROLLBACK: "MULTI_EDIT_TRANSACTION_ROLLBACK",
  MULTI_EDIT_INVALIDATION_FALLBACK: "MULTI_EDIT_INVALIDATION_FALLBACK",
} as const;

export type MultiEditDiagnosticCode =
  (typeof MULTI_EDIT_DIAGNOSTIC_CODES)[keyof typeof MULTI_EDIT_DIAGNOSTIC_CODES];

export function multiEditDiagnostic(
  code: MultiEditDiagnosticCode,
  severity: EditCommandDiagnostic["severity"],
  message: string,
  entityIds?: string[]
): EditCommandDiagnostic {
  return {
    code,
    severity,
    commandId: FULL_SCORE_MULTI_EDIT_DIAGNOSTIC_COMMAND_ID,
    message,
    ...(entityIds && entityIds.length > 0 ? { entityIds } : {}),
  };
}
