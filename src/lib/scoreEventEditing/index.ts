/**
 * Phase 3I.1–3I.8 — Canonical musical context / score-event command model.
 *
 * 3I.1–3I.7: meter, key, tempo, clef, rehearsal/bar-number/navigation, annotations.
 * 3I.8: mixed meter, constrained staff meter context, coincident conflict validation.
 * No React UI. No Phase 3I.9.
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
  UPDATE_TEMPO_MARK_V1,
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
  SET_STAFF_METER_CONTEXTS_V1,
  REMOVE_STAFF_METER_CONTEXT_V1,
  type ScoreEventCommandType,
  type ScoreEventCommandPayloadV1,
  type ScoreEventCommandContractV1,
  type ScoreEventAnchorPayload,
  type TimeSignatureMeterPayloadV1,
  type TimeSignatureContentPolicy,
  type TimeSignatureFollowingContextPolicy,
  type SetTimeSignaturePayloadV1,
  type RemoveTimeSignaturePayloadV1,
  type SetKeySignaturePayloadV1,
  type RemoveKeySignaturePayloadV1,
  type SetTonalityContextPayloadV1,
  type RemoveTonalityContextPayloadV1,
  type SetTempoMarkPayloadV1,
  type UpdateTempoMarkPayloadV1,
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
  type SetStaffMeterContextEntryV1,
  type SetStaffMeterContextsPayloadV1,
  type RemoveStaffMeterContextPayloadV1,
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

export {
  CANONICAL_METER_DENOMINATORS,
  validateCanonicalMeter,
  type MeterValidationResult,
} from "./meterValidation";

export {
  planTimeSignatureChange,
  validateTimeSignatureChangePlan,
  type TimeSignatureChangePlanDetails,
  type PlannedMeterEventMutation,
  type PlannedNoteRemap,
  type PlannedAnchorRemap,
  type PlanTimeSignatureChangeResult,
} from "./planTimeSignatureChange";

export {
  planRemoveTimeSignature,
  type RemoveTimeSignaturePlanDetails,
  type PlanRemoveTimeSignatureResult,
} from "./planRemoveTimeSignature";

export {
  applyTimeSignatureChangePlan,
  applyRemoveTimeSignaturePlan,
} from "./applyTimeSignaturePlans";

export { scoreEventChangeSetToEditChangeSet } from "./scoreEventChangeSetBridge";

export {
  setTimeSignatureV1Handler,
  removeTimeSignatureV1Handler,
  registerTimeSignatureHandlers,
  createTimeSignatureRegistry,
  setTimeSignaturePickupOverridesForTests,
  SET_TIME_SIGNATURE_HANDLER_CAPABILITIES,
  REMOVE_TIME_SIGNATURE_HANDLER_CAPABILITIES,
  type SetTimeSignatureCommandV1,
  type RemoveTimeSignatureCommandV1,
} from "./timeSignatureCommands";

export {
  quarterBeatsToWholes,
  wholesToQuarterBeats,
  noteTimeToGlobalPosition,
  globalPositionToNoteTime,
} from "./noteTimeBridge";

export {
  CHURCH_MODE_IDS,
  deriveFifthsFromKey,
  validateCanonicalKey,
  type CanonicalKeyInput,
  type CanonicalKeyResolution,
  type KeyValidationResult,
} from "./keyValidation";

export {
  planKeySignatureChange,
  type KeyCommandFamily,
  type KeySignatureChangePlanDetails,
  type PlannedKeyEventMutation,
  type PlanKeySignatureChangeResult,
  type KeySignatureSetPayload,
} from "./planKeySignatureChange";

export {
  planRemoveKeySignature,
  type RemoveKeySignaturePlanDetails,
  type PlanRemoveKeySignatureResult,
} from "./planRemoveKeySignature";

export {
  applyKeySignatureChangePlan,
  applyRemoveKeySignaturePlan,
} from "./applyKeySignaturePlans";

export {
  setKeySignatureV1Handler,
  removeKeySignatureV1Handler,
  setTonalityContextV1Handler,
  removeTonalityContextV1Handler,
  registerKeySignatureHandlers,
  createKeySignatureRegistry,
  createScoreEventEditingRegistry,
  SET_KEY_SIGNATURE_HANDLER_CAPABILITIES,
  REMOVE_KEY_SIGNATURE_HANDLER_CAPABILITIES,
  SET_TONALITY_CONTEXT_HANDLER_CAPABILITIES,
  REMOVE_TONALITY_CONTEXT_HANDLER_CAPABILITIES,
  type SetKeySignatureCommandV1,
  type RemoveKeySignatureCommandV1,
  type SetTonalityContextCommandV1,
  type RemoveTonalityContextCommandV1,
} from "./keySignatureCommands";

export {
  resolveWrittenKeyFromConcert,
  resolveWrittenKeyForTemplate,
  BB_CLARINET_TRANSPOSITION,
  ENGLISH_HORN_TRANSPOSITION,
  HORN_IN_F_TRANSPOSITION,
  PICCOLO_TRANSPOSITION,
} from "./writtenKeyDerivation";

export {
  TEMPO_BPM_MIN,
  TEMPO_BPM_MAX,
  CANONICAL_TEMPO_BEAT_UNITS,
  CANONICAL_TEMPO_TRANSITION_KINDS,
  CANONICAL_TEMPO_PLACEMENTS,
  validateTempoMark,
  validateTempoTransitionKind,
  validateOptionalBpm,
  type TempoMarkValidationInput,
  type TempoMarkResolution,
  type TempoValidationResult,
} from "./tempoValidation";

export {
  planTempoMarkChange,
  type PlannedTempoMarkMutation,
  type TempoMarkChangePlanDetails,
  type PlanTempoMarkChangeResult,
} from "./planTempoMarkChange";

export {
  planUpdateTempoMark,
  type UpdateTempoMarkPlanDetails,
  type PlanUpdateTempoMarkResult,
} from "./planUpdateTempoMark";

export {
  planRemoveTempoMark,
  type RemoveTempoMarkPlanDetails,
  type PlanRemoveTempoMarkResult,
} from "./planRemoveTempoMark";

export {
  planCreateTempoTransition,
  planUpdateTempoTransition,
  planRemoveTempoTransition,
  type PlannedTempoTransitionMutation,
  type TempoTransitionChangePlanDetails,
  type PlanTempoTransitionResult,
  type RemoveTempoTransitionPlanDetails,
  type PlanRemoveTempoTransitionResult,
  type ResolvedTransitionAnchor,
} from "./planTempoTransition";

export {
  applyTempoMarkChangePlan,
  applyUpdateTempoMarkPlan,
  applyRemoveTempoMarkPlan,
  applyTempoTransitionChangePlan,
  applyRemoveTempoTransitionPlan,
  effectiveNumericTempoAt,
} from "./applyTempoPlans";

export {
  setTempoMarkV1Handler,
  updateTempoMarkV1Handler,
  removeTempoMarkV1Handler,
  createTempoTransitionV1Handler,
  updateTempoTransitionV1Handler,
  removeTempoTransitionV1Handler,
  registerTempoHandlers,
  createTempoRegistry,
  SET_TEMPO_MARK_HANDLER_CAPABILITIES,
  UPDATE_TEMPO_MARK_HANDLER_CAPABILITIES,
  REMOVE_TEMPO_MARK_HANDLER_CAPABILITIES,
  CREATE_TEMPO_TRANSITION_HANDLER_CAPABILITIES,
  UPDATE_TEMPO_TRANSITION_HANDLER_CAPABILITIES,
  REMOVE_TEMPO_TRANSITION_HANDLER_CAPABILITIES,
  type SetTempoMarkCommandV1,
  type UpdateTempoMarkCommandV1,
  type RemoveTempoMarkCommandV1,
  type CreateTempoTransitionCommandV1,
  type UpdateTempoTransitionCommandV1,
  type RemoveTempoTransitionCommandV1,
} from "./tempoCommands";

export {
  CANONICAL_CLEFS,
  isCanonicalClef,
  validateCanonicalClef,
  validateClefStaffCompatibility,
  type ClefValidationResult,
} from "./clefValidation";

export {
  planAddClefChange,
  type PlannedClefMutation,
  type ClefChangePlanDetails,
  type PlanClefChangeResult,
} from "./planAddClefChange";

export {
  planUpdateClefChange,
  type UpdateClefChangePlanDetails,
  type PlanUpdateClefChangeResult,
} from "./planUpdateClefChange";

export {
  planRemoveClefChange,
  type RemoveClefChangePlanDetails,
  type PlanRemoveClefChangeResult,
} from "./planRemoveClefChange";

export {
  applyAddClefChangePlan,
  applyUpdateClefChangePlan,
  applyRemoveClefChangePlan,
  effectiveClefForStaffAt,
} from "./applyClefPlans";

export {
  addClefChangeV1Handler,
  updateClefChangeV1Handler,
  removeClefChangeV1Handler,
  registerClefHandlers,
  createClefRegistry,
  ADD_CLEF_CHANGE_HANDLER_CAPABILITIES,
  UPDATE_CLEF_CHANGE_HANDLER_CAPABILITIES,
  REMOVE_CLEF_CHANGE_HANDLER_CAPABILITIES,
  type AddClefChangeCommandV1,
  type UpdateClefChangeCommandV1,
  type RemoveClefChangeCommandV1,
} from "./clefCommands";

export {
  alphabeticLabelAt,
  deriveRehearsalDisplayLabels,
  deriveBarNumbers,
  validateBarNumberPolicy,
  validateNavigationKind,
  findDuplicateUniqueNavigation,
  kindRequiresTarget,
  CANONICAL_NAVIGATION_KINDS,
  UNIQUE_NAVIGATION_KINDS,
  REHEARSAL_LABEL_POLICIES,
  MARK_ENCLOSURES,
  type TimelineMeasureLike,
} from "./conductorMarkValidation";

export {
  planAddRehearsalMark,
  planUpdateRehearsalMark,
  planRemoveRehearsalMark,
  type PlannedRehearsalMutation,
  type RehearsalMarkPlanDetails,
  type RemoveRehearsalMarkPlanDetails,
  type PlanRehearsalResult,
  type PlanRemoveRehearsalResult,
} from "./planRehearsalMark";

export {
  planAddNavigationMark,
  planUpdateNavigationMark,
  planRemoveNavigationMark,
  type PlannedNavigationMutation,
  type NavigationMarkPlanDetails,
  type RemoveNavigationMarkPlanDetails,
  type PlanNavigationResult,
  type PlanRemoveNavigationResult,
} from "./planNavigationMark";

export {
  planSetBarNumberPolicy,
  type BarNumberPolicyPlanDetails,
  type PlanBarNumberPolicyResult,
} from "./planBarNumberPolicy";

export {
  applyRehearsalMarkPlan,
  applyRemoveRehearsalMarkPlan,
  applyNavigationMarkPlan,
  applyRemoveNavigationMarkPlan,
  applyBarNumberPolicyPlan,
} from "./applyConductorMarkPlans";

export {
  addRehearsalMarkV1Handler,
  updateRehearsalMarkV1Handler,
  removeRehearsalMarkV1Handler,
  addNavigationMarkV1Handler,
  updateNavigationMarkV1Handler,
  removeNavigationMarkV1Handler,
  setBarNumberPolicyV1Handler,
  registerConductorMarkHandlers,
  createConductorMarkRegistry,
  type AddRehearsalMarkCommandV1,
  type UpdateRehearsalMarkCommandV1,
  type RemoveRehearsalMarkCommandV1,
  type AddNavigationMarkCommandV1,
  type UpdateNavigationMarkCommandV1,
  type RemoveNavigationMarkCommandV1,
  type SetBarNumberPolicyCommandV1,
} from "./conductorMarkCommands";

export {
  SCORE_ANNOTATION_MAX_LENGTH,
  SCORE_ANNOTATION_CATEGORIES,
  SCORE_ANNOTATION_STYLE_TOKENS,
  SCORE_ANNOTATION_PLACEMENTS,
  SCORE_ANNOTATION_VISIBILITIES,
  normalizeAnnotationText,
  validateAnnotationCategory,
  validateAnnotationCategoryScope,
  annotationVisibleInCurrentPart,
} from "./annotationValidation";

export {
  planAddScoreAnnotation,
  planUpdateScoreAnnotation,
  planRemoveScoreAnnotation,
  type PlannedAnnotationMutation,
  type ScoreAnnotationPlanDetails,
  type RemoveScoreAnnotationPlanDetails,
  type PlanScoreAnnotationResult,
  type PlanRemoveScoreAnnotationResult,
} from "./planScoreAnnotation";

export {
  applyScoreAnnotationPlan,
  applyRemoveScoreAnnotationPlan,
} from "./applyScoreAnnotationPlans";

export {
  addScoreAnnotationV1Handler,
  updateScoreAnnotationV1Handler,
  removeScoreAnnotationV1Handler,
  registerScoreAnnotationHandlers,
  createScoreAnnotationRegistry,
  type AddScoreAnnotationCommandV1,
  type UpdateScoreAnnotationCommandV1,
  type RemoveScoreAnnotationCommandV1,
} from "./scoreAnnotationCommands";

export {
  validateMixedMeterSequence,
  type MixedMeterStep,
  type MixedMeterSequenceValidation,
} from "./mixedMeterValidation";

export {
  validateStaffMeterCompatibility,
  type StaffMeterCompatibilityInput,
  type StaffMeterCompatibilityResult,
} from "./staffMeterContextValidation";

export {
  analyzeScoreEventConflicts,
  validateEventDependencyGraph,
  resolveCoincidentEventPrecedence,
  normalizeScoreEventConflicts,
  staffMarkFitsMeasureDuration,
  explicitBeamPrecedencePolicy,
  validateTupletAcrossMixedMeter,
  type CoincidentPrecedenceRole,
  type CoincidentPrecedenceResult,
  type AnalyzeScoreEventConflictsInput,
  type ScoreEventConflictReport,
  type ExplicitBeamPrecedence,
  type TupletMixedMeterValidity,
} from "./scoreEventConflictAnalysis";

export {
  planSetStaffMeterContexts,
  planRemoveStaffMeterContext,
  type PlannedStaffMeterMutation,
  type StaffMeterContextPlanDetails,
  type RemoveStaffMeterContextPlanDetails,
  type PlanStaffMeterContextsResult,
  type PlanRemoveStaffMeterContextResult,
} from "./planStaffMeterContext";

export {
  applyStaffMeterContextPlan,
  applyRemoveStaffMeterContextPlan,
} from "./applyStaffMeterContextPlans";

export {
  setStaffMeterContextsV1Handler,
  removeStaffMeterContextV1Handler,
  registerStaffMeterContextHandlers,
  createStaffMeterContextRegistry,
  type SetStaffMeterContextsCommandV1,
  type RemoveStaffMeterContextCommandV1,
} from "./staffMeterContextCommands";
