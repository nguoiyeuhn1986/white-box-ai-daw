/**
 * Phase 7.3 — Portable MIDI mapping profiles (explicit, not GM-invented).
 */

import type { PortableMappingProfile } from "./types";

export const DEFAULT_PORTABLE_MAPPING_PROFILE: PortableMappingProfile = Object.freeze({
  id: "portable-default",
  name: "Portable Default",
  percussion: Object.freeze({}),
  instrumentPrograms: Object.freeze({}),
});

const PROFILES: Readonly<Record<string, PortableMappingProfile>> = Object.freeze({
  [DEFAULT_PORTABLE_MAPPING_PROFILE.id]: DEFAULT_PORTABLE_MAPPING_PROFILE,
  "portable-orchestral-demo": Object.freeze({
    id: "portable-orchestral-demo",
    name: "Portable Orchestral Demo",
    percussion: Object.freeze({
      "snare-hit": Object.freeze({ noteNumber: 38 }),
      "bass-drum": Object.freeze({ noteNumber: 36 }),
      "timp-low": Object.freeze({ noteNumber: 48 }),
    }),
    instrumentPrograms: Object.freeze({
      violin: Object.freeze({ program: 40 }),
      clarinet: Object.freeze({ program: 71 }),
    }),
  }),
});

export function resolvePortableMappingProfile(
  profileId?: string
): PortableMappingProfile | null {
  if (!profileId) return null;
  return PROFILES[profileId] ?? null;
}

export function listPortableMappingProfiles(): readonly PortableMappingProfile[] {
  return Object.freeze(Object.values(PROFILES));
}
