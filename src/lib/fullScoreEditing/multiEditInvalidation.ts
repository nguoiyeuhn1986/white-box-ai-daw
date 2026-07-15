/**
 * Phase 3D.6 — Invalidation helpers for multi-instrument edit transactions.
 */

import type { EditCommandDiagnostic, EditChangeSet } from "@/lib/editing/commandBus/types";
import {
  deriveEditInvalidationPlan,
  type EditInvalidationPlan,
  type EditSystemMapping,
} from "@/lib/editing/commandBus/invalidationPlan";
import {
  MULTI_EDIT_DIAGNOSTIC_CODES,
  multiEditDiagnostic,
} from "./multiEditDiagnostics";

export type DeriveFullScoreMultiEditInvalidationResult = {
  plan: EditInvalidationPlan;
  diagnostics: EditCommandDiagnostic[];
  usedConservativeFallback: boolean;
};

/**
 * Derive invalidation for a merged multi-instrument ChangeSet.
 * Precise when mapping is reliable; otherwise conservative + diagnostic.
 * Ordinary note edits never request topology invalidation.
 */
export function deriveFullScoreMultiEditInvalidation(input: {
  changeSet: EditChangeSet;
  systemMapping?: EditSystemMapping;
}): DeriveFullScoreMultiEditInvalidationResult {
  const plan = deriveEditInvalidationPlan({
    changeSet: input.changeSet,
    systemMapping: input.systemMapping,
  });

  // Ordinary note / routing edits must not mark topology.
  const normalized: EditInvalidationPlan = {
    ...plan,
    invalidateTopology: false,
  };

  const usedConservativeFallback =
    normalized.invalidateAllSystems === true &&
    input.changeSet.structuralChange !== true;

  const diagnostics: EditCommandDiagnostic[] = [];
  if (usedConservativeFallback) {
    diagnostics.push(
      multiEditDiagnostic(
        MULTI_EDIT_DIAGNOSTIC_CODES.MULTI_EDIT_INVALIDATION_FALLBACK,
        "warning",
        "Multi-instrument invalidation fell back to all systems"
      )
    );
  }

  return {
    plan: normalized,
    diagnostics,
    usedConservativeFallback,
  };
}
