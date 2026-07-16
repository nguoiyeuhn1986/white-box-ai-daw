/**
 * Phase 3F.6 — Canonical structural measure range resolution (pure).
 */

import type { MeasureId } from "@/types/orchestralScore";
import {
  MEASURE_RANGE_DIAGNOSTIC_CODES,
} from "./measureRangeDiagnostics";
import {
  structuralDiagnostic,
  type StructuralEditDiagnostic,
} from "./diagnostics";
import { findTopologyMeasure } from "./measureTopology";
import type {
  MeasureTopologySnapshot,
  StructuralMeasureRange,
} from "./types";

export type ResolvedStructuralMeasureRange = {
  startMeasureId: MeasureId;
  endMeasureId: MeasureId;
  startOrder: number;
  endOrder: number;
  /** Inclusive ordered measure IDs from start through end. */
  measureIds: readonly MeasureId[];
  count: number;
};

export type ResolveStructuralMeasureRangeResult =
  | {
      ok: true;
      range: ResolvedStructuralMeasureRange;
      diagnostics: readonly StructuralEditDiagnostic[];
    }
  | {
      ok: false;
      range: null;
      diagnostics: readonly StructuralEditDiagnostic[];
    };

function isValidId(id: unknown): id is string {
  return typeof id === "string" && id.length > 0 && id.trim() === id;
}

/**
 * Resolve an inclusive contiguous ordered measure range against topology.
 * Rejects inverted, non-contiguous, or missing endpoints.
 */
export function resolveStructuralMeasureRange(
  range: StructuralMeasureRange,
  topology: MeasureTopologySnapshot
): ResolveStructuralMeasureRangeResult {
  const diagnostics: StructuralEditDiagnostic[] = [];

  if (!isValidId(range.startMeasureId) || !isValidId(range.endMeasureId)) {
    diagnostics.push(
      structuralDiagnostic(
        MEASURE_RANGE_DIAGNOSTIC_CODES.MEASURE_RANGE_INVALID,
        "error",
        "Structural measure range requires non-empty opaque MeasureIds"
      )
    );
    return { ok: false, range: null, diagnostics };
  }

  const start = findTopologyMeasure(topology, range.startMeasureId);
  const end = findTopologyMeasure(topology, range.endMeasureId);

  if (!start) {
    diagnostics.push(
      structuralDiagnostic(
        MEASURE_RANGE_DIAGNOSTIC_CODES.MEASURE_RANGE_NOT_FOUND,
        "error",
        `Range start measure "${range.startMeasureId}" not found`,
        [String(range.startMeasureId)]
      )
    );
  }
  if (!end) {
    diagnostics.push(
      structuralDiagnostic(
        MEASURE_RANGE_DIAGNOSTIC_CODES.MEASURE_RANGE_NOT_FOUND,
        "error",
        `Range end measure "${range.endMeasureId}" not found`,
        [String(range.endMeasureId)]
      )
    );
  }
  if (!start || !end) {
    return { ok: false, range: null, diagnostics };
  }

  if (start.order > end.order) {
    diagnostics.push(
      structuralDiagnostic(
        MEASURE_RANGE_DIAGNOSTIC_CODES.MEASURE_RANGE_NOT_ORDERED,
        "error",
        `Range start order ${start.order} is after end order ${end.order}`,
        [String(range.startMeasureId), String(range.endMeasureId)]
      )
    );
    return { ok: false, range: null, diagnostics };
  }

  const sorted = [...topology.measures].sort((a, b) => a.order - b.order);
  const slice = sorted.filter(
    (m) => m.order >= start.order && m.order <= end.order
  );

  // Contiguity: every order between start and end must exist with no gaps.
  const expectedCount = end.order - start.order + 1;
  if (slice.length !== expectedCount) {
    diagnostics.push(
      structuralDiagnostic(
        MEASURE_RANGE_DIAGNOSTIC_CODES.MEASURE_RANGE_NOT_CONTIGUOUS,
        "error",
        `Measure range is not contiguous (expected ${expectedCount} measures, found ${slice.length})`,
        slice.map((m) => String(m.measureId))
      )
    );
    return { ok: false, range: null, diagnostics };
  }

  for (let i = 0; i < slice.length; i += 1) {
    const expectedOrder = start.order + i;
    if (slice[i]!.order !== expectedOrder) {
      diagnostics.push(
        structuralDiagnostic(
          MEASURE_RANGE_DIAGNOSTIC_CODES.MEASURE_RANGE_NOT_CONTIGUOUS,
          "error",
          `Measure range has order gap at ${expectedOrder}`,
          [String(slice[i]!.measureId)]
        )
      );
      return { ok: false, range: null, diagnostics };
    }
  }

  const measureIds = slice.map((m) => m.measureId);
  return {
    ok: true,
    range: Object.freeze({
      startMeasureId: range.startMeasureId,
      endMeasureId: range.endMeasureId,
      startOrder: start.order,
      endOrder: end.order,
      measureIds: Object.freeze([...measureIds]),
      count: measureIds.length,
    }),
    diagnostics,
  };
}
