/**
 * Phase 3H.7 — Transposition, clef, and staff-type policy records.
 * Metadata / display policy only — never rewrites stored concert pitch.
 */

import type {
  ClefType,
  InstrumentId,
  StaffId,
} from "@/types/orchestralScore";
import type { StaffType } from "./types";

export type TranspositionInterval = {
  chromaticSemitones: number;
  diatonicSteps: number;
};

export type InstrumentTranspositionSpellingPolicy =
  | "preferSharps"
  | "preferFlats"
  | "contextual";

/**
 * Canonical instrument transposition display policy.
 * Stored pitch remains concert; written pitch is derived.
 */
export type InstrumentTranspositionPolicy = {
  source: "registry" | "explicit";
  /** Concert → written interval when source is explicit. */
  concertToWrittenInterval?: TranspositionInterval;
  octaveDisplacement?: number;
  spellingPolicy: InstrumentTranspositionSpellingPolicy;
  displayName?: string;
  keySignatureFifthsOffset?: number;
};

export type InstrumentTranspositionPolicyRecord = {
  instrumentId: InstrumentId;
  policy: InstrumentTranspositionPolicy;
};

export type StaffClefPolicySource =
  | "registry"
  | "explicit"
  | "instrumentChange";

export type StaffClefPolicy = {
  source: StaffClefPolicySource;
  /**
   * Required when source is explicit.
   * Registry / instrumentChange resolve defaultClef from templates.
   */
  defaultClef?: ClefType;
};

export type StaffClefPolicyRecord = {
  staffId: StaffId;
  policy: StaffClefPolicy;
};

export type StaffTypePolicyRecord = {
  staffId: StaffId;
  staffType: StaffType;
};

export function cloneInstrumentTranspositionPolicy(
  policy: InstrumentTranspositionPolicy
): InstrumentTranspositionPolicy {
  return {
    source: policy.source,
    concertToWrittenInterval: policy.concertToWrittenInterval
      ? {
          chromaticSemitones:
            policy.concertToWrittenInterval.chromaticSemitones,
          diatonicSteps: policy.concertToWrittenInterval.diatonicSteps,
        }
      : undefined,
    octaveDisplacement: policy.octaveDisplacement,
    spellingPolicy: policy.spellingPolicy,
    displayName: policy.displayName,
    keySignatureFifthsOffset: policy.keySignatureFifthsOffset,
  };
}

export function cloneInstrumentTranspositionPolicyRecord(
  record: InstrumentTranspositionPolicyRecord
): InstrumentTranspositionPolicyRecord {
  return {
    instrumentId: record.instrumentId,
    policy: cloneInstrumentTranspositionPolicy(record.policy),
  };
}

export function cloneStaffClefPolicyRecord(
  record: StaffClefPolicyRecord
): StaffClefPolicyRecord {
  return {
    staffId: record.staffId,
    policy: {
      source: record.policy.source,
      defaultClef: record.policy.defaultClef,
    },
  };
}

export function cloneStaffTypePolicyRecord(
  record: StaffTypePolicyRecord
): StaffTypePolicyRecord {
  return {
    staffId: record.staffId,
    staffType: record.staffType,
  };
}

/** Pitched engraving family (vs percussion / single-line unpitched). */
export function isPitchedStaffType(staffType: StaffType): boolean {
  return staffType === "pitched" || staffType === "grandStaff";
}

/** Percussion / unpitched engraving family. */
export function isUnpitchedStaffType(staffType: StaffType): boolean {
  return staffType === "percussion" || staffType === "singleLine";
}

/**
 * True when converting between pitched and unpitched staff families.
 * Tablature is unsupported in this phase.
 */
export function isUnsafeStaffTypeConversion(
  from: StaffType,
  to: StaffType
): boolean {
  if (from === to) return false;
  if (from === "tab" || to === "tab") return true;
  const fromPitched = isPitchedStaffType(from);
  const toPitched = isPitchedStaffType(to);
  const fromUnpitched = isUnpitchedStaffType(from);
  const toUnpitched = isUnpitchedStaffType(to);
  if (fromPitched && toUnpitched) return true;
  if (fromUnpitched && toPitched) return true;
  return false;
}
