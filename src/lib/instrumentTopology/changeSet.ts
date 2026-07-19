/**
 * Phase 4.9 — Narrow orchestral-semantics ChangeSet + invalidation hints.
 * Extends TopologyChangeSet without inventing new domain features.
 */

import { dedupeSortIds } from "@/lib/editing/commandBus";
import type { InstrumentId, StaffId } from "@/types/orchestralScore";
import type { TopologyChangeSet } from "./types";

export type OrchestralSemanticsInvalidationFlags = {
  /** Pitch spelling / key-signature display context. */
  pitchSpellingOrKeyChanged: boolean;
  /** Staff / instrument label text. */
  staffLabelsChanged: boolean;
  /** Part definition / projection catalog. */
  partProjectionChanged: boolean;
  /** Cue directive / cue projection. */
  cueProjectionChanged: boolean;
  /** Condensing group / eligibility planning. */
  condensingEligibilityChanged: boolean;
  /** Percussion map / notehead / staff-line mapping. */
  percussionGlyphMappingChanged: boolean;
  /** Score geometry from staff/instrument mint/remove/reorder. */
  scoreGeometryChanged: boolean;
  /** Effective transposition / written↔concert policy. */
  effectiveTranspositionChanged: boolean;
  /** Instrument-change timeline. */
  instrumentChangeTimelineChanged: boolean;
  /** Section / divisi span semantics. */
  sectionDivisiSpansChanged: boolean;
};

export type TopologyChangeSetInput = {
  createdInstrumentIds?: readonly InstrumentId[];
  removedInstrumentIds?: readonly InstrumentId[];
  reorderedInstrumentIds?: readonly InstrumentId[];
  createdStaffIds?: readonly StaffId[];
  removedStaffIds?: readonly StaffId[];
  reorderedStaffIds?: readonly StaffId[];
  affectedFamilyIds?: readonly string[];
  /** Phase 4.9 entity buckets */
  affectedInstrumentChangeIds?: readonly string[];
  affectedDivisiStructureIds?: readonly string[];
  affectedCueDirectiveIds?: readonly string[];
  affectedPartDefinitionIds?: readonly string[];
  affectedCondensingGroupIds?: readonly string[];
  affectedPercussionMapIds?: readonly string[];
  affectedTranspositionPolicyInstrumentIds?: readonly string[];
  /** Narrow invalidation flags (optional; derived when omitted). */
  invalidation?: Partial<OrchestralSemanticsInvalidationFlags>;
};

const EMPTY_FLAGS: OrchestralSemanticsInvalidationFlags = Object.freeze({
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
});

function deriveFlags(
  input: TopologyChangeSetInput
): OrchestralSemanticsInvalidationFlags {
  const explicit = input.invalidation ?? {};
  const geometry =
    explicit.scoreGeometryChanged === true ||
    (input.createdInstrumentIds?.length ?? 0) > 0 ||
    (input.removedInstrumentIds?.length ?? 0) > 0 ||
    (input.reorderedInstrumentIds?.length ?? 0) > 0 ||
    (input.createdStaffIds?.length ?? 0) > 0 ||
    (input.removedStaffIds?.length ?? 0) > 0 ||
    (input.reorderedStaffIds?.length ?? 0) > 0;

  return Object.freeze({
    pitchSpellingOrKeyChanged: explicit.pitchSpellingOrKeyChanged === true,
    staffLabelsChanged:
      explicit.staffLabelsChanged === true ||
      (input.reorderedInstrumentIds?.length ?? 0) > 0,
    partProjectionChanged:
      explicit.partProjectionChanged === true ||
      (input.affectedPartDefinitionIds?.length ?? 0) > 0,
    cueProjectionChanged:
      explicit.cueProjectionChanged === true ||
      (input.affectedCueDirectiveIds?.length ?? 0) > 0,
    condensingEligibilityChanged:
      explicit.condensingEligibilityChanged === true ||
      (input.affectedCondensingGroupIds?.length ?? 0) > 0,
    percussionGlyphMappingChanged:
      explicit.percussionGlyphMappingChanged === true ||
      (input.affectedPercussionMapIds?.length ?? 0) > 0,
    scoreGeometryChanged: geometry,
    effectiveTranspositionChanged:
      explicit.effectiveTranspositionChanged === true ||
      (input.affectedTranspositionPolicyInstrumentIds?.length ?? 0) > 0,
    instrumentChangeTimelineChanged:
      explicit.instrumentChangeTimelineChanged === true ||
      (input.affectedInstrumentChangeIds?.length ?? 0) > 0,
    sectionDivisiSpansChanged:
      explicit.sectionDivisiSpansChanged === true ||
      (input.affectedDivisiStructureIds?.length ?? 0) > 0,
  });
}

