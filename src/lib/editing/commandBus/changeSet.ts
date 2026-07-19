/**
 * Phase 3A.3 — Canonical empty change set, normalize, and merge helpers.
 *
 * Pure only — no rendering or cache side effects.
 */

import type {
  InstrumentId,
  MeasureId,
  NoteId,
  StaffId,
} from "@/types/orchestralScore";
import type { EditChangeSet } from "./types";

const EMPTY_IDS = Object.freeze([]) as readonly never[];

/** Shared immutable empty change set — reuse; do not allocate per noop/reject. */
export const EMPTY_EDIT_CHANGE_SET: EditChangeSet = Object.freeze({
  noteIds: EMPTY_IDS as readonly NoteId[],
  instrumentIds: EMPTY_IDS as readonly InstrumentId[],
  staffIds: EMPTY_IDS as readonly StaffId[],
  measureIds: EMPTY_IDS as readonly MeasureId[],
  relationIds: EMPTY_IDS as readonly string[],
  engravingMarkIds: EMPTY_IDS as readonly string[],
  structuralChange: false,
});

export type EditChangeSetInput = {
  noteIds?: readonly NoteId[];
  instrumentIds?: readonly InstrumentId[];
  staffIds?: readonly StaffId[];
  measureIds?: readonly MeasureId[];
  relationIds?: readonly string[];
  engravingMarkIds?: readonly string[];
  structuralChange?: boolean;
  orchestralSemantics?: EditChangeSet["orchestralSemantics"];
};

function isValidId(id: unknown): id is string {
  return typeof id === "string" && id.length > 0 && id.trim() === id;
}

function hasOrchestralSemanticsFlags(
  flags: EditChangeSet["orchestralSemantics"] | undefined
): boolean {
  if (!flags) return false;
  return (
    flags.pitchSpellingOrKeyChanged ||
    flags.staffLabelsChanged ||
    flags.partProjectionChanged ||
    flags.cueProjectionChanged ||
    flags.condensingEligibilityChanged ||
    flags.percussionGlyphMappingChanged ||
    flags.scoreGeometryChanged ||
    flags.effectiveTranspositionChanged ||
    flags.instrumentChangeTimelineChanged ||
    flags.sectionDivisiSpansChanged
  );
}

function mergeOrchestralSemantics(
  sets: readonly (EditChangeSet | EditChangeSetInput)[]
): EditChangeSet["orchestralSemantics"] | undefined {
  const any = sets.some((s) => hasOrchestralSemanticsFlags(s.orchestralSemantics));
  if (!any) return undefined;
  const merged = {
    pitchSpellingOrKeyChanged: false,
    staffLabelsChanged: false,
    partProjectionChanged: false,
    cueProjectionChanged: false,
    condensingEligibilityChanged: false,
    percussionGlyphMappingChanged: false,
    scoreGeometryChanged: false,
    effectiveTranspositionChanged: false,
    instrumentChangeTimelineChanged: false,
    sectionDivisiSpansChanged: false,
  };
  for (const s of sets) {
    const f = s.orchestralSemantics;
    if (!f) continue;
    merged.pitchSpellingOrKeyChanged ||= f.pitchSpellingOrKeyChanged;
    merged.staffLabelsChanged ||= f.staffLabelsChanged;
    merged.partProjectionChanged ||= f.partProjectionChanged;
    merged.cueProjectionChanged ||= f.cueProjectionChanged;
    merged.condensingEligibilityChanged ||= f.condensingEligibilityChanged;
    merged.percussionGlyphMappingChanged ||= f.percussionGlyphMappingChanged;
    merged.scoreGeometryChanged ||= f.scoreGeometryChanged;
    merged.effectiveTranspositionChanged ||= f.effectiveTranspositionChanged;
    merged.instrumentChangeTimelineChanged ||=
      f.instrumentChangeTimelineChanged;
    merged.sectionDivisiSpansChanged ||= f.sectionDivisiSpansChanged;
  }
  return Object.freeze(merged);
}

/**
 * Deduplicate, drop invalid/empty IDs, and sort deterministically.
 */
