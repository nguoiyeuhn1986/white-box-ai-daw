/**
 * Phase 3H.4 — Canonical registry capabilities for auxiliary staff eligibility.
 * Never inferred from displayName.
 */

import {
  getCanonicalInstrument,
  resolveCanonicalInstrumentId,
} from "@/lib/instrumentRegistry/canonicalInstruments";

export type CanonicalStaffCapabilities = {
  supportsAuxiliaryStaff: boolean;
  supportsMultiplePercussionStaves: boolean;
  supportsOssiaStaff: boolean;
};

const DEFAULT_CAPABILITIES: CanonicalStaffCapabilities = Object.freeze({
  supportsAuxiliaryStaff: false,
  supportsMultiplePercussionStaves: false,
  supportsOssiaStaff: false,
});

/** Registry-keyed capability overrides (immutable catalog policy). */
const CAPABILITY_BY_REGISTRY_ID: Readonly<
  Record<string, CanonicalStaffCapabilities>
> = Object.freeze({
  piano: Object.freeze({
    supportsAuxiliaryStaff: true,
    supportsMultiplePercussionStaves: false,
    supportsOssiaStaff: true,
  }),
  harp: Object.freeze({
    supportsAuxiliaryStaff: true,
    supportsMultiplePercussionStaves: false,
    supportsOssiaStaff: true,
  }),
  organ: Object.freeze({
    supportsAuxiliaryStaff: true,
    supportsMultiplePercussionStaves: false,
    supportsOssiaStaff: true,
  }),
  celesta: Object.freeze({
    supportsAuxiliaryStaff: true,
    supportsMultiplePercussionStaves: false,
    supportsOssiaStaff: true,
  }),
  timpani: Object.freeze({
    supportsAuxiliaryStaff: true,
    supportsMultiplePercussionStaves: true,
    supportsOssiaStaff: false,
  }),
  cymbal: Object.freeze({
    supportsAuxiliaryStaff: true,
    supportsMultiplePercussionStaves: true,
    supportsOssiaStaff: false,
  }),
  tubular_bells: Object.freeze({
    supportsAuxiliaryStaff: true,
    supportsMultiplePercussionStaves: true,
    supportsOssiaStaff: false,
  }),
  bass_drum: Object.freeze({
    supportsAuxiliaryStaff: true,
    supportsMultiplePercussionStaves: true,
    supportsOssiaStaff: false,
  }),
  snare: Object.freeze({
    supportsAuxiliaryStaff: true,
    supportsMultiplePercussionStaves: true,
    supportsOssiaStaff: false,
  }),
  triangle: Object.freeze({
    supportsAuxiliaryStaff: true,
    supportsMultiplePercussionStaves: true,
    supportsOssiaStaff: false,
  }),
  percussion: Object.freeze({
    supportsAuxiliaryStaff: true,
    supportsMultiplePercussionStaves: true,
    supportsOssiaStaff: false,
  }),
});

export function getCanonicalStaffCapabilities(
  registryInstrumentId: string
): CanonicalStaffCapabilities {
  const key = resolveCanonicalInstrumentId(registryInstrumentId);
  if (!getCanonicalInstrument(key)) {
    return DEFAULT_CAPABILITIES;
  }
  return CAPABILITY_BY_REGISTRY_ID[key] ?? DEFAULT_CAPABILITIES;
}

export type AuxiliaryStaffRole = "auxiliary" | "ossia" | "percussion";

export function isAuxiliaryStaffRoleEligible(input: {
  registryInstrumentId: string;
  role: AuxiliaryStaffRole;
}): boolean {
  const caps = getCanonicalStaffCapabilities(input.registryInstrumentId);
  if (input.role === "ossia") return caps.supportsOssiaStaff;
  if (input.role === "percussion") return caps.supportsMultiplePercussionStaves;
  return caps.supportsAuxiliaryStaff;
}
