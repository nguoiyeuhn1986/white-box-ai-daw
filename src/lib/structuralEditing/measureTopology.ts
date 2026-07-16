/**
 * Phase 3F.1 — Measure topology validation (pure).
 * Order is sequence metadata; MeasureId is opaque identity.
 */

import type { MeasureId } from "@/types/orchestralScore";
import {
  STRUCTURAL_DIAGNOSTIC_CODES,
  structuralDiagnostic,
  type StructuralEditDiagnostic,
} from "./diagnostics";
import type {
  MeasureTopologyEntry,
  MeasureTopologySnapshot,
  StructuralInsertionPoint,
  StructuralMeasureTarget,
} from "./types";

export type ValidateMeasureTopologyResult = {
  ok: boolean;
  diagnostics: StructuralEditDiagnostic[];
};

function isValidId(id: unknown): id is string {
  return typeof id === "string" && id.length > 0 && id.trim() === id;
}

/**
 * Validate unique opaque IDs, non-negative unique orders, and retired-set hygiene.
 */
export function validateMeasureTopology(
  topology: MeasureTopologySnapshot
): ValidateMeasureTopologyResult {
  const diagnostics: StructuralEditDiagnostic[] = [];
  const seenIds = new Set<string>();
  const seenOrders = new Set<number>();

  for (const measure of topology.measures) {
    if (!isValidId(measure.measureId)) {
      diagnostics.push(
        structuralDiagnostic(
          STRUCTURAL_DIAGNOSTIC_CODES.STRUCTURAL_MEASURE_ORDER_INVALID,
          "error",
          "Measure identity must be a non-empty opaque MeasureId"
        )
      );
      continue;
    }
    const idKey = String(measure.measureId);
    if (seenIds.has(idKey)) {
      diagnostics.push(
        structuralDiagnostic(
          STRUCTURAL_DIAGNOSTIC_CODES.STRUCTURAL_MEASURE_ID_DUPLICATE,
          "error",
          `Duplicate measure ID "${idKey}"`,
          [idKey]
        )
      );
    }
    seenIds.add(idKey);

    if (
      typeof measure.order !== "number" ||
      !Number.isInteger(measure.order) ||
      measure.order < 0
    ) {
      diagnostics.push(
        structuralDiagnostic(
          STRUCTURAL_DIAGNOSTIC_CODES.STRUCTURAL_MEASURE_ORDER_INVALID,
          "error",
          `Measure "${idKey}" has invalid order ${String(measure.order)}`,
          [idKey]
        )
      );
    } else if (seenOrders.has(measure.order)) {
      diagnostics.push(
        structuralDiagnostic(
          STRUCTURAL_DIAGNOSTIC_CODES.STRUCTURAL_MEASURE_ORDER_INVALID,
          "error",
          `Duplicate measure order ${measure.order}`,
          [idKey]
        )
      );
    } else {
      seenOrders.add(measure.order);
    }
  }

  for (const retired of topology.retiredMeasureIds) {
    if (!isValidId(retired)) {
      diagnostics.push(
        structuralDiagnostic(
          STRUCTURAL_DIAGNOSTIC_CODES.STRUCTURAL_MEASURE_ORDER_INVALID,
          "error",
          "Retired measure ID must be a non-empty opaque MeasureId"
        )
      );
      continue;
    }
    if (seenIds.has(String(retired))) {
      diagnostics.push(
        structuralDiagnostic(
          STRUCTURAL_DIAGNOSTIC_CODES.STRUCTURAL_MEASURE_ID_DUPLICATE,
          "error",
          `Retired measure "${retired}" is still live in topology`,
          [String(retired)]
        )
      );
    }
  }

  const hasError = diagnostics.some((d) => d.severity === "error");
  return { ok: !hasError, diagnostics };
}

/**
 * Build a topology snapshot from ordered entries (does not mutate input).
 */
export function snapshotMeasureTopology(
  measures: readonly MeasureTopologyEntry[],
  retiredMeasureIds: readonly MeasureId[] = []
): MeasureTopologySnapshot {
  return Object.freeze({
    measures: Object.freeze(measures.map((m) => Object.freeze({ ...m }))),
    retiredMeasureIds: Object.freeze([...retiredMeasureIds]),
  });
}

export function findTopologyMeasure(
  topology: MeasureTopologySnapshot,
  measureId: MeasureId
): MeasureTopologyEntry | undefined {
  return topology.measures.find(
    (m) => String(m.measureId) === String(measureId)
  );
}

export type ValidateStructuralTargetResult = {
  ok: boolean;
  diagnostics: StructuralEditDiagnostic[];
};

export function validateStructuralMeasureTarget(
  target: StructuralMeasureTarget,
  topology: MeasureTopologySnapshot
): ValidateStructuralTargetResult {
  const diagnostics: StructuralEditDiagnostic[] = [];
  if (!isValidId(target.measureId)) {
    diagnostics.push(
      structuralDiagnostic(
        STRUCTURAL_DIAGNOSTIC_CODES.STRUCTURAL_MEASURE_NOT_FOUND,
        "error",
        "Structural measure target ID is invalid"
      )
    );
    return { ok: false, diagnostics };
  }
  if (!findTopologyMeasure(topology, target.measureId)) {
    diagnostics.push(
      structuralDiagnostic(
        STRUCTURAL_DIAGNOSTIC_CODES.STRUCTURAL_MEASURE_NOT_FOUND,
        "error",
        `Measure "${target.measureId}" not found in topology`,
        [String(target.measureId)]
      )
    );
    return { ok: false, diagnostics };
  }
  return { ok: true, diagnostics };
}

export function validateStructuralInsertionPoint(
  point: StructuralInsertionPoint,
  topology: MeasureTopologySnapshot
): ValidateStructuralTargetResult {
  const diagnostics: StructuralEditDiagnostic[] = [];

  if (point.position === "before" || point.position === "after") {
    if (!isValidId(point.measureId)) {
      diagnostics.push(
        structuralDiagnostic(
          STRUCTURAL_DIAGNOSTIC_CODES.STRUCTURAL_INSERTION_POINT_INVALID,
          "error",
          "Insertion point measure ID is invalid"
        )
      );
      return { ok: false, diagnostics };
    }

    if (!findTopologyMeasure(topology, point.measureId)) {
      diagnostics.push(
        structuralDiagnostic(
          STRUCTURAL_DIAGNOSTIC_CODES.STRUCTURAL_INSERTION_POINT_INVALID,
          "error",
          `Insertion point measure "${point.measureId}" not found`,
          [String(point.measureId)]
        )
      );
      return { ok: false, diagnostics };
    }

    return { ok: true, diagnostics };
  }

  if (point.position === "start" || point.position === "end") {
    return { ok: true, diagnostics };
  }

  diagnostics.push(
    structuralDiagnostic(
      STRUCTURAL_DIAGNOSTIC_CODES.STRUCTURAL_INSERTION_POINT_INVALID,
      "error",
      "Insertion position must be before, after, start, or end"
    )
  );
  return { ok: false, diagnostics };
}
