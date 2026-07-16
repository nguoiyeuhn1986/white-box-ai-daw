/**
 * Phase 3E.1 — Canonical clipboard fragment model.
 *
 * Serializable musical fragments relative to an origin.
 * No copy/cut/paste execution. No UI wiring. Phase 3E.2 not started.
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
