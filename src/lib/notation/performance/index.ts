/**
 * Phase 2F.6A — Canonical performance-notation barrel.
 */

export {
  buildStableArpeggioId,
  buildStableBetweenTremoloId,
  buildStableGlissandoId,
  buildStableOttavaSpanId,
  buildStablePedalSpanId,
  buildStableSingleTremoloId,
} from "@/lib/notation/performance/performanceMarkIds";

export {
  findDuplicatePerformanceMarkIds,
  validateArpeggioMark,
  validateBetweenEventTremolo,
  validateGlissandoRelation,
  validateOttavaSpan,
  validatePedalSpan,
  validatePerformanceMarkState,
  validateSingleEventTremolo,
  validateTremoloMark,
  type PerformanceMarkContext,
} from "@/lib/notation/performance/validatePerformanceMarks";
