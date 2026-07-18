/**
 * Phase 3H.2–3H.6 — Full Score / store topology apply surface.
 */

export {
  commitAddInstrumentToStore,
  commitRemoveInstrumentToStore,
  commitReorderInstrumentToStore,
  commitReorderFamilyToStore,
  commitAddAuxiliaryStaffToStore,
  commitRemoveAuxiliaryStaffToStore,
  commitCreateDivisiStructureToStore,
  commitUpdateDivisiStructureToStore,
  commitReturnToUnisonToStore,
  commitRemoveDivisiStructureToStore,
  commitSetInstrumentDoublingToStore,
  commitAddInstrumentChangeToStore,
  commitUpdateInstrumentChangeToStore,
  commitRemoveInstrumentChangeToStore,
  type CommitFullScoreTopologyResult,
  type TopologyStoreHooks,
} from "./applyFullScoreTopologyToStore";
