/**
 * Phase 2F.3C — Current Part multi-voice render preparation (pure).
 */

import type { NoteId, StaffId, VoiceId } from "@/types/orchestralScore";
import type { NotationDuration } from "@/types/music";
import type { VoiceOrdinal, VoiceStemPolicy } from "@/lib/notation/voices/types";

export type VoiceRenderStemDirection = "auto" | "up" | "down";

export type VoiceRenderDiagnosticCode =
  | "VOICE_DURATION_UNDERFULL"
  | "VOICE_DURATION_OVERFULL"
  | "VOICE_RENDER_ASSIGNMENT_MISSING"
  | "VOICE_STEM_POLICY_CONFLICT"
  | "VEXFLOW_MULTI_VOICE_FORMAT_ERROR"
  | "CROSS_STAFF_BEAM_RENDER_UNSUPPORTED"
  | "TIE_RENDER_ENDPOINT_UNAVAILABLE"
  | "SLUR_RENDER_FRAGMENT_UNAVAILABLE"
  | "TUPLET_RENDER_DURATION_INVALID"
  | "BEAM_RENDER_UNSUPPORTED"
  | "ARTICULATION_RENDER_TARGET_UNAVAILABLE"
  | "ARTICULATION_STACK_CONFLICT"
  | "TREMOLO_RENDER_UNSUPPORTED"
  | "ARPEGGIO_RENDER_TARGET_UNAVAILABLE"
  | "GLISSANDO_RENDER_ENDPOINT_UNAVAILABLE"
  | "GLISSANDO_FRAGMENT_UNAVAILABLE";

export type VoiceRenderDiagnostic = {
  code: VoiceRenderDiagnosticCode;
  message: string;
  noteId?: string;
  voiceId?: string;
  staffId?: string;
  measureIndex?: number;
  filledBeats?: number;
  measureBeats?: number;
  tieId?: string;
  slurId?: string;
  tupletId?: string;
  beamOverrideId?: string;
  tremoloId?: string;
  arpeggioId?: string;
  glissandoId?: string;
};

/** Source-backed note/chord — never a fabricated musical note. */
export type PartVoiceNoteTickable = {
  kind: "note";
  pitches: string[];
  duration: NotationDuration;
  dotted?: boolean;
  noteIds: string[];
  onsetInMeasure: number;
  generated: false;
};

/**
 * Rest tickable — generated filler rests never enter persisted tracks.
 * Source rests (velocity 0) may carry noteIds when they are tuplet members.
 */
export type PartVoiceRestTickable = {
  kind: "rest";
  duration: NotationDuration;
  dotted?: boolean;
  onsetInMeasure: number;
  generated: boolean;
  noteIds: string[];
};

export type PartVoiceTickable = PartVoiceNoteTickable | PartVoiceRestTickable;

export type PreparedPartVoiceMeasure = {
  instrumentId: string;
  /** Engraved / display staff (may diverge from home). */
  staffId: StaffId;
  displayStaffId: StaffId;
  /** Voice home staff — unchanged by cross-staff display placement. */
  homeStaffId: StaffId;
  staffIndex: number;
  voiceId: VoiceId;
  voiceOrdinal: VoiceOrdinal;
  stemPolicy: VoiceStemPolicy;
  stemDirection: VoiceRenderStemDirection;
  measureIndex: number;
  measureBeats: number;
  tickables: PartVoiceTickable[];
  sourceNoteIds: NoteId[];
  filledBeats: number;
  durationValid: boolean;
};

/** Explicit beam group prepared for one measure (never inferred). */
export type PreparedCrossStaffBeam = {
  groupId: string;
  voiceId: VoiceId;
  measureIndex: number;
  noteIds: string[];
  stemDirection: "up" | "down" | "auto";
};

/** Explicit tie prepared for Current Part painting (never inferred). */
export type PreparedTieRelation = {
  tieId: string;
  voiceId: VoiceId;
  fromNoteId: string;
  toNoteId: string;
  placement: "auto" | "above" | "below";
  fromMeasureIndex: number | null;
  toMeasureIndex: number | null;
};

/** Explicit slur prepared for Current Part painting (never inferred). */
export type PreparedSlurRelation = {
  slurId: string;
  voiceId: VoiceId;
  startNoteId: string;
  endNoteId: string;
  placement: "auto" | "above" | "below";
  startMeasureIndex: number | null;
  endMeasureIndex: number | null;
};

/** Explicit tuplet prepared for Current Part painting (never inferred). */
export type PreparedTupletRelation = {
  tupletId: string;
  voiceId: VoiceId;
  measureIndex: number;
  noteIds: string[];
  actualNotes: number;
  normalNotes: number;
  bracket: "auto" | "show" | "hide";
  numberDisplay: "number" | "ratio";
};

/** Explicit same-staff beam override (join or break). */
export type PreparedBeamOverride = {
  overrideId: string;
  voiceId: VoiceId;
  measureIndex: number;
  noteIds: string[];
  mode: "beam" | "break";
};

/** Explicit articulation prepared for Current Part / Full Score painting. */
export type PreparedArticulation = {
  id: string;
  kind:
    | "staccato"
    | "staccatissimo"
    | "tenuto"
    | "accent"
    | "marcato"
    | "fermata";
  placement: "auto" | "above" | "below";
  scope: "note" | "chord";
  targetNoteIds: string[];
};

/** Explicit staff-positioned dynamic prepared for painting. */
export type PreparedDynamicMark = {
  id: string;
  kind: import("@/types/expressiveMarks").DynamicKind;
  placement: "auto" | "above" | "below";
  instrumentId: string;
  staffId: string;
  measureId: string;
  measureIndex: number | null;
  position: { numerator: number; denominator: number };
  beatInMeasure: number;
};

