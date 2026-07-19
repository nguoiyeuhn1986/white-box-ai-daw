/**
 * Phase 5.1 — Branded generation identity helpers.
 *
 * Plan-local IDs are never canonical NoteId values.
 */

import type { EditingIdFactory } from "@/lib/editing/commandBus";
import type {
  GenerationAnalysisId,
  GenerationLocalId,
  GenerationPlanId,
  GenerationRequestId,
} from "./types";

export function asGenerationRequestId(id: string): GenerationRequestId {
  return id as GenerationRequestId;
}

export function asGenerationPlanId(id: string): GenerationPlanId {
  return id as GenerationPlanId;
}

export function asGenerationLocalId(id: string): GenerationLocalId {
  return id as GenerationLocalId;
}

export function asGenerationAnalysisId(id: string): GenerationAnalysisId {
  return id as GenerationAnalysisId;
}

export type GenerationIdFactory = {
  nextRequestId(): GenerationRequestId;
  nextPlanId(): GenerationPlanId;
  nextLocalId(kind?: string): GenerationLocalId;
  nextAnalysisId(): GenerationAnalysisId;
};

/**
 * Derives generation IDs from EditingIdFactory — no Date.now / Math.random /
 * mutable module counters.
 */
export function createGenerationIdFactory(
  editingIds: EditingIdFactory
): GenerationIdFactory {
  return {
    nextRequestId() {
      return asGenerationRequestId(
        `gen-req-${editingIds.nextCommandId()}`
      );
    },
    nextPlanId() {
      return asGenerationPlanId(`gen-plan-${editingIds.nextCommandId()}`);
    },
    nextLocalId(kind = "event") {
      return asGenerationLocalId(
        `gen-local-${kind}-${editingIds.nextCommandId()}`
      );
    },
    nextAnalysisId() {
      return asGenerationAnalysisId(
        `gen-analysis-${editingIds.nextCommandId()}`
      );
    },
  };
}
