/**
 * Phase 3A.6 — Pure invalidation plan derived from EditChangeSet.
 *
 * No cache, React, or VexFlow side effects.
 */

import type {
  InstrumentId,
  MeasureId,
  StaffId,
  SystemId,
} from "@/types/orchestralScore";
import { EMPTY_EDIT_CHANGE_SET } from "./changeSet";
import type { EditChangeSet } from "./types";

export type EditInvalidationPlan = {
  affectedInstrumentIds: readonly InstrumentId[];
  affectedStaffIds: readonly StaffId[];
  affectedMeasureIds: readonly MeasureId[];
  affectedSystemIds: readonly SystemId[];
  invalidateTopology: boolean;
  invalidateAllSystems: boolean;
};

export const EMPTY_EDIT_INVALIDATION_PLAN: EditInvalidationPlan = Object.freeze({
  affectedInstrumentIds: Object.freeze([]) as readonly InstrumentId[],
  affectedStaffIds: Object.freeze([]) as readonly StaffId[],
  affectedMeasureIds: Object.freeze([]) as readonly MeasureId[],
  affectedSystemIds: Object.freeze([]) as readonly SystemId[],
  invalidateTopology: false,
  invalidateAllSystems: false,
});

export type EditRelationSpanMapping = {
  measureIds?: readonly MeasureId[];
  systemIds?: readonly SystemId[];
};

/**
 * Mapping used to translate ChangeSet entity IDs into system fragments.
 * When unreliable or incomplete, derivation falls back conservatively.
 */
export type EditSystemMapping = {
  /** When false/undefined, missing lookups force invalidateAllSystems. */
  reliable?: boolean;
  systemsByMeasureId?: Readonly<Record<string, readonly SystemId[]>>;
  measureByNoteId?: Readonly<Record<string, MeasureId>>;
  systemsByStaffId?: Readonly<Record<string, readonly SystemId[]>>;
  systemsByInstrumentId?: Readonly<Record<string, readonly SystemId[]>>;
  relationSpans?: Readonly<Record<string, EditRelationSpanMapping>>;
  /** All known system ids — used for conservative full invalidation. */
  allSystemIds?: readonly SystemId[];
};

export type DeriveEditInvalidationPlanInput = {
  previousState?: unknown;
  nextState?: unknown;
  changeSet: EditChangeSet;
  systemMapping?: EditSystemMapping;
};

function isEmptyChangeSet(changeSet: EditChangeSet): boolean {
  const semantics = changeSet.orchestralSemantics;
  const hasSemantics =
    semantics &&
    (semantics.pitchSpellingOrKeyChanged ||
      semantics.staffLabelsChanged ||
      semantics.partProjectionChanged ||
      semantics.cueProjectionChanged ||
      semantics.condensingEligibilityChanged ||
      semantics.percussionGlyphMappingChanged ||
      semantics.scoreGeometryChanged ||
      semantics.effectiveTranspositionChanged ||
      semantics.instrumentChangeTimelineChanged ||
      semantics.sectionDivisiSpansChanged);
  return (
    changeSet === EMPTY_EDIT_CHANGE_SET ||
    (!changeSet.structuralChange &&
      !hasSemantics &&
      changeSet.noteIds.length === 0 &&
      changeSet.instrumentIds.length === 0 &&
      changeSet.staffIds.length === 0 &&
      changeSet.measureIds.length === 0 &&
      changeSet.relationIds.length === 0 &&
      changeSet.engravingMarkIds.length === 0)
  );
}

function dedupeSort<T extends string>(ids: readonly T[]): readonly T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const id of ids) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return Object.freeze(out) as readonly T[];
}

function pushAll<T>(target: T[], values: readonly T[] | undefined): void {
  if (!values) return;
  for (const v of values) target.push(v);
}

/**
 * Derive a deterministic invalidation plan from a semantic ChangeSet.
 *
 * Prefer precise system IDs when mapping is reliable; otherwise fall back
 * conservatively (invalidateAllSystems / topology).
 */
