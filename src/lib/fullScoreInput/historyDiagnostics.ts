/**
 * Phase 3C.7 — Full Score input history / sync diagnostic codes.
 */

export const FULL_SCORE_INPUT_HISTORY_DIAGNOSTIC_CODES = {
  FULL_SCORE_INPUT_HISTORY_MISMATCH: "FULL_SCORE_INPUT_HISTORY_MISMATCH",
  FULL_SCORE_INPUT_ROUTING_NOT_RESTORED:
    "FULL_SCORE_INPUT_ROUTING_NOT_RESTORED",
  FULL_SCORE_INPUT_CURRENT_PART_DESYNC:
    "FULL_SCORE_INPUT_CURRENT_PART_DESYNC",
  FULL_SCORE_INPUT_DERIVED_SYNC_FAILED:
    "FULL_SCORE_INPUT_DERIVED_SYNC_FAILED",
  FULL_SCORE_INPUT_CACHE_NOT_INVALIDATED:
    "FULL_SCORE_INPUT_CACHE_NOT_INVALIDATED",
  FULL_SCORE_INPUT_DUPLICATE_AFTER_SYNC:
    "FULL_SCORE_INPUT_DUPLICATE_AFTER_SYNC",
} as const;

export type FullScoreInputHistoryDiagnosticCode =
  (typeof FULL_SCORE_INPUT_HISTORY_DIAGNOSTIC_CODES)[keyof typeof FULL_SCORE_INPUT_HISTORY_DIAGNOSTIC_CODES];

export type FullScoreInputHistoryDiagnostic = {
  code: FullScoreInputHistoryDiagnosticCode;
  severity: "error" | "warning" | "info";
  message: string;
  entityId?: string;
};

export function fullScoreInputHistoryDiag(
  code: FullScoreInputHistoryDiagnosticCode,
  severity: FullScoreInputHistoryDiagnostic["severity"],
  message: string,
  entityId?: string
): FullScoreInputHistoryDiagnostic {
  return { code, severity, message, entityId };
}
