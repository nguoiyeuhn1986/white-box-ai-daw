/**
 * Phase 5.1 — Canonical Full Score generation request / plan / result model.
 *
 * Pure contracts and helpers only. No analysis, note generation, UI, network,
 * React, Zustand, DOM, SVG, VexFlow, cache, or history mutation.
 */

export type {
  GenerationRequestId,
  GenerationPlanId,
  GenerationLocalId,
  GenerationAnalysisId,
  CanonicalPitch,
  OrchestralGenerationRole,
  GenerationSourceScope,
  GenerationDestinationScope,
  GenerationObjective,
  GenerationTextureProfile,
  GenerationStrategy,
  GenerationRegisterPolicy,
  GenerationConstraintSet,
  GenerationOptions,
  FullScoreGenerationRequest,
  GenerationSourceReference,
  ProposedGenerationDestination,
  ProposedGenerationEvent,
  ProposedGenerationMark,
  GenerationPlanSegment,
  GenerationTraceEntry,
  FullScoreGenerationPlan,
  GenerationRepairProposal,
  GenerationPlanningResult,
  GenerationValidationResult,
  GenerationApplyResult,
  SerializableGenerationContext,
  GenerationProviderProposal,
  NormalizeRequestResult,
  ValidateRequestResult,
  NormalizeConstraintsResult,
  NormalizePlanResult,
  ValidatePlanResult,
} from "./types";

export {
  asGenerationRequestId,
  asGenerationPlanId,
  asGenerationLocalId,
  asGenerationAnalysisId,
  createGenerationIdFactory,
  type GenerationIdFactory,
} from "./identity";

export {
  GENERATION_DIAGNOSTIC_CODES,
  generationDiagnostic,
  sortGenerationDiagnostics,
  type GenerationDiagnosticCode,
  type GenerationDiagnosticSeverity,
  type GenerationDiagnostic,
} from "./diagnostics";

export {
  sortKeysDeep,
  serializeCanonical,
  serializeRational,
  serializeGlobalPosition,
  serializeGenerationRequest,
  serializeGenerationPlan,
  stableFingerprint,
} from "./serialize";

export { normalizeGenerationConstraints } from "./normalizeConstraints";
export { normalizeGenerationRequest } from "./normalizeRequest";
export { validateGenerationRequest } from "./validateRequest";
export { validateGenerationDestination } from "./validateDestination";
export {
  normalizeGenerationPlan,
  validateGenerationPlanShape,
} from "./normalizePlan";
export { computeGenerationSourceFingerprint } from "./fingerprint";
export {
  type GenerationProposalProvider,
  normalizeUntrustedProviderProposal,
} from "./provider";

export type {
  AnalysisConfidence,
  NormalizedGenerationConstraintSet,
  GenerationAnalyzedRange,
  AnalyzedNote,
  PhraseSegment,
  MelodicLineAnalysis,
  HarmonicSliceAnalysis,
  RhythmicProfile,
  SourceRoleCandidate,
  SourceTextureAnalysis,
  SourceDensityAnalysis,
  GenerationSourceAnalysis,
  GenerationSourceNoteProjection,
  GenerationCadenceMarker,
  SerializableGenerationAnalysisInput,
  AnalyzeGenerationSourceResult,
} from "./analysisTypes";

export {
  analyzeGenerationSource,
  serializeGenerationAnalysis,
} from "./analyzeMusicalSource";

export { resolveAnalysisConstraints } from "./resolveAnalysisConstraints";
export { buildAnalysisTopology } from "./analysisTimeline";
export { canonicalPitchFromSpelling } from "./pitchProjection";

export type {
  GenerationRationaleCode,
  InstrumentRoleAssignment,
  UnassignedRoleDiagnostic,
  InstrumentAssignmentPlan,
  RoleAssignmentRequest,
  DestinationInstrumentProjection,
  SerializableAssignmentPlannerInput,
  PlanInstrumentAssignmentsResult,
} from "./assignmentTypes";

