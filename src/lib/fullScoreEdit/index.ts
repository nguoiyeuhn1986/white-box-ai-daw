/**
 * Phase 3D.7 / 3E.9 — Full Score note-edit + clipboard store/API surface.
 */

export type {
  FullScoreEditStoreHooks,
  CommitFullScoreEditResult,
  MoveFullScoreSelectionInTimeInput,
} from "./applyFullScoreEditToStore";

export {
  deleteFullScoreSelectionViaStore,
  repitchFullScoreSelectionViaStore,
  transposeFullScoreSelectionViaStore,
  setFullScoreSelectionDurationViaStore,
  moveFullScoreSelectionInTimeViaStore,
  reassignFullScoreSelectionStaffViaStore,
  reassignFullScoreSelectionVoiceViaStore,
} from "./applyFullScoreEditToStore";

export type { CommitFullScoreClipboardResult } from "./applyFullScoreClipboardToStore";

export {
  copyFullScoreSelectionViaStore,
  cutFullScoreSelectionViaStore,
  pasteFullScoreClipboardViaStore,
  deleteFullScoreRangeViaStore,
  duplicateFullScoreRangeViaStore,
  transposeFullScoreRangeViaStore,
} from "./applyFullScoreClipboardToStore";

export {
  getFullScoreClipboardFragmentStore,
  resetFullScoreClipboardFragmentStoreForTests,
} from "./clipboardFragmentUiStore";

export {
  isFullScoreEditAllowedShortcut,
  shouldHandleFullScoreEditShortcut,
  shouldRouteFullScoreEditShortcut,
  resolveFullScoreRepitchKeyboardIntent,
  type ShouldHandleFullScoreEditShortcutInput,
  type FullScoreRepitchKeyboardIntent,
} from "./editKeyboardPolicy";

export {
  isFullScoreClipboardAllowedShortcut,
  shouldHandleFullScoreClipboardShortcut,
  shouldRouteFullScoreClipboardShortcut,
  type ShouldHandleFullScoreClipboardShortcutInput,
} from "./clipboardKeyboardPolicy";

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
  resolveFullScoreClipboardCommands,
  type FullScoreClipboardCommandAvailability,
  type FullScoreClipboardCommandState,
} from "./clipboardCommandPolicy";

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

export type { FullScoreSelectionTransposeInterval } from "./pitchEdit";
