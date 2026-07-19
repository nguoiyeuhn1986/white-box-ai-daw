/**
 * Phase 4.1 — Deterministic normalization of orchestral semantics collections.
 */

import {
  ORCHESTRAL_DIAGNOSTIC_CODES,
  orchestralDiagnostic,
  type OrchestralDiagnostic,
} from "./diagnostics";
import type { OrchestralInstrumentSemantics } from "./types";

export type NormalizeOrchestralSemanticsResult = {
  ok: boolean;
  items: readonly OrchestralInstrumentSemantics[];
  diagnostics: readonly OrchestralDiagnostic[];
};

/**
 * Sort by registry id then project instrument id. Reject duplicate project IDs.
 * Does not mutate input array or item objects (returns new frozen array).
 */
export function normalizeOrchestralSemantics(
  items: readonly OrchestralInstrumentSemantics[]
): NormalizeOrchestralSemanticsResult {
  const diagnostics: OrchestralDiagnostic[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const key = String(item.instrumentId);
    if (seen.has(key)) {
      diagnostics.push(
        orchestralDiagnostic(
          ORCHESTRAL_DIAGNOSTIC_CODES.ORCHESTRAL_INSTRUMENT_ID_DUPLICATE,
          "error",
          "Duplicate project instrument id in semantics collection",
          [key]
        )
      );
    }
    seen.add(key);
  }

  const sorted = [...items].sort((a, b) => {
    const reg = a.registryInstrumentId.localeCompare(b.registryInstrumentId);
    if (reg !== 0) return reg;
    return String(a.instrumentId).localeCompare(String(b.instrumentId));
  });

  return {
    ok: diagnostics.length === 0,
    items: Object.freeze(sorted),
    diagnostics: Object.freeze(diagnostics),
  };
}
