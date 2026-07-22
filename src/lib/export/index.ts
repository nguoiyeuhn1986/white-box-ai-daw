/**
 * Phase 7.1 — Public export module surface.
 */

export {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  sortExportDiagnostics,
  type ExportDiagnostic,
  type ExportDiagnosticCode,
  type ExportDiagnosticSeverity,
} from "./diagnostics";

export {
  asExportRequestId,
  asExportSnapshotId,
  derivedExportSnapshotId,
  type ExportRequestId,
  type ExportSnapshotId,
} from "./identity";

export {
  serializeCanonical,
  serializeCanonicalExportSnapshot,
  parseSerializedCanonicalExportSnapshot,
  serializeGlobalPosition,
  serializeRational,
  sortKeysDeep,
  stableExportFingerprint,
} from "./serialize";

export {
  computeExportSourceFingerprint,
  destinationExcludedFromFingerprint,
  fingerprintMatchesRequest,
  measureIdsInOrder,
} from "./computeExportSourceFingerprint";

export { normalizeScoreExportRequest } from "./normalizeScoreExportRequest";
export { validateScoreExportRequest } from "./validateScoreExportRequest";
export { resolveExportScope } from "./resolveExportScope";
export { buildCanonicalExportSnapshot } from "./buildCanonicalExportSnapshot";
export { validateCanonicalExportSnapshot } from "./validateCanonicalExportSnapshot";
export { assertExportSourceUnchanged } from "./assertExportSourceUnchanged";

export {
  exportMusicXmlFromSnapshot,
  musicXmlExportProjector,
  musicXmlExportSerializer,
  projectMusicXmlExport,
  serializeMusicXml,
  serializeMusicXmlString,
  validateMusicXmlProjection,
  isWellFormedXml,
  MUSICXML_VERSION,
  type MusicXmlExportProjection,
  type MusicXmlExportResult,
} from "./musicxml";

export {
  exportStandardMidiFromSnapshot,
  standardMidiExportProjector,
  standardMidiExportSerializer,
  projectStandardMidiExport,
  serializeStandardMidi,
  serializeStandardMidiBytes,
  parseStandardMidi,
  isValidStandardMidi,
  validateStandardMidiProjection,
  encodeVlq,
  decodeVlq,
  computePpqFromRationals,
  DEFAULT_MIDI_PPQ,
  MAX_MIDI_PPQ,
  type StandardMidiExportProjection,
  type StandardMidiExportResult,
  type MidiExportInterpretationMode,
  type MidiExportTrackPolicy,
  type MidiExportOptions,
} from "./midi";

export {
  exportPdfFromSnapshot,
  pdfEngravingExportProjector,
  projectPdfEngravingExport,
  serializePdf,
  serializePdfBytes,
  parsePdf,
  isValidPdf,
  validatePdfProjection,
  APPROVED_NOTATION_FONT,
  APPROVED_TEXT_FONT,
  mmToPoints,
  type PdfEngravingProjection,
  type PdfExportResult,
  type PdfExportOptions,
  type VectorDrawingCommand,
} from "./pdf";

export {
  asPartPublicationRequestId,
  buildPartFilename,
  buildPartFilenameStem,
  buildPartPublicationPlan,
  buildPartScoreExportRequest,
  derivePartScopedSnapshot,
  exportPartPublication,
  listDeterministicPartExportRequests,
  normalizePartPublicationRequest,
  preflightPartPublicationBatch,
  preflightPartPublicationItem,
  resolveDuplicateFilenames,
  resolvePartPublicationProjection,
  sanitizeFilenameSegment,
  validatePartFilename,
  type PartFilenamePolicy,
  type PartPreflightPolicy,
  type PartPublicationBatchResult,
  type PartPublicationCueProjection,
  type PartPublicationFormat,
  type PartPublicationFormatArtifact,
  type PartPublicationInput,
  type PartPublicationInstrumentChangeLabel,
  type PartPublicationItemResult,
  type PartPublicationPlan,
  type PartPublicationPlannedItem,
  type PartPublicationProjection,
  type PartPublicationRequest,
  type PartPublicationRequestId,
} from "./partPublication";

export {
  analyzePageTurns,
  buildPrintSpecification,
  buildPreflightLayoutContext,
  createExportLayoutVariant,
  derivePreflightStatus,
  normalizePublicationPreflightPolicy,
  runPublicationPreflight,
  runPreflightChecks,
  sortPublicationPreflightIssues,
  type ExportLayoutVariant,
  type PageTurnAnalysis,
  type PageTurnQuality,
  type PreflightLayoutContext,
  type PrintSpecification,
  type PublicationPagePreflight,
  type PublicationPreflightInput,
  type PublicationPreflightIssue,
  type PublicationPreflightPolicy,
  type PublicationPreflightReport,
  type PublicationPreflightSeverity,
  type PublicationPreflightStatus,
  type PublicationRepairKind,
  type PublicationRepairSuggestion,
} from "./publicationPreflight";

export type {
  BuildCanonicalExportSnapshotInput,
  BuildCanonicalExportSnapshotResult,
  CanonicalExportSnapshot,
  ExportArtifactDescriptor,
  ExportDestinationDescriptor,
  ExportDocumentInput,
  ExportEngravingDirectiveSnapshot,
  ExportFileWriter,
  ExportGenerationProvenanceSnapshot,
  ExportInstrumentSnapshot,
  ExportJobResult,
  ExportManifest,
  ExportMeasureSnapshot,
  ExportNotationSnapshot,
  ExportNoteSnapshot,
  ExportOrchestralSemanticSnapshot,
  ExportPartDefinitionSnapshot,
  ExportProjectionResult,
  ExportScoreMetadataSnapshot,
  ExportSerializationContext,
  ExportSerializedArtifact,
  ExportTimelineSnapshot,
  ExportWriteResult,
  ResolvedExportScope,
  ScoreExportFormat,
  ScoreExportOptions,
  ScoreExportRequest,
  ScoreExportScope,
  ScoreExportProjector,
  ScoreExportSerializer,
  SUPPORTED_SCORE_EXPORT_FORMATS,
} from "./types";
