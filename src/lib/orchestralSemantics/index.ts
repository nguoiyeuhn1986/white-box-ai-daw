/**
 * Phase 4.1 — Canonical orchestral semantics model.
 *
 * Model, validation, normalization, and pure resolution only.
 * Phase 4.2 owns concert/written pitch mode wiring outside this module.
 * Does not create a second instrument registry.
 */

export type {
  PlayerId,
  PartDefinitionId,
  InstrumentChangeId,
  DivisiAssignmentId,
  CueDirectiveId,
  CondensingGroupId,
  PercussionMapId,
  PercussionSoundId,
  CanonicalPitchDomain,
  OrchestralRole,
  StaffSemanticRole,
  OrchestralCapability,
  InstrumentCapabilities,
  InstrumentTransposition,
  InstrumentStaffTopology,
  InstrumentRange,
  OrchestralInstrumentSemantics,
  PartMembershipCandidate,
  CondensingCandidate,
  PercussionMappingCandidate,
} from "./types";

export {
  asCueDirectiveId,
  asCondensingGroupId,
  asPercussionMapId,
  asPercussionSoundId,
  staffRoleFromTemplateRole,
} from "./types";

export {
  ORCHESTRAL_DIAGNOSTIC_CODES,
  orchestralDiagnostic,
  type OrchestralDiagnosticCode,
  type OrchestralDiagnosticSeverity,
  type OrchestralDiagnostic,
} from "./diagnostics";

export {
  createOrchestralSemanticsIdFactory,
  type OrchestralSemanticsIdFactory,
} from "./identity";

export {
  EB_CLARINET_TRANSPOSITION,
  transpositionToSemantics,
  resolveInstrumentTransposition,
  isOctaveTransposing,
  isChromaticTransposing,
  KNOWN_TRANSPOSITION_DESCRIPTORS,
} from "./resolveInstrumentTransposition";

export {
  resolveStaffSemanticRole,
  resolveInstrumentStaffTopology,
} from "./resolveStaffSemanticRole";

export {
  deriveInstrumentCapabilities,
  deriveOrchestralRole,
  resolveInstrumentSemantics,
  type ResolveInstrumentSemanticsInput,
  type ResolveInstrumentSemanticsResult,
} from "./resolveInstrumentSemantics";

export {
  validateInstrumentStaffTopology,
  validateStaffOwnershipStrict,
  validateInstrumentTransposition,
  validateOrchestralCapabilities,
  validateDivisiCapability,
  validateCueCapability,
  validateCondensingCandidate,
  validatePartMembershipCandidate,
  validatePercussionMapping,
  assertNoCopiedMusicalContentInSemantics,
  type ValidationResult,
} from "./validate";

export {
  normalizeOrchestralSemantics,
  type NormalizeOrchestralSemanticsResult,
} from "./normalize";
