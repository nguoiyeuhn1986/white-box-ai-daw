/**
 * Phase 3F.1 — Deterministic measure ID minting via EditingIdFactory.
 * Never uses crypto, Date.now, Math.random, or mutable globals.
 */

import type { EditingIdFactory } from "@/lib/editing/commandBus";
import { asMeasureId, type MeasureId } from "@/types/orchestralScore";

export type StructuralMeasureIdFactory = {
  nextMeasureId(): MeasureId;
};

/**
 * Derive opaque MeasureIds from the command-bus EditingIdFactory sequence.
 */
export function createStructuralMeasureIdFactory(
  idFactory: EditingIdFactory,
  prefix = "m-struct"
): StructuralMeasureIdFactory {
  return {
    nextMeasureId() {
      const cmd = String(idFactory.nextCommandId());
      return asMeasureId(`${prefix}-${cmd}`);
    },
  };
}
