/**
 * Phase 4.1 — Canonical orchestral semantics contracts.
 *
 * Pure model only. No UI, mutation commands, note ownership, or second registry.
 * Project notes remain on the existing document / track model.
 */

import type {
  InstrumentFamily,
  InstrumentId,
  InstrumentStaffRole,
  StaffId,
  Transposition,
} from "@/types/orchestralScore";
import type { PartDescriptorId } from "@/lib/instrumentTopology/partDescriptorTypes";
import type { DivisiStructureId } from "@/lib/instrumentTopology/divisiTypes";
import type { InstrumentChangeEventId } from "@/lib/instrumentTopology/doublingChangeTypes";

/** Performer assignment — aliases project InstrumentId (one player part). */
export type PlayerId = InstrumentId;

/** Part definition identity — aliases topology PartDescriptorId. */
export type PartDefinitionId = PartDescriptorId;

/** Instrument-change event identity — aliases topology InstrumentChangeEventId. */
export type InstrumentChangeId = InstrumentChangeEventId;

/** Divisi assignment identity — aliases DivisiStructureId for Phase 4.1. */
export type DivisiAssignmentId = DivisiStructureId;

/** Opaque cue-directive identity (placeholder — no cue editing in 4.1). */
export type CueDirectiveId = string & { readonly __brand: "CueDirectiveId" };

/** Opaque condensing-group identity (placeholder — no condensing in 4.1). */
export type CondensingGroupId = string & {
  readonly __brand: "CondensingGroupId";
};

/** Opaque percussion-map identity (placeholder — no percussion editing in 4.1). */
export type PercussionMapId = string & { readonly __brand: "PercussionMapId" };

/** Opaque percussion-sound identity (placeholder — no percussion editing in 4.1). */
export type PercussionSoundId = string & {
  readonly __brand: "PercussionSoundId";
};

export function asCueDirectiveId(id: string): CueDirectiveId {
  return id as CueDirectiveId;
}

export function asCondensingGroupId(id: string): CondensingGroupId {
  return id as CondensingGroupId;
}

export function asPercussionMapId(id: string): PercussionMapId {
  return id as PercussionMapId;
}

export function asPercussionSoundId(id: string): PercussionSoundId {
  return id as PercussionSoundId;
}

/**
 * Canonical pitch ownership is always concert.
 * Written pitch is a derived projection for display / parts.
 */
export type CanonicalPitchDomain = "concert";

export type OrchestralRole =
  | "principal"
  | "section"
  | "solo"
  | "auxiliary"
  | "doubling"
  | "keyboard"
  | "harp"
  | "pitchedPercussion"
  | "unpitchedPercussion";

export type StaffSemanticRole =
  | "primary"
  | "secondary"
  | "pairedUpper"
  | "pairedLower"
  | "divisi"
  | "cue"
  | "percussion";

export type OrchestralCapability =
  | "transposing"
  | "octaveTransposing"
  | "supportsInstrumentChange"
  | "supportsDivisi"
  | "supportsCue"
  | "supportsCondensing"
  | "pitched"
  | "unpitched"
  | "pairedStaff";

export type InstrumentCapabilities = Readonly<{
  [K in OrchestralCapability]: boolean;
}>;

/**
 * Semantics-layer transposition descriptor.
 * Maps from document `Transposition` / presets without mutating notes.
 */
export type InstrumentTransposition = {
  chromaticSemitones: number;
  diatonicSteps: number;
  octaveDisplacement: number;
  keySignaturePolicy: "transpose" | "concert" | "none";
  /** Optional display label (never used as identity). */
  displayName?: string;
  /** Source document transposition when available. */
  source?: Readonly<Transposition>;
};

export type InstrumentStaffTopology = {
  staffIds: readonly StaffId[];
  staffCount: number;
  paired: boolean;
  roles: readonly StaffSemanticRole[];
};

export type InstrumentRange = {
  lowMidi?: number;
  highMidi?: number;
};

/**
 * Resolved orchestral instrument semantics — a pure view over registry + project.
 * Never stores notes, measures, score events, or rendered geometry.
 */
export type OrchestralInstrumentSemantics = {
  instrumentId: InstrumentId;
  registryInstrumentId: string;
  family: InstrumentFamily;
  section?: string;
  capabilities: InstrumentCapabilities;
  transposition: InstrumentTransposition;
  staffTopology: InstrumentStaffTopology;
  range?: InstrumentRange;
  orchestralRole?: OrchestralRole;
  /** Always concert — written is derived. */
  pitchDomain: CanonicalPitchDomain;
  displayName: string;
  shortName: string;
  templateKey: string;
  supportsDivisi: boolean;
};

export type PartMembershipCandidate = {
  partDefinitionId: PartDefinitionId;
  projectInstrumentId: InstrumentId;
  staffIds: readonly StaffId[];
};

export type CondensingCandidate = {
  condensingGroupId: CondensingGroupId;
  memberInstrumentIds: readonly InstrumentId[];
  family: InstrumentFamily;
};

export type PercussionMappingCandidate = {
  percussionMapId: PercussionMapId;
  instrumentId: InstrumentId;
  sounds: readonly PercussionSoundId[];
  pitched: boolean;
};

/** Map legacy InstrumentStaffRole → semantics StaffSemanticRole. */
export function staffRoleFromTemplateRole(
  role: InstrumentStaffRole,
  staffIndex: number,
  staffCount: number
): StaffSemanticRole {
  if (role === "percussion") return "percussion";
  if (role === "divisi") return "divisi";
  if (role === "auxiliary" || role === "ossia") return "secondary";
  if (role === "upper") return "pairedUpper";
  if (role === "lower") return "pairedLower";
  if (role === "main") {
    if (staffCount === 1) return "primary";
    return staffIndex === 0 ? "primary" : "secondary";
  }
  return "primary";
}
