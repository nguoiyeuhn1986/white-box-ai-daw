/**
 * Phase 5.3 — Role ↔ instrument capability eligibility (deterministic).
 *
 * Matching uses Phase 4 capabilities / family / range — never display names.
 */

import type { InstrumentFamily } from "@/types/orchestralScore";
import type {
  DestinationInstrumentProjection,
  RoleAssignmentRequest,
} from "./assignmentTypes";
import type { OrchestralGenerationRole } from "./types";

const PERCUSSION_ROLES = new Set<OrchestralGenerationRole>([
  "percussionPulse",
  "punctuation",
]);

const MELODY_ROLES = new Set<OrchestralGenerationRole>([
  "primaryMelody",
  "secondaryMelody",
  "countermelody",
]);

const LOW_ROLES = new Set<OrchestralGenerationRole>(["bass"]);

const HARMONY_ROLES = new Set<OrchestralGenerationRole>([
  "harmonicSupport",
  "sustainedPad",
  "colorDoubling",
]);

const RHYTHMIC_ROLES = new Set<OrchestralGenerationRole>([
  "rhythmicAccompaniment",
  "ostinato",
]);

/** Families typically eligible for bass-line assignments. */
const BASS_FAMILIES = new Set<InstrumentFamily>([
  "strings",
  "brass",
  "woodwinds",
  "keyboard",
]);

export type EligibilityResult = {
  eligible: boolean;
  blocker?: string;
  mismatchCode?:
    | "GENERATION_INSTRUMENT_CAPABILITY_MISMATCH"
    | "GENERATION_ASSIGNMENT_PERCUSSION_UNSUPPORTED";
};

/**
 * Conservative role/capability gate — does not assign pitches.
 */
export function evaluateInstrumentRoleEligibility(
  role: OrchestralGenerationRole,
  dest: DestinationInstrumentProjection,
  opts?: { allowUnpitchedPercussion: boolean }
): EligibilityResult {
  const allowUnpitched = opts?.allowUnpitchedPercussion ?? false;
  const caps = dest.capabilities;

  if (PERCUSSION_ROLES.has(role)) {
    if (!caps.unpitched && dest.family !== "percussion") {
      return {
        eligible: false,
        blocker: "Percussion role requires percussion / unpitched capability",
        mismatchCode: "GENERATION_ASSIGNMENT_PERCUSSION_UNSUPPORTED",
      };
    }
    if (caps.unpitched && !allowUnpitched) {
      return {
        eligible: false,
        blocker: "Unpitched percussion disallowed by constraints",
        mismatchCode: "GENERATION_ASSIGNMENT_PERCUSSION_UNSUPPORTED",
      };
    }
    return { eligible: true };
  }

  if (caps.unpitched) {
    return {
      eligible: false,
      blocker: "Unpitched instrument cannot fill pitched musical role",
      mismatchCode: "GENERATION_ASSIGNMENT_PERCUSSION_UNSUPPORTED",
    };
  }

  if (!caps.pitched) {
    return {
      eligible: false,
      blocker: "Instrument lacks pitched capability for role",
      mismatchCode: "GENERATION_INSTRUMENT_CAPABILITY_MISMATCH",
    };
  }

  if (MELODY_ROLES.has(role)) {
    if (dest.family === "percussion" && !caps.pitched) {
      return {
        eligible: false,
        blocker: "Melody role requires pitched non-unpitched instrument",
        mismatchCode: "GENERATION_INSTRUMENT_CAPABILITY_MISMATCH",
      };
    }
    return { eligible: true };
  }

  if (LOW_ROLES.has(role)) {
    if (!BASS_FAMILIES.has(dest.family) && dest.family !== "other") {
      if (dest.family === "choir") {
        return { eligible: true };
      }
      return {
        eligible: false,
        blocker: "Bass role prefers low / continuo-capable families",
        mismatchCode: "GENERATION_INSTRUMENT_CAPABILITY_MISMATCH",
      };
    }
    return { eligible: true };
  }

  if (HARMONY_ROLES.has(role) || RHYTHMIC_ROLES.has(role)) {
    return { eligible: true };
  }

  return { eligible: true };
}

/** Midpoint of instrument range for register affinity (or family default). */
export function instrumentRegisterAffinityMidi(
  dest: DestinationInstrumentProjection
): number {
  if (
    dest.range?.lowMidi !== undefined &&
    dest.range?.highMidi !== undefined
  ) {
    return Math.floor((dest.range.lowMidi + dest.range.highMidi) / 2);
  }
  switch (dest.family) {
    case "strings":
      return dest.registryInstrumentId.includes("bass") ||
        dest.registryInstrumentId.includes("cello")
        ? 40
        : 60;
    case "brass":
      return dest.registryInstrumentId.includes("tuba") ||
        dest.registryInstrumentId.includes("trombone")
        ? 42
        : 58;
    case "woodwinds":
      return dest.registryInstrumentId.includes("bassoon") ||
        dest.registryInstrumentId.includes("bass_clarinet")
        ? 45
        : 70;
    case "keyboard":
      return 60;
    case "percussion":
      return 60;
    default:
      return 60;
  }
}

export function registerAffinityScore(
  request: RoleAssignmentRequest,
  dest: DestinationInstrumentProjection
): number {
  if (request.sourceRegisterMidi === undefined) return 0;
  const mid = instrumentRegisterAffinityMidi(dest);
  const delta = Math.abs(request.sourceRegisterMidi - mid);
  // Lower distance → higher score (0..100)
  return Math.max(0, 100 - delta);
}
