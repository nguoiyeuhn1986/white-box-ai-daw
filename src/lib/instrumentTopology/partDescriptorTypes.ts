/**
 * Phase 3H.8 — Canonical part descriptors (views over score content).
 * Never duplicate notes into a part document.
 */

import type { InstrumentId, StaffId } from "@/types/orchestralScore";
import type { InstrumentDoublingId } from "./doublingChangeTypes";

export type PartDescriptorId = string & {
  readonly __brand: "PartDescriptorId";
};

export function asPartDescriptorId(id: string): PartDescriptorId {
  return id as PartDescriptorId;
}

/** Deterministic descriptor id for a project instrument instance. */
export function partDescriptorIdForInstrument(
  projectInstrumentId: InstrumentId | string
): PartDescriptorId {
  return asPartDescriptorId(`part:${String(projectInstrumentId)}`);
}

export type PartExtractionPolicy =
  | "singlePlayerPart"
  | "sectionPart"
  | "combinedDivisi";

/**
 * View descriptor for Current Part availability / extraction prep.
 * Does not own note content — references canonical score topology only.
 */
export type CanonicalPartDescriptor = {
  id: PartDescriptorId;
  projectInstrumentId: InstrumentId;
  displayName: string;
  shortName: string;
  visible: boolean;
  staffIds: StaffId[];
  includedDivisiStaffIds: StaffId[];
  doublingDefinitionId?: InstrumentDoublingId;
  extractionPolicy: PartExtractionPolicy;
};

export function cloneCanonicalPartDescriptor(
  descriptor: CanonicalPartDescriptor
): CanonicalPartDescriptor {
  return {
    id: descriptor.id,
    projectInstrumentId: descriptor.projectInstrumentId,
    displayName: descriptor.displayName,
    shortName: descriptor.shortName,
    visible: descriptor.visible,
    staffIds: [...descriptor.staffIds],
    includedDivisiStaffIds: [...descriptor.includedDivisiStaffIds],
    doublingDefinitionId: descriptor.doublingDefinitionId,
    extractionPolicy: descriptor.extractionPolicy,
  };
}
