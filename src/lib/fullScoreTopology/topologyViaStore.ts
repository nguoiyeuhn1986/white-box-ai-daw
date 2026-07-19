/**
 * Phase 3H.9 / 4.9 — Thin ViaStore aliases for Full Score topology UI.
 * All paths go through commit*ToStore → command bus (no direct mutation).
 */

import type {
  AddAuxiliaryStaffPayloadV1,
  AddInstrumentChangePayloadV1,
  AddInstrumentPayloadV1,
  CreateCondensingGroupPayloadV1,
  CreateCueDirectivePayloadV1,
  CreateDivisiStructurePayloadV1,
  CreatePartDefinitionPayloadV1,
  CreatePercussionMapPayloadV1,
  CreateSectionModeSpanPayloadV1,
  RemoveAuxiliaryStaffPayloadV1,
  RemoveCondensingGroupPayloadV1,
  RemoveCueDirectivePayloadV1,
  RemoveDivisiStructurePayloadV1,
  RemoveInstrumentChangePayloadV1,
  RemoveInstrumentPayloadV1,
  RemovePartDefinitionPayloadV1,
  RemovePercussionMapPayloadV1,
  RemoveSectionModeSpanPayloadV1,
  ReorderFamilyPayloadV1,
  ReorderInstrumentPayloadV1,
  ReturnToUnisonPayloadV1,
  SetDivisiAssignmentPayloadV1,
  SetInstrumentDoublingPayloadV1,
  SetInstrumentTranspositionPolicyPayloadV1,
  SetInstrumentVisibilityPayloadV1,
  SetPercussionNoteheadPayloadV1,
  SetPercussionSoundPayloadV1,
  SetStaffClefPolicyPayloadV1,
  SetStaffTypePayloadV1,
  UpdateCondensingGroupPayloadV1,
  UpdateCueDirectivePayloadV1,
  UpdateDivisiStructurePayloadV1,
  UpdateInstrumentChangePayloadV1,
  UpdatePartDefinitionPayloadV1,
  UpdatePercussionMapPayloadV1,
  UpdateSectionModeSpanPayloadV1,
} from "@/lib/instrumentTopology";
import {
  commitAddAuxiliaryStaffToStore,
  commitAddInstrumentChangeToStore,
  commitAddInstrumentToStore,
  commitCreateCondensingGroupToStore,
  commitCreateCueDirectiveToStore,
  commitCreateDivisiStructureToStore,
  commitCreatePartDefinitionToStore,
  commitCreatePercussionMapToStore,
  commitCreateSectionModeSpanToStore,
  commitRemoveAuxiliaryStaffToStore,
  commitRemoveCondensingGroupToStore,
  commitRemoveCueDirectiveToStore,
  commitRemoveDivisiStructureToStore,
  commitRemoveInstrumentChangeToStore,
  commitRemoveInstrumentToStore,
  commitRemovePartDefinitionToStore,
  commitRemovePercussionMapToStore,
  commitRemoveSectionModeSpanToStore,
  commitReorderFamilyToStore,
  commitReorderInstrumentToStore,
  commitReturnToUnisonToStore,
  commitSetDivisiAssignmentToStore,
  commitSetInstrumentDoublingToStore,
  commitSetInstrumentTranspositionPolicyToStore,
  commitSetInstrumentVisibilityToStore,
  commitSetPercussionNoteheadToStore,
  commitSetPercussionSoundToStore,
  commitSetStaffClefPolicyToStore,
  commitSetStaffTypeToStore,
  commitUpdateCondensingGroupToStore,
  commitUpdateCueDirectiveToStore,
  commitUpdateDivisiStructureToStore,
  commitUpdateInstrumentChangeToStore,
  commitUpdatePartDefinitionToStore,
  commitUpdatePercussionMapToStore,
  commitUpdateSectionModeSpanToStore,
  type CommitFullScoreTopologyResult,
  type TopologyStoreHooks,
} from "./applyFullScoreTopologyToStore";

export function addFullScoreInstrumentViaStore(
  hooks: TopologyStoreHooks,
  payload: AddInstrumentPayloadV1
): CommitFullScoreTopologyResult {
  return commitAddInstrumentToStore({ hooks, payload });
}

export function removeFullScoreInstrumentViaStore(
  hooks: TopologyStoreHooks,
  payload: RemoveInstrumentPayloadV1,
  options?: { confirmDestructive?: boolean }
): CommitFullScoreTopologyResult {
  return commitRemoveInstrumentToStore({ hooks, payload, options });
}

