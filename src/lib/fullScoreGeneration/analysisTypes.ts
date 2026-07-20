/**
 * Phase 5.2 — Musical source analysis contracts.
 *
 * Describes canonical source material. Does not orchestrate or mutate the score.
 */

import type {
  InstrumentId,
  MeasureId,
  NoteId,
  StaffId,
  TrackId,
  VoiceId,
} from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import type { GlobalRationalPosition } from "@/lib/structuralEditing/timelineTypes";
import type { GenerationDiagnostic } from "./diagnostics";
import type {
  CanonicalPitch,
  GenerationAnalysisId,
  GenerationConstraintSet,
  GenerationRequestId,
} from "./types";

export type AnalysisConfidence = "high" | "medium" | "low";

/** Normalized constraints attached to analysis output. */
export type NormalizedGenerationConstraintSet = GenerationConstraintSet;

export type GenerationAnalyzedRange = {
  start: GlobalRationalPosition;
  end: GlobalRationalPosition;
  measureIds: readonly MeasureId[];
  noteIds: readonly NoteId[];
};

export type AnalyzedNote = {
  noteId: NoteId;
  instrumentId: InstrumentId;
  trackId?: TrackId;
  staffId: StaffId;
  voiceId?: VoiceId;
  measureId: MeasureId;
  position: Rational;
  duration: Rational;
  endPosition: Rational;
  pitch: CanonicalPitch;
  spelling: string;
  pitchClass: number;
  registerMidi: number;
  sourceNoteIds: readonly NoteId[];
};

export type PhraseSegment = {
  id: string;
  start: GlobalRationalPosition;
  end: GlobalRationalPosition;
  sourceNoteIds: readonly NoteId[];
  boundaryKind: "silence" | "cadence" | "rangeEnd";
  confidence: AnalysisConfidence;
};

export type MelodicLineAnalysis = {
  id: string;
  staffId: StaffId;
  voiceId?: VoiceId;
  sourceNoteIds: readonly NoteId[];
  continuity: "stepwise" | "leap" | "mixed";
  confidence: AnalysisConfidence;
};

export type HarmonicSliceAnalysis = {
  id: string;
  onset: GlobalRationalPosition;
  sourceNoteIds: readonly NoteId[];
  pitchClasses: readonly number[];
  completeness: "complete" | "incomplete" | "ambiguous";
  confidence: AnalysisConfidence;
};

export type RhythmicProfile = {
  measureId: MeasureId;
  onsetCount: number;
  totalDuration: Rational;
  restFraction: Rational;
  activity: "sparse" | "moderate" | "dense";
};

export type SourceRoleCandidate = {
  id: string;
  role: "bass" | "melody" | "innerVoice";
  sourceNoteIds: readonly NoteId[];
  confidence: AnalysisConfidence;
  registerMidi: number;
};

export type SourceTextureAnalysis = {
  kind:
    | "monophonic"
    | "melodyAccompaniment"
    | "homophonic"
    | "polyphonic"
    | "mixed";
  simultaneousPeak: number;
  confidence: AnalysisConfidence;
};

export type SourceDensityAnalysis = {
  notesPerMeasure: Readonly<Record<string, number>>;
  peakSimultaneous: number;
  averageSimultaneous: Rational;
};

export type GenerationSourceAnalysis = {
  id: GenerationAnalysisId;
  requestId: GenerationRequestId;
  sourceFingerprint: string;
  range: GenerationAnalyzedRange;
  noteInventory: readonly AnalyzedNote[];
  phraseSegments: readonly PhraseSegment[];
  melodicLines: readonly MelodicLineAnalysis[];
  harmonicSlices: readonly HarmonicSliceAnalysis[];
  rhythmicProfiles: readonly RhythmicProfile[];
  bassCandidates: readonly SourceRoleCandidate[];
  melodyCandidates: readonly SourceRoleCandidate[];
  innerVoiceCandidates: readonly SourceRoleCandidate[];
  textureProfile: SourceTextureAnalysis;
  densityProfile: SourceDensityAnalysis;
  pitchClassInventory: readonly number[];
  registerProfile: {
    minMidi: number;
    maxMidi: number;
    meanMidi: Rational;
  };
  constraints: NormalizedGenerationConstraintSet;
  diagnostics: readonly GenerationDiagnostic[];
};

export type GenerationSourceNoteProjection = {
  noteId: NoteId;
  instrumentId: InstrumentId;
  trackId?: TrackId;
  staffId: StaffId;
  voiceId?: VoiceId;
  measureId: MeasureId;
  position: Rational;
  duration: Rational;
  spelling: string;
};

export type GenerationCadenceMarker = {
  measureId: MeasureId;
  position: Rational;
  kind: "authentic" | "half" | "deceptive" | "phrygian" | "other";
};

export type SerializableGenerationAnalysisInput = {
  requestId: GenerationRequestId;
  documentId: string;
  expectedRevision: number;
  sourceFingerprint: string;
  seed: string;
  source: import("./types").GenerationSourceScope;
  constraints: GenerationConstraintSet;
  measureOrder: readonly MeasureId[];
  notes: readonly GenerationSourceNoteProjection[];
  cadenceMarkers?: readonly GenerationCadenceMarker[];
  scoreKey?: string;
};

export type AnalyzeGenerationSourceResult =
  | {
      status: "success";
      analysis: GenerationSourceAnalysis;
    }
  | {
      status: "rejected";
      diagnostics: readonly GenerationDiagnostic[];
    };
