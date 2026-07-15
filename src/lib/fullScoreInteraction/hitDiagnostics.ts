/**
 * Phase 3B.2 — Full Score hit-index diagnostic codes.
 */

export const FULL_SCORE_HIT_DIAGNOSTIC_CODES = {
  FULL_SCORE_HIT_ENTITY_ID_MISSING: "FULL_SCORE_HIT_ENTITY_ID_MISSING",
  FULL_SCORE_HIT_GEOMETRY_INVALID: "FULL_SCORE_HIT_GEOMETRY_INVALID",
  FULL_SCORE_HIT_LAYOUT_STALE: "FULL_SCORE_HIT_LAYOUT_STALE",
  FULL_SCORE_HIT_DUPLICATE_ENTITY: "FULL_SCORE_HIT_DUPLICATE_ENTITY",
  FULL_SCORE_HIT_SYSTEM_UNMOUNTED: "FULL_SCORE_HIT_SYSTEM_UNMOUNTED",
  FULL_SCORE_HIT_INDEX_EMPTY: "FULL_SCORE_HIT_INDEX_EMPTY",
} as const;

export type FullScoreHitDiagnosticCode =
  (typeof FULL_SCORE_HIT_DIAGNOSTIC_CODES)[keyof typeof FULL_SCORE_HIT_DIAGNOSTIC_CODES];

export type FullScoreHitDiagnostic = {
  code: FullScoreHitDiagnosticCode;
  severity: "error" | "warning" | "info";
  message: string;
  entityId?: string;
  systemId?: string;
};