/** Explicit hairpin prepared for painting (canonical id; fragments computed at draw). */
export type PreparedHairpinMark = {
  id: string;
  kind: "crescendo" | "diminuendo";
  placement: "auto" | "above" | "below";
  instrumentId: string;
  staffId: string;
  startMeasureId: string;
  endMeasureId: string;
  startMeasureIndex: number;
  endMeasureIndex: number;
  startPosition: { numerator: number; denominator: number };
  endPosition: { numerator: number; denominator: number };
  startBeatInMeasure: number;
  endBeatInMeasure: number;
};

export type PreparePartMeasureVoicesResult = {
  voices: PreparedPartVoiceMeasure[];
  measureCount: number;
  /** Max tickables across voices for each measure (width heuristic). */
  tickableCountsByMeasure: number[];
  diagnostics: VoiceRenderDiagnostic[];
  /** Explicit cross-staff beams intersecting this plan. */
  crossStaffBeams: PreparedCrossStaffBeam[];
  /** Explicit ties intersecting this plan (may span measures). */
  ties: PreparedTieRelation[];
  /** Explicit slurs intersecting this plan (may span measures). */
  slurs: PreparedSlurRelation[];
  /** Explicit tuplets intersecting this plan (single measure only). */
  tuplets: PreparedTupletRelation[];
  /** Explicit same-staff beam overrides (join / break). */
  beamOverrides: PreparedBeamOverride[];
  /** Explicit articulations intersecting this plan (never inferred). */
  articulations: PreparedArticulation[];
  /** Explicit staff-positioned dynamics intersecting this plan (never inferred). */
  dynamics: PreparedDynamicMark[];
  /** Explicit hairpins intersecting this plan (never inferred). */
  hairpins: PreparedHairpinMark[];
  /** Explicit expression / technique text intersecting this plan. */
  expressionTexts: PreparedExpressionTextMark[];
  /** Explicit piano pedal spans intersecting this plan (never inferred). */
  pedals: PreparedPedalMark[];
  /** Explicit ottava spans intersecting this plan (never inferred). */
  ottavas: PreparedOttavaMark[];
  /** Explicit single-event tremolos intersecting this plan (never inferred). */
  singleTremolos: PreparedSingleTremoloMark[];
  /** Explicit between-event tremolos intersecting this plan (never inferred). */
  betweenTremolos: PreparedBetweenTremoloMark[];
  /** Explicit arpeggios intersecting this plan (never inferred). */
  arpeggios: PreparedArpeggioMark[];
  /** Explicit glissandi intersecting this plan (never inferred). */
  glissandos: PreparedGlissandoMark[];
};

/** Explicit pedal span prepared for painting (fragments computed at draw). */
export type PreparedPedalMark = {
  id: string;
  kind: "sustain" | "sostenuto" | "unaCorda";
  style: "line" | "text" | "mixed";
  instrumentId: string;
  staffId: string;
  startMeasureId: string;
  endMeasureId: string;
  startMeasureIndex: number;
  endMeasureIndex: number;
  startPosition: { numerator: number; denominator: number };
  endPosition: { numerator: number; denominator: number };
  startBeatInMeasure: number;
  endBeatInMeasure: number;
  startText: string;
  endText: string;
  changeBeatsByMeasure: ReadonlyMap<number, readonly number[]>;
};

/** Explicit ottava span prepared for painting (fragments computed at draw). */
export type PreparedOttavaMark = {
  id: string;
  kind: "8va" | "8vb" | "15ma" | "15mb";
  placement: "auto" | "above" | "below";
  instrumentId: string;
  staffId: string;
  startMeasureId: string;
  endMeasureId: string;
  startMeasureIndex: number;
  endMeasureIndex: number;
  startPosition: { numerator: number; denominator: number };
  endPosition: { numerator: number; denominator: number };
  startBeatInMeasure: number;
  endBeatInMeasure: number;
  label: string;
};

export type PreparedExpressionTextMark = {
  id: string;
  category: "expression" | "technique";
  text: string;
  placement: "auto" | "above" | "below";
  textStyle: "italic" | "roman" | "bold";
  instrumentId: string;
  staffId: string;
  measureId: string;
  measureIndex: number | null;
  position: { numerator: number; denominator: number };
  beatInMeasure: number;
};

/** Explicit single-event tremolo prepared for painting (never inferred). */
export type PreparedSingleTremoloMark = {
  id: string;
  mark: "singleTremolo";
  strokes: 1 | 2 | 3 | 4;
  instrumentId: string;
  voiceId: string;
  targetNoteIds: string[];
  scope: "note" | "chord";
};

/** Explicit between-event tremolo prepared for painting (never inferred). */
export type PreparedBetweenTremoloMark = {
  id: string;
  mark: "betweenTremolo";
  strokes: 1 | 2 | 3 | 4;
  instrumentId: string;
  voiceId: string;
  firstNoteIds: string[];
  secondNoteIds: string[];
};

/** Explicit arpeggio prepared for painting (never inferred). */
export type PreparedArpeggioMark = {
  id: string;
  instrumentId: string;
  targetNoteIds: string[];
  direction: "none" | "up" | "down";
  style: "normal" | "straight";
  spansStaves: boolean;
  primaryNoteId: string;
};

/** Explicit glissando prepared for painting (never inferred). */
export type PreparedGlissandoMark = {
  id: string;
  instrumentId: string;
  voiceId: string;
  fromNoteId: string;
  toNoteId: string;
  kind: "glissando" | "portamento";
  lineStyle: "straight" | "wavy";
  text: "none" | "gliss." | "port.";
};
