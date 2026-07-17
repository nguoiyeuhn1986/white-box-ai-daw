/** Phase 3G.6 — Full Score pedal / ottava / tremolo editing surface activation. */

export {
  resolveFullScorePedalOttavaTremoloTarget,
  tracksUnchanged,
  type FullScorePedalOttavaTremoloTarget,
  type FullScoreSelectedPerformanceMark,
  type SpanAnchorInput,
} from "./resolveFullScorePedalOttavaTremoloTarget";

export {
  resolveFullScorePedalCommands,
  resolveFullScoreOttavaCommands,
  resolveFullScoreTremoloCommands,
  type FullScorePedalCommandAvailability,
  type FullScoreOttavaCommandAvailability,
  type FullScoreTremoloCommandAvailability,
  type FullScorePedalOttavaTremoloCommandState,
} from "./pedalOttavaTremoloCommandPolicy";

export {
  shouldRouteFullScorePedalOttavaTremoloShortcut,
  type ShouldRouteFullScorePedalOttavaTremoloShortcutInput,
} from "./pedalOttavaTremoloKeyboardPolicy";

export type { CommitFullScorePedalOttavaTremoloResult } from "./applyFullScorePedalOttavaTremoloToStore";

export {
  applyFullScoreCreatePedalViaStore,
  applyFullScoreRemovePedalViaStore,
  setFullScorePedalKindViaStore,
  setFullScorePedalStyleViaStore,
  applyFullScoreAddPedalChangeViaStore,
  applyFullScoreCreateOttavaViaStore,
  applyFullScoreRemoveOttavaViaStore,
  setFullScoreOttavaKindViaStore,
  setFullScoreOttavaPlacementViaStore,
  setFullScoreOttavaTextViaStore,
  applyFullScoreAddSingleTremoloViaStore,
  applyFullScoreCreateBetweenTremoloViaStore,
  applyFullScoreRemoveTremoloViaStore,
  setFullScoreTremoloStrokesViaStore,
  deleteFullScoreSelectedPerformanceMarkViaStore,
} from "./applyFullScorePedalOttavaTremoloToStore";