export function createEmptyTopologyChangeSet(): TopologyChangeSet {
  return Object.freeze({
    createdInstrumentIds: Object.freeze([]) as readonly InstrumentId[],
    removedInstrumentIds: Object.freeze([]) as readonly InstrumentId[],
    reorderedInstrumentIds: Object.freeze([]) as readonly InstrumentId[],
    createdStaffIds: Object.freeze([]) as readonly StaffId[],
    removedStaffIds: Object.freeze([]) as readonly StaffId[],
    reorderedStaffIds: Object.freeze([]) as readonly StaffId[],
    affectedFamilyIds: Object.freeze([]) as readonly string[],
    affectedInstrumentChangeIds: Object.freeze([]) as readonly string[],
    affectedDivisiStructureIds: Object.freeze([]) as readonly string[],
    affectedCueDirectiveIds: Object.freeze([]) as readonly string[],
    affectedPartDefinitionIds: Object.freeze([]) as readonly string[],
    affectedCondensingGroupIds: Object.freeze([]) as readonly string[],
    affectedPercussionMapIds: Object.freeze([]) as readonly string[],
    affectedTranspositionPolicyInstrumentIds: Object.freeze(
      []
    ) as readonly string[],
    invalidation: EMPTY_FLAGS,
    topologyChanged: true as const,
  });
}

export function normalizeTopologyChangeSet(
  input: TopologyChangeSetInput = {}
): TopologyChangeSet {
  return Object.freeze({
    createdInstrumentIds: dedupeSortIds(input.createdInstrumentIds ?? []),
    removedInstrumentIds: dedupeSortIds(input.removedInstrumentIds ?? []),
    reorderedInstrumentIds: dedupeSortIds(input.reorderedInstrumentIds ?? []),
    createdStaffIds: dedupeSortIds(input.createdStaffIds ?? []),
    removedStaffIds: dedupeSortIds(input.removedStaffIds ?? []),
    reorderedStaffIds: dedupeSortIds(input.reorderedStaffIds ?? []),
    affectedFamilyIds: dedupeSortIds(input.affectedFamilyIds ?? []),
    affectedInstrumentChangeIds: dedupeSortIds(
      input.affectedInstrumentChangeIds ?? []
    ),
    affectedDivisiStructureIds: dedupeSortIds(
      input.affectedDivisiStructureIds ?? []
    ),
    affectedCueDirectiveIds: dedupeSortIds(
      input.affectedCueDirectiveIds ?? []
    ),
    affectedPartDefinitionIds: dedupeSortIds(
      input.affectedPartDefinitionIds ?? []
    ),
    affectedCondensingGroupIds: dedupeSortIds(
      input.affectedCondensingGroupIds ?? []
    ),
    affectedPercussionMapIds: dedupeSortIds(
      input.affectedPercussionMapIds ?? []
    ),
    affectedTranspositionPolicyInstrumentIds: dedupeSortIds(
      input.affectedTranspositionPolicyInstrumentIds ?? []
    ),
    invalidation: deriveFlags(input),
    topologyChanged: true as const,
  });
}

/** Selection-only / view-only — empty invalidation (no musical history). */
export function emptyOrchestralSemanticsInvalidation(): OrchestralSemanticsInvalidationFlags {
  return EMPTY_FLAGS;
}

export function hasOrchestralSemanticsInvalidation(
  flags: OrchestralSemanticsInvalidationFlags | undefined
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
