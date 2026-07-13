/**
 * Phase 2F.5A — Canonical expressive mark surface.
 */

export {
  buildStableArticulationId,
  buildStableDynamicMarkId,
  buildStableHairpinId,
  buildStableExpressionTextId,
} from "@/lib/notation/expressive/expressiveMarkIds";

export {
  validateArticulationAttachment,
  validateDynamicMark,
  validateHairpinSpan,
  validateExpressionTextMark,
  validateExpressiveMarkState,
  findDuplicateExpressiveMarkIds,
  type ExpressiveMarkContext,
} from "@/lib/notation/expressive/validateExpressiveMarks";
