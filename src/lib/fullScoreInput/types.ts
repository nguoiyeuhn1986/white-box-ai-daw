/**
 * Phase 3C.1 — Canonical Full Score input-session contracts.
 *
 * Ephemeral UI session only. No score-document persistence, history,
 * EditRevision, engraving cache, React, DOM, SVG, or VexFlow objects.
 * Does not mutate score data. No Phase 3C.2.
 */

import type {
  InstrumentId,
  MeasureId,
  StaffId,
  VoiceId,
} from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";

export type FullScoreInputMode = "note" | "chord" | "rest";

export type FullScoreInputDurationBase =
  | "whole"
  | "half"
  | "quarter"
  | "eighth"
  | "sixteenth"
  | "thirtySecond";

export type FullScoreInputDuration = {
  base: FullScoreInputDurationBase;
  dots: 0 | 1 | 2;
};

export type FullScorePitchInput = {
  step: "C" | "D" | "E" | "F" | "G" | "A" | "B";
  octave: number;
  accidental?: "bb" | "b" | "natural" | "#" | "##";
};

export type FullScoreInputGrid = {
  /** Subdivision in whole-note units (e.g. sixteenth = 1/16). */
  subdivision: Rational;
  snapMode: "strict" | "nearest";
};

/**
 * Ephemeral Full Score edit session.
 * Related to but separate from Full Score selection.
 * Requires a valid caret locus when active.
 */
export type FullScoreEditSession = {
  active: boolean;
  instrumentId: InstrumentId;
  staffId: StaffId;
  measureId: MeasureId;
  position: Rational;
  voiceId: VoiceId;
  mode: FullScoreInputMode;
  duration: FullScoreInputDuration;
  grid: FullScoreInputGrid;
  chordAnchorId?: string;
  /** Local session revision only — never EditRevision / render fingerprint. */
  revision: number;
};

export type FullScoreInsertTarget = {
  instrumentId: InstrumentId;
  staffId: StaffId;
  measureId: MeasureId;
  position: Rational;
  voiceId: VoiceId;
};

/** Live entity universe for validation / reconciliation. */
export type FullScoreInputSessionUniverse = {
  instrumentIds?: ReadonlySet<string> | readonly string[];
  staffIds?: ReadonlySet<string> | readonly string[];
  measureIds?: ReadonlySet<string> | readonly string[];
  voiceIds?: ReadonlySet<string> | readonly string[];
  /** When set, instruments not listed are treated as hidden. */
  visibleInstrumentIds?: ReadonlySet<string> | readonly string[];
  /** Optional document key; change → caller should reset session. */
  scoreDocumentKey?: string | null;
};
