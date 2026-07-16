/**
 * Phase 3E.1 — Canonical clipboard fragment model.
 *
 * Serializable musical content relative to an origin.
 * Source IDs are remap keys only — never destination / live project identity.
 * No React, Zustand, DOM, VexFlow, geometry, history, or cache objects.
 */

import type {
  InstrumentId,
  MeasureId,
  NoteId,
  StaffId,
  VoiceId,
} from "@/types/orchestralScore";
import type {
  NotationDuration,
  NotationStaffClef,
  TrackFamily,
} from "@/types/music";
import type { Rational } from "@/types/scorePosition";
import type { ClipboardDiagnostic } from "./diagnostics";

export type ClipboardFragmentVersion = 1;

export const CLIPBOARD_FRAGMENT_VERSION: ClipboardFragmentVersion = 1;

/** Musical origin of the fragment in the source document. */
export type ClipboardMusicalOrigin = {
  startMeasureId: MeasureId;
  /** Whole-note offset from the start measure downbeat. */
  startPosition: Rational;
};

/**
 * Musical note fields needed to recreate a note.
 * Absolute time and live note id are NOT included — see ClipboardNoteEntry.
 */
export type ClipboardNotePayload = {
  pitch: string;
  /** Beat-unit duration (same semantics as Note.duration). */
  duration: number;
  velocity: number;
  /** Legacy instrument key on Note (source reference, not a registry). */
  instrument: string;
  track?: TrackFamily;
  staffClef?: NotationStaffClef;
  writtenDuration?: NotationDuration;
  dotted?: boolean;
  /** Legacy note-local dynamic (canonical dynamics live in metadata). */
  dynamic?: string;
  /** Legacy note-local accent (canonical articulations live in metadata). */
  accent?: boolean;
};

/**
 * One note in the fragment, positioned relative to the fragment origin.
 * source* fields are source-document references for remapping — not paste targets.
 */
export type ClipboardNoteEntry = {
  sourceNoteId: NoteId;
  sourceInstrumentId: InstrumentId;
  sourceStaffId: StaffId;
  sourceVoiceId: VoiceId;
  /** Whole measures after the origin measure (0 = origin measure). */
  relativeMeasureOffset: number;
  /** Whole-note offset within that relative measure. */
  relativePosition: Rational;
  note: ClipboardNotePayload;
};

/** Staff lane participating in the fragment (source semantics). */
export type ClipboardStaffLane = {
  sourceInstrumentId: InstrumentId;
  sourceStaffId: StaffId;
  /** Stable order among lanes in this fragment (0-based). */
  sourceStaffIndex: number;
};

/** Note→staff routing slice for future remapping (3E.1: model only). */
export type ClipboardNoteRoutingFragment = {
  sourceNoteId: NoteId;
  sourceStaffId: StaffId;
  sourceVoiceId?: VoiceId;
  origin: "explicit" | "heuristic";
};

/** Note→voice routing slice for future remapping (3E.1: model only). */
export type ClipboardVoiceRoutingFragment = {
  sourceNoteId: NoteId;
  sourceVoiceId: VoiceId;
  origin: "explicit" | "inputContext" | "migration" | "fallback";
};

export type ClipboardRelationKind =
  | "tie"
  | "slur"
  | "tuplet"
  | "beam"
  | "crossStaffBeam"
  | "glissando"
  | "arpeggio"
  | "betweenTremolo";

/**
 * Relation requiring all sourceNoteIds to be present in the fragment.
 * Endpoint remapping is executed in Phase 3E.6 paste apply.
 */
export type ClipboardRelationFragment = {
  kind: ClipboardRelationKind;
  sourceRelationId: string;
  /** All required endpoints; validate rejects partial dependency sets. */
  sourceNoteIds: NoteId[];
  sourceInstrumentId?: InstrumentId;
  sourceVoiceId?: VoiceId;
  /** Kind-specific serializable fields (tuplet ratio, beam mode, …). */
  fields?: Readonly<Record<string, string | number | boolean | null>>;
};

export type ClipboardExpressiveMarkKind =
  | "articulation"
  | "dynamic"
  | "hairpin"
  | "expressionText";

/** Relative staff/time anchor inside the fragment. */
export type ClipboardRelativeAnchor = {
  sourceInstrumentId: InstrumentId;
  sourceStaffId: StaffId;
  relativeMeasureOffset: number;
  relativePosition: Rational;
};

/**
 * Expressive mark container for future remapping (3E.1: model only).
 * Note-attached marks list sourceNoteIds; staff/time marks use anchors.
 */
export type ClipboardExpressiveMarkFragment = {
  kind: ClipboardExpressiveMarkKind;
  sourceMarkId: string;
  sourceNoteIds?: NoteId[];
  start?: ClipboardRelativeAnchor;
  end?: ClipboardRelativeAnchor;
  /** Kind-specific serializable fields (articulation kind, dynamic value, …). */
  fields: Readonly<Record<string, string | number | boolean | null>>;
};

export type ClipboardPerformanceMarkKind =
  | "singleTremolo"
  | "betweenTremolo"
  | "arpeggio"
  | "glissando"
  | "pedal"
  | "ottava";

/**
 * Performance mark container for future remapping (3E.1: model only).
 */
export type ClipboardPerformanceMarkFragment = {
  kind: ClipboardPerformanceMarkKind;
  sourceMarkId: string;
  sourceNoteIds?: NoteId[];
  start?: ClipboardRelativeAnchor;
  end?: ClipboardRelativeAnchor;
  fields: Readonly<Record<string, string | number | boolean | null>>;
};

/**
 * Staff/time span (pedal, ottava, hairpin, …) relative to fragment origin.
 */
export type ClipboardStaffTimeSpanFragment = {
  kind: "pedal" | "ottava" | "hairpin" | "dynamic" | "expressionText";
  sourceMarkId: string;
  sourceInstrumentId: InstrumentId;
  sourceStaffId: StaffId;
  relativeStart: {
    relativeMeasureOffset: number;
    relativePosition: Rational;
  };
  relativeEnd?: {
    relativeMeasureOffset: number;
    relativePosition: Rational;
  };
  fields: Readonly<Record<string, string | number | boolean | null>>;
};

/**
 * Typed metadata containers for future remapping.
 * Phase 3E.1 models and validates only — no remapping execution.
 */
export type ClipboardFragmentMetadata = {
  noteRouting: ClipboardNoteRoutingFragment[];
  voiceRouting: ClipboardVoiceRoutingFragment[];
  relations: ClipboardRelationFragment[];
  expressiveMarks: ClipboardExpressiveMarkFragment[];
  performanceMarks: ClipboardPerformanceMarkFragment[];
  staffTimeSpans: ClipboardStaffTimeSpanFragment[];
};

export type ClipboardFragment = {
  version: ClipboardFragmentVersion;
  origin: ClipboardMusicalOrigin;
  /** Optional source document identity — never a live store handle. */
  sourceDocumentId?: string;
  /**
   * Capture-time span from origin to the latest note end.
   * Relative measure offsets contribute as whole-note units for ordering only;
   * paste must not assume equal source/destination measure widths.
   */
  duration: Rational;
  lanes: ClipboardStaffLane[];
  notes: ClipboardNoteEntry[];
  metadata: ClipboardFragmentMetadata;
};

export type ClipboardValidationResult = {
  ok: boolean;
  diagnostics: ClipboardDiagnostic[];
};
