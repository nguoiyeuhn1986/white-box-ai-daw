/**
 * Phase 3A.1 — Serializable editing command envelope and execution context.
 *
 * Envelope = serializable command data only.
 * Context = runtime execution environment (never serialized with the command).
 */

import type { NotationVoiceDefinition } from "@/lib/notation/voices/types";
import type {
  InstrumentId,
  MeasureId,
  NoteId,
  OrchestralScoreDocument,
  StaffId,
} from "@/types/orchestralScore";
import type {
  EditCommandId,
  EditRevision,
  EditTransactionId,
} from "./ids";

/** Document slice required by Current Part staff/voice pilot handlers. */
export type EditCommandScoreDocumentSlice = Pick<
  OrchestralScoreDocument,
  "instruments" | "staves" | "staffTrackMappings"
> & {
  /** Optional groups for Phase 3H.2+ topology commands. */
  groups?: OrchestralScoreDocument["groups"];
  /** Optional divisi structures for Phase 3H.5 topology commands. */
  divisiStructures?: OrchestralScoreDocument["divisiStructures"];
  /** Optional doubling / change events for Phase 3H.6 topology commands. */
  instrumentDoublings?: OrchestralScoreDocument["instrumentDoublings"];
  instrumentChanges?: OrchestralScoreDocument["instrumentChanges"];
  cueDirectives?: OrchestralScoreDocument["cueDirectives"];
  partDefinitions?: OrchestralScoreDocument["partDefinitions"];
  condensingGroups?: OrchestralScoreDocument["condensingGroups"];
  percussionMaps?: OrchestralScoreDocument["percussionMaps"];
  /** Optional transposition / clef / staff-type policies for Phase 3H.7. */
  instrumentTranspositionPolicies?: OrchestralScoreDocument["instrumentTranspositionPolicies"];
  staffClefPolicies?: OrchestralScoreDocument["staffClefPolicies"];
  staffTypePolicies?: OrchestralScoreDocument["staffTypePolicies"];
};

export const EDIT_COMMAND_SOURCES = [
  "currentPart",
  "fullScore",
  "midi",
  "ai",
  "import",
  "system",
] as const;

export type EditCommandSource = (typeof EDIT_COMMAND_SOURCES)[number];

export type EditCommandEnvelope<TType extends string, TPayload> = {
  id: EditCommandId;
  type: TType;
  version: number;
  source: EditCommandSource;
  transactionId?: EditTransactionId;
  expectedRevision?: EditRevision;
  payload: TPayload;
};

/**
 * Minting surface for deterministic IDs during command execution.
 * Pure handlers receive this from context; they never invent IDs themselves.
 */
export type EditingIdFactory = {
  nextCommandId(): EditCommandId;
  nextTransactionId(): EditTransactionId;
};

export type EditCommandContext = {
  surface: "currentPart" | "fullScore" | "headless";
  activeInstrumentId?: InstrumentId;
  currentRevision: EditRevision;
  readOnly: boolean;
  idFactory: EditingIdFactory;
  /**
   * Runtime score topology for Current Part pilot handlers.
   * Never serialized into command envelopes / history records.
   */
  scoreDocument?: EditCommandScoreDocumentSlice;
  /** Runtime voice catalog for ASSIGN_NOTES_TO_VOICE_V1 / insert. */
  voiceDefinitions?: readonly NotationVoiceDefinition[];
  /**
   * Optional measure catalog for Full Score insert validation (Phase 3C.2).
   * Backward-compatible — omitted by Current Part pilots.
   */
  measures?: readonly { id: MeasureId; order: number }[];
  /** Beats per measure for placement (defaults to 4 when omitted). */
  measureBeats?: number;
};

export type EditCommandStatus = "applied" | "noop" | "rejected";

export type EditCommandDiagnostic = {
  code: string;
  severity: "info" | "warning" | "error";
  commandId: EditCommandId;
  message?: string;
  entityIds?: string[];
};

export type EditChangeSet = {
  noteIds: readonly NoteId[];
  instrumentIds: readonly InstrumentId[];
  staffIds: readonly StaffId[];
  measureIds: readonly MeasureId[];
  relationIds: readonly string[];
  engravingMarkIds: readonly string[];
  structuralChange: boolean;
  /**
   * Phase 4.9 — optional narrow orchestral-semantics invalidation hints.
   * Selection-only / view pitch-mode switches omit this (empty invalidation).
   */
  orchestralSemantics?: {
    pitchSpellingOrKeyChanged: boolean;
    staffLabelsChanged: boolean;
    partProjectionChanged: boolean;
    cueProjectionChanged: boolean;
    condensingEligibilityChanged: boolean;
    percussionGlyphMappingChanged: boolean;
    scoreGeometryChanged: boolean;
    effectiveTranspositionChanged: boolean;
    instrumentChangeTimelineChanged: boolean;
    sectionDivisiSpansChanged: boolean;
  };
};

export type EditCommandResult<TState> = {
  status: EditCommandStatus;
  state: TState;
  changeSet: EditChangeSet;
  diagnostics: readonly EditCommandDiagnostic[];
};
