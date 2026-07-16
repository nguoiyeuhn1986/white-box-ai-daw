/**
 * Phase 3F.1 — Structural plan normalization and timeline remap validation.
 */

import {
  normalizeRational,
} from "@/lib/orchestralScore/position/rational";
import type { MeasureId } from "@/types/orchestralScore";
import { dedupeSortIds } from "@/lib/editing/commandBus/changeSet";
import {
  STRUCTURAL_DIAGNOSTIC_CODES,
  structuralDiagnostic,
  type StructuralEditDiagnostic,
} from "./diagnostics";
import type {
  StructuralEditKind,
  StructuralEditPlan,
  StructuralTimelineRemapEntry,
} from "./types";

const SUPPORTED_KINDS = new Set<StructuralEditKind>([
  "insertMeasure",
  "deleteMeasure",
  "splitMeasure",
  "joinMeasures",
  "insertMeasureRange",
  "deleteMeasureRange",
]);

const REMAP_ACTIONS = new Set([
  "preserve",
  "move",
  "remove",
  "split",
  "truncate",
  "reject",
]);

function isValidId(id: unknown): id is string {
  return typeof id === "string" && id.length > 0 && id.trim() === id;
}

export type NormalizeStructuralEditPlanResult = {
  ok: boolean;
  plan: StructuralEditPlan | null;
  diagnostics: StructuralEditDiagnostic[];
};

/**
 * Normalize a structural plan: sort/dedupe IDs, freeze map/remap, attach diagnostics.
 * Does not execute or mutate score state.
 */
export function normalizeStructuralEditPlan(
  input: Readonly<{
    kind: StructuralEditKind;
    affectedMeasureIds?: readonly MeasureId[];
    createdMeasureIds?: readonly MeasureId[];
    removedMeasureIds?: readonly MeasureId[];
    measureIdMap?: Readonly<Record<string, MeasureId | null>>;
    timelineRemap?: readonly StructuralTimelineRemapEntry[];
    diagnostics?: readonly StructuralEditDiagnostic[];
  }>
): NormalizeStructuralEditPlanResult {
  const diagnostics: StructuralEditDiagnostic[] = [
    ...(input.diagnostics ?? []),
  ];

  if (!SUPPORTED_KINDS.has(input.kind)) {
    diagnostics.push(
      structuralDiagnostic(
        STRUCTURAL_DIAGNOSTIC_CODES.STRUCTURAL_EDIT_UNSUPPORTED,
        "error",
        `Unsupported structural edit kind "${String(input.kind)}"`
      )
    );
    return { ok: false, plan: null, diagnostics };
  }

  const affectedMeasureIds = dedupeSortIds(input.affectedMeasureIds ?? []);
  const createdMeasureIds = dedupeSortIds(input.createdMeasureIds ?? []);
  const removedMeasureIds = dedupeSortIds(input.removedMeasureIds ?? []);

  const mapEntries = Object.entries(input.measureIdMap ?? {}).sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0
  );
  const measureIdMap: Record<string, MeasureId | null> = {};
  for (const [source, dest] of mapEntries) {
    if (!isValidId(source)) continue;
    if (dest !== null && !isValidId(dest)) {
      diagnostics.push(
        structuralDiagnostic(
          STRUCTURAL_DIAGNOSTIC_CODES.STRUCTURAL_REMAP_INCOMPLETE,
          "error",
          `Invalid destination measure ID for source "${source}"`,
          [source]
        )
      );
      continue;
    }
    measureIdMap[source] = dest;
  }

  const remapValidation = validateStructuralTimelineRemap(
    input.timelineRemap ?? []
  );
  diagnostics.push(...remapValidation.diagnostics);

  const hasError = diagnostics.some((d) => d.severity === "error");
  if (hasError) {
    return { ok: false, plan: null, diagnostics };
  }

  const plan: StructuralEditPlan = Object.freeze({
    kind: input.kind,
    affectedMeasureIds,
    createdMeasureIds,
    removedMeasureIds,
    measureIdMap: Object.freeze({ ...measureIdMap }),
    timelineRemap: Object.freeze(
      (input.timelineRemap ?? []).map((e) => Object.freeze({ ...e }))
    ),
    structuralChange: true as const,
    diagnostics: Object.freeze([...diagnostics]),
  });

  return { ok: true, plan, diagnostics };
}

