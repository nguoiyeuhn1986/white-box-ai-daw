/**
 * Phase 3F.1 — Structural ChangeSet composition over EditChangeSet.
 * Does not break existing note-edit commands (structuralChange remains false there).
 */

import {
  dedupeSortIds,
  normalizeEditChangeSet,
  type EditChangeSet,
} from "@/lib/editing/commandBus";
import type {
  InstrumentId,
  MeasureId,
  StaffId,
} from "@/types/orchestralScore";
import type { StructuralEditChangeSet, StructuralEditPlan } from "./types";

export type StructuralEditChangeSetInput = {
  createdMeasureIds?: readonly MeasureId[];
  removedMeasureIds?: readonly MeasureId[];
  reorderedMeasureIds?: readonly MeasureId[];
  affectedMeasureRange?: readonly MeasureId[];
  instrumentIds?: readonly InstrumentId[];
  staffIds?: readonly StaffId[];
  relationIds?: readonly string[];
  engravingMarkIds?: readonly string[];
  timelineTopologyChanged?: boolean;
  meterTopologyChanged?: boolean;
  relationSpanRemapRequired?: boolean;
  systemTopologyInvalidationRequired?: boolean;
};

/**
 * Normalize a structural change description.
 * Always sets `structuralChange: true`.
 */
export function normalizeStructuralEditChangeSet(
  input: StructuralEditChangeSetInput = {}
): StructuralEditChangeSet {
  const createdMeasureIds = dedupeSortIds(input.createdMeasureIds ?? []);
  const removedMeasureIds = dedupeSortIds(input.removedMeasureIds ?? []);
  const reorderedMeasureIds = dedupeSortIds(input.reorderedMeasureIds ?? []);
  const affectedMeasureRange = dedupeSortIds(
    input.affectedMeasureRange ?? [
      ...createdMeasureIds,
      ...removedMeasureIds,
      ...reorderedMeasureIds,
    ]
  );

  return Object.freeze({
    noteIds: Object.freeze([]) as readonly never[],
    instrumentIds: dedupeSortIds(input.instrumentIds ?? []),
    staffIds: dedupeSortIds(input.staffIds ?? []),
    measureIds: affectedMeasureRange,
    relationIds: dedupeSortIds(input.relationIds ?? []),
    engravingMarkIds: dedupeSortIds(input.engravingMarkIds ?? []),
    structuralChange: true as const,
    createdMeasureIds,
    removedMeasureIds,
    reorderedMeasureIds,
    affectedMeasureRange,
    timelineTopologyChanged: input.timelineTopologyChanged !== false,
    meterTopologyChanged: input.meterTopologyChanged === true,
    relationSpanRemapRequired: input.relationSpanRemapRequired === true,
    systemTopologyInvalidationRequired:
      input.systemTopologyInvalidationRequired !== false,
  });
}

/**
 * Project structural ChangeSet into the shared EditChangeSet shape.
 */
export function toEditChangeSet(
  structural: StructuralEditChangeSet
): EditChangeSet {
  return normalizeEditChangeSet({
    noteIds: [],
    instrumentIds: structural.instrumentIds,
    staffIds: structural.staffIds,
    measureIds: structural.measureIds,
    relationIds: structural.relationIds,
    engravingMarkIds: structural.engravingMarkIds,
    structuralChange: true,
  });
}

/**
 * Derive a structural ChangeSet preview from a normalized plan.
 */
export function structuralChangeSetFromPlan(
  plan: StructuralEditPlan,
  options?: {
    meterTopologyChanged?: boolean;
    relationSpanRemapRequired?: boolean;
  }
): StructuralEditChangeSet {
  return normalizeStructuralEditChangeSet({
    createdMeasureIds: plan.createdMeasureIds,
    removedMeasureIds: plan.removedMeasureIds,
    reorderedMeasureIds: plan.affectedMeasureIds,
    affectedMeasureRange: [
      ...plan.affectedMeasureIds,
      ...plan.createdMeasureIds,
      ...plan.removedMeasureIds,
    ],
    timelineTopologyChanged: true,
    meterTopologyChanged: options?.meterTopologyChanged === true,
    relationSpanRemapRequired:
      options?.relationSpanRemapRequired === true ||
      plan.timelineRemap.length > 0,
    systemTopologyInvalidationRequired: true,
  });
}
