/**
 * Phase 3H.9 — Thin ViaStore aliases for Full Score topology UI.
 * All paths go through commit*ToStore → command bus (no direct mutation).
 */

import type {
  AddAuxiliaryStaffPayloadV1,
  AddInstrumentChangePayloadV1,
  AddInstrumentPayloadV1,
  CreateDivisiStructurePayloadV1,
  RemoveAuxiliaryStaffPayloadV1,
  RemoveDivisiStructurePayloadV1,
  RemoveInstrumentChangePayloadV1,
  RemoveInstrumentPayloadV1,
  ReorderFamilyPayloadV1,
  ReorderInstrumentPayloadV1,
  ReturnToUnisonPayloadV1,
  SetInstrumentDoublingPayloadV1,
  SetInstrumentTranspositionPolicyPayloadV1,
  SetInstrumentVisibilityPayloadV1,
  SetStaffClefPolicyPayloadV1,
  SetStaffTypePayloadV1,
  UpdateDivisiStructurePayloadV1,
  UpdateInstrumentChangePayloadV1,
} from "@/lib/instrumentTopology";
import {
  commitAddAuxiliaryStaffToStore,
  commitAddInstrumentChangeToStore,
  commitAddInstrumentToStore,
  commitCreateDivisiStructureToStore,
  commitRemoveAuxiliaryStaffToStore,
  commitRemoveDivisiStructureToStore,
  commitRemoveInstrumentChangeToStore,
  commitRemoveInstrumentToStore,
  commitReorderFamilyToStore,
  commitReorderInstrumentToStore,
  commitReturnToUnisonToStore,
  commitSetInstrumentDoublingToStore,
  commitSetInstrumentTranspositionPolicyToStore,
  commitSetInstrumentVisibilityToStore,
  commitSetStaffClefPolicyToStore,
  commitSetStaffTypeToStore,
  commitUpdateDivisiStructureToStore,
  commitUpdateInstrumentChangeToStore,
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
