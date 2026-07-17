/**
 * Phase 3G.8 — Multi-scope mark operation diagnostics.
 */

import { asEditCommandId } from "@/lib/editing/commandBus/ids";
import type { EditCommandDiagnostic } from "@/lib/editing/commandBus/types";

export const FULL_SCORE_MULTI_SCOPE_MARK_DIAGNOSTIC_COMMAND_ID = asEditCommandId(
  "full-score-multi-scope-mark-plan"
);

export const MULTI_SCOPE_MARK_DIAGNOSTIC_CODES = {
  MULTI_SCOPE_MARK_TARGET_EMPTY: "MULTI_SCOPE_MARK_TARGET_EMPTY",
  MULTI_SCOPE_MARK_GROUP_INVALID: "MULTI_SCOPE_MARK_GROUP_INVALID",
  MULTI_SCOPE_MARK_OPERATION_UNSUPPORTED:
    "MULTI_SCOPE_MARK_OPERATION_UNSUPPORTED",
  MULTI_SCOPE_MARK_AMBIGUOUS_RELATION: "MULTI_SCOPE_MARK_AMBIGUOUS_RELATION",
  MULTI_SCOPE_MARK_DUPLICATE: "MULTI_SCOPE_MARK_DUPLICATE",
  MULTI_SCOPE_MARK_MISSING_STAFF: "MULTI_SCOPE_MARK_MISSING_STAFF",
  MULTI_SCOPE_MARK_MISSING_MEASURE: "MULTI_SCOPE_MARK_MISSING_MEASURE",
  MULTI_SCOPE_MARK_ANCHOR_INVALID: "MULTI_SCOPE_MARK_ANCHOR_INVALID",
  MULTI_SCOPE_MARK_MIXED_METER_UNALIGNED:
    "MULTI_SCOPE_MARK_MIXED_METER_UNALIGNED",
  MULTI_SCOPE_MARK_TEXT_FOCUS: "MULTI_SCOPE_MARK_TEXT_FOCUS",
  MULTI_SCOPE_MARK_STALE_SELECTION: "MULTI_SCOPE_MARK_STALE_SELECTION",
  MULTI_SCOPE_MARK_TRANSACTION_ROLLBACK:
    "MULTI_SCOPE_MARK_TRANSACTION_ROLLBACK",
} as const;

export type MultiScopeMarkDiagnosticCode =
  (typeof MULTI_SCOPE_MARK_DIAGNOSTIC_CODES)[keyof typeof MULTI_SCOPE_MARK_DIAGNOSTIC_CODES];

export function multiScopeMarkDiagnostic(
  code: MultiScopeMarkDiagnosticCode,
  severity: EditCommandDiagnostic["severity"],
  message: string,
  entityIds?: string[]
): EditCommandDiagnostic {
  return {
    code,
    severity,
    commandId: FULL_SCORE_MULTI_SCOPE_MARK_DIAGNOSTIC_COMMAND_ID,
    message,
    ...(entityIds && entityIds.length > 0 ? { entityIds: [...entityIds] } : {}),
  };
}

export function withMultiScopeMarkTransactionRollback(
  diagnostics: readonly EditCommandDiagnostic[]
): EditCommandDiagnostic[] {
  return [
    ...diagnostics,
    multiScopeMarkDiagnostic(
      MULTI_SCOPE_MARK_DIAGNOSTIC_CODES.MULTI_SCOPE_MARK_TRANSACTION_ROLLBACK,
      "error",
      "Multi-scope mark transaction rolled back; no partial marks applied"
    ),
  ];
}
