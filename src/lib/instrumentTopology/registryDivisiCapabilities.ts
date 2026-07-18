/**
 * Phase 3H.5 — Registry capabilities for explicit divisi eligibility.
 * Section instruments only — never inferred from displayName or voices.
 */

import {
  getCanonicalInstrument,
  resolveCanonicalInstrumentId,
} from "@/lib/instrumentRegistry/canonicalInstruments";

export type CanonicalDivisiCapabilities = {
  supportsDivisi: boolean;
  supportsSoloTutti: boolean;
};

const DEFAULT_CAPABILITIES: CanonicalDivisiCapabilities = Object.freeze({
  supportsDivisi: false,
  supportsSoloTutti: false,
});

/** String section principals — ordinary explicit divisi. */
const SECTION_DIVISI: CanonicalDivisiCapabilities = Object.freeze({
  supportsDivisi: true,
  supportsSoloTutti: true,
});

const CAPABILITY_BY_REGISTRY_ID: Readonly<
  Record<string, CanonicalDivisiCapabilities>
> = Object.freeze({
  violin1: SECTION_DIVISI,
  violin2: SECTION_DIVISI,
  viola: SECTION_DIVISI,
  cello: SECTION_DIVISI,
  contrabass: SECTION_DIVISI,
});

export function getCanonicalDivisiCapabilities(
  registryInstrumentId: string
): CanonicalDivisiCapabilities {
  const key = resolveCanonicalInstrumentId(registryInstrumentId);
  if (!getCanonicalInstrument(key)) {
    return DEFAULT_CAPABILITIES;
  }
  return CAPABILITY_BY_REGISTRY_ID[key] ?? DEFAULT_CAPABILITIES;
}

export function isDivisiModeEligible(input: {
  registryInstrumentId: string;
  mode: "divisi" | "a2" | "a3" | "soloTutti";
}): boolean {
  const caps = getCanonicalDivisiCapabilities(input.registryInstrumentId);
  if (input.mode === "soloTutti") return caps.supportsSoloTutti;
  return caps.supportsDivisi;
}
