/**
 * Phase 3H.5 / 4.4 — Registry capabilities for explicit divisi / section modes.
 * Section instruments only — never inferred from displayName or voices.
 */

import {
  getCanonicalInstrument,
  resolveCanonicalInstrumentId,
} from "@/lib/instrumentRegistry/canonicalInstruments";
import type { SectionPlayingMode } from "./divisiTypes";

export type CanonicalDivisiCapabilities = {
  supportsDivisi: boolean;
  supportsSoloTutti: boolean;
  /** Phase 4.4 — a2 / a3 / a4 section directives. */
  supportsAx: boolean;
};

const DEFAULT_CAPABILITIES: CanonicalDivisiCapabilities = Object.freeze({
  supportsDivisi: false,
  supportsSoloTutti: false,
  supportsAx: false,
});

/** String section principals — ordinary explicit divisi / section modes. */
const SECTION_DIVISI: CanonicalDivisiCapabilities = Object.freeze({
  supportsDivisi: true,
  supportsSoloTutti: true,
  supportsAx: true,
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
  mode: "divisi" | "a2" | "a3" | "a4" | "soloTutti" | "solo" | "tutti";
}): boolean {
  const caps = getCanonicalDivisiCapabilities(input.registryInstrumentId);
  if (input.mode === "soloTutti" || input.mode === "solo" || input.mode === "tutti") {
    return caps.supportsSoloTutti;
  }
  if (input.mode === "a2" || input.mode === "a3" || input.mode === "a4") {
    return caps.supportsAx || caps.supportsDivisi;
  }
  return caps.supportsDivisi;
}

export function isSectionPlayingModeEligible(input: {
  registryInstrumentId: string;
  mode: SectionPlayingMode;
}): boolean {
  if (input.mode === "unison") {
    return getCanonicalDivisiCapabilities(input.registryInstrumentId)
      .supportsDivisi;
  }
  return isDivisiModeEligible({
    registryInstrumentId: input.registryInstrumentId,
    mode: input.mode,
  });
}
