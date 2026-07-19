/**
 * Phase 5.1 — Constraint normalization (deterministic, pure).
 */

import {
  GENERATION_DIAGNOSTIC_CODES,
  generationDiagnostic,
  sortGenerationDiagnostics,
} from "./diagnostics";
import type {
  GenerationConstraintSet,
  NormalizeConstraintsResult,
} from "./types";
import type { InstrumentId } from "@/types/orchestralScore";

function sortUniqueIds(ids: readonly InstrumentId[]): InstrumentId[] {
  return [...new Set(ids.map(String))]
    .sort()
    .map((id) => id as InstrumentId);
}

/**
 * Sort instrument lists, drop forbidden from allowed when overlapping
 * (hard conflict if required ∩ forbidden, or required ∉ allowed after filter).
 */
export function normalizeGenerationConstraints(
  input: GenerationConstraintSet
): NormalizeConstraintsResult {
  const diagnostics = [];

  const forbidden = sortUniqueIds(input.forbiddenInstrumentIds ?? []);
  const required = sortUniqueIds(input.requiredInstrumentIds ?? []);
  let allowed = sortUniqueIds(input.allowedInstrumentIds);

  const forbiddenSet = new Set(forbidden.map(String));
  const requiredForbidden = required.filter((id) =>
    forbiddenSet.has(String(id))
  );
  if (requiredForbidden.length > 0) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_CONSTRAINT_CONFLICT,
        "error",
        "Required instruments appear in forbiddenInstrumentIds",
        requiredForbidden.map(String)
      )
    );
  }

  const overlap = allowed.filter((id) => forbiddenSet.has(String(id)));
  if (overlap.length > 0) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_CONSTRAINT_CONFLICT,
        "error",
        "Allowed instruments appear in forbiddenInstrumentIds",
        overlap.map(String)
      )
    );
    allowed = allowed.filter((id) => !forbiddenSet.has(String(id)));
  }

  const allowedSet = new Set(allowed.map(String));
  const missingRequired = required.filter((id) => !allowedSet.has(String(id)));
  if (missingRequired.length > 0) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_CONSTRAINT_CONFLICT,
        "error",
        "Required instruments are not present in allowedInstrumentIds",
        missingRequired.map(String)
      )
    );
  }

  if (allowed.length === 0) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_CONSTRAINT_CONFLICT,
        "error",
        "allowedInstrumentIds is empty after normalization",
        []
      )
    );
  }

  if (
    input.maximumSimultaneousParts !== undefined &&
    (!Number.isInteger(input.maximumSimultaneousParts) ||
      input.maximumSimultaneousParts < 1)
  ) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_CONSTRAINT_CONFLICT,
        "error",
        "maximumSimultaneousParts must be a positive integer",
        [String(input.maximumSimultaneousParts)]
      )
    );
  }

  const sorted = sortGenerationDiagnostics(diagnostics);
  const errors = sorted.filter((d) => d.severity === "error");
  if (errors.length > 0) {
    return {
      ok: false,
      constraints: null,
      diagnostics: sorted,
    };
  }

  const constraints: GenerationConstraintSet = Object.freeze({
    allowedInstrumentIds: Object.freeze(allowed),
    forbiddenInstrumentIds:
      forbidden.length > 0 ? Object.freeze(forbidden) : undefined,
    requiredInstrumentIds:
      required.length > 0 ? Object.freeze(required) : undefined,
    maximumSimultaneousParts: input.maximumSimultaneousParts,
    preserveSourceRhythm: input.preserveSourceRhythm,
    preserveSourcePitchClasses: input.preserveSourcePitchClasses,
    preserveSourceMelody: input.preserveSourceMelody,
    allowOctaveDisplacement: input.allowOctaveDisplacement,
    allowDivisi: input.allowDivisi,
    allowInstrumentChanges: input.allowInstrumentChanges,
    allowUnpitchedPercussion: input.allowUnpitchedPercussion,
    registerPolicy: input.registerPolicy,
    playabilityPolicy: "strict",
  });

  return {
    ok: true,
    constraints,
    diagnostics: sorted,
  };
}
