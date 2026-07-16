/**
 * Phase 3E.3 — Paste destination, options, and plan contracts.
 *
 * Planning only — no score mutation, no history, no EditRevision.
 */

import type { InsertFullScoreNotePayloadV1 } from "@/lib/editing/commandBus/fullScoreInsertCommands";
import type { EditingIdFactory } from "@/lib/editing/commandBus/types";
import type { NotationVoiceDefinition } from "@/lib/notation/voices/types";
import type {
  InstrumentId,
  MeasureId,
  NoteId,
  StaffId,
  VoiceId,
} from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import type { ClipboardDiagnostic } from "./diagnostics";
import type { ClipboardMetadataPolicy } from "./metadataPolicy";

export type ClipboardPasteDestination = {
  instrumentId: InstrumentId;
  staffId: StaffId;
  measureId: MeasureId;
  position: Rational;
  voiceId?: VoiceId;
};

export type ClipboardPasteStaffMapping =
  | "relative"
  | "collapseToDestination"
  | "explicit";

export type ClipboardPasteInstrumentMapping =
  | "sameInstrument"
  | "relativeOrder"
  | "explicit";

export type ClipboardPasteVoiceMapping =
  | "preserveOrdinal"
  | "destinationVoice";

export type ClipboardPasteOverflowPolicy = "reject";

export type ClipboardPasteOptions = {
  staffMapping: ClipboardPasteStaffMapping;
  instrumentMapping: ClipboardPasteInstrumentMapping;
  voiceMapping: ClipboardPasteVoiceMapping;
  overflowPolicy: ClipboardPasteOverflowPolicy;
  /**
   * Required when staffMapping === "explicit".
   * Keys are source staff IDs; values are destination staff IDs.
   */
  explicitStaffMap?: Readonly<Record<string, StaffId>>;
  /**
   * Required when instrumentMapping === "explicit".
   * Keys are source instrument IDs.
   */
  explicitInstrumentMap?: Readonly<Record<string, InstrumentId>>;
  /** Phase 3E.6 — metadata dependency remapping policy. */
  metadataPolicy?: ClipboardMetadataPolicy;
};

export type ClipboardPasteMeasureEntry = {
  id: MeasureId;
  order: number;
};

/**
 * Runtime paste context — never serialized into the clipboard fragment.
 */
export type ClipboardPasteContext = {
  measures: readonly ClipboardPasteMeasureEntry[];
  measureBeats?: number;
  /** When set, destination instrument must be listed. */
  editableInstrumentIds?: ReadonlySet<string> | readonly string[];
  /** When set, destination instrument must be visible. */
  visibleInstrumentIds?: ReadonlySet<string> | readonly string[];
  /**
   * Staff IDs owned by each instrument (for belonging checks).
   * Keys are instrument ID strings.
   */
  staffIdsByInstrument:
    | ReadonlyMap<string, readonly StaffId[]>
    | Readonly<Record<string, readonly StaffId[]>>;
  /**
   * Ordered destination staves for relative paired-staff mapping
   * when pasting onto a single destination instrument
   * (e.g. piano upper then lower).
   */
  destinationStaffOrder: readonly StaffId[];
  /**
   * Ordered destination instruments for relativeOrder instrument mapping.
   * Destination.instrumentId is the anchor within this list.
   */
  destinationInstrumentOrder?: readonly InstrumentId[];
  /**
   * Per-destination-instrument staff order for multi-instrument relative
   * staff mapping. Falls back to destinationStaffOrder for the primary
   * destination instrument.
   */
  staffOrderByInstrument?:
    | ReadonlyMap<string, readonly StaffId[]>
    | Readonly<Record<string, readonly StaffId[]>>;
  /** Destination (and optionally source) voice definitions. */
  voiceDefinitions: readonly NotationVoiceDefinition[];
  idFactory: EditingIdFactory;
  /**
   * Optional exclusive end measure order. Defaults to max(measures.order) + 1
   * (first order past the last known measure).
   */
  timelineEndMeasureOrder?: number;
  /** Score topology for INSERT validation/execution (Phase 3E.4). */
  scoreDocument?: {
    instruments: readonly unknown[];
    staves: readonly unknown[];
    staffTrackMappings: readonly unknown[];
  };
};

export type PlannedPasteNoteInsert = {
  type: "INSERT_FULL_SCORE_NOTE_V1";
  version: 1;
  payload: InsertFullScoreNotePayloadV1;
  sourceNoteId: NoteId;
};

export type PlannedPasteMetadataRemap = {
  kind: string;
  sourceId: string;
  sourceNoteIds: NoteId[];
  destinationNoteIds: NoteId[];
};

export type ClipboardPasteMeasurePosition = {
  sourceNoteId: NoteId;
  measureId: MeasureId;
  position: Rational;
};

export type ClipboardPastePlan = {
  generatedNoteIds: NoteId[];
  noteIdMap: Readonly<Record<string, NoteId>>;
  instrumentMap: Readonly<Record<string, InstrumentId>>;
  staffMap: Readonly<Record<string, StaffId>>;
  voiceMap: Readonly<Record<string, VoiceId>>;
  measurePositionMap: readonly ClipboardPasteMeasurePosition[];
  plannedInserts: readonly PlannedPasteNoteInsert[];
  plannedMetadataRemaps: readonly PlannedPasteMetadataRemap[];
  affectedMeasureIds: readonly MeasureId[];
};

export type ClipboardPastePlanResult = {
  ok: boolean;
  plan: ClipboardPastePlan | null;
  diagnostics: ClipboardDiagnostic[];
};

export function defaultClipboardPasteOptions(): ClipboardPasteOptions {
  return {
    staffMapping: "relative",
    instrumentMapping: "sameInstrument",
    voiceMapping: "preserveOrdinal",
    overflowPolicy: "reject",
    metadataPolicy: "completeDependencies",
  };
}