export function deriveEditInvalidationPlan(
  input: DeriveEditInvalidationPlanInput
): EditInvalidationPlan {
  const { changeSet, systemMapping } = input;

  if (isEmptyChangeSet(changeSet)) {
    return EMPTY_EDIT_INVALIDATION_PLAN;
  }

  const reliable = systemMapping?.reliable === true;
  const instruments = [...changeSet.instrumentIds];
  const staffs = [...changeSet.staffIds];
  const measures = [...changeSet.measureIds] as MeasureId[];
  const systems: SystemId[] = [];
  let mappingMiss = false;

  for (const noteId of changeSet.noteIds) {
    const measureId = systemMapping?.measureByNoteId?.[String(noteId)];
    if (!measureId) {
      mappingMiss = true;
      continue;
    }
    measures.push(measureId);
    const sys = systemMapping?.systemsByMeasureId?.[String(measureId)];
    if (!sys || sys.length === 0) {
      mappingMiss = true;
    } else {
      pushAll(systems, sys);
    }
  }

  for (const staffId of changeSet.staffIds) {
    const sys = systemMapping?.systemsByStaffId?.[String(staffId)];
    if (!sys || sys.length === 0) {
      mappingMiss = true;
    } else {
      pushAll(systems, sys);
    }
  }

  for (const instrumentId of changeSet.instrumentIds) {
    const sys = systemMapping?.systemsByInstrumentId?.[String(instrumentId)];
    if (!sys || sys.length === 0) {
      mappingMiss = true;
    } else {
      pushAll(systems, sys);
    }
  }

  for (const measureId of changeSet.measureIds) {
    const sys = systemMapping?.systemsByMeasureId?.[String(measureId)];
    if (!sys || sys.length === 0) {
      mappingMiss = true;
    } else {
      pushAll(systems, sys);
    }
  }

  for (const relationId of changeSet.relationIds) {
    const span = systemMapping?.relationSpans?.[String(relationId)];
    if (!span) {
      mappingMiss = true;
      continue;
    }
    if (span.measureIds) {
      pushAll(measures, span.measureIds);
      for (const measureId of span.measureIds) {
        const sys = systemMapping?.systemsByMeasureId?.[String(measureId)];
        pushAll(systems, sys);
      }
    }
    if (span.systemIds && span.systemIds.length > 0) {
      pushAll(systems, span.systemIds);
    } else if (!span.measureIds || span.measureIds.length === 0) {
      mappingMiss = true;
    }
  }

  // Engraving marks without explicit measure mapping: treat as uncertain.
  if (changeSet.engravingMarkIds.length > 0 && !changeSet.measureIds.length) {
    // Marks may still be covered via noteIds; if neither notes nor measures,
    // fall back when mapping is required for precision.
    if (changeSet.noteIds.length === 0) {
      mappingMiss = true;
    }
  }

  const invalidateTopology = changeSet.structuralChange === true;
  // Prefer precise systems when mapping is complete; otherwise fall back
  // conservatively whenever any required lookup is uncertain.
  const invalidateAllSystems = invalidateTopology || mappingMiss || !reliable;

  if (invalidateAllSystems) {
    const all = systemMapping?.allSystemIds ?? [];
    return Object.freeze({
      affectedInstrumentIds: dedupeSort(instruments),
      affectedStaffIds: dedupeSort(staffs),
      affectedMeasureIds: dedupeSort(measures),
      affectedSystemIds: dedupeSort(all.length > 0 ? all : systems),
      invalidateTopology,
      invalidateAllSystems: true,
    });
  }

  return Object.freeze({
    affectedInstrumentIds: dedupeSort(instruments),
    affectedStaffIds: dedupeSort(staffs),
    affectedMeasureIds: dedupeSort(measures),
    affectedSystemIds: dedupeSort(systems),
    invalidateTopology,
    invalidateAllSystems: false,
  });
}
