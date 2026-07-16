/**
 * Phase 3E.1–3E.2 — Canonical clipboard fragment model and copy/cut commands.
 *
 * Paste and UI wiring are out of scope (Phase 3E.3+).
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
