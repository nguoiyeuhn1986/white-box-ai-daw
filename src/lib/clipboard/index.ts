/**
 * Phase 3E.1–3E.7 — Canonical clipboard fragment model, copy/cut, paste,
 * range ops, metadata remapping, and history/cache/surface synchronization.
 *
 * UI wiring remains out of scope (Phase 3E.8+).
 */

export {
  CLIPBOARD_DIAGNOSTIC_CODES,
  type ClipboardDiagnostic,
  type ClipboardDiagnosticCode,
  type ClipboardDiagnosticSeverity,
} from "./diagnostics";

export {
  CLIPBOARD_FRAGMENT_VERSION,
  type ClipboardExpressiveMarkFragment,
  type ClipboardExpressiveMarkKind,
  type ClipboardFragment,
  type ClipboardFragmentMetadata,
  type ClipboardFragmentVersion,
  type ClipboardMusicalOrigin,
  type ClipboardNoteEntry,
  type ClipboardNotePayload,
  type ClipboardNoteRoutingFragment,
  type ClipboardPerformanceMarkFragment,
  type ClipboardPerformanceMarkKind,
  type ClipboardRelationFragment,
  type ClipboardRelationKind,
  type ClipboardRelativeAnchor,
  type ClipboardStaffLane,
  type ClipboardStaffTimeSpanFragment,
  type ClipboardValidationResult,
  type ClipboardVoiceRoutingFragment,
} from "./types";

export {
  computeClipboardFragmentDuration,
  createEmptyClipboardFragment,
  normalizeClipboardFragment,
  sortClipboardFragmentEntries,
  validateClipboardFragment,
} from "./fragment";

export {
  createInMemoryClipboardFragmentStore,
  type ClipboardFragmentStore,
} from "./fragmentStore";

export {
  clipboardSelectionScopeFromMutationTarget,
  mutationTargetFromClipboardSelectionScope,
  normalizeClipboardSelectionScope,
  type ClipboardSelectionEntity,
  type ClipboardSelectionScope,
} from "./selectionScope";

export {
  buildClipboardFragmentFromScope,
  type BuildClipboardFragmentInput,
  type BuildClipboardFragmentResult,
} from "./buildFragmentFromScope";

export {
  CLIPBOARD_SELECTION_COMMAND_VERSION,
  COPY_SELECTION_V1,
  CUT_SELECTION_V1,
  commitCopySelectionToClipboard,
  commitCutSelectionToClipboard,
  createCopySelectionCommand,
  createCutSelectionCommand,
  executeCopySelectionV1,
  executeCutSelectionV1,
  runCopySelectionWithClipboard,
  runCutSelectionWithClipboard,
  type CopySelectionCommandV1,
  type CopySelectionPayloadV1,
  type CopySelectionResult,
  type CutSelectionCommandV1,
  type CutSelectionPayloadV1,
  type CutSelectionResult,
  type ExecuteCopySelectionInput,
  type ExecuteCutSelectionInput,
} from "./copyCutCommands";

export {
  defaultClipboardPasteOptions,
  type ClipboardPasteContext,
  type ClipboardPasteDestination,
  type ClipboardPasteInstrumentMapping,
  type ClipboardPasteMeasureEntry,
  type ClipboardPasteMeasurePosition,
  type ClipboardPasteOptions,
  type ClipboardPasteOverflowPolicy,
  type ClipboardPastePlan,
  type ClipboardPastePlanResult,
  type ClipboardPasteStaffMapping,
  type ClipboardPasteVoiceMapping,
  type PlannedPasteMetadataRemap,
  type PlannedPasteNoteInsert,
} from "./pasteTypes";

export {
  planClipboardPaste,
  type PlanClipboardPasteInput,
} from "./pastePlanner";

export {
  CLIPBOARD_PASTE_COMMAND_VERSION,
  PASTE_CLIPBOARD_V1,
  buildPasteInsertEnvelopes,
  createPasteClipboardCommand,
  executePasteClipboardV1,
  runPasteClipboardWithStore,
  type ExecutePasteClipboardInput,
  type PasteClipboardCommandV1,
  type PasteClipboardPayloadV1,
  type PasteClipboardResult,
} from "./pasteCommands";

export {
  selectAfterClipboardPaste,
  type SelectAfterClipboardPasteInput,
} from "./pasteSelection";

export {
  applyClipboardPasteMetadataRemaps,
  type ApplyPasteMetadataResult,
} from "./pasteMetadata";

export {
  defaultClipboardMetadataPolicy,
  resolveClipboardMetadataPolicy,
  classifyClipboardMetadataKind,
  NOTE_ATTACHED_KINDS,
  NOTE_RELATION_KINDS,
  GROUP_METADATA_KINDS,
  STAFF_TIME_KINDS,
  type ClipboardMetadataPolicy,
  type ClipboardMetadataClass,
} from "./metadataPolicy";

export {
  collectFragmentMetadata,
  type CollectFragmentMetadataInput,
  type CollectFragmentMetadataResult,
} from "./collectFragmentMetadata";

export {
  RANGE_COMMAND_VERSION,
  RANGE_DIAGNOSTIC_CODES,
  type DeleteRangePayloadV1,
  type DuplicateRangePayloadV1,
  type NormalizedMutationRange,
  type NormalizedMutationSelection,
  type RangeDiagnosticCode,
  type TransposeRangeInterval,
  type TransposeRangePayloadV1,
} from "./rangeTypes";

export {
  normalizeMutationSelectionForRange,
  selectionToClipboardScope,
  validateMutationRangeBounds,
  type NormalizeRangeSelectionResult,
  type RangeSelectionDiagnostic,
} from "./rangeSelection";

export {
  DELETE_RANGE_V1,
  DUPLICATE_RANGE_V1,
  TRANSPOSE_RANGE_V1,
  createDeleteRangeCommand,
  createDuplicateRangeCommand,
  createTransposeRangeCommand,
  executeDeleteRangeV1,
  executeDuplicateRangeV1,
  executeTransposeRangeV1,
  type DeleteRangeCommandV1,
  type DeleteRangeResult,
  type DuplicateRangeCommandV1,
  type DuplicateRangeResult,
  type ExecuteDeleteRangeInput,
  type ExecuteDuplicateRangeInput,
  type ExecuteTransposeRangeInput,
  type TransposeRangeCommandV1,
  type TransposeRangeResult,
} from "./rangeCommands";

export {
  assertClipboardAbsentFromHistorySnapshot,
  buildClipboardSystemMapping,
  clipboardCacheInvalidationIncompleteDiagnostic,
  clipboardDestinationIdCollisionDiagnostic,
  clipboardStaleSelectionDiagnostic,
  collectTrackNoteIds,
  deriveClipboardInvalidationWithDiagnostics,
  verifyClipboardCopySideEffects,
  verifyClipboardHistoryShape,
  verifyClipboardInspectorResolvesPastedEntity,
  verifyClipboardRedoIds,
  verifyClipboardSelectionOnlyNoInvalidation,
  verifyClipboardStoreRetained,
  verifyClipboardSurfaceSync,
  type ClipboardMutationResultShape,
} from "./clipboardHistorySync";
