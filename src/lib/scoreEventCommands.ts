import type { KeySignatureMode, ScoreEventKind, ScoreEventsState } from "@/types/scoreEvents";
import {
  addClefEvent,
  addKeySignatureEvent,
  addRehearsalMarkEvent,
  addTempoEvent,
  addTimeSignatureEvent,
  cloneScoreEvents,
  deleteScoreEventById,
  updateScoreEventById,
} from "@/lib/scoreEvents";

export interface NotationHistorySnapshot {
  tracks: import("@/types/music").Tracks;
  scoreEvents: ScoreEventsState;
  /**
   * Optional global measure topology (Phase 3F.2+).
   * When present, structural undo/redo restores opaque MeasureIds and order.
   */
  timeline?: import("@/types/scoreTimeline").ScoreTimeline;
  /**
   * Optional project instrument/staff topology (Phase 3H.2+).
   * When present, ADD/REMOVE undo/redo restores exact InstrumentId/StaffId values.
   */
  scoreTopology?: {
    instruments: import("@/types/orchestralScore").InstrumentDefinition[];
    staves: import("@/types/orchestralScore").StaffDefinition[];
    groups: import("@/types/orchestralScore").ScoreGroup[];
    staffTrackMappings: import("@/types/orchestralScore").StaffTrackMapping[];
    /** Phase 3H.5 — explicit divisi structures. */
    divisiStructures?: import("@/lib/instrumentTopology/divisiTypes").DivisiStructure[];
    /** Phase 3H.6 — doubling definitions. */
    instrumentDoublings?: import("@/lib/instrumentTopology/doublingChangeTypes").InstrumentDoublingDefinition[];
    /** Phase 3H.6 — timed instrument-change events. */
    instrumentChanges?: import("@/lib/instrumentTopology/doublingChangeTypes").InstrumentChangeEvent[];
    /** Phase 4.5 — cue directives (references only). */
    cueDirectives?: import("@/lib/instrumentTopology/cueDirectiveTypes").CueDirective[];
    /** Phase 4.6 — part definitions (projections only). */
    partDefinitions?: import("@/lib/instrumentTopology/partDefinitionTypes").PartDefinition[];
    /** Phase 4.7 — condensing groups (definitions only). */
    condensingGroups?: import("@/lib/instrumentTopology/condensingTypes").CondensingGroup[];
    /** Phase 4.8 — percussion notation maps (no MIDI / y / samples). */
    percussionMaps?: import("@/lib/instrumentTopology/percussionMapTypes").PercussionMap[];
    /** Phase 3H.7 — transposition / clef / staff-type policies. */
    instrumentTranspositionPolicies?: import("@/lib/instrumentTopology/staffPolicyTypes").InstrumentTranspositionPolicyRecord[];
    staffClefPolicies?: import("@/lib/instrumentTopology/staffPolicyTypes").StaffClefPolicyRecord[];
    staffTypePolicies?: import("@/lib/instrumentTopology/staffPolicyTypes").StaffTypePolicyRecord[];
  };
  /**
   * Phase 3I.6 — Document-level bar-number display policy.
   * Derived numbering only — never one canonical event per displayed number.
   */
  barNumberPolicy?: import("@/types/scoreEvents").BarNumberPolicy;
  /**
   * Phase 3J.2 — Layout profiles + engraving directives (semantic layout only).
   * Never stores page/system indices, SVG bounds, or copied musical content.
   */
  layoutProfiles?: readonly import("@/lib/engravingLayoutEditing").LayoutProfile[];
  engravingDirectives?: readonly import("@/lib/engravingLayoutEditing").EngravingDirective[];
  /**
   * Phase 3J.8 — Physical page templates (mm). Never stores pixels, PDF objects,
   * or evaluated page numbers.
   */
  pageTemplates?: readonly import("@/lib/engravingLayoutEditing").PageTemplate[];
  /** Restored with tracks so Piano/Harp staff routing survives undo/redo. */
  noteRouting: import("@/types/noteRouting").NoteRoutingState;
  /** Phase 2F.3B — voice membership restored with tracks (optional on older snapshots). */
  voiceRouting?: import("@/lib/notation/voices/types").VoiceRoutingState;
  /** Phase 2F.3E — cross-staff display placements (optional on older snapshots). */
  crossStaffPlacements?: import("@/types/crossStaffPlacement").CrossStaffPlacementState;
  /** Phase 2F.3F — explicit cross-staff beam groups (optional on older snapshots). */
  crossStaffBeams?: import("@/types/crossStaffBeam").CrossStaffBeamState;
  /** Phase 2F.4A — explicit ties (optional on older snapshots). */
  ties?: import("@/types/notationTie").TieRelationState;
  /** Phase 2F.4A — explicit slurs (optional on older snapshots). */
  slurs?: import("@/types/notationSlur").SlurRelationState;
  /** Phase 2F.4A — explicit tuplets (optional on older snapshots). */
  tuplets?: import("@/types/notationTuplet").TupletGroupState;
  /** Phase 2F.4A — beam overrides (optional on older snapshots). */
  beamOverrides?: import("@/types/beamOverride").BeamOverrideState;
  /** Phase 2F.5A — expressive marks (optional on older snapshots). */
  expressiveMarks?: import("@/types/expressiveMarks").ExpressiveMarkState;
  /** Phase 2F.6A — performance marks (optional on older snapshots). */
  performanceMarks?: import("@/types/performanceMarks").PerformanceMarkState;
  /**
   * Phase 5.8 — Narrow applied-generation provenance keyed by canonical NoteId.
   * Never stores full analysis / provider payloads.
   */
  appliedGenerationProvenance?: Readonly<
    Record<
      string,
      import("@/lib/fullScoreGeneration/applyTypes").AppliedGenerationProvenance
    >
  >;
}

