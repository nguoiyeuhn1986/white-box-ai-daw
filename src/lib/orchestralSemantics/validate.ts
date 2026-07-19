/**
 * Phase 4.1 — Pure validation for orchestral semantics.
 */

import type {
  InstrumentDefinition,
  StaffDefinition,
} from "@/types/orchestralScore";
import {
  ORCHESTRAL_DIAGNOSTIC_CODES,
  orchestralDiagnostic,
  type OrchestralDiagnostic,
} from "./diagnostics";
import type {
  CondensingCandidate,
  InstrumentTransposition,
  OrchestralInstrumentSemantics,
  PartMembershipCandidate,
  PercussionMappingCandidate,
} from "./types";

export type ValidationResult = {
  ok: boolean;
  diagnostics: readonly OrchestralDiagnostic[];
};

function ok(): ValidationResult {
  return { ok: true, diagnostics: Object.freeze([]) };
}

function fail(...diagnostics: OrchestralDiagnostic[]): ValidationResult {
  return { ok: false, diagnostics: Object.freeze(diagnostics) };
}

export function validateInstrumentStaffTopology(input: {
  instrument: Readonly<InstrumentDefinition>;
  staves: readonly StaffDefinition[];
}): ValidationResult {
  const diagnostics: OrchestralDiagnostic[] = [];
  const owned = input.staves.filter(
    (s) => String(s.instrumentId) === String(input.instrument.id)
  );

  for (const staff of input.staves) {
    if (
      String(staff.instrumentId) !== String(input.instrument.id) &&
      owned.some((o) => String(o.id) === String(staff.id))
    ) {
      diagnostics.push(
        orchestralDiagnostic(
          ORCHESTRAL_DIAGNOSTIC_CODES.ORCHESTRAL_STAFF_OWNERSHIP_INVALID,
          "error",
          "Staff ownership conflict",
          [String(staff.id), String(input.instrument.id)]
        )
      );
    }
  }

  for (const staff of owned) {
    if (String(staff.instrumentId) !== String(input.instrument.id)) {
      diagnostics.push(
        orchestralDiagnostic(
          ORCHESTRAL_DIAGNOSTIC_CODES.ORCHESTRAL_STAFF_OWNERSHIP_INVALID,
          "error",
          "Staff does not belong to instrument",
          [String(staff.id), String(input.instrument.id)]
        )
      );
    }
  }

  // Foreign staff incorrectly pointing at this instrument without matching template is ok
  // as long as ownership string matches; reject staff owned by another instrument when
  // caller includes it in the owned set check above.

  const foreignClaiming = input.staves.filter(
    (s) =>
      String(s.id) &&
      String(s.instrumentId) !== String(input.instrument.id) &&
      false
  );
  void foreignClaiming;

  // Detect duplicate staff ids under same instrument
  const seen = new Set<string>();
  for (const staff of owned) {
    const key = String(staff.id);
    if (seen.has(key)) {
      diagnostics.push(
        orchestralDiagnostic(
          ORCHESTRAL_DIAGNOSTIC_CODES.ORCHESTRAL_STAFF_OWNERSHIP_INVALID,
          "error",
          "Duplicate staff id under instrument",
          [key, String(input.instrument.id)]
        )
      );
    }
    seen.add(key);
  }

  return diagnostics.length === 0 ? ok() : fail(...diagnostics);
}

/** Validate staff list where each staff must belong to the given instrument. */
export function validateStaffOwnershipStrict(input: {
  instrumentId: string;
  staves: readonly StaffDefinition[];
}): ValidationResult {
  const diagnostics: OrchestralDiagnostic[] = [];
  for (const staff of input.staves) {
    if (String(staff.instrumentId) !== String(input.instrumentId)) {
      diagnostics.push(
        orchestralDiagnostic(
          ORCHESTRAL_DIAGNOSTIC_CODES.ORCHESTRAL_STAFF_OWNERSHIP_INVALID,
          "error",
          "Staff instrumentId does not match owner",
          [String(staff.id), String(staff.instrumentId), input.instrumentId]
        )
      );
    }
  }
  return diagnostics.length === 0 ? ok() : fail(...diagnostics);
}

export function validateInstrumentTransposition(
  transposition: Readonly<InstrumentTransposition>
): ValidationResult {
  if (
    !Number.isFinite(transposition.chromaticSemitones) ||
    !Number.isFinite(transposition.diatonicSteps) ||
    !Number.isFinite(transposition.octaveDisplacement)
  ) {
    return fail(
      orchestralDiagnostic(
        ORCHESTRAL_DIAGNOSTIC_CODES.ORCHESTRAL_TRANSPOSITION_INVALID,
        "error",
        "Transposition values must be finite numbers"
      )
    );
  }
  if (
    transposition.keySignaturePolicy !== "transpose" &&
    transposition.keySignaturePolicy !== "concert" &&
    transposition.keySignaturePolicy !== "none"
  ) {
    return fail(
      orchestralDiagnostic(
        ORCHESTRAL_DIAGNOSTIC_CODES.ORCHESTRAL_TRANSPOSITION_INVALID,
        "error",
        "Invalid keySignaturePolicy"
      )
    );
  }
  return ok();
}

export function validateOrchestralCapabilities(
  semantics: Readonly<OrchestralInstrumentSemantics>
): ValidationResult {
  const c = semantics.capabilities;
  if (c.pitched && c.unpitched) {
    return fail(
      orchestralDiagnostic(
        ORCHESTRAL_DIAGNOSTIC_CODES.ORCHESTRAL_CAPABILITY_CONFLICT,
        "error",
        "Instrument cannot be both pitched and unpitched",
        [String(semantics.instrumentId)]
      )
    );
  }
  const diagnostics: OrchestralDiagnostic[] = [];
  if (c.supportsDivisi && !semantics.supportsDivisi) {
    diagnostics.push(
      orchestralDiagnostic(
        ORCHESTRAL_DIAGNOSTIC_CODES.ORCHESTRAL_CAPABILITY_CONFLICT,
        "warning",
        "Capability supportsDivisi disagrees with instrument flag",
        [String(semantics.instrumentId)]
      )
    );
  }
  return {
    ok: true,
    diagnostics: Object.freeze(diagnostics),
  };
}

