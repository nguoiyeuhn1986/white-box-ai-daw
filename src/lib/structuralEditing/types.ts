/**
 * Phase 3F.1 — Canonical structural editing contracts.
 *
 * Model / planning only. No measure insert/delete/split/join execution.
 * No UI store, React, DOM, VexFlow, or cache imports.
 */

import type { MeasureId } from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import type { StructuralEditDiagnostic } from "./diagnostics";

export type StructuralEditKind =
  | "insertMeasure"
  | "deleteMeasure"
  | "splitMeasure"
  | "joinMeasures"
  | "insertMeasureRange"
  | "deleteMeasureRange";

/**
 * How a new or affected measure obtains its duration.
 * `inherit` = copy effective meter of the reference neighbor.
 * `meter` = explicit time signature.
 * `explicit` = Rational whole-note duration (pickup / irregular).
 */
export type MeasureDurationSpec =
  | {
      type: "inherit";
    }
  | {
      type: "meter";
      numerator: number;
      denominator: number;
    }
  | {
      type: "explicit";
      duration: Rational;
      pickup: boolean;
    };

export type StructuralMeasureTarget = {
  measureId: MeasureId;
};

/**
 * Contiguous inclusive measure range by opaque MeasureId.
 * Must be resolved against live topology before mutation.
 */
export type StructuralMeasureRange = {
  startMeasureId: MeasureId;
  endMeasureId: MeasureId;
};

export type StructuralInsertionPoint =
  | {
      position: "before" | "after";
      measureId: MeasureId;
    }
  | {
      position: "start" | "end";
    };

export type StructuralTimelineRemapAction =
  | "preserve"
  | "move"
  | "remove"
  | "split"
  | "truncate"
  | "reject";

export type StructuralTimelineRemapEntry = {
  entityType: string;
  entityId: string;
  sourceMeasureId: MeasureId;
  sourcePosition: Rational;
  destinationMeasureId?: MeasureId;
  destinationPosition?: Rational;
  action: StructuralTimelineRemapAction;
};

/**
 * Pure planning result for a structural edit.
 * Never applied by Phase 3F.1 — execution is Phase 3F.2+.
 */
export type StructuralEditPlan = {
  kind: StructuralEditKind;
  affectedMeasureIds: readonly MeasureId[];
  createdMeasureIds: readonly MeasureId[];
  removedMeasureIds: readonly MeasureId[];
  /**
   * Source measure ID → destination ID, or `null` when removed.
   * Keys/values use opaque MeasureId strings.
   */
  measureIdMap: Readonly<Record<string, MeasureId | null>>;
  timelineRemap: readonly StructuralTimelineRemapEntry[];
  structuralChange: true;
  diagnostics: readonly StructuralEditDiagnostic[];
};

/** Ordered topology view — order is sequence, never identity. */
export type MeasureTopologyEntry = {
  measureId: MeasureId;
  order: number;
  implicit: boolean;
  timeSignature?: { numerator: number; denominator: number };
};

export type MeasureTopologySnapshot = {
  measures: readonly MeasureTopologyEntry[];
  retiredMeasureIds: readonly MeasureId[];
};

/**
 * Structural ChangeSet composition over EditChangeSet.
 * Sets `structuralChange: true` and describes topology impact.
 */
export type StructuralEditChangeSet = {
  /** Base EditChangeSet fields (measureIds = affected range). */
  noteIds: readonly never[];
  instrumentIds: readonly import("@/types/orchestralScore").InstrumentId[];
  staffIds: readonly import("@/types/orchestralScore").StaffId[];
  measureIds: readonly MeasureId[];
  relationIds: readonly string[];
  engravingMarkIds: readonly string[];
  structuralChange: true;
  createdMeasureIds: readonly MeasureId[];
  removedMeasureIds: readonly MeasureId[];
  reorderedMeasureIds: readonly MeasureId[];
  affectedMeasureRange: readonly MeasureId[];
  timelineTopologyChanged: boolean;
  meterTopologyChanged: boolean;
  relationSpanRemapRequired: boolean;
  systemTopologyInvalidationRequired: boolean;
};
