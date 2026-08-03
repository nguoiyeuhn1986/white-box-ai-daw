/**
 * Phase 3B.1 — Canonical Full Score selection / caret contracts.
 *
 * Ephemeral UI identity only. No score-document persistence, history,
 * EditRevision, engraving cache, React, DOM, or VexFlow objects.
 */

import type {
  InstrumentId,
  MeasureId,
  NoteId,
  StaffId,
  SystemId,
  VoiceId,
} from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";

export type FullScoreSelectionMode =
  | "none"
  | "note"
  | "rest"
  | "chord"
  | "range"
  | "staff"
  | "measure";

export type FullScoreMusicalPosition = {
  instrumentId: InstrumentId;
  staffId: StaffId;
  measureId: MeasureId;
  systemId: SystemId;
  position: Rational;
};

export type FullScoreEntityRef =
  | {
      type: "note";
      /** Stable semantic event identity; populated by the production hit path. */
      eventId?: string;
      noteId: NoteId;
      instrumentId: InstrumentId;
      staffId: StaffId;
      voiceId?: VoiceId;
      measureId: MeasureId;
      systemId: SystemId;
      position?: Rational;
    }
  | {
      type: "rest";
      /** Source-rest or deterministic rendered-rest identity, never a DOM/index ID. */
      eventId: string;
      noteId?: NoteId;
      instrumentId: InstrumentId;
      staffId: StaffId;
      voiceId?: VoiceId;
      measureId: MeasureId;
      systemId: SystemId;
      position: Rational;
    }
  | {
      type: "chord";
      noteIds: readonly NoteId[];
      instrumentId: InstrumentId;
      staffId: StaffId;
      voiceId?: VoiceId;
      measureId: MeasureId;
      systemId: SystemId;
      position?: Rational;
    };

export type FullScoreSelectionRange = {
  start: FullScoreMusicalPosition;
  end: FullScoreMusicalPosition;
  instrumentIds: readonly InstrumentId[];
  staffIds: readonly StaffId[];
};

/**
 * Ephemeral Full Score selection. Separate from Current Part selection.
 * Survives rerenders when semantic IDs still exist; prune when they do not.
 */
export type FullScoreSelectionState = {
  mode: FullScoreSelectionMode;
  anchor?: FullScoreEntityRef | FullScoreMusicalPosition;
  focus?: FullScoreEntityRef | FullScoreMusicalPosition;
  selectedEntities: readonly FullScoreEntityRef[];
  range?: FullScoreSelectionRange;
  /** Local selection revision only — never EditRevision / render fingerprint. */
  revision: number;
};

export type FullScoreCaretState = {
  instrumentId: InstrumentId;
  staffId: StaffId;
  measureId: MeasureId;
  systemId: SystemId;
  position: Rational;
  affinity: "before" | "after" | "nearest";
  visible: boolean;
};

/** Known-live entity universe used by pruning helpers. */
export type FullScoreSelectionUniverse = {
  noteIds?: ReadonlySet<string> | readonly string[];
  staffIds?: ReadonlySet<string> | readonly string[];
  instrumentIds?: ReadonlySet<string> | readonly string[];
  measureIds?: ReadonlySet<string> | readonly string[];
  systemIds?: ReadonlySet<string> | readonly string[];
};
