/**
 * Phase 3E.5 — Range delete / duplicate / transpose contracts.
 *
 * NormalizedMutationSelection wraps canonical selection for range commands.
 * No measure insertion/deletion. No UI wiring.
 */

import type { ClipboardPasteDestination, ClipboardPasteOptions } from "./pasteTypes";
import type { ClipboardSelectionEntity } from "./selectionScope";
import type {
  InstrumentId,
  MeasureId,
  NoteId,
  StaffId,
} from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";

export type NormalizedMutationRange = {
  startMeasureId: MeasureId;
  startPosition: Rational;
  endMeasureId: MeasureId;
  endPosition: Rational;
};

/**
 * Canonical selection for range mutation commands.
 * Compatible with ClipboardSelectionScope entity rows.
 */
export type NormalizedMutationSelection = {
  entities: ClipboardSelectionEntity[];
  noteIds: NoteId[];
  instrumentIds: InstrumentId[];
  staffIds: StaffId[];
  measureIds: MeasureId[];
  /** Optional musical range bounds (validated when present). */
  range?: NormalizedMutationRange;
  sourceSelectionRevision?: number;
};

export type DeleteRangePayloadV1 = {
  selection: NormalizedMutationSelection;
  deletionMode?: "selectedNotes" | "wholeChord";
};

export type DuplicateRangePayloadV1 = {
  selection: NormalizedMutationSelection;
  /** Required explicit destination — never auto-appended measures. */
  destination: ClipboardPasteDestination;
  options?: Partial<ClipboardPasteOptions>;
  includeSupportedMetadata?: boolean;
  metadataPolicy?: import("./metadataPolicy").ClipboardMetadataPolicy;
};

export type TransposeRangeInterval =
  | { type: "chromatic"; semitones: number }
  | { type: "diatonic"; steps: number; direction: "up" | "down" };

export type TransposeRangePayloadV1 = {
  selection: NormalizedMutationSelection;
  interval: TransposeRangeInterval;
  preserveSpellingPolicy: "bestEffort" | "chromatic";
};

export const RANGE_COMMAND_VERSION = 1 as const;

export const RANGE_DIAGNOSTIC_CODES = {
  RANGE_SELECTION_EMPTY: "RANGE_SELECTION_EMPTY",
  RANGE_SELECTION_INVALID: "RANGE_SELECTION_INVALID",
  RANGE_BOUNDARIES_INVALID: "RANGE_BOUNDARIES_INVALID",
  RANGE_ENTITY_MISSING: "RANGE_ENTITY_MISSING",
  RANGE_INSTRUMENT_SCOPE_INVALID: "RANGE_INSTRUMENT_SCOPE_INVALID",
  RANGE_UNPITCHED_TRANSPOSE_REJECTED: "RANGE_UNPITCHED_TRANSPOSE_REJECTED",
  RANGE_TRANSPOSE_INTERVAL_INVALID: "RANGE_TRANSPOSE_INTERVAL_INVALID",
  RANGE_DUPLICATE_DESTINATION_REQUIRED: "RANGE_DUPLICATE_DESTINATION_REQUIRED",
  RANGE_DUPLICATE_OVERFLOW: "RANGE_DUPLICATE_OVERFLOW",
  RANGE_DELETE_FAILED: "RANGE_DELETE_FAILED",
  RANGE_DUPLICATE_FAILED: "RANGE_DUPLICATE_FAILED",
  RANGE_TRANSPOSE_FAILED: "RANGE_TRANSPOSE_FAILED",
} as const;

export type RangeDiagnosticCode =
  (typeof RANGE_DIAGNOSTIC_CODES)[keyof typeof RANGE_DIAGNOSTIC_CODES];
