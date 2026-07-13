/**
 * Phase 2F.5A/B — Canonical expressive mark surface + articulation editing.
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
