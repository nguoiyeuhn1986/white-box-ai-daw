/**
 * Phase 3H.2 — Resolve immutable staff topology templates from registry keys.
 * Never mutates registry entries.
 */

import {
  grandStaffPair,
  singleStaff,
  TWO_STAFF_TEMPLATE_KEYS,
  type InstrumentTemplateSeed,
} from "@/lib/orchestralScore/templates/instrumentStaffTemplates";
import type { InstrumentStaffTemplate } from "@/types/orchestralScore";

const PERCUSSION_TEMPLATE_KEYS = new Set([
  "timpani",
  "cymbal",
  "bass_drum",
  "snare",
  "triangle",
  "tubular_bells",
  "percussion",
]);

const BASS_CLEF_TEMPLATE_KEYS = new Set([
  "bassoon",
  "bassoon2",
  "contrabassoon",
  "tuba",
  "bass_trombone",
  "cello",
  "contrabass",
  "choir_bass",
]);

/**
 * Canonical staff-template list for a registry instrument id.
 * Returns a fresh array each call (callers may freeze).
 */
export function resolveStaffTopologyTemplate(
  registryInstrumentId: string
): InstrumentStaffTemplate[] {
  const key = registryInstrumentId;
  if (TWO_STAFF_TEMPLATE_KEYS.has(key)) {
    return grandStaffPair();
  }
  if (PERCUSSION_TEMPLATE_KEYS.has(key)) {
    return singleStaff("percussion", "percussion");
  }
  if (key === "viola") {
    return singleStaff("alto");
  }
  if (BASS_CLEF_TEMPLATE_KEYS.has(key)) {
    return singleStaff("bass");
  }
  return singleStaff("treble");
}

export function supportsPedalNotationForRegistryId(
  registryInstrumentId: string
): boolean {
  return registryInstrumentId === "piano";
}

export type StaffTemplateSeedFields = Pick<
  InstrumentTemplateSeed,
  "staves" | "supportsPedalNotation" | "supportsDivisi"
>;

export function staffTemplateSeedFieldsForRegistryId(
  registryInstrumentId: string
): StaffTemplateSeedFields {
  return {
    staves: resolveStaffTopologyTemplate(registryInstrumentId),
    supportsPedalNotation:
      supportsPedalNotationForRegistryId(registryInstrumentId),
    supportsDivisi: false,
  };
}
