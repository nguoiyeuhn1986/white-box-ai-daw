/**
 * Phase 3G.2 — Full Score tie/slur editing surface activation.
 */

export {
  resolveFullScoreRelationTarget,
  resolveFullScoreRelationTargetFromStore,
  tracksUnchanged,
  type FullScoreRelationTarget,
} from "./resolveFullScoreRelationTarget";

export {
  resolveFullScoreTieCommands,
  resolveFullScoreSlurCommands,
  listFullScoreTieCommands,
  listFullScoreSlurCommands,
  type FullScoreTieCommandAvailability,
  type FullScoreSlurCommandAvailability,
  type FullScoreRelationCommandState,
} from "./relationCommandPolicy";

export {
  isFullScoreRelationAllowedShortcut,
  shouldRouteFullScoreRelationShortcut,
  type ShouldRouteFullScoreRelationShortcutInput,
} from "./relationKeyboardPolicy";

export type { CommitFullScoreRelationResult } from "./applyFullScoreRelationToStore";

export {
  applyFullScoreTieCommandViaStore,
  setFullScoreTiePlacementViaStore,
  applyFullScoreSlurCommandViaStore,
  setFullScoreSlurPlacementViaStore,
  deleteFullScoreSelectedRelationViaStore,
} from "./applyFullScoreRelationToStore";
