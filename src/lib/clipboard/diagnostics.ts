/**
 * Phase 3E.1 — Clipboard fragment diagnostic codes.
 * Stable string constants; no stack traces.
 */

export const CLIPBOARD_DIAGNOSTIC_CODES = {
  CLIPBOARD_VERSION_UNSUPPORTED: "CLIPBOARD_VERSION_UNSUPPORTED",
  CLIPBOARD_NOTE_DUPLICATE: "CLIPBOARD_NOTE_DUPLICATE",
  CLIPBOARD_NOTE_SOURCE_MISSING: "CLIPBOARD_NOTE_SOURCE_MISSING",
  CLIPBOARD_POSITION_INVALID: "CLIPBOARD_POSITION_INVALID",
  CLIPBOARD_DURATION_INVALID: "CLIPBOARD_DURATION_INVALID",
  CLIPBOARD_STAFF_LANE_DUPLICATE: "CLIPBOARD_STAFF_LANE_DUPLICATE",
  CLIPBOARD_RELATION_DEPENDENCY_MISSING:
    "CLIPBOARD_RELATION_DEPENDENCY_MISSING",
  CLIPBOARD_FRAGMENT_EMPTY: "CLIPBOARD_FRAGMENT_EMPTY",
} as const;

export type ClipboardDiagnosticCode =
  (typeof CLIPBOARD_DIAGNOSTIC_CODES)[keyof typeof CLIPBOARD_DIAGNOSTIC_CODES];

export type ClipboardDiagnosticSeverity = "error" | "warning";

export type ClipboardDiagnostic = {
  code: ClipboardDiagnosticCode;
  severity: ClipboardDiagnosticSeverity;
  message: string;
  entityIds?: string[];
};
