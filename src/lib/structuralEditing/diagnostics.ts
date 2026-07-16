/**
 * Phase 3F.1–3F.3 — Structural editing diagnostic codes.
 * Stable string constants; no stack traces.
 */

export const STRUCTURAL_DIAGNOSTIC_CODES = {
  STRUCTURAL_MEASURE_NOT_FOUND: "STRUCTURAL_MEASURE_NOT_FOUND",
  STRUCTURAL_MEASURE_ID_DUPLICATE: "STRUCTURAL_MEASURE_ID_DUPLICATE",
  STRUCTURAL_MEASURE_ORDER_INVALID: "STRUCTURAL_MEASURE_ORDER_INVALID",
  STRUCTURAL_DURATION_INVALID: "STRUCTURAL_DURATION_INVALID",
  STRUCTURAL_METER_INVALID: "STRUCTURAL_METER_INVALID",
  STRUCTURAL_INSERTION_POINT_INVALID: "STRUCTURAL_INSERTION_POINT_INVALID",
  STRUCTURAL_TIMELINE_REFERENCE_INVALID:
    "STRUCTURAL_TIMELINE_REFERENCE_INVALID",
  STRUCTURAL_REMAP_INCOMPLETE: "STRUCTURAL_REMAP_INCOMPLETE",
  STRUCTURAL_EDIT_UNSUPPORTED: "STRUCTURAL_EDIT_UNSUPPORTED",
  STRUCTURAL_REVISION_CONFLICT: "STRUCTURAL_REVISION_CONFLICT",
} as const;

/** Phase 3F.3 — Atomic measure deletion diagnostics. */
export const DELETE_MEASURE_DIAGNOSTIC_CODES = {
  DELETE_MEASURE_NOT_FOUND: "DELETE_MEASURE_NOT_FOUND",
  DELETE_MEASURE_NOT_EMPTY: "DELETE_MEASURE_NOT_EMPTY",
  DELETE_MEASURE_LAST_MEASURE: "DELETE_MEASURE_LAST_MEASURE",
  DELETE_MEASURE_CROSSING_RELATION: "DELETE_MEASURE_CROSSING_RELATION",
  DELETE_MEASURE_CROSSING_SPAN: "DELETE_MEASURE_CROSSING_SPAN",
  DELETE_MEASURE_STRUCTURAL_EVENT_UNSAFE:
    "DELETE_MEASURE_STRUCTURAL_EVENT_UNSAFE",
  DELETE_MEASURE_CLEANUP_INCOMPLETE: "DELETE_MEASURE_CLEANUP_INCOMPLETE",
} as const;

/** Phase 3F.5 — Split / join diagnostics (re-exported). */
export {
  SPLIT_JOIN_DIAGNOSTIC_CODES,
  type SplitJoinDiagnosticCode,
} from "./splitJoinDiagnostics";

/** Phase 3F.6 — Measure range diagnostics (re-exported). */
export {
  MEASURE_RANGE_DIAGNOSTIC_CODES,
  type MeasureRangeDiagnosticCode,
} from "./measureRangeDiagnostics";

/** Phase 3F.7 — Metadata remapping diagnostics (re-exported). */
export {
  METADATA_REMAP_DIAGNOSTIC_CODES,
  type MetadataRemapDiagnosticCode,
} from "./metadataRemapDiagnostics";

/** Phase 3F.8 — History / cache / persistence hardening diagnostics. */
export {
  STRUCTURAL_HARDENING_DIAGNOSTIC_CODES,
  type StructuralHardeningDiagnosticCode,
} from "./structuralHardeningDiagnostics";

import type { SplitJoinDiagnosticCode } from "./splitJoinDiagnostics";
import type { MeasureRangeDiagnosticCode } from "./measureRangeDiagnostics";
import type { MetadataRemapDiagnosticCode } from "./metadataRemapDiagnostics";
import type { StructuralHardeningDiagnosticCode } from "./structuralHardeningDiagnostics";

export type StructuralDiagnosticCode =
  | (typeof STRUCTURAL_DIAGNOSTIC_CODES)[keyof typeof STRUCTURAL_DIAGNOSTIC_CODES]
  | (typeof DELETE_MEASURE_DIAGNOSTIC_CODES)[keyof typeof DELETE_MEASURE_DIAGNOSTIC_CODES]
  | SplitJoinDiagnosticCode
  | MeasureRangeDiagnosticCode
  | MetadataRemapDiagnosticCode
  | StructuralHardeningDiagnosticCode;

export type StructuralDiagnosticSeverity = "error" | "warning";

export type StructuralEditDiagnostic = {
  code: StructuralDiagnosticCode;
  severity: StructuralDiagnosticSeverity;
  message: string;
  entityIds?: readonly string[];
};

export function structuralDiagnostic(
  code: StructuralDiagnosticCode,
  severity: StructuralDiagnosticSeverity,
  message: string,
  entityIds?: readonly string[]
): StructuralEditDiagnostic {
  return Object.freeze({
    code,
    severity,
    message,
    ...(entityIds ? { entityIds: Object.freeze([...entityIds]) } : {}),
  });
}

export {
  TIMELINE_DIAGNOSTIC_CODES,
  timelineDiagnostic,
  type TimelineDiagnosticCode,
  type TimelineDiagnosticSeverity,
  type TimelineDiagnostic,
} from "./timelineDiagnostics";