export {
  planInstrumentAssignments,
  serializeInstrumentAssignmentPlan,
  roleRequestsFromAnalysisCandidates,
} from "./planInstrumentAssignments";

export {
  evaluateInstrumentRoleEligibility,
  instrumentRegisterAffinityMidi,
} from "./roleEligibility";

export {
  textureAssignmentBudget,
  isOptionalColorRole,
} from "./textureAssignmentPolicy";

export type {
  PitchRange,
  ProposedPitchMapping,
  PlayabilityBlocker,
  RegisterCandidateScore,
  RegisterCandidate,
  RegisterRepairProposal,
  RegisterPlacementPlan,
  InstrumentRangeCapabilities,
  RegisterSourceNote,
  OccupiedRegisterSlot,
  SerializableRegisterPlannerInput,
  PlanRegisterPlacementResult,
} from "./registerTypes";

export {
  planRegisterPlacement,
  serializeRegisterPlacementPlan,
} from "./planRegisterPlacement";

export {
  resolveInstrumentRangeCapabilities,
  midiInRange,
} from "./instrumentRangeCatalog";

export {
  canonicalPitchToMidi,
  displaceCanonicalPitchOctave,
  writtenCanonicalFromSounding,
} from "./registerPitchMath";

export { evaluatePlayability } from "./playabilityChecks";

export type {
  VoiceLeadingRuleProfile,
  GeneratedChordFunction,
  GeneratedDoublingType,
  ProposedVoicePitch,
  VoicingSlicePlan,
  GeneratedLinePlan,
  VoicingCandidateScore,
  VoicingPlan,
  VoiceLeadingRuleConfig,
  VoicingSliceInput,
  VoicingVoiceSeed,
  SerializableVoicingPlannerInput,
  PlanOrchestralVoicingResult,
} from "./voicingTypes";

export { resolveVoiceLeadingRuleConfig } from "./voiceLeadingProfiles";
export { evaluateSliceVoicing } from "./voicingChecks";
export {
  planOrchestralVoicing,
  serializeVoicingPlan,
} from "./planOrchestralVoicing";

export type {
  OrchestrationTextureType,
  FamilyBalanceTarget,
  TextureBoundaryKind,
  TextureBoundaryHint,
  TextureTransitionKind,
  TextureTransitionPlan,
  ProposedSectionDirective,
  OrchestrationTextureBlock,
  OrchestrationTexturePlan,
  TextureAssignmentSeed,
  SerializableTexturePlannerInput,
  PlanOrchestrationTextureResult,
} from "./textureTypes";

export {
  resolveTextureDensityPolicy,
  mapSourceKindToTextureType,
  familyBalanceKey,
} from "./textureDensityPolicy";

export {
  planOrchestrationTexture,
  serializeOrchestrationTexturePlan,
  compareTexturePositions,
} from "./planOrchestrationTexture";

export type {
  ProposedGeneratedNote,
  MarkProvenance,
  ProposedArticulation,
  ProposedDynamic,
  ProposedHairpin,
  ProposedExpressionText,
  ProposedSectionModeSpan,
  ProposedGeneratedMark,
  NotationProjectionPlan,
  ProjectionSourceNote,
  ProjectionVoiceSeed,
  ProjectionSourceDynamic,
  ProjectionSourceHairpin,
  ProjectionDensityCue,
  DestinationInventory,
  SerializableNotationProjectionInput,
  PlanNotationProjectionResult,
} from "./projectionTypes";

export {
  APPROVED_EXPRESSION_TEXTS,
  isApprovedExpressionText,
  sectionModeToExpressionText,
  roleArticulationPolicy,
  articulationSupportedForFamily,
  densityToDynamic,
} from "./expressionProjectionPolicy";

export {
  planNotationProjection,
  serializeNotationProjectionPlan,
  projectedNotesToGenerationEvents,
} from "./planNotationProjection";
