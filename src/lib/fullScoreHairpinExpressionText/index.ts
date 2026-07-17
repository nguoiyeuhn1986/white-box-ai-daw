/**
 * Phase 3G.5 — Full Score hairpin / expression-text editing surface activation.
 */

export {
  resolveFullScoreHairpinExpressionTarget,
  tracksUnchanged,
  type FullScoreHairpinExpressionTarget,
  type FullScoreSelectedHairpinExpressionMark,
} from "./resolveFullScoreHairpinExpressionTarget";

export {
  resolveFullScoreHairpinCommands,
  resolveFullScoreExpressionTextCommands,
  type FullScoreHairpinCommandAvailability,
  type FullScoreExpressionTextCommandAvailability,
  type FullScoreHairpinExpressionCommandState,
} from "./hairpinExpressionCommandPolicy";

export {
  shouldRouteFullScoreHairpinExpressionShortcut,
  type ShouldRouteFullScoreHairpinExpressionShortcutInput,
} from "./hairpinExpressionKeyboardPolicy";

export type { CommitFullScoreHairpinExpressionResult } from "./applyFullScoreHairpinExpressionToStore";

export {
  applyFullScoreCreateHairpinViaStore,
  applyFullScoreRemoveHairpinViaStore,
  setFullScoreHairpinKindViaStore,
  setFullScoreHairpinPlacementViaStore,
  applyFullScoreUpdateHairpinRangeViaStore,
  applyFullScoreAddExpressionTextViaStore,
  applyFullScoreUpdateExpressionTextViaStore,
  applyFullScoreRemoveExpressionTextViaStore,
  setFullScoreExpressionTextCategoryViaStore,
  setFullScoreExpressionTextPlacementViaStore,
  setFullScoreExpressionTextStyleViaStore,
  deleteFullScoreSelectedHairpinExpressionViaStore,
} from "./applyFullScoreHairpinExpressionToStore";