/**
 * Deterministic empty structural plan shell (planning placeholder).
 */
export function createEmptyStructuralEditPlan(
  kind: StructuralEditKind
): StructuralEditPlan {
  const normalized = normalizeStructuralEditPlan({ kind });
  if (!normalized.plan) {
    throw new Error("Failed to create empty structural plan");
  }
  return normalized.plan;
}

export type ValidateStructuralTimelineRemapResult = {
  ok: boolean;
  diagnostics: StructuralEditDiagnostic[];
};

export function validateStructuralTimelineRemap(
  entries: readonly StructuralTimelineRemapEntry[]
): ValidateStructuralTimelineRemapResult {
  const diagnostics: StructuralEditDiagnostic[] = [];

  for (const entry of entries) {
    if (!entry.entityType || !isValidId(entry.entityId)) {
      diagnostics.push(
        structuralDiagnostic(
          STRUCTURAL_DIAGNOSTIC_CODES.STRUCTURAL_TIMELINE_REFERENCE_INVALID,
          "error",
          "Timeline remap entry requires entityType and entityId",
          entry.entityId ? [String(entry.entityId)] : undefined
        )
      );
      continue;
    }
    if (!isValidId(entry.sourceMeasureId)) {
      diagnostics.push(
        structuralDiagnostic(
          STRUCTURAL_DIAGNOSTIC_CODES.STRUCTURAL_TIMELINE_REFERENCE_INVALID,
          "error",
          `Remap entry "${entry.entityId}" has invalid sourceMeasureId`,
          [String(entry.entityId)]
        )
      );
    }
    try {
      normalizeRational(entry.sourcePosition);
    } catch {
      diagnostics.push(
        structuralDiagnostic(
          STRUCTURAL_DIAGNOSTIC_CODES.STRUCTURAL_TIMELINE_REFERENCE_INVALID,
          "error",
          `Remap entry "${entry.entityId}" has invalid sourcePosition`,
          [String(entry.entityId)]
        )
      );
    }
    if (!REMAP_ACTIONS.has(entry.action)) {
      diagnostics.push(
        structuralDiagnostic(
          STRUCTURAL_DIAGNOSTIC_CODES.STRUCTURAL_REMAP_INCOMPLETE,
          "error",
          `Remap entry "${entry.entityId}" has unsupported action`,
          [String(entry.entityId)]
        )
      );
    }
    if (
      (entry.action === "move" || entry.action === "preserve") &&
      entry.destinationMeasureId !== undefined &&
      !isValidId(entry.destinationMeasureId)
    ) {
      diagnostics.push(
        structuralDiagnostic(
          STRUCTURAL_DIAGNOSTIC_CODES.STRUCTURAL_REMAP_INCOMPLETE,
          "error",
          `Remap entry "${entry.entityId}" missing valid destinationMeasureId`,
          [String(entry.entityId)]
        )
      );
    }
    if (entry.destinationPosition !== undefined) {
      try {
        normalizeRational(entry.destinationPosition);
      } catch {
        diagnostics.push(
          structuralDiagnostic(
            STRUCTURAL_DIAGNOSTIC_CODES.STRUCTURAL_REMAP_INCOMPLETE,
            "error",
            `Remap entry "${entry.entityId}" has invalid destinationPosition`,
            [String(entry.entityId)]
          )
        );
      }
    }
  }

  return {
    ok: !diagnostics.some((d) => d.severity === "error"),
    diagnostics,
  };
}
