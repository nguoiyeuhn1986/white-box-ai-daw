/**
 * Phase 3G.4 — Full Score articulation/dynamic editing surface activation.
 */

export {
  resolveFullScoreArticulationDynamicTarget,
  tracksUnchanged,
  type FullScoreArticulationDynamicTarget,
  type FullScoreSelectedExpressiveMark,
} from "./resolveFullScoreArticulationDynamicTarget";

export {
  resolveFullScoreArticulationCommands,
  resolveFullScoreDynamicCommands,
  type FullScoreArticulationCommandAvailability,
  type FullScoreDynamicCommandAvailability,
  type FullScoreExpressiveCommandState,
} from "./articulationDynamicCommandPolicy";

export {
  shouldRouteFullScoreArticulationDynamicShortcut,
  type ShouldRouteFullScoreArticulationDynamicShortcutInput,
} from "./articulationDynamicKeyboardPolicy";

export type { CommitFullScoreArticulationDynamicResult } from "./applyFullScoreArticulationDynamicToStore";

export {
  applyFullScoreAddArticulationViaStore,
  applyFullScoreRemoveArticulationViaStore,
  setFullScoreArticulationKindViaStore,
  setFullScoreArticulationPlacementViaStore,
  applyFullScoreAddDynamicViaStore,
  applyFullScoreReplaceDynamicViaStore,
  applyFullScoreRemoveDynamicViaStore,
  setFullScoreDynamicPlacementViaStore,
  deleteFullScoreSelectedExpressiveMarkViaStore,
} from "./applyFullScoreArticulationDynamicToStore";
