/**
 * Phase 2F.6A/B/C — Canonical performance-notation barrel.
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

export {
  documentInstrumentSupportsPedalNotation,
  instrumentSupportsPedalNotation,
  resolveDocumentPedalInstrumentId,
} from "@/lib/notation/performance/pedalCapability";

export {
  addPedalChange,
  comparePedalAnchors,
  createPedalSpan,
  findOverlappingPedal,
  pedalsOverlap,
  removePedalChange,
  removePedalSpan,
  resolvePedalAnchor,
  setPedalKind,
  setPedalStyle,
  updatePedalRange,
  type PedalAnchorInput,
  type PedalCommandResult,
} from "@/lib/notation/performance/pedalCommands";

export {
  listPedalInsertCommands,
  listPedalStyleCommands,
  resolvePedalCommands,
  resolvePedalRangeValidity,
  type PedalCommandsAvailability,
} from "@/lib/notation/performance/pedalCommandPolicy";

export {
  drawPedalFragmentsOnStave,
  fragmentPedalForMeasure,
  pedalFragmentsForMeasureStaff,
  preparePedalsFromState,
  type PedalVisualFragment,
  type PreparedPedal,
} from "@/lib/notation/performance/pedalRender";

export {
  compareOttavaAnchors,
  createOttavaSpan,
  findOverlappingOttava,
  ottavasOverlap,
  removeOttavaSpan,
  resolveOttavaAnchor,
  setOttavaKind,
  setOttavaPlacement,
  setOttavaText,
  updateOttavaRange,
  type OttavaAnchorInput,
  type OttavaCommandResult,
} from "@/lib/notation/performance/ottavaCommands";

export {
  listOttavaInsertCommands,
  listOttavaPlacementCommands,
  resolveOttavaCommands,
  resolveOttavaRangeValidity,
  type OttavaCommandsAvailability,
} from "@/lib/notation/performance/ottavaCommandPolicy";

export {
  defaultLabel as defaultOttavaLabel,
  drawOttavaFragmentsOnStave,
  fragmentOttavaForMeasure,
  ottavaFragmentsForMeasureStaff,
  prepareOttavasFromState,
  resolveOttavaSide,
  type OttavaVisualFragment,
  type PreparedOttava,
} from "@/lib/notation/performance/ottavaRender";
