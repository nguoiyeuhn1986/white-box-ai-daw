/**
 * Phase 3H.6 — Canonical doubling / instrument-change compatibility.
 * Never inferred from displayName. No playback engine policy here.
 */

import {
  getCanonicalInstrument,
  resolveCanonicalInstrumentId,
} from "@/lib/instrumentRegistry/canonicalInstruments";
import { asCanonicalInstrumentId, type CanonicalInstrumentId } from "./types";

/** Pitched percussion — unsafe to convert to/from unpitched with content. */
const PITCHED_PERCUSSION = new Set([
  "timpani",
  "tubular_bells",
]);

const UNPITCHED_PERCUSSION = new Set([
  "cymbal",
  "bass_drum",
  "snare",
  "triangle",
  "percussion",
]);

/** Bidirectional doubling compatibility groups (registry ids). */
const DOUBLING_GROUPS: readonly (readonly string[])[] = Object.freeze([
  Object.freeze(["flute", "piccolo"]),
  Object.freeze(["oboe", "english_horn"]),
  Object.freeze(["clarinet", "bass_clarinet"]),
  Object.freeze(["bassoon", "contrabassoon"]),
  Object.freeze(["horn"]), // horn may declare doubling set explicitly among brass later
  Object.freeze([
    "timpani",
    "cymbal",
    "tubular_bells",
    "bass_drum",
    "snare",
    "triangle",
    "percussion",
  ]),
]);

function groupFor(registryId: string): readonly string[] | null {
  const key = resolveCanonicalInstrumentId(registryId);
  for (const group of DOUBLING_GROUPS) {
    if (group.includes(key)) return group;
  }
  return null;
}

export function isPercussionRegistryInstrument(registryId: string): boolean {
  const key = resolveCanonicalInstrumentId(registryId);
  return PITCHED_PERCUSSION.has(key) || UNPITCHED_PERCUSSION.has(key);
}

export function isPitchedPercussionRegistryInstrument(
  registryId: string
): boolean {
  return PITCHED_PERCUSSION.has(resolveCanonicalInstrumentId(registryId));
}

export function isUnpitchedPercussionRegistryInstrument(
  registryId: string
): boolean {
  return UNPITCHED_PERCUSSION.has(resolveCanonicalInstrumentId(registryId));
}

/**
 * True when from→to crosses pitched/unpitched percussion boundary.
 * Staff-type conversion is deferred to 3H.7 — reject unsafe content paths.
 */
export function isUnsafePercussionInstrumentConversion(
  fromRegistryId: string,
  toRegistryId: string
): boolean {
  const from = resolveCanonicalInstrumentId(fromRegistryId);
  const to = resolveCanonicalInstrumentId(toRegistryId);
  if (!isPercussionRegistryInstrument(from) || !isPercussionRegistryInstrument(to)) {
    return false;
  }
  const fromPitched = isPitchedPercussionRegistryInstrument(from);
  const toPitched = isPitchedPercussionRegistryInstrument(to);
  return fromPitched !== toPitched;
}

export function areRegistryInstrumentsDoublingCompatible(
  a: string,
  b: string
): boolean {
  const ka = resolveCanonicalInstrumentId(a);
  const kb = resolveCanonicalInstrumentId(b);
  if (ka === kb) return true;
  if (!getCanonicalInstrument(ka) || !getCanonicalInstrument(kb)) return false;
  const group = groupFor(ka);
  return group !== null && group.includes(kb);
}

export function isDoublingSetEligible(input: {
  primaryRegistryInstrumentId: string;
  availableRegistryInstrumentIds: readonly string[];
}): boolean {
  const primary = resolveCanonicalInstrumentId(
    input.primaryRegistryInstrumentId
  );
  if (!getCanonicalInstrument(primary)) return false;
  for (const raw of input.availableRegistryInstrumentIds) {
    const id = resolveCanonicalInstrumentId(raw);
    if (!getCanonicalInstrument(id)) return false;
    if (!areRegistryInstrumentsDoublingCompatible(primary, id)) return false;
  }
  return true;
}

export function normalizeDoublingRegistryIds(
  ids: readonly string[]
): CanonicalInstrumentId[] {
  const seen = new Set<string>();
  const out: CanonicalInstrumentId[] = [];
  for (const raw of ids) {
    const id = resolveCanonicalInstrumentId(raw);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(asCanonicalInstrumentId(id));
  }
  return out;
}

export function resolveCanonicalLabel(registryId: string): string {
  const key = resolveCanonicalInstrumentId(registryId);
  return getCanonicalInstrument(key)?.label ?? key;
}

