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
