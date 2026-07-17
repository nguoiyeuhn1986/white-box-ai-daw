/**
 * Phase 3G.3 — Full Score tuplet/beam editing surface activation.
 */

export {
  resolveFullScoreTupletBeamTarget,
  tracksUnchanged,
  type FullScoreTupletBeamTarget,
  type FullScoreRhythmicRelationType,
} from "./resolveFullScoreTupletBeamTarget";

export {
  resolveFullScoreTupletCommands,
  resolveFullScoreBeamOverrideCommands,
  resolveFullScoreCrossStaffBeamCommands,
  type FullScoreTupletCommandAvailability,
  type FullScoreBeamOverrideCommandAvailability,
  type FullScoreCrossStaffBeamCommandAvailability,
  type FullScoreTupletBeamCommandState,
} from "./tupletBeamCommandPolicy";

export {
  isFullScoreTupletBeamAllowedShortcut,
  shouldRouteFullScoreTupletBeamShortcut,
  type ShouldRouteFullScoreTupletBeamShortcutInput,
} from "./tupletBeamKeyboardPolicy";

export type { CommitFullScoreTupletBeamResult } from "./applyFullScoreTupletBeamToStore";

export {
  applyFullScoreTupletCommandViaStore,
  setFullScoreTupletBracketViaStore,
  setFullScoreTupletNumberDisplayViaStore,
  applyFullScoreBeamOverrideCommandViaStore,
  applyFullScoreCrossStaffBeamCommandViaStore,
  deleteFullScoreSelectedTupletBeamViaStore,
} from "./applyFullScoreTupletBeamToStore";