export type AddScoreEventPayload =
  | { kind: "tempo"; bpm: number; text?: string }
  | { kind: "keySignature"; key: string; mode?: KeySignatureMode }
  | { kind: "timeSignature"; numerator: number; denominator: number }
  | { kind: "clef"; clef: string }
  | { kind: "rehearsalMark"; label: string };

export function applyAddScoreEventCommand(
  state: ScoreEventsState,
  measure: number,
  payload: AddScoreEventPayload,
  beat = 0
): ScoreEventsState {
  switch (payload.kind) {
    case "tempo":
      return addTempoEvent(state, measure, payload.bpm, payload.text, beat);
    case "keySignature":
      return addKeySignatureEvent(state, measure, payload.key, payload.mode, beat);
    case "timeSignature":
      return addTimeSignatureEvent(
        state,
        measure,
        payload.numerator,
        payload.denominator,
        beat
      );
    case "clef":
      return addClefEvent(state, measure, payload.clef, beat);
    case "rehearsalMark":
      return addRehearsalMarkEvent(state, measure, payload.label, beat);
    default:
      return state;
  }
}

export function applyUpdateScoreEventCommand(
  state: ScoreEventsState,
  kind: ScoreEventKind,
  id: string,
  patch: Record<string, unknown>
): ScoreEventsState {
  const next = cloneScoreEvents(state);
  switch (kind) {
    case "tempo":
      next.tempoEvents = updateScoreEventById(next.tempoEvents, id, patch);
      break;
    case "keySignature":
      next.keySignatureEvents = updateScoreEventById(next.keySignatureEvents, id, patch);
      break;
    case "timeSignature":
      next.timeSignatureEvents = updateScoreEventById(next.timeSignatureEvents, id, patch);
      break;
    case "clef":
      next.clefEvents = updateScoreEventById(next.clefEvents, id, patch);
      break;
    case "rehearsalMark":
      next.rehearsalMarkEvents = updateScoreEventById(next.rehearsalMarkEvents, id, patch);
      break;
  }
  return next;
}

export function applyDeleteScoreEventCommand(
  state: ScoreEventsState,
  kind: ScoreEventKind,
  id: string
): ScoreEventsState {
  const next = cloneScoreEvents(state);
  switch (kind) {
    case "tempo":
      next.tempoEvents = deleteScoreEventById(next.tempoEvents, id);
      break;
    case "keySignature":
      next.keySignatureEvents = deleteScoreEventById(next.keySignatureEvents, id);
      break;
    case "timeSignature":
      next.timeSignatureEvents = deleteScoreEventById(next.timeSignatureEvents, id);
      break;
    case "clef":
      next.clefEvents = deleteScoreEventById(next.clefEvents, id);
      break;
    case "rehearsalMark":
      next.rehearsalMarkEvents = deleteScoreEventById(next.rehearsalMarkEvents, id);
      break;
  }
  return next;
}
