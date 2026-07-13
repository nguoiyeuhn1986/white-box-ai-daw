/**
 * Phase 2F.4A — Canonical notation relations (data model surface).
 */

export {
  buildStableTieRelationId,
  buildStableSlurRelationId,
  buildStableTupletGroupId,
  buildStableBeamOverrideId,
} from "@/lib/notation/relations/relationIds";

export {
  validateTieRelation,
  validateSlurRelation,
  validateTupletGroup,
  validateBeamOverride,
  validateTieRelationState,
  validateSlurRelationState,
  validateTupletGroupState,
  validateBeamOverrideState,
  findDuplicateRelationIds,
  tiesAndSlursAreDistinctModels,
  type NoteRelationContext,
} from "@/lib/notation/relations/validateNotationRelations";

export {
  createEmptyRelationHitboxRegistry,
  clearRelationHitboxes,
  beginRelationHitboxPaint,
  registerNoteheadHitbox,
  registerRelationHitbox,
  buildRelationHitFromNoteBounds,
  findNoteheadAtPoint,
  findRelationAtPoint,
  resolveNotationPointerHit,
  toSelectedNotationRelation,
  relationRectFromVexBounds,
  type NoteheadHitbox,
  type NotationRelationHitboxRegistry,
} from "@/lib/notation/relations/relationHitboxes";

export { rebuildRelationHitboxesAfterPaint } from "@/lib/notation/relations/rebuildRelationHitboxes";

export {
  removeTieRelationById,
  setTiePlacementById,
  removeSlurRelationById,
  setSlurPlacementById,
  removeTupletGroupById,
  setTupletBracketById,
  setTupletNumberDisplayById,
  removeBeamOverrideById,
  describeSelectedRelation,
} from "@/lib/notation/relations/notationRelationSelectionCommands";
