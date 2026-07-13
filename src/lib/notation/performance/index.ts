/**
 * Phase 2F.6A/B/C/D — Canonical performance-notation barrel.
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

export {
  addSingleEventTremolo,
  createBetweenEventTremolo,
  findBetweenTremoloForSelection,
  findSingleTremoloForSelection,
  normalizeTremolosAfterNoteDeletion,
  removeBetweenEventTremolo,
  removeSingleEventTremolo,
  resolveTremoloTargetsFromSelection,
  setBetweenEventTremoloStrokes,
  setSingleEventTremoloStrokes,
  type ResolvedTremoloEvent,
  type TremoloCommandResult,
} from "@/lib/notation/performance/tremoloCommands";

export {
  listBetweenTremoloCommands,
  listTremoloStrokeCommands,
  resolveTremoloCommands,
  type TremoloCommandsAvailability,
} from "@/lib/notation/performance/tremoloCommandPolicy";

export {
  applySingleTremoloToStaveNote,
  betweenTremolosFromPrepared,
  drawBetweenEventTremolos,
  prepareTremolosFromState,
  singleTremolosForTickableNoteIds,
  type PreparedBetweenTremolo,
  type PreparedSingleTremolo,
  type PreparedTremolo,
} from "@/lib/notation/performance/tremoloRender";

export {
  addArpeggioMark,
  findArpeggioForSelection,
  normalizeArpeggioMarksAfterNoteDeletion,
  removeArpeggioMark,
  resolveArpeggioTargetFromSelection,
  setArpeggioDirection,
  setArpeggioSpansStaves,
  setArpeggioStyle,
  type ArpeggioCommandResult,
} from "@/lib/notation/performance/arpeggioCommands";

export {
  listArpeggioDirectionCommands,
  listArpeggioInsertCommands,
  listArpeggioStyleCommands,
  resolveArpeggioCommands,
  type ArpeggioCommandsAvailability,
} from "@/lib/notation/performance/arpeggioCommandPolicy";

export {
  applyArpeggioToStaveNote,
  arpeggioStrokeType,
  arpeggiosForTickableNoteIds,
  drawPairedStaffArpeggios,
  prepareArpeggiosFromState,
  type PreparedArpeggio,
} from "@/lib/notation/performance/arpeggioRender";

export {
  createGlissandoRelation,
  findGlissandoForSelection,
  normalizeGlissandosAfterNoteDeletion,
  removeGlissandoRelation,
  resolveGlissandoEndpointsFromSelection,
  setGlissandoKind,
  setGlissandoLineStyle,
  setGlissandoText,
  type GlissandoCommandResult,
} from "@/lib/notation/performance/glissandoCommands";

export {
  listGlissandoInsertCommands,
  listGlissandoLineStyleCommands,
  listGlissandoTextCommands,
  resolveGlissandoCommands,
  type GlissandoCommandsAvailability,
} from "@/lib/notation/performance/glissandoCommandPolicy";

export {
  buildPerformanceMarkHit,
  clearPerformanceMarkHitboxes,
  createEmptyPerformanceMarkHitboxRegistry,
  findPerformanceMarkAtPoint,
  registerPerformanceMarkHitbox,
  toSelectedPerformanceMark,
  type PerformanceMarkHitboxRegistry,
} from "@/lib/notation/performance/performanceMarkHitboxes";

export { rebuildPerformanceMarkHitboxesAfterPaint } from "@/lib/notation/performance/rebuildPerformanceMarkHitboxes";

export {
  drawGlissandoRelations,
  prepareGlissandosFromState,
  segmentGlissandoForMountedNotes,
  type GlissandoRenderFragment,
  type PreparedGlissando,
} from "@/lib/notation/performance/glissandoRender";
