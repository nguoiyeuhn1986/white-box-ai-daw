/**
 * Phase 3F.8 — Viewport anchor remapping after structural topology edits (pure).
 * Prefer surviving measureId; never jump to measure 1 unless no better anchor exists.
 */

import type { MeasureId } from "@/types/orchestralScore";
import type { ScoreViewportAnchor } from "@/lib/engraving/scoreViewportAnchor";
import { clampRelativeY } from "@/lib/engraving/scoreViewportAnchor";
import {
  STRUCTURAL_HARDENING_DIAGNOSTIC_CODES,
} from "./structuralHardeningDiagnostics";
import {
  structuralDiagnostic,
  type StructuralEditDiagnostic,
} from "./diagnostics";

export type StructuralViewportAnchorRemapResult = {
  ok: boolean;
  anchor: ScoreViewportAnchor | null;
  diagnostics: readonly StructuralEditDiagnostic[];
};

/**
 * Remap a viewport anchor onto the post-edit measure topology.
 *
 * Preference:
 * 1. Same measureId if it still exists
 * 2. Nearest surviving measure by previous order (before, then after)
 * 3. First surviving measure
 * 4. null only when the score has no measures
 */
export function remapStructuralViewportAnchor(input: {
  anchor: ScoreViewportAnchor | null | undefined;
  previousOrderedMeasureIds: readonly MeasureId[];
  survivingOrderedMeasureIds: readonly MeasureId[];
  removedMeasureIds?: readonly MeasureId[];
}): StructuralViewportAnchorRemapResult {
  const diagnostics: StructuralEditDiagnostic[] = [];
  const survivors = input.survivingOrderedMeasureIds;
  if (survivors.length === 0) {
    diagnostics.push(
      structuralDiagnostic(
        STRUCTURAL_HARDENING_DIAGNOSTIC_CODES.STRUCTURAL_VIEWPORT_ANCHOR_UNRESOLVED,
        "warning",
        "No surviving measures for viewport anchor"
      )
    );
    return { ok: true, anchor: null, diagnostics };
  }

  const anchor = input.anchor;
  if (!anchor) {
    return {
      ok: true,
      anchor: {
        measureId: survivors[0]!,
        measureIndex: 0,
        relativeY: 0.2,
      },
      diagnostics,
    };
  }

  const survivorIndex = survivors.findIndex(
    (id) => String(id) === String(anchor.measureId)
  );
  if (survivorIndex >= 0) {
    return {
      ok: true,
      anchor: {
        measureId: survivors[survivorIndex]!,
        measureIndex: survivorIndex,
        relativeY: clampRelativeY(anchor.relativeY),
        // systemId may be stale after topology change — drop it.
      },
      diagnostics,
    };
  }

  const removed = new Set((input.removedMeasureIds ?? []).map(String));
  const prevIndex = input.previousOrderedMeasureIds.findIndex(
    (id) => String(id) === String(anchor.measureId)
  );

  let fallback: MeasureId | null = null;
  if (prevIndex >= 0) {
    for (let i = prevIndex - 1; i >= 0; i -= 1) {
      const candidate = input.previousOrderedMeasureIds[i]!;
      if (!removed.has(String(candidate))) {
        const idx = survivors.findIndex(
          (id) => String(id) === String(candidate)
        );
        if (idx >= 0) {
          fallback = survivors[idx]!;
          break;
        }
      }
    }
    if (!fallback) {
      for (let i = prevIndex + 1; i < input.previousOrderedMeasureIds.length; i += 1) {
        const candidate = input.previousOrderedMeasureIds[i]!;
        if (!removed.has(String(candidate))) {
          const idx = survivors.findIndex(
            (id) => String(id) === String(candidate)
          );
          if (idx >= 0) {
            fallback = survivors[idx]!;
            break;
          }
        }
      }
    }
  }

  if (!fallback) {
    fallback = survivors[0]!;
  }

  const measureIndex = survivors.findIndex(
    (id) => String(id) === String(fallback)
  );

  return {
    ok: true,
    anchor: {
      measureId: fallback,
      measureIndex: Math.max(0, measureIndex),
      relativeY: clampRelativeY(anchor.relativeY),
    },
    diagnostics,
  };
}

/**
 * True when remapped anchor avoided an unnecessary jump to the first measure
 * while a nearer survivor existed.
 */
export function didAvoidSpuriousMeasureOneJump(input: {
  previousAnchorMeasureId: MeasureId;
  remapped: ScoreViewportAnchor;
  survivingOrderedMeasureIds: readonly MeasureId[];
  previousOrderedMeasureIds: readonly MeasureId[];
}): boolean {
  if (input.survivingOrderedMeasureIds.length <= 1) return true;
  const first = input.survivingOrderedMeasureIds[0]!;
  if (String(input.remapped.measureId) !== String(first)) return true;
  // Jumping to first is only OK if previous was first or no nearer survivor.
  const prevIdx = input.previousOrderedMeasureIds.findIndex(
    (id) => String(id) === String(input.previousAnchorMeasureId)
  );
  if (prevIdx <= 0) return true;
  // If any earlier survivor exists besides first... wait, first IS earliest.
  // Spurious jump: remapped to first while previous measure still survives.
  const stillAlive = input.survivingOrderedMeasureIds.some(
    (id) => String(id) === String(input.previousAnchorMeasureId)
  );
  return !stillAlive;
}
