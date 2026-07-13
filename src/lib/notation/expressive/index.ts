/**
 * Phase 2F.5A/B/C/D/E — Canonical expressive mark surface + editing.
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
  hairpinSpansOverlap,
  type ExpressiveMarkContext,
} from "@/lib/notation/expressive/validateExpressiveMarks";

export {
  addArticulation,
  removeArticulation,
  setArticulationPlacement,
  resolveArticulationTargetsFromSelection,
  type ArticulationCommandResult,
  type AddArticulationInput,
  type RemoveArticulationInput,
  type SetArticulationPlacementInput,
} from "@/lib/notation/expressive/articulationCommands";

export {
  resolveArticulationCommands,
  listArticulationAddCommands,
  listArticulationPlacementCommands,
  type ArticulationCommandsAvailability,
  type ArticulationCommandState,
  type ResolveArticulationCommandsInput,
} from "@/lib/notation/expressive/articulationCommandPolicy";

export {
  prepareArticulationsFromState,
  articulationsForTickableNoteIds,
  buildArticulationRenderSpecs,
  applyArticulationSpecsToStaveNote,
  resolveArticulationSide,
  articulationVfCode,
  sortArticulationsForStack,
  stemDirectionFromStaveNote,
  attachmentToPrepared,
  ARTICULATION_VF_CODE,
  type PreparedArticulation,
  type ArticulationRenderSpec,
  type ArticulationSide,
} from "@/lib/notation/expressive/articulationRender";

export {
  addDynamicMark,
  replaceDynamicMark,
  removeDynamicMark,
  setDynamicPlacement,
  resolveDynamicAnchorFromCaret,
  findDynamicAtAnchor,
  type DynamicCommandResult,
  type DynamicCaretAnchorInput,
  type AddDynamicMarkInput,
  type ReplaceDynamicMarkInput,
  type RemoveDynamicMarkInput,
  type SetDynamicPlacementInput,
} from "@/lib/notation/expressive/dynamicCommands";

export {
  resolveDynamicCommands,
  listDynamicInsertCommands,
  listDynamicPlacementCommands,
  type DynamicCommandsAvailability,
  type DynamicCommandState,
  type ResolveDynamicCommandsInput,
} from "@/lib/notation/expressive/dynamicCommandPolicy";

export {
  prepareDynamicsFromState,
  dynamicsForMeasureStaff,
  drawDynamicsOnStave,
  resolveDynamicSide,
  rationalToBeatInMeasure,
  createTextDynamicsForMark,
  type PreparedDynamicMark,
  type DynamicSide,
} from "@/lib/notation/expressive/dynamicRender";

export {
  createHairpin,
  removeHairpin,
  setHairpinKind,
  setHairpinPlacement,
  updateHairpinRange,
  resolveHairpinAnchor,
  resolveHairpinRangeFromNotes,
  compareHairpinAnchors,
  hairpinsOverlap,
  findOverlappingHairpin,
  type HairpinCommandResult,
  type HairpinAnchorInput,
  type CreateHairpinInput,
  type RemoveHairpinInput,
  type SetHairpinKindInput,
  type SetHairpinPlacementInput,
  type UpdateHairpinRangeInput,
} from "@/lib/notation/expressive/hairpinCommands";

export {
  resolveHairpinCommands,
  resolveHairpinRangeValidity,
  listHairpinInsertCommands,
  listHairpinPlacementCommands,
  type HairpinCommandsAvailability,
  type HairpinCommandState,
  type ResolveHairpinCommandsInput,
} from "@/lib/notation/expressive/hairpinCommandPolicy";

export {
  prepareHairpinsFromState,
  fragmentHairpinForMeasure,
  hairpinFragmentsForMeasureStaff,
  drawHairpinFragmentsOnStave,
  resolveHairpinSide,
  type PreparedHairpin,
  type HairpinVisualFragment,
  type HairpinFragmentKind,
  type HairpinSide,
} from "@/lib/notation/expressive/hairpinRender";

export {
  addExpressionText,
  updateExpressionText,
  removeExpressionText,
  setExpressionTextPlacement,
  setExpressionTextStyle,
  resolveExpressionTextAnchorFromCaret,
  findExpressionTextAtAnchor,
  sanitizeExpressionPlainText,
  type ExpressionTextCommandResult,
  type ExpressionTextCaretAnchorInput,
  type AddExpressionTextInput,
  type UpdateExpressionTextInput,
  type RemoveExpressionTextInput,
  type SetExpressionTextPlacementInput,
  type SetExpressionTextStyleInput,
} from "@/lib/notation/expressive/expressionTextCommands";

export {
  resolveExpressionTextCommands,
  listExpressionTextAddCommands,
  listExpressionTextPlacementCommands,
  listExpressionTextStyleCommands,
  type ExpressionTextCommandsAvailability,
  type ExpressionTextCommandState,
  type ResolveExpressionTextCommandsInput,
} from "@/lib/notation/expressive/expressionTextCommandPolicy";

export {
  prepareExpressionTextsFromState,
  expressionTextsForMeasureStaff,
  drawExpressionTextsOnStave,
  resolveExpressionTextSide,
  resolveExpressionTextRenderStyle,
  type PreparedExpressionText,
  type ExpressionTextSide,
} from "@/lib/notation/expressive/expressionTextRender";

export {
  createEmptyExpressiveMarkHitboxRegistry,
  clearExpressiveMarkHitboxes,
  beginExpressiveMarkHitboxPaint,
  registerExpressiveMarkHitbox,
  buildExpressiveMarkHit,
  findExpressiveMarkAtPoint,
  toSelectedExpressiveMark,
  resolvePartPointerHit,
  type ExpressiveMarkHitboxRegistry,
} from "@/lib/notation/expressive/expressiveMarkHitboxes";

export {
  rebuildExpressiveMarkHitboxesAfterPaint,
  type MeasureStaffPaintGeometry,
  type RebuildExpressiveMarkHitboxesInput,
} from "@/lib/notation/expressive/rebuildExpressiveMarkHitboxes";
