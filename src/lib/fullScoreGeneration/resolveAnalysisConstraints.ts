/**
 * Phase 5.2 — Constraint resolution for analysis (deterministic).
 */

import {
  GENERATION_DIAGNOSTIC_CODES,
  generationDiagnostic,
  sortGenerationDiagnostics,
} from "./diagnostics";
import { normalizeGenerationConstraints } from "./normalizeConstraints";
import type { NormalizedGenerationConstraintSet } from "./analysisTypes";
import type { GenerationConstraintSet } from "./types";

export type ResolvedAnalysisConstraintsResult =
  | {
      ok: true;
      constraints: NormalizedGenerationConstraintSet;
      diagnostics: readonly ReturnType<typeof generationDiagnostic>[];
    }
  | {
      ok: false;
      constraints: null;
      diagnostics: readonly ReturnType<typeof generationDiagnostic>[];
    };

/**
 * Resolve and normalize generation constraints before analysis/planning.
 * Rejects contradictions (required/forbidden overlap, empty allowed set).
 */
export function resolveAnalysisConstraints(
  input: GenerationConstraintSet
): ResolvedAnalysisConstraintsResult {
  const normalized = normalizeGenerationConstraints(input);
  if (!normalized.ok || !normalized.constraints) {
    return {
      ok: false,
      constraints: null,
      diagnostics: sortGenerationDiagnostics([
        ...normalized.diagnostics,
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_ANALYSIS_CONSTRAINT_UNSATISFIABLE,
          "error",
          "Generation constraints are unsatisfiable for analysis",
          []
        ),
      ]),
    };
  }

  const diagnostics = [...normalized.diagnostics];

  if (
    normalized.constraints.maximumSimultaneousParts !== undefined &&
    normalized.constraints.maximumSimultaneousParts <
      (normalized.constraints.requiredInstrumentIds?.length ?? 0)
  ) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_ANALYSIS_CONSTRAINT_UNSATISFIABLE,
        "error",
        "maximumSimultaneousParts is less than required instrument count",
        [
          String(normalized.constraints.maximumSimultaneousParts),
          String(normalized.constraints.requiredInstrumentIds?.length ?? 0),
        ]
      )
    );
    return {
      ok: false,
      constraints: null,
      diagnostics: sortGenerationDiagnostics(diagnostics),
    };
  }

  return {
    ok: true,
    constraints: normalized.constraints,
    diagnostics: sortGenerationDiagnostics(diagnostics),
  };
}
