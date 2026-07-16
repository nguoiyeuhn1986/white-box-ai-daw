/**
 * Phase 3F.8 — Stale clipboard destination after structural deletion (pure).
 * Clipboard fragments remain immutable; paste into a removed measure rejects.
 */

import type { MeasureId } from "@/types/orchestralScore";
import type { MeasureDefinition } from "@/types/scoreTimeline";
import {
  STRUCTURAL_HARDENING_DIAGNOSTIC_CODES,
} from "./structuralHardeningDiagnostics";
import {
  structuralDiagnostic,
  type StructuralEditDiagnostic,
} from "./diagnostics";

export type StructuralClipboardDestinationCheck = {
  ok: boolean;
  stale: boolean;
  diagnostics: readonly StructuralEditDiagnostic[];
};

/**
 * Reject paste destinations whose measureId was removed by a structural edit.
 * Does not mutate clipboard fragments.
 */
export function validateStructuralClipboardDestination(input: {
  destinationMeasureId: MeasureId;
  liveMeasures: readonly MeasureDefinition[];
  /** Optional explicit removed set from the last structural edit. */
  removedMeasureIds?: readonly MeasureId[];
}): StructuralClipboardDestinationCheck {
  const live = new Set(input.liveMeasures.map((m) => String(m.id)));
  const removed = new Set((input.removedMeasureIds ?? []).map(String));
  const dest = String(input.destinationMeasureId);

  if (live.has(dest)) {
    return { ok: true, stale: false, diagnostics: Object.freeze([]) };
  }

  const wasRemoved = removed.has(dest) || removed.size === 0;
  return {
    ok: false,
    stale: wasRemoved,
    diagnostics: Object.freeze([
      structuralDiagnostic(
        STRUCTURAL_HARDENING_DIAGNOSTIC_CODES.STRUCTURAL_CLIPBOARD_DESTINATION_STALE,
        "error",
        `Clipboard paste destination measure "${dest}" is stale after structural edit`,
        [dest]
      ),
    ]),
  };
}

/**
 * Assert a clipboard fragment snapshot was not mutated by a structural edit.
 */
export function assertClipboardFragmentImmutable(input: {
  beforeJson: string;
  afterJson: string;
}): { ok: boolean } {
  return { ok: input.beforeJson === input.afterJson };
}
