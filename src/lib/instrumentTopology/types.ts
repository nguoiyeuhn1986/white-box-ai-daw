/**
 * Phase 3H.1 — Canonical instrument / staff topology contracts.
 *
 * Model and pure planning only. No add/remove/reorder execution.
 * No React, Zustand, VexFlow, or cache access.
 */

import type {
  ClefType,
  InstrumentFamily,
  InstrumentId,
  StaffId,
} from "@/types/orchestralScore";

/** Branded registry template id — immutable catalog key (e.g. "piano"). */
export type CanonicalInstrumentId = string & {
  readonly __brand: "CanonicalInstrumentId";
};

export function asCanonicalInstrumentId(id: string): CanonicalInstrumentId {
  return id as CanonicalInstrumentId;
}

/**
 * Semantic score family for UI / ordering.
 * Alias of InstrumentFamily — never confuse with storageFamily.
 */
export type ScoreFamily = InstrumentFamily;

export const SCORE_FAMILIES: readonly ScoreFamily[] = Object.freeze([
  "strings",
  "woodwinds",
  "brass",
  "percussion",
  "keyboard",
  "choir",
  "other",
]);

/** Physical staff engraving type (topology layer). */
export type StaffType =
  | "pitched"
  | "grandStaff"
  | "percussion"
  | "tab"
  | "singleLine";

export type InstrumentTopologyRole =
  | "principal"
  | "section"
  | "auxiliary"
  | "solo";

export type StaffTopologyRole =
  | "primary"
  | "secondary"
  | "auxiliary"
  | "divisi"
  | "ossia"
  | "percussion";

/**
 * Live project instrument instance — distinct from registry template.
 * `id` is the stable project InstrumentId; `registryInstrumentId` is the
 * immutable catalog key.
 */
export type ProjectInstrumentInstance = {
  id: InstrumentId;
  registryInstrumentId: CanonicalInstrumentId;
  displayName: string;
  shortName: string;
  scoreFamily: ScoreFamily;
  scoreOrder: number;
  visible: boolean;
  enabled: boolean;
  staffIds: readonly StaffId[];
  topologyRole: InstrumentTopologyRole;
};

/**
 * Live project staff — owned by exactly one project instrument.
 * Staff IDs remain stable through reorder.
 */
export type ProjectStaffDefinition = {
  id: StaffId;
  instrumentId: InstrumentId;
  ordinal: number;
  role: StaffTopologyRole;
  staffType: StaffType;
  defaultClef: ClefType;
  visible: boolean;
};

/**
 * Explicit topology state — instrument and staff order are lists of IDs.
 * Records hold instance payloads; order is never inferred from display names.
 */
export type InstrumentTopologyState = {
  instrumentOrder: readonly InstrumentId[];
  instruments: Readonly<Record<string, ProjectInstrumentInstance>>;
  staves: Readonly<Record<string, ProjectStaffDefinition>>;
};

export type TopologyChangeSet = {
  createdInstrumentIds: readonly InstrumentId[];
  removedInstrumentIds: readonly InstrumentId[];
  reorderedInstrumentIds: readonly InstrumentId[];
  createdStaffIds: readonly StaffId[];
  removedStaffIds: readonly StaffId[];
  reorderedStaffIds: readonly StaffId[];
  affectedFamilyIds: readonly string[];
  /** Phase 4.9 — orchestral semantics entity IDs (stable through undo/redo). */
  affectedInstrumentChangeIds: readonly string[];
  affectedDivisiStructureIds: readonly string[];
  affectedCueDirectiveIds: readonly string[];
  affectedPartDefinitionIds: readonly string[];
  affectedCondensingGroupIds: readonly string[];
  affectedPercussionMapIds: readonly string[];
  affectedTranspositionPolicyInstrumentIds: readonly string[];
  /** Narrow invalidation hints — selection-only stays all-false. */
  invalidation: {
    pitchSpellingOrKeyChanged: boolean;
    staffLabelsChanged: boolean;
    partProjectionChanged: boolean;
    cueProjectionChanged: boolean;
    condensingEligibilityChanged: boolean;
    percussionGlyphMappingChanged: boolean;
    scoreGeometryChanged: boolean;
    effectiveTranspositionChanged: boolean;
    instrumentChangeTimelineChanged: boolean;
    sectionDivisiSpansChanged: boolean;
  };
  topologyChanged: true;
};

export type TopologyCommandScope = {
  instrumentIds?: readonly InstrumentId[];
  staffIds?: readonly StaffId[];
  familyIds?: readonly string[];
};
