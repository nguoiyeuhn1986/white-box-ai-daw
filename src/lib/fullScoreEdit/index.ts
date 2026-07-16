/**
 * Phase 3D.7 — Full Score note-edit store/API surface.
 */

export type {
  FullScoreEditStoreHooks,
  CommitFullScoreEditResult,
  MoveFullScoreSelectionInTimeInput,
} from "./applyFullScoreEditToStore";

export {
  deleteFullScoreSelectionViaStore,
  repitchFullScoreSelectionViaStore,
  setFullScoreSelectionDurationViaStore,
  moveFullScoreSelectionInTimeViaStore,
  reassignFullScoreSelectionStaffViaStore,
  reassignFullScoreSelectionVoiceViaStore,
} from "./applyFullScoreEditToStore";

export {
  isFullScoreEditAllowedShortcut,
  shouldHandleFullScoreEditShortcut,
  shouldRouteFullScoreEditShortcut,
  type ShouldHandleFullScoreEditShortcutInput,
} from "./editKeyboardPolicy";

export {
  resolveFullScoreStaffTargetsByDirection,
  resolveFullScoreVoiceTargetsByOrdinal,
  selectionHasFullScoreNotes,
  selectionIsNoteOrChordEdit,
} from "./resolveEditTargets";

export {
  resolveFullScoreStaffMoveCommands,
  resolveFullScoreVoiceAssignCommands,
  canResolveFullScoreStaffMove,
} from "./editCommandPolicy";

export {
  parsePitchStringToFullScoreInput,
  transposePitchStringSemitones,
  transposeFullScorePitchSemitones,
  transposePitchWithSpellingPolicy,
  transposePitchDiatonicSteps,
  buildRepitchChangesFromAbsolutePitch,
  buildRepitchChangesFromSemitoneDelta,
  buildRepitchChangesFromTransposeInterval,
} from "./pitchEdit";
