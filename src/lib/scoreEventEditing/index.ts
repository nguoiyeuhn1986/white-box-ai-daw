/**
 * Phase 3I.1 — Canonical musical context / score-event command model.
 *
 * Contracts, validation, and pure resolution only.
 * No mutation handlers. No React UI. No Phase 3I.2.
 *
 * Canonical owner: OrchestralScoreDocument.scoreEvents (no parallel timeline).
 */

export type {
  ScoreEventScope,
  CanonicalScoreEventBase,
  CanonicalGlobalScoreEvent,
  CanonicalStaffContextEvent,
  CanonicalScoreEvent,
  ScoreEventFamily,
  ScoreEventChangeSet,
  BarNumberPolicy,
  ScoreEventCommandScope,
  EffectiveMeter,
  EffectiveKey,
  EffectiveTonality,
  EffectiveTempo,
  EffectiveClef,
  ActiveInstrumentContext,
} from "./types";

export {
  SCORE_EVENT_DIAGNOSTIC_CODES,
  scoreEventDiagnostic,
  type ScoreEventDiagnosticCode,
  type ScoreEventDiagnosticSeverity,
  type ScoreEventDiagnostic,
} from "./diagnostics";

export {
  SCORE_EVENT_COMMAND_VERSION,
  SCORE_EVENT_COMMAND_TYPES,
  SET_TIME_SIGNATURE_V1,
  REMOVE_TIME_SIGNATURE_V1,
  SET_KEY_SIGNATURE_V1,
  REMOVE_KEY_SIGNATURE_V1,
  SET_TONALITY_CONTEXT_V1,
  REMOVE_TONALITY_CONTEXT_V1,
  SET_TEMPO_MARK_V1,
  REMOVE_TEMPO_MARK_V1,
  CREATE_TEMPO_TRANSITION_V1,
  UPDATE_TEMPO_TRANSITION_V1,
  REMOVE_TEMPO_TRANSITION_V1,
  ADD_CLEF_CHANGE_V1,
  UPDATE_CLEF_CHANGE_V1,
  REMOVE_CLEF_CHANGE_V1,
  ADD_REHEARSAL_MARK_V1,
  UPDATE_REHEARSAL_MARK_V1,
  REMOVE_REHEARSAL_MARK_V1,
  ADD_NAVIGATION_MARK_V1,
  UPDATE_NAVIGATION_MARK_V1,
  REMOVE_NAVIGATION_MARK_V1,
  SET_BAR_NUMBER_POLICY_V1,
  ADD_SCORE_ANNOTATION_V1,
  UPDATE_SCORE_ANNOTATION_V1,
  REMOVE_SCORE_ANNOTATION_V1,
  type ScoreEventCommandType,
  type ScoreEventCommandPayloadV1,
  type ScoreEventCommandContractV1,
  type ScoreEventAnchorPayload,
  type SetTimeSignaturePayloadV1,
  type RemoveTimeSignaturePayloadV1,
  type SetKeySignaturePayloadV1,
  type RemoveKeySignaturePayloadV1,
  type SetTonalityContextPayloadV1,
  type RemoveTonalityContextPayloadV1,
  type SetTempoMarkPayloadV1,
  type RemoveTempoMarkPayloadV1,
  type CreateTempoTransitionPayloadV1,
  type UpdateTempoTransitionPayloadV1,
  type RemoveTempoTransitionPayloadV1,
  type AddClefChangePayloadV1,
  type UpdateClefChangePayloadV1,
  type RemoveClefChangePayloadV1,
  type AddRehearsalMarkPayloadV1,
  type UpdateRehearsalMarkPayloadV1,
  type RemoveRehearsalMarkPayloadV1,
  type NavigationMarkKind,
  type AddNavigationMarkPayloadV1,
  type UpdateNavigationMarkPayloadV1,
  type RemoveNavigationMarkPayloadV1,
  type SetBarNumberPolicyPayloadV1,
  type AddScoreAnnotationPayloadV1,
  type UpdateScoreAnnotationPayloadV1,
  type RemoveScoreAnnotationPayloadV1,
} from "./commands";

export {
  createEmptyScoreEventChangeSet,
  normalizeScoreEventChangeSet,
  type ScoreEventChangeSetInput,
} from "./changeSet";

export {
  createScoreEventIdFactory,
  type ScoreEventIdFactory,
} from "./eventIdentity";

export {
  compareScoreEventAnchors,
  sortScoreEventsDeterministically,
  validateScoreEventAnchor,
  eventAnchorFromScoreEvent,
  toCanonicalScoreEventBase,
  collectDuplicateScoreEventIds,
  type ScoreEventAnchor,
  type ValidateScoreEventAnchorInput,
  type ValidateScoreEventAnchorResult,
} from "./anchors";

export {
  resolveEffectiveMeterAt,
  resolveEffectiveKeyAt,
  resolveEffectiveTonalityAt,
  resolveEffectiveTempoAt,
  resolveEffectiveClefAt,
  resolveActiveInstrumentAt,
  type ResolveContextInput,
  type ResolveResult,
} from "./resolve";

export {
  validateEventScope,
  validateScoreEventIdsUnique,
  type ScoreEventValidationResult,
  type ValidateEventScopeInput,
} from "./validate";

export {
  normalizeRedundantContextEvents,
  type NormalizeRedundantContextEventsResult,
} from "./normalize";