export function reorderFullScoreInstrumentViaStore(
  hooks: TopologyStoreHooks,
  payload: ReorderInstrumentPayloadV1
): CommitFullScoreTopologyResult {
  return commitReorderInstrumentToStore({ hooks, payload });
}

export function reorderFullScoreFamilyViaStore(
  hooks: TopologyStoreHooks,
  payload: ReorderFamilyPayloadV1
): CommitFullScoreTopologyResult {
  return commitReorderFamilyToStore({ hooks, payload });
}

export function addFullScoreAuxiliaryStaffViaStore(
  hooks: TopologyStoreHooks,
  payload: AddAuxiliaryStaffPayloadV1
): CommitFullScoreTopologyResult {
  return commitAddAuxiliaryStaffToStore({ hooks, payload });
}

export function removeFullScoreAuxiliaryStaffViaStore(
  hooks: TopologyStoreHooks,
  payload: RemoveAuxiliaryStaffPayloadV1,
  options?: { confirmDestructive?: boolean }
): CommitFullScoreTopologyResult {
  return commitRemoveAuxiliaryStaffToStore({ hooks, payload, options });
}

export function createFullScoreDivisiViaStore(
  hooks: TopologyStoreHooks,
  payload: CreateDivisiStructurePayloadV1
): CommitFullScoreTopologyResult {
  return commitCreateDivisiStructureToStore({ hooks, payload });
}

export function updateFullScoreDivisiViaStore(
  hooks: TopologyStoreHooks,
  payload: UpdateDivisiStructurePayloadV1
): CommitFullScoreTopologyResult {
  return commitUpdateDivisiStructureToStore({ hooks, payload });
}

export function returnFullScoreToUnisonViaStore(
  hooks: TopologyStoreHooks,
  payload: ReturnToUnisonPayloadV1
): CommitFullScoreTopologyResult {
  return commitReturnToUnisonToStore({ hooks, payload });
}

export function removeFullScoreDivisiViaStore(
  hooks: TopologyStoreHooks,
  payload: RemoveDivisiStructurePayloadV1,
  options?: { confirmDestructive?: boolean }
): CommitFullScoreTopologyResult {
  return commitRemoveDivisiStructureToStore({ hooks, payload, options });
}

export function setFullScoreInstrumentDoublingViaStore(
  hooks: TopologyStoreHooks,
  payload: SetInstrumentDoublingPayloadV1
): CommitFullScoreTopologyResult {
  return commitSetInstrumentDoublingToStore({ hooks, payload });
}

export function addFullScoreInstrumentChangeViaStore(
  hooks: TopologyStoreHooks,
  payload: AddInstrumentChangePayloadV1
): CommitFullScoreTopologyResult {
  return commitAddInstrumentChangeToStore({ hooks, payload });
}

export function updateFullScoreInstrumentChangeViaStore(
  hooks: TopologyStoreHooks,
  payload: UpdateInstrumentChangePayloadV1
): CommitFullScoreTopologyResult {
  return commitUpdateInstrumentChangeToStore({ hooks, payload });
}

export function removeFullScoreInstrumentChangeViaStore(
  hooks: TopologyStoreHooks,
  payload: RemoveInstrumentChangePayloadV1
): CommitFullScoreTopologyResult {
  return commitRemoveInstrumentChangeToStore({ hooks, payload });
}

export function setFullScoreStaffClefPolicyViaStore(
  hooks: TopologyStoreHooks,
  payload: SetStaffClefPolicyPayloadV1
): CommitFullScoreTopologyResult {
  return commitSetStaffClefPolicyToStore({ hooks, payload });
}

export function setFullScoreStaffTypeViaStore(
  hooks: TopologyStoreHooks,
  payload: SetStaffTypePayloadV1
): CommitFullScoreTopologyResult {
  return commitSetStaffTypeToStore({ hooks, payload });
}

export function setFullScoreInstrumentTranspositionPolicyViaStore(
  hooks: TopologyStoreHooks,
  payload: SetInstrumentTranspositionPolicyPayloadV1
): CommitFullScoreTopologyResult {
  return commitSetInstrumentTranspositionPolicyToStore({ hooks, payload });
}

export function setFullScoreInstrumentVisibilityViaStore(
  hooks: TopologyStoreHooks,
  payload: SetInstrumentVisibilityPayloadV1
): CommitFullScoreTopologyResult {
  return commitSetInstrumentVisibilityToStore({ hooks, payload });
}

export function createFullScoreSectionModeSpanViaStore(
  hooks: TopologyStoreHooks,
  payload: CreateSectionModeSpanPayloadV1
): CommitFullScoreTopologyResult {
  return commitCreateSectionModeSpanToStore({ hooks, payload });
}