export function dedupeSortIds<T extends string>(
  ids: readonly T[]
): readonly T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const id of ids) {
    if (!isValidId(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return Object.freeze(out) as readonly T[];
}

/**
 * Normalize a change set: valid IDs only, deduped, sorted, empty → canonical.
 */
export function normalizeEditChangeSet(
  input: EditChangeSet | EditChangeSetInput = {}
): EditChangeSet {
  const noteIds = dedupeSortIds((input.noteIds ?? []) as readonly NoteId[]);
  const instrumentIds = dedupeSortIds(
    (input.instrumentIds ?? []) as readonly InstrumentId[]
  );
  const staffIds = dedupeSortIds((input.staffIds ?? []) as readonly StaffId[]);
  const measureIds = dedupeSortIds(
    (input.measureIds ?? []) as readonly MeasureId[]
  );
  const relationIds = dedupeSortIds(input.relationIds ?? []);
  const engravingMarkIds = dedupeSortIds(input.engravingMarkIds ?? []);
  const structuralChange = input.structuralChange === true;
  const orchestralSemantics = hasOrchestralSemanticsFlags(
    input.orchestralSemantics
  )
    ? Object.freeze({ ...input.orchestralSemantics! })
    : undefined;

  if (
    noteIds.length === 0 &&
    instrumentIds.length === 0 &&
    staffIds.length === 0 &&
    measureIds.length === 0 &&
    relationIds.length === 0 &&
    engravingMarkIds.length === 0 &&
    !structuralChange &&
    !orchestralSemantics
  ) {
    return EMPTY_EDIT_CHANGE_SET;
  }

  return Object.freeze({
    noteIds,
    instrumentIds,
    staffIds,
    measureIds,
    relationIds,
    engravingMarkIds,
    structuralChange,
    ...(orchestralSemantics ? { orchestralSemantics } : {}),
  });
}

/**
 * Merge change sets with ID dedupe, deterministic ordering, and OR structural.
 */
export function mergeEditChangeSets(
  ...sets: readonly (EditChangeSet | EditChangeSetInput)[]
): EditChangeSet {
  if (sets.length === 0) return EMPTY_EDIT_CHANGE_SET;
  return normalizeEditChangeSet({
    noteIds: sets.flatMap((s) => s.noteIds ?? []) as NoteId[],
    instrumentIds: sets.flatMap((s) => s.instrumentIds ?? []) as InstrumentId[],
    staffIds: sets.flatMap((s) => s.staffIds ?? []) as StaffId[],
    measureIds: sets.flatMap((s) => s.measureIds ?? []) as MeasureId[],
    relationIds: sets.flatMap((s) => s.relationIds ?? []),
    engravingMarkIds: sets.flatMap((s) => s.engravingMarkIds ?? []),
    structuralChange: sets.some((s) => s.structuralChange === true),
    orchestralSemantics: mergeOrchestralSemantics(sets),
  });
}

/**
 * Build a change set. Prefers the canonical empty instance when empty.
 * Does not sort/dedupe — use normalizeEditChangeSet / mergeEditChangeSets
 * when those guarantees are required.
 */
export function createEditChangeSet(
  input: EditChangeSetInput = {}
): EditChangeSet {
  const noteIds = input.noteIds ?? EMPTY_EDIT_CHANGE_SET.noteIds;
  const instrumentIds = input.instrumentIds ?? EMPTY_EDIT_CHANGE_SET.instrumentIds;
  const staffIds = input.staffIds ?? EMPTY_EDIT_CHANGE_SET.staffIds;
  const measureIds = input.measureIds ?? EMPTY_EDIT_CHANGE_SET.measureIds;
  const relationIds = input.relationIds ?? EMPTY_EDIT_CHANGE_SET.relationIds;
  const engravingMarkIds =
    input.engravingMarkIds ?? EMPTY_EDIT_CHANGE_SET.engravingMarkIds;
  const structuralChange = input.structuralChange ?? false;

  if (
    noteIds === EMPTY_EDIT_CHANGE_SET.noteIds &&
    instrumentIds === EMPTY_EDIT_CHANGE_SET.instrumentIds &&
    staffIds === EMPTY_EDIT_CHANGE_SET.staffIds &&
    measureIds === EMPTY_EDIT_CHANGE_SET.measureIds &&
    relationIds === EMPTY_EDIT_CHANGE_SET.relationIds &&
    engravingMarkIds === EMPTY_EDIT_CHANGE_SET.engravingMarkIds &&
    structuralChange === false
  ) {
    return EMPTY_EDIT_CHANGE_SET;
  }

  // Empty arrays that are not the shared sentinel still normalize to empty.
  if (
    noteIds.length === 0 &&
    instrumentIds.length === 0 &&
    staffIds.length === 0 &&
    measureIds.length === 0 &&
    relationIds.length === 0 &&
    engravingMarkIds.length === 0 &&
    structuralChange === false
  ) {
    return EMPTY_EDIT_CHANGE_SET;
  }

  return Object.freeze({
    noteIds: Object.freeze([...noteIds]) as readonly NoteId[],
    instrumentIds: Object.freeze([...instrumentIds]) as readonly InstrumentId[],
    staffIds: Object.freeze([...staffIds]) as readonly StaffId[],
    measureIds: Object.freeze([...measureIds]) as readonly MeasureId[],
    relationIds: Object.freeze([...relationIds]) as readonly string[],
    engravingMarkIds: Object.freeze([...engravingMarkIds]) as readonly string[],
    structuralChange,
  });
}