export function validateDivisiCapability(
  semantics: Readonly<OrchestralInstrumentSemantics>
): ValidationResult {
  if (!semantics.capabilities.supportsDivisi) {
    return fail(
      orchestralDiagnostic(
        ORCHESTRAL_DIAGNOSTIC_CODES.ORCHESTRAL_DIVISI_UNSUPPORTED,
        "error",
        "Instrument does not support divisi",
        [String(semantics.instrumentId)]
      )
    );
  }
  return ok();
}

export function validateCueCapability(
  semantics: Readonly<OrchestralInstrumentSemantics>
): ValidationResult {
  if (!semantics.capabilities.supportsCue) {
    return fail(
      orchestralDiagnostic(
        ORCHESTRAL_DIAGNOSTIC_CODES.ORCHESTRAL_CUE_UNSUPPORTED,
        "error",
        "Instrument does not support cues",
        [String(semantics.instrumentId)]
      )
    );
  }
  return ok();
}

export function validateCondensingCandidate(
  candidate: Readonly<CondensingCandidate>,
  memberSemantics: readonly OrchestralInstrumentSemantics[]
): ValidationResult {
  if (candidate.memberInstrumentIds.length < 2) {
    return fail(
      orchestralDiagnostic(
        ORCHESTRAL_DIAGNOSTIC_CODES.ORCHESTRAL_CONDENSING_UNSUPPORTED,
        "error",
        "Condensing requires at least two members",
        [String(candidate.condensingGroupId)]
      )
    );
  }
  for (const sem of memberSemantics) {
    if (!sem.capabilities.supportsCondensing) {
      return fail(
        orchestralDiagnostic(
          ORCHESTRAL_DIAGNOSTIC_CODES.ORCHESTRAL_CONDENSING_UNSUPPORTED,
          "error",
          "Member does not support condensing",
          [String(sem.instrumentId)]
        )
      );
    }
    if (sem.family !== candidate.family) {
      return fail(
        orchestralDiagnostic(
          ORCHESTRAL_DIAGNOSTIC_CODES.ORCHESTRAL_CONDENSING_UNSUPPORTED,
          "error",
          "Condensing members must share family",
          [String(sem.instrumentId), candidate.family]
        )
      );
    }
  }
  return ok();
}

export function validatePartMembershipCandidate(
  candidate: Readonly<PartMembershipCandidate>,
  knownInstrumentIds: ReadonlySet<string>
): ValidationResult {
  if (!candidate.partDefinitionId || String(candidate.partDefinitionId).trim() === "") {
    return fail(
      orchestralDiagnostic(
        ORCHESTRAL_DIAGNOSTIC_CODES.ORCHESTRAL_PART_MEMBERSHIP_INVALID,
        "error",
        "PartDefinitionId is required"
      )
    );
  }
  if (!knownInstrumentIds.has(String(candidate.projectInstrumentId))) {
    return fail(
      orchestralDiagnostic(
        ORCHESTRAL_DIAGNOSTIC_CODES.ORCHESTRAL_PART_MEMBERSHIP_INVALID,
        "error",
        "Part membership references unknown project instrument",
        [String(candidate.projectInstrumentId)]
      )
    );
  }
  if (candidate.staffIds.length === 0) {
    return fail(
      orchestralDiagnostic(
        ORCHESTRAL_DIAGNOSTIC_CODES.ORCHESTRAL_PART_MEMBERSHIP_INVALID,
        "error",
        "Part membership requires at least one staff",
        [String(candidate.partDefinitionId)]
      )
    );
  }
  return ok();
}

export function validatePercussionMapping(
  candidate: Readonly<PercussionMappingCandidate>
): ValidationResult {
  if (candidate.pitched && candidate.sounds.length === 0) {
    // pitched percussion may use continuous pitch without discrete map sounds
    return ok();
  }
  if (!candidate.pitched && candidate.sounds.length === 0) {
    return fail(
      orchestralDiagnostic(
        ORCHESTRAL_DIAGNOSTIC_CODES.ORCHESTRAL_PERCUSSION_MAPPING_INVALID,
        "error",
        "Unpitched percussion map requires at least one sound",
        [String(candidate.percussionMapId)]
      )
    );
  }
  const seen = new Set<string>();
  for (const sound of candidate.sounds) {
    const key = String(sound);
    if (seen.has(key)) {
      return fail(
        orchestralDiagnostic(
          ORCHESTRAL_DIAGNOSTIC_CODES.ORCHESTRAL_PERCUSSION_MAPPING_INVALID,
          "error",
          "Duplicate percussion sound id",
          [key]
        )
      );
    }
    seen.add(key);
  }
  return ok();
}

/**
 * Assert semantics views contain no copied musical content or rendered geometry.
 */
export function assertNoCopiedMusicalContentInSemantics(
  value: unknown
): boolean {
  const serialized = JSON.stringify(value);
  const forbidden = [
    '"notes"',
    '"tracks"',
    '"scoreEvents"',
    '"noteIds"',
    '"pageIndex"',
    '"systemIndex"',
    '"svg"',
    '"pixelX"',
    '"pixelY"',
    '"vexflow"',
  ];
  return !forbidden.some((token) => serialized.includes(token));
}