export function updateFullScoreSectionModeSpanViaStore(
  hooks: TopologyStoreHooks,
  payload: UpdateSectionModeSpanPayloadV1
): CommitFullScoreTopologyResult {
  return commitUpdateSectionModeSpanToStore({ hooks, payload });
}

export function removeFullScoreSectionModeSpanViaStore(
  hooks: TopologyStoreHooks,
  payload: RemoveSectionModeSpanPayloadV1
): CommitFullScoreTopologyResult {
  return commitRemoveSectionModeSpanToStore({ hooks, payload });
}

export function setFullScoreDivisiAssignmentViaStore(
  hooks: TopologyStoreHooks,
  payload: SetDivisiAssignmentPayloadV1
): CommitFullScoreTopologyResult {
  return commitSetDivisiAssignmentToStore({ hooks, payload });
}

export function createFullScoreCueDirectiveViaStore(
  hooks: TopologyStoreHooks,
  payload: CreateCueDirectivePayloadV1
): CommitFullScoreTopologyResult {
  return commitCreateCueDirectiveToStore({ hooks, payload });
}

export function updateFullScoreCueDirectiveViaStore(
  hooks: TopologyStoreHooks,
  payload: UpdateCueDirectivePayloadV1
): CommitFullScoreTopologyResult {
  return commitUpdateCueDirectiveToStore({ hooks, payload });
}

export function removeFullScoreCueDirectiveViaStore(
  hooks: TopologyStoreHooks,
  payload: RemoveCueDirectivePayloadV1
): CommitFullScoreTopologyResult {
  return commitRemoveCueDirectiveToStore({ hooks, payload });
}

export function createFullScorePartDefinitionViaStore(
  hooks: TopologyStoreHooks,
  payload: CreatePartDefinitionPayloadV1
): CommitFullScoreTopologyResult {
  return commitCreatePartDefinitionToStore({ hooks, payload });
}

export function updateFullScorePartDefinitionViaStore(
  hooks: TopologyStoreHooks,
  payload: UpdatePartDefinitionPayloadV1
): CommitFullScoreTopologyResult {
  return commitUpdatePartDefinitionToStore({ hooks, payload });
}

export function removeFullScorePartDefinitionViaStore(
  hooks: TopologyStoreHooks,
  payload: RemovePartDefinitionPayloadV1
): CommitFullScoreTopologyResult {
  return commitRemovePartDefinitionToStore({ hooks, payload });
}

export function createFullScoreCondensingGroupViaStore(
  hooks: TopologyStoreHooks,
  payload: CreateCondensingGroupPayloadV1
): CommitFullScoreTopologyResult {
  return commitCreateCondensingGroupToStore({ hooks, payload });
}

export function updateFullScoreCondensingGroupViaStore(
  hooks: TopologyStoreHooks,
  payload: UpdateCondensingGroupPayloadV1
): CommitFullScoreTopologyResult {
  return commitUpdateCondensingGroupToStore({ hooks, payload });
}

export function removeFullScoreCondensingGroupViaStore(
  hooks: TopologyStoreHooks,
  payload: RemoveCondensingGroupPayloadV1
): CommitFullScoreTopologyResult {
  return commitRemoveCondensingGroupToStore({ hooks, payload });
}

export function createFullScorePercussionMapViaStore(
  hooks: TopologyStoreHooks,
  payload: CreatePercussionMapPayloadV1
): CommitFullScoreTopologyResult {
  return commitCreatePercussionMapToStore({ hooks, payload });
}

export function updateFullScorePercussionMapViaStore(
  hooks: TopologyStoreHooks,
  payload: UpdatePercussionMapPayloadV1
): CommitFullScoreTopologyResult {
  return commitUpdatePercussionMapToStore({ hooks, payload });
}

export function removeFullScorePercussionMapViaStore(
  hooks: TopologyStoreHooks,
  payload: RemovePercussionMapPayloadV1
): CommitFullScoreTopologyResult {
  return commitRemovePercussionMapToStore({ hooks, payload });
}

export function setFullScorePercussionSoundViaStore(
  hooks: TopologyStoreHooks,
  payload: SetPercussionSoundPayloadV1
): CommitFullScoreTopologyResult {
  return commitSetPercussionSoundToStore({ hooks, payload });
}

export function setFullScorePercussionNoteheadViaStore(
  hooks: TopologyStoreHooks,
  payload: SetPercussionNoteheadPayloadV1
): CommitFullScoreTopologyResult {
  return commitSetPercussionNoteheadToStore({ hooks, payload });
}
